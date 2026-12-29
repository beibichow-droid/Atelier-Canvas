import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCanvasAgentController, type CanvasAgentControllerRuntime } from '../canvasAgent/canvasAgentController';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { resetCanvasAgentWriteForTests } from '../canvasAgent/canvasAgentWriteLock';

function setup() {
    const runtime: CanvasAgentControllerRuntime = {
        prepare: vi.fn((message) => ({ kind: 'ready', action: message.action, payload: message.payload || {} })),
        getNodes: () => [],
        executeCommand: vi.fn(async () => ({ ok: true })),
        scheduleFlush: vi.fn(),
        flushDocument: vi.fn(),
    };
    return { runtime, execute: createCanvasAgentController(runtime) };
}
describe('canvas agent controller', () => {
    beforeEach(() => {
        resetCanvasAgentWriteForTests();
    });
    it.each(['create_node', 'create_gen_image', 'create_image_series', 'update_node', 'connect_nodes',
        'connect_multi_refs', 'select_node', 'run_generation', 'execute_node', 'delete_node', 'cleanup_orphan_nodes', 'undo', 'redo'])(
        'routes %s through prepared payload and preserves its flush timing', async (action) => {
            const { runtime, execute } = setup();
            const payload = { nodeId: 'target' };
            expect(await execute({ action, payload })).toEqual({ ok: true });
            expect(runtime.executeCommand).toHaveBeenCalledWith(action, payload, undefined);
            expect(runtime.scheduleFlush).toHaveBeenCalledWith(action === 'create_image_series' ? 80 : 60);
        },
    );
    it('returns blocked receipts and propagates validation errors without executing or flushing', async () => {
        const { runtime, execute } = setup();
        runtime.prepare = () => ({ kind: 'blocked', result: { ok: false, error: 'redesign gate' } });
        expect(await execute({ action: 'run_generation' })).toMatchObject({ ok: false });
        runtime.prepare = () => { throw new Error('validation'); };
        await expect(execute({ action: 'delete_node' })).rejects.toThrow('validation');
        expect(runtime.executeCommand).not.toHaveBeenCalled();
        expect(runtime.flushDocument).not.toHaveBeenCalled();
        expect(runtime.scheduleFlush).not.toHaveBeenCalled();
    });
    it('keeps legacy no-op receipts without scheduling redundant flushes', async () => {
        const { runtime, execute } = setup();
        runtime.executeCommand = vi.fn(async () => null);
        expect(await execute({ action: 'select_node' })).toEqual({ ok: true });
        expect(runtime.flushDocument).not.toHaveBeenCalled();
        expect(runtime.scheduleFlush).not.toHaveBeenCalled();
    });
    it('validates each ordered child and schedules only the parent flush', async () => {
        const { runtime, execute } = setup();
        const actions = [{ action: 'update_node', payload: { nodeId: 'a' } }, { action: 'select_node', payload: { nodeId: 'a' } }];
        expect(await execute({ action: 'batch_actions', payload: { actions } })).toMatchObject({ ok: true });
        expect(runtime.prepare).toHaveBeenCalledTimes(3);
        expect(runtime.executeCommand).toHaveBeenNthCalledWith(1, 'update_node', { nodeId: 'a' }, { deferFlush: true });
        expect(runtime.flushDocument).toHaveBeenCalledOnce();
        expect(runtime.scheduleFlush).toHaveBeenCalledOnce();
        vi.mocked(runtime.scheduleFlush).mockClear();
        vi.mocked(runtime.flushDocument!).mockClear();
        await execute({ action: 'batch_actions', payload: { actions } }, { deferFlush: true });
        expect(runtime.flushDocument).not.toHaveBeenCalled();
        expect(runtime.scheduleFlush).not.toHaveBeenCalled();
    });
    it('keeps concurrent direct and batch receipts isolated across awaits', async () => {
        const { runtime, execute } = setup();
        const pending: Array<(result: CanvasAgentExecuteResult) => void> = [];
        runtime.executeCommand = () => new Promise((resolve) => pending.push(resolve));
        const first = execute({ action: 'run_generation' });
        const second = execute({ action: 'batch_actions', payload: { actions: [{ action: 'run_generation' }] } });
        pending[1]({ ok: true, submittedNodeIds: ['second'] });
        expect(await second).toMatchObject({ submittedNodeIds: ['second'] });
        pending[0]({ ok: true, submittedNodeIds: ['first'] });
        expect(await first).toMatchObject({ submittedNodeIds: ['first'] });
    });
});
