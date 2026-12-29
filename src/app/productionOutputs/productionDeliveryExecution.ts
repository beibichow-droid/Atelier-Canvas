import type { ProductionRun } from '../../utils/productionRun';
import { sameOutputRun, ownsOutputDocument, type ProductionOutputRuntime, type ProductionOutputContext } from './productionOutputTypes';
import { completeOutputDelivery, failOutputDelivery, recordDeliveredFile } from './productionDeliveryState';

/** A delivery owns the captured document; a completed atomic write must still be receipted. */
export async function executeOutputDelivery(runtime: ProductionOutputRuntime, origin: ProductionRun,
    context: ProductionOutputContext) {
    const session = context.session;
    const isCurrent = () => {
        const current = runtime.context();
        return current.session === session && ownsOutputDocument(current, origin) &&
            sameOutputRun(runtime.retainedRun(), origin) &&
            sameOutputRun(runtime.readCheckpoint(origin.projectId ?? null), origin);
    };
    const persist = (update: (run: ProductionRun) => ProductionRun) => {
        const checkpoint = runtime.readCheckpoint(origin.projectId ?? null);
        // A cleared or replaced checkpoint is an explicit ownership boundary, even if a stale card remains.
        if (!sameOutputRun(checkpoint, origin)) return;
        const retained = runtime.retainedRun();
        const visible = sameOutputRun(retained, origin) && ownsOutputDocument(runtime.context(), origin);
        const source = visible ? retained : checkpoint;
        // Never recreate a cleared checkpoint or overwrite a newer run in the same project.
        if (!sameOutputRun(source, origin) || !source.delivery) return;
        const next = update(source);
        runtime.checkpoint(next);
        if (visible) runtime.publish(next);
    };
    try {
        const result = await runtime.save({
            run: origin, nodes: [...context.nodes],
            assertCanWrite: () => {
                if (!isCurrent()) throw new Error('画布项目或生产运行已切换，或恢复记录已变更；已停止后续成品写入，已保存文件保留。');
            },
            onFileSaved: (file) => persist((run) => recordDeliveredFile(run, file)),
        });
        persist((run) => completeOutputDelivery(run, result.files));
        if (isCurrent()) runtime.success(result.files.length > 0
            ? `已自动保存 ${result.files.length} 个成品${result.skipped.length ? `，跳过 ${result.skipped.length} 个重名文件` : ''}`
            : `没有写入成品，已跳过 ${result.skipped.length} 个重名文件`);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        persist((run) => failOutputDelivery(run, message || '自动保存失败'));
        if (isCurrent()) runtime.error(`成品自动保存失败：${message || '未知错误'}`, 7000);
    }
}
