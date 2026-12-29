import { beforeEach, describe, expect, it, vi } from 'vitest';
const io = vi.hoisted(() => ({
    exists: vi.fn<(path: string) => Promise<boolean>>(),
    mkdir: vi.fn(), write: vi.fn<(path: string, blob: Blob) => Promise<void>>(),
}));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: io.exists, mkdir: io.mkdir }));
vi.mock('@tauri-apps/api/path', () => ({ join: async (...parts: string[]) => parts.join('/') }));
vi.mock('../tauriBinaryIpc', () => ({ writeBlobToFileAtomic: io.write }));
import { saveProductionRunOutputs } from '../productionRecipeOutput';
import { outputTestRuntime } from '../../app/__tests__/productionOutputTestRuntime';
import { createProductionDeliveryController } from '../../app/productionOutputs/productionDeliveryController';
import { deferred } from '../../app/__tests__/productionOutputTestRuntime';

function inputs(count = 2) {
    const s = outputTestRuntime();
    s.run.status = 'reviewing';
    s.run.artifacts = Array.from({ length: count }, (_, i) => ({ nodeId: 'text-' + i, kind: 'output' as const, status: 'ready' as const }));
    s.state.context.nodes = s.run.artifacts.map((a) => ({
        id: a.nodeId, type: 'text-node', nodeName: a.nodeId, x: 0, y: 0, width: 200, height: 200, content: '验收原文：' + a.nodeId,
    }));
    return { ...s, input: { run: s.run, nodes: s.state.context.nodes } };
}
describe('production output save / real file-planning pipeline', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        io.exists.mockImplementation(async (path) => path === 'D:/outputs');
        io.write.mockResolvedValue();
    });
    it('saves text bytes with ordered stable source keys and per-file receipts', async () => {
        const s = inputs(), onFileSaved = vi.fn();
        const result = await saveProductionRunOutputs({ ...s.input, onFileSaved });
        expect(io.write).toHaveBeenCalledTimes(2);
        expect(io.write.mock.calls.map(([path]) => path)).toEqual(['D:/outputs/01.txt', 'D:/outputs/02.txt']);
        expect(await io.write.mock.calls[0][1].text()).toBe('验收原文：text-0');
        expect(result.files.map((f) => f.sourceKey)).toEqual(['text-0:0', 'text-1:0']);
        expect(onFileSaved).toHaveBeenCalledTimes(2);
        expect(result.skipped).toEqual([]);
    });
    it.each(['increment', 'skip', 'overwrite'] as const)('preserves %s collision policy', async (policy) => {
        const s = inputs(1); s.run.delivery!.config.collisionPolicy = policy;
        io.exists.mockImplementation(async (path) => path === 'D:/outputs' || path.endsWith('/01.txt'));
        const result = await saveProductionRunOutputs(s.input);
        if (policy === 'skip') {
            expect(io.write).not.toHaveBeenCalled(); expect(result.skipped).toHaveLength(1);
        } else expect(io.write.mock.calls[0][0]).toBe(policy === 'increment' ? 'D:/outputs/01_2.txt' : 'D:/outputs/01.txt');
    });
    it('continues from persisted files without duplicating prior writes or renumbering remaining outputs', async () => {
        const s = inputs();
        const saved = { nodeId: 'text-0', sourceKey: 'text-0:0', fileName: '01.txt', path: 'D:/previous/01.txt', savedAt: 10 };
        s.run.delivery!.files = [saved];
        const result = await saveProductionRunOutputs(s.input);
        expect(io.write).toHaveBeenCalledOnce();
        expect(io.write.mock.calls[0][0]).toBe('D:/outputs/02.txt');
        expect(result.files[0]).toBe(saved);
    });
    it('does not create a directory after the ownership lease expires during exists()', async () => {
        const s = inputs(); let current = true;
        io.exists.mockImplementation(async () => { current = false; return false; });
        await expect(saveProductionRunOutputs({ ...s.input, assertCanWrite: () => { if (!current) throw new Error('stale'); } })).rejects.toThrow('stale');
        expect(io.mkdir).not.toHaveBeenCalled(); expect(io.write).not.toHaveBeenCalled();
    });
    it('checks the lease again after asynchronous filename reservation, immediately before writing', async () => {
        const s = inputs(1); let current = true;
        io.exists.mockImplementation(async (path) => {
            if (path === 'D:/outputs') return true; current = false; return false;
        });
        await expect(saveProductionRunOutputs({ ...s.input, assertCanWrite: () => { if (!current) throw new Error('stale'); } })).rejects.toThrow('stale');
        expect(io.write).not.toHaveBeenCalled();
    });
    it('receipts an atomic write already in progress, then stops before writing the next output', async () => {
        const s = inputs(); let current = true;
        const receipt = vi.fn();
        io.write.mockImplementation(async () => { current = false; });
        await expect(saveProductionRunOutputs({ ...s.input, onFileSaved: receipt,
            assertCanWrite: () => { if (!current) throw new Error('stale'); } })).rejects.toThrow('stale');
        expect(io.write).toHaveBeenCalledOnce();
        expect(receipt).toHaveBeenCalledWith(expect.objectContaining({ sourceKey: 'text-0:0', path: 'D:/outputs/01.txt' }));
    });
    it('integrates the real saver with retry/checkpoint bookkeeping across a partial write failure', async () => {
        const s = inputs(), done = deferred<void>();
        s.runtime.save = saveProductionRunOutputs;
        io.write.mockImplementationOnce(async () => {}).mockRejectedValueOnce(new Error('disk full'));
        const c = createProductionDeliveryController(s.runtime, () => done.resolve());
        c.start(s.run); await done.promise;
        expect(s.state.checkpoints.get('project-a')?.delivery).toMatchObject({ status: 'failed', files: [
            expect.objectContaining({ sourceKey: 'text-0:0' }),
        ] });
        const retryDone = deferred<void>();
        const retry = createProductionDeliveryController(s.runtime, () => retryDone.resolve());
        retry.retry({ runId: s.run.id }); await retryDone.promise;
        expect(io.write.mock.calls.map(([path]) => path)).toEqual(['D:/outputs/01.txt', 'D:/outputs/02.txt', 'D:/outputs/02.txt']);
        expect(s.state.run?.delivery?.status).toBe('completed');
        expect(s.state.run?.delivery?.files).toHaveLength(2);
    });
    it('does not write disabled or non-ready output', async () => {
        const s = inputs(); s.run.delivery!.config.autoSave = false;
        expect(await saveProductionRunOutputs(s.input)).toEqual({ files: [], skipped: [] });
        s.run.delivery!.config.autoSave = true;
        s.run.artifacts.forEach((a) => { a.status = 'generating'; });
        await expect(saveProductionRunOutputs(s.input)).rejects.toThrow('没有可保存');
        expect(io.write).not.toHaveBeenCalled();
    });
});
