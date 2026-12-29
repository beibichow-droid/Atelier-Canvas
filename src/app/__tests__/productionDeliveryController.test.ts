import { describe, expect, it, vi } from 'vitest';
import { createProductionDeliveryController } from '../productionOutputs/productionDeliveryController';
import { outputTestRuntime, deliveredFile, deferred } from './productionOutputTestRuntime';
import type { ProductionOutputSaveResult } from '../../utils/productionRecipeOutput';

describe('production delivery ownership and retry', () => {
    it('does not restore a stale run handed in after another run took over', () => {
        const s = outputTestRuntime(); s.run.status = 'reviewing';
        s.state.run = { ...s.run, id: 'new-run' };
        createProductionDeliveryController(s.runtime, vi.fn()).start(s.run);
        expect(s.runtime.publish).not.toHaveBeenCalled();
        expect(s.runtime.save).not.toHaveBeenCalled();
    });
    it('preserves a manual pause while the already-started file save finishes', async () => {
        const s = outputTestRuntime(); s.run.status = 'reviewing';
        const pending = deferred<ProductionOutputSaveResult>(), settled = deferred<void>();
        vi.mocked(s.runtime.save).mockReturnValue(pending.promise);
        const c = createProductionDeliveryController(s.runtime, () => settled.resolve());
        c.start(s.run);
        s.state.run = { ...s.state.run!, status: 'paused' };
        pending.resolve({ files: [deliveredFile()], skipped: [] }); await settled.promise;
        expect(s.state.run?.status).toBe('paused');
        expect(s.state.run?.delivery?.status).toBe('completed');
    });
    it('reserves before synchronous publication; repeated retries cannot start a second writer', async () => {
        const s = outputTestRuntime(), pending = deferred<ProductionOutputSaveResult>();
        s.run.status = 'reviewing';
        vi.mocked(s.runtime.save).mockReturnValue(pending.promise);
        const settled = deferred<void>(), c = createProductionDeliveryController(s.runtime, () => settled.resolve());
        const publish = s.runtime.publish;
        s.runtime.publish = (run) => { publish(run); c.start(run); };
        c.start(s.run); c.start(s.run); c.retry({ runId: s.run.id, directory: 'D:/other' });
        expect(s.runtime.save).toHaveBeenCalledOnce();
        expect(s.state.run?.delivery?.config.directory).toBe('D:/outputs');
        expect(s.runtime.error).toHaveBeenCalledWith(expect.stringContaining('仍在保存'));
        pending.resolve({ files: [], skipped: [{ nodeId: 'out', fileName: '0.png' }] });
        await settled.promise;
        expect(s.state.run?.delivery?.status).toBe('completed');
        expect(s.runtime.success).toHaveBeenCalledWith('没有写入成品，已跳过 1 个重名文件');
    });
    it('keeps partial file receipts on failure, then resumes only after the first attempt settles', async () => {
        const s = outputTestRuntime(); s.run.status = 'reviewing';
        const first = deliveredFile(), second = deliveredFile(1);
        vi.mocked(s.runtime.save).mockImplementationOnce(async (input) => {
            await input.onFileSaved?.(first); throw new Error('disk full');
        }).mockImplementationOnce(async (input) => {
            expect(input.run.delivery?.files).toEqual([first]);
            await input.onFileSaved?.(second); return { files: [first, second], skipped: [] };
        });
        let settled = deferred<void>();
        const c = createProductionDeliveryController(s.runtime, () => settled.resolve());
        c.start(s.run); await settled.promise;
        expect(s.state.run?.delivery).toMatchObject({ status: 'failed', files: [first], error: 'disk full' });
        expect(s.state.run?.artifacts.filter((a) => a.kind === 'delivery')).toHaveLength(1);
        settled = deferred<void>();
        c.retry({ runId: s.run.id, directory: 'D:/recovery' }); await settled.promise;
        expect(s.state.run?.delivery).toMatchObject({ status: 'completed', files: [first, second], config: { directory: 'D:/recovery' } });
        expect(s.state.run?.artifacts.filter((a) => a.kind === 'output')).toHaveLength(1);
        expect(s.state.run?.artifacts.filter((a) => a.kind === 'delivery')).toHaveLength(2);
    });
    it('receipts a completed write in the origin checkpoint after switching projects, without publishing or toasting there', async () => {
        const s = outputTestRuntime(); s.run.status = 'reviewing';
        const written = deferred<void>(), settled = deferred<void>(), first = deliveredFile();
        vi.mocked(s.runtime.save).mockImplementation(async (input) => {
            input.assertCanWrite?.(); await written.promise;
            await input.onFileSaved?.(first); input.assertCanWrite?.();
            return { files: [first], skipped: [] };
        });
        const c = createProductionDeliveryController(s.runtime, () => settled.resolve());
        c.start(s.run);
        const other = { ...s.run, id: 'other-run', projectId: 'other-project' };
        s.state.run = other;
        s.state.context = { ...s.state.context, projectId: 'other-project', session: {} };
        vi.mocked(s.runtime.publish).mockClear();
        written.resolve(); await settled.promise;
        expect(s.state.run).toBe(other);
        expect(s.runtime.publish).not.toHaveBeenCalled();
        expect(s.runtime.success).not.toHaveBeenCalled();
        expect(s.runtime.error).not.toHaveBeenCalled();
        expect(s.state.checkpoints.get('project-a')?.delivery).toMatchObject({
            status: 'failed', files: [first], error: expect.stringContaining('已切换'),
        });
    });
    it.each(['cleared', 'new-run'])('does not resurrect or replace a %s checkpoint', async (kind) => {
        const s = outputTestRuntime(); s.run.status = 'completed';
        const pending = deferred<ProductionOutputSaveResult>(), settled = deferred<void>();
        vi.mocked(s.runtime.save).mockReturnValue(pending.promise);
        const c = createProductionDeliveryController(s.runtime, () => settled.resolve());
        c.start(s.run);
        const other = { ...s.run, id: 'new-run' };
        s.state.run = other;
        if (kind === 'cleared') s.state.checkpoints.clear(); else s.state.checkpoints.set('project-a', other);
        vi.mocked(s.runtime.checkpoint).mockClear();
        pending.resolve({ files: [deliveredFile()], skipped: [] }); await settled.promise;
        expect(s.runtime.checkpoint).not.toHaveBeenCalled();
        expect(s.runtime.success).not.toHaveBeenCalled();
    });
    it('invalidates a same-project session replacement before the next write', async () => {
        const s = outputTestRuntime(); s.run.status = 'reviewing';
        const pending = deferred<void>(), settled = deferred<void>();
        vi.mocked(s.runtime.save).mockImplementation(async (input) => {
            await pending.promise; input.assertCanWrite?.(); return { files: [], skipped: [] };
        });
        const c = createProductionDeliveryController(s.runtime, () => settled.resolve());
        c.start(s.run); s.state.context.session = {}; pending.resolve(); await settled.promise;
        expect(s.state.run?.delivery?.status).toBe('failed');
        expect(s.runtime.success).not.toHaveBeenCalled();
    });
    it.each(['cleared', 'new-run'])('does not overwrite a %s checkpoint even with a stale retained card', async (kind) => {
        const s = outputTestRuntime(); s.run.status = 'reviewing';
        const pending = deferred<ProductionOutputSaveResult>(), settled = deferred<void>();
        vi.mocked(s.runtime.save).mockReturnValue(pending.promise);
        const c = createProductionDeliveryController(s.runtime, () => settled.resolve());
        c.start(s.run);
        if (kind === 'cleared') s.state.checkpoints.clear();
        else s.state.checkpoints.set('project-a', { ...s.run, id: 'new-checkpoint' });
        vi.mocked(s.runtime.checkpoint).mockClear(); vi.mocked(s.runtime.publish).mockClear();
        pending.resolve({ files: [deliveredFile()], skipped: [] }); await settled.promise;
        expect(s.runtime.checkpoint).not.toHaveBeenCalled(); expect(s.runtime.publish).not.toHaveBeenCalled();
    });
    it('explicitly retries a retained dismissed card without depending on the active-card getter', async () => {
        const s = outputTestRuntime(); s.run.status = 'reviewing'; s.run.delivery!.status = 'failed';
        s.state.hidden = true;
        const settled = deferred<void>(), c = createProductionDeliveryController(s.runtime, () => settled.resolve());
        c.retry({ runId: s.run.id }); await settled.promise;
        expect(s.runtime.save).toHaveBeenCalledOnce();
        expect(s.state.run?.delivery?.status).toBe('completed');
    });
    it('rejects foreign retry and missing directory without altering the run', () => {
        const s = outputTestRuntime(); s.run.delivery!.config.directory = '';
        const c = createProductionDeliveryController(s.runtime, vi.fn());
        c.retry({ runId: 'foreign' });
        c.retry({ runId: s.run.id });
        expect(s.runtime.error).toHaveBeenCalledWith('请先选择新的成品输出目录');
        expect(s.runtime.publish).not.toHaveBeenCalled();
        expect(s.runtime.save).not.toHaveBeenCalled();
    });
});
