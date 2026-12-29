import { describe, expect, it, vi } from 'vitest';
import { executeCanvasBridgeCli, CanvasBridgeCliUncertainError } from '../canvasAgent/canvasBridgeCli';

function setup(stdout = JSON.stringify({ ok: true, data: { nodeId: 'node', count: 2, nodeIds: ['a', 'b'],
    results: [{ ok: true }], deleted: true, deletedNodeIds: ['old'], noChange: true, hint: 'accepted' } })) {
    const runtime = {
        run: vi.fn(async () => ({ ok: true, code: 0 as number | null, timedOut: false, stdout, stderr: '', durationMs: 5 })),
        delay: vi.fn(async (_ms: number) => {}), flush: vi.fn(),
    };
    return runtime;
}
describe('canvas bridge CLI adapter', () => {
    it('maps commands, preserves the receipt schema and flush timing without claiming generation dispatch', async () => {
        const runtime = setup();
        const result = await executeCanvasBridgeCli({ action: 'select_node', payload: { nodeId: 'node' } }, runtime);
        expect(runtime.run).toHaveBeenCalledWith(expect.any(Array), { timeoutMs: 180000 });
        expect(runtime.delay.mock.calls.map(([ms]) => ms)).toEqual([150, 24]);
        expect(runtime.flush).toHaveBeenCalledOnce();
        expect(result).toMatchObject({ ok: true, nodeId: 'node', count: 2, nodeIds: ['a', 'b'], deleted: true, deletedNodeIds: ['old'], noChange: true });
        expect(result.submittedNodeIds).toBeUndefined();
        expect(result.cliCommand).toBeTruthy();
    });
    it.each(['not-json', 'null', '[]', '123', '{}'])('treats invalid acknowledgement %s as uncertain', async (stdout) => {
        const runtime = setup(stdout);
        await expect(executeCanvasBridgeCli({ action: 'select_node', payload: { nodeId: 'node' } }, runtime))
            .rejects.toBeInstanceOf(CanvasBridgeCliUncertainError);
        expect(runtime.flush).not.toHaveBeenCalled();
    });
    it('separates explicit rejection from a timeout so only rejection can use the normal fallback', async () => {
        const runtime = setup(JSON.stringify({ ok: false, error: 'denied' }));
        await expect(executeCanvasBridgeCli({ action: 'select_node', payload: { nodeId: 'node' } }, runtime)).rejects.toThrow('denied');
        runtime.run.mockResolvedValue({ ok: false, code: null, timedOut: true, stdout: '', stderr: 'timeout', durationMs: 10 });
        await expect(executeCanvasBridgeCli({ action: 'select_node', payload: { nodeId: 'node' } }, runtime))
            .rejects.toBeInstanceOf(CanvasBridgeCliUncertainError);
    });
    it('rejects unmappable commands without starting a process', async () => {
        const runtime = setup();
        await expect(executeCanvasBridgeCli({ action: 'invalid-action' }, runtime)).rejects.toThrow('无法映射');
        expect(runtime.run).not.toHaveBeenCalled();
    });
});
