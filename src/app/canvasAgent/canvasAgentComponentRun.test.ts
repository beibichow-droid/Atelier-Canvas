import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { AGENT_RUN_PENDING_KEY, executeCanvasAgentComponentRun, readComponentRunOutcome } from './canvasAgentComponentRun';

const node = (patch: Partial<CanvasNode> = {}): CanvasNode =>
    ({ id: 'sr', type: 'jimeng-super-resolution', x: 0, y: 0, width: 250, height: 250, content: 'old.png', settings: {}, ...patch }) as CanvasNode;

function runtime(initial: CanvasNode[]) {
    let nodes = initial;
    return {
        get nodes() { return nodes; },
        mutations: {
            resolveNode: (id: string) => nodes.find((item) => item.id === id),
            commitNodes: (update: (previous: CanvasNode[]) => CanvasNode[]) => (nodes = update(nodes)),
        },
        buildSettings: (payload: Record<string, unknown>) => (payload.resolution ? { resolution: payload.resolution } : {}),
    };
}

describe('component run nodes', () => {
    it('marks the node pending with inline settings and returns a receipt', () => {
        const r = runtime([node()]);
        const result = executeCanvasAgentComponentRun({ nodeId: 'sr', resolution: '4k' }, r as never);
        expect(result).toMatchObject({ ok: true, submittedNodeIds: ['sr'] });
        expect(r.nodes[0].settings).toMatchObject({ resolution: '4k' });
        expect(typeof r.nodes[0].settings?.[AGENT_RUN_PENDING_KEY]).toBe('number');
    });

    it('refuses a second run while one is pending or generating', () => {
        expect(executeCanvasAgentComponentRun({ nodeId: 'sr' }, runtime([node({ isGenerating: true })]) as never).ok).toBe(false);
        expect(executeCanvasAgentComponentRun({ nodeId: 'sr' }, runtime([node({ settings: { [AGENT_RUN_PENDING_KEY]: 1 } })]) as never).ok).toBe(false);
    });

    it('judges completion only by new output', () => {
        expect(readComponentRunOutcome(node({ isGenerating: true }), 'old.png').status).toBe('running');
        expect(readComponentRunOutcome(node({ content: 'new.png' }), 'old.png').status).toBe('completed');
        expect(readComponentRunOutcome(node(), 'old.png')).toMatchObject({ status: 'failed' });
        expect(readComponentRunOutcome(node({ errorMsg: '缺少图片' }), 'old.png')).toMatchObject({ status: 'failed', error: '缺少图片' });
        expect(readComponentRunOutcome(undefined, '').status).toBe('failed');
    });
});
