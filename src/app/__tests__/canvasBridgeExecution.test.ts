import { describe, expect, it, vi } from 'vitest';
import { executeCanvasBridgeRequest } from '../canvasAgent/canvasBridgeExecution';
import { bridgeTestRuntime } from './canvasBridgeTestRuntime';
import { CanvasBridgeCliUncertainError } from '../canvasAgent/canvasBridgeCli';

describe('canvas bridge execution', () => {
    it('uses the existing queue once and persists revisions, undo coverage and stable receipt timestamps', async () => {
        const s = bridgeTestRuntime();
        const outcome = await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active);
        expect(outcome).toMatchObject({ cacheable: true, result: { ok: true, nodeId: 'output', beforeRevision: 1, afterRevision: 2, affectedNodeIds: ['output'] } });
        expect(s.runtime.enqueue).toHaveBeenCalledWith(expect.objectContaining({ action: 'create_node', requestId: 'request', label: '创建节点' }), expect.any(Function));
        expect(s.runtime.executeBuiltin).toHaveBeenCalledOnce();
        expect(s.runtime.captureBaseline).toHaveBeenCalledOnce();
        const receipts = vi.mocked(s.runtime.writeReceipt).mock.calls.map(([receipt]) => receipt);
        expect(receipts.map((r) => r.status)).toEqual(['started', 'succeeded']);
        expect(receipts[1]).toMatchObject({ projectId: 'project-a', startedAt: receipts[0].startedAt, beforeRevision: 1, afterRevision: 2 });
    });
    it('uses direct execution outside production without creating synthetic run receipts', async () => {
        const s = bridgeTestRuntime(false);
        expect((await executeCanvasBridgeRequest(s.action, s.runtime, null)).result.ok).toBe(true);
        expect(s.runtime.enqueue).not.toHaveBeenCalled();
        expect(s.runtime.writeReceipt).not.toHaveBeenCalled();
        expect(s.runtime.captureBaseline).not.toHaveBeenCalled();
    });
    it('returns a persisted hit before scheduling, copying nodes or invoking the transport', async () => {
        const s = bridgeTestRuntime();
        vi.mocked(s.runtime.lookupReceipt).mockReturnValue({ ok: true, nodeId: 'old', reused: true });
        expect((await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active)).result).toMatchObject({ reused: true, nodeId: 'old' });
        expect(s.runtime.enqueue).not.toHaveBeenCalled();
        expect(s.runtime.writeReceipt).not.toHaveBeenCalled();
        expect(s.runtime.captureBaseline).not.toHaveBeenCalled();
    });
    it('captures undo at dispatch and excludes changes made while waiting in the queue', async () => {
        const s = bridgeTestRuntime();
        vi.mocked(s.runtime.enqueue).mockImplementation(async (_input, execute) => {
            s.state.nodes.push({ id: 'unrelated', type: 'text-node', x: 0, y: 0, width: 100, height: 100 });
            return execute();
        });
        const { result } = await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active);
        expect(vi.mocked(s.runtime.captureBaseline).mock.calls[0][1].map((n) => n.id)).toEqual(['unrelated']);
        expect(result.affectedNodeIds).toEqual(['output']);
    });
    it.each(['project', 'run'])('rejects stale queued work when its %s changes', async (change) => {
        const s = bridgeTestRuntime();
        vi.mocked(s.runtime.enqueue).mockImplementation(async (_input, execute) => {
            if (change === 'project') s.state.current = false;
            else s.state.active = { ...s.state.active!, id: 'other-run' };
            return execute();
        });
        expect((await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active)).result.ok).toBe(false);
        expect(s.runtime.executeBuiltin).not.toHaveBeenCalled();
        expect(s.runtime.captureBaseline).not.toHaveBeenCalled();
        expect(s.runtime.recordMutation).not.toHaveBeenCalled();
    });
    it('keeps confirmed generation IDs after a project switch without reading the new canvas for undo', async () => {
        const s = bridgeTestRuntime();
        vi.mocked(s.runtime.executeBuiltin).mockImplementation(async () => {
            s.state.current = false;
            return { ok: true, nodeId: 'output', submittedNodeIds: ['output'] };
        });
        const { result } = await executeCanvasBridgeRequest({ ...s.action, action: 'run_generation' }, s.runtime, s.state.active);
        expect(result).toMatchObject({ ok: false, submittedNodeIds: ['output'] });
        expect(result.afterRevision).toBeUndefined();
        expect(s.runtime.getState).toHaveBeenCalledTimes(2);
        expect(s.runtime.recordMutation).not.toHaveBeenCalled();
        expect(s.runtime.flush).not.toHaveBeenCalled();
        expect(vi.mocked(s.runtime.writeReceipt).mock.calls[1][0]).toMatchObject({ projectId: 'project-a', submittedNodeIds: ['output'] });
    });
    it('does not attach a command to a retained production run from another project', async () => {
        const s = bridgeTestRuntime();
        s.state.active = { ...s.state.active!, projectId: 'other-project' };
        expect((await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active)).result.ok).toBe(false);
        expect(s.runtime.writeReceipt).not.toHaveBeenCalled();
        expect(s.runtime.executeBuiltin).not.toHaveBeenCalled();
    });
    it('falls back from a rejected CLI call inside the original queued executor', async () => {
        const s = bridgeTestRuntime();
        s.runtime.cliEnabled = () => true;
        vi.mocked(s.runtime.executeCli).mockRejectedValue(new Error('CLI unavailable'));
        expect((await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active)).result).toMatchObject({ ok: true, cliFallback: true });
        expect(s.runtime.enqueue).toHaveBeenCalledOnce();
        expect(s.runtime.executeBuiltin).toHaveBeenCalledOnce();
    });
    it('does not fall back after a CLI failure arrives in another document', async () => {
        const s = bridgeTestRuntime();
        s.runtime.cliEnabled = () => true;
        vi.mocked(s.runtime.executeCli).mockImplementation(async () => { s.state.current = false; throw new Error('late failure'); });
        expect((await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active)).result.ok).toBe(false);
        expect(s.runtime.executeBuiltin).not.toHaveBeenCalled();
    });
    it('does not replay an uncertain CLI outcome', async () => {
        const s = bridgeTestRuntime();
        s.runtime.cliEnabled = () => true;
        vi.mocked(s.runtime.executeCli).mockRejectedValue(new CanvasBridgeCliUncertainError('unknown outcome'));
        expect((await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active)).result).toMatchObject({ ok: false, error: 'unknown outcome' });
        expect(s.runtime.executeBuiltin).not.toHaveBeenCalled();
    });
    it.each(['run_generation', 'execute_node', 'create_image_series', 'create_gen_image', 'create_node', 'batch_actions'])(
        'requires in-app dispatch confirmation for generation action %s', async (action) => {
            const s = bridgeTestRuntime();
            s.runtime.cliEnabled = () => true;
            const payload = action === 'batch_actions' ? { actions: [{ action: 'create_node', type: 'gen-image', run: true }] } : { run: true };
            expect((await executeCanvasBridgeRequest({ requestId: 'g', action, payload }, s.runtime, s.state.active)).result.ok).toBe(true);
            expect(s.runtime.executeCli).not.toHaveBeenCalled();
            expect(s.runtime.executeBuiltin).toHaveBeenCalledOnce();
        },
    );
    it('preserves returned failure receipts but leaves thrown errors retryable', async () => {
        const s = bridgeTestRuntime();
        vi.mocked(s.runtime.executeBuiltin).mockResolvedValueOnce({ ok: false, error: 'denied' });
        expect(await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active)).toMatchObject({ cacheable: true, result: { ok: false, error: 'denied' } });
        vi.mocked(s.runtime.executeBuiltin).mockRejectedValueOnce(new Error('crash'));
        expect(await executeCanvasBridgeRequest(s.action, s.runtime, s.state.active)).toMatchObject({ cacheable: false, result: { ok: false, error: 'crash' } });
    });
});
