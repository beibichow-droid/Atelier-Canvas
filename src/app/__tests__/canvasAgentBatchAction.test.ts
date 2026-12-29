import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasAgentAction, CanvasAgentActionOptions } from '../canvasAgent/canvasAgentActionRuntime';
import { executeCanvasAgentBatch } from '../canvasAgent/canvasAgentBatchAction';

function node(id: string, type = 'gen-image', extra: Partial<CanvasNode> = {}): CanvasNode {
    return { id, type, x: 0, y: 0, width: 220, height: 220, ...extra };
}

function harness(initial: CanvasNode[] = []) {
    const nodes = [...initial];
    const executeAction = vi.fn(async (message: CanvasAgentAction, _options: CanvasAgentActionOptions): Promise<CanvasAgentExecuteResult> => {
        const payload = message.payload || {};
        const id = String(payload.nodeId || payload.id || `created-${nodes.length}`);
        if (message.action === 'create_node' || message.action === 'create_gen_image') {
            nodes.push(node(id, String(payload.type || 'gen-image')));
        }
        return { ok: true, nodeId: id };
    });
    return { nodes, executeAction, getNodes: () => nodes };
}

describe('canvas agent ordered batches', () => {
    it('resolves created node order, missing endpoints and latest target without counting old generators', async () => {
        const runtime = harness([node('old-empty'), node('old-output', 'gen-image', { content: 'output' })]);
        const result = await executeCanvasAgentBatch({ actions: [
            { action: 'create_node', payload: { id: 'new-ref', type: 'input-image' } },
            { action: 'create_node', payload: { id: 'new-gen', type: 'gen-image' } },
            { action: 'connect_nodes', payload: { from: 'NEW_NODE_1', to: 'NEW_NODE_2' } },
            { action: 'connect_nodes', payload: {} },
            { action: 'update_node', payload: { prompt: 'updated prompt' }, requestId: 'explicit-step' },
            { action: 'run_generation' },
        ] }, 'batch-id', runtime);

        expect(result.ok).toBe(true);
        const messages = runtime.executeAction.mock.calls.map(([message]) => message);
        expect(messages[2].payload).toMatchObject({ from: 'new-ref', to: 'new-gen' });
        expect(messages[3].payload).toMatchObject({ from: 'new-ref', to: 'new-gen' });
        expect(messages[4]).toMatchObject({ requestId: 'explicit-step', payload: { nodeId: 'new-gen', prompt: 'updated prompt' } });
        expect(messages[5]).toMatchObject({ requestId: 'batch-id:5', payload: { nodeId: 'new-gen' } });
        expect(runtime.executeAction.mock.calls.every(([, options]) => options.deferFlush)).toBe(true);
    });

    it('records unresolved references and exceptions while continuing remaining steps', async () => {
        const runtime = harness();
        runtime.executeAction.mockImplementationOnce(async () => { throw new Error('429'); });
        const result = await executeCanvasAgentBatch({ actions: [
            { action: 'connect_nodes', payload: { from: 'NEW_NODE_1', to: 'NEW_NODE_2' } },
            { action: 'create_node', payload: { id: 'failed' } },
            { action: 'create_node', payload: { id: 'survivor', type: 'gen-image' } },
            { action: 'select_node' },
        ] }, undefined, runtime);

        expect(result).toMatchObject({ ok: false, partial: true, error: '429' });
        expect(result.actionResults?.map((step) => step.ok)).toEqual([false, false, true, true]);
        expect(runtime.nodes.map((item) => item.id)).toEqual(['survivor']);
        expect(runtime.executeAction.mock.calls[2][0].payload).toMatchObject({ nodeId: 'survivor' });
    });

    it('counts partial submissions once and continues non-generating actions after quota', async () => {
        const runtime = harness([node('existing')]);
        runtime.executeAction.mockResolvedValueOnce({
            ok: false, error: 'partial submission', submittedNodeIds: ['job-a', 'job-a', ''],
        });
        const result = await executeCanvasAgentBatch({ maxGenerationRuns: 1, actions: [
            { action: 'run_generation', payload: { nodeId: 'existing' } },
            { action: 'execute_node', payload: { nodeId: 'existing' } },
            { action: 'create_node', payload: { type: 'gen-image', run: true } },
            { action: 'update_node', payload: { nodeId: 'existing', prompt: 'kept' } },
        ] }, undefined, runtime);

        expect(result).toMatchObject({ ok: false, partial: true, submittedNodeIds: ['job-a'] });
        expect(runtime.executeAction.mock.calls.map(([message]) => message.action))
            .toEqual(['run_generation', 'update_node']);
    });

    it.each(['prompts', 'items', 'variants', 'regions'])('limits series %s to remaining quota without mutating the request', async (key) => {
        const runtime = harness([node('ref', 'input-image')]);
        const list = ['one', 'two', 'three'];
        runtime.executeAction.mockResolvedValueOnce({ ok: true, submittedNodeIds: ['job-first'] });
        runtime.executeAction.mockResolvedValueOnce({ ok: true, submittedNodeIds: ['job-second'] });
        const result = await executeCanvasAgentBatch({ maxGenerationRuns: 2, actions: [
            { action: 'run_generation', payload: { nodeId: 'gen' } },
            { action: 'create_image_series', payload: { referenceNodeId: 'ref', [key]: list } },
        ] }, 'limited', runtime);

        expect(runtime.executeAction.mock.calls[1][0].payload?.[key]).toEqual(['one']);
        expect(list).toEqual(['one', 'two', 'three']);
        expect(result.submittedNodeIds).toEqual(['job-first', 'job-second']);
    });

    it('propagates partial series failure and registers each actual series node for later placeholders', async () => {
        const runtime = harness([node('old')]);
        runtime.executeAction.mockImplementationOnce(async () => {
            runtime.nodes.push(node('series-a'), node('series-b'));
            return { ok: true, partial: true, error: 'one failed', nodeId: 'series-a',
                nodeIds: ['series-a', 'series-b'], submittedNodeIds: ['series-a'] };
        });
        const result = await executeCanvasAgentBatch({ actions: [
            { action: 'create_image_series', payload: { referenceNodeId: 'ref', prompts: ['a', 'b'] } },
            { action: 'update_node', payload: { nodeId: 'NEW_NODE_2', prompt: 'retry prompt' } },
            { action: 'select_node' },
        ] }, undefined, runtime);

        expect(result).toMatchObject({ ok: false, partial: true, error: 'one failed', submittedNodeIds: ['series-a'] });
        expect(runtime.executeAction.mock.calls[1][0].payload?.nodeId).toBe('series-b');
        expect(runtime.executeAction.mock.calls[2][0].payload?.nodeId).toBe('series-b');
    });

    it('tracks legacy create_gen_image so subsequent omitted targets use the new node', async () => {
        const runtime = harness([node('old')]);
        await executeCanvasAgentBatch({ actions: [
            { action: 'create_gen_image', payload: { id: 'new' } },
            { action: 'execute_node' },
        ] }, undefined, runtime);
        expect(runtime.executeAction.mock.calls[1][0].payload?.nodeId).toBe('new');
    });

    it('keeps results isolated when batches resolve in opposite order', async () => {
        const runtime = harness();
        const pending = new Map<string, (value: CanvasAgentExecuteResult) => void>();
        runtime.executeAction.mockImplementation((message) => new Promise((resolve) => {
            pending.set(message.requestId!, resolve);
        }));
        const first = executeCanvasAgentBatch({ actions: [{ action: 'run_generation' }] }, 'first', runtime);
        const second = executeCanvasAgentBatch({ actions: [{ action: 'run_generation' }] }, 'second', runtime);
        pending.get('second:0')!({ ok: true, submittedNodeIds: ['second-node'] });
        expect((await second).submittedNodeIds).toEqual(['second-node']);
        pending.get('first:0')!({ ok: true, submittedNodeIds: ['first-node'] });
        expect((await first).submittedNodeIds).toEqual(['first-node']);
    });
});
