import { updateProductionRunDelivery, type ProductionRun } from '../../utils/productionRun';
import type { ProductionDeliveryRetryDetail } from '../../utils/productionRecovery';
import { ownsOutputDocument, sameOutputRun, type ProductionOutputRuntime } from './productionOutputTypes';
import { executeOutputDelivery } from './productionDeliveryExecution';

export function createProductionDeliveryController(runtime: ProductionOutputRuntime, onSettled: () => void) {
    const pending = new Set<string>();
    const key = (run: ProductionRun) => JSON.stringify([run.projectId ?? null, run.id]);
    const commit = (run: ProductionRun) => { runtime.checkpoint(run); runtime.publish(run); };
    const start = (run: ProductionRun) => {
        const context = runtime.context(), delivery = run.delivery, id = key(run);
        if (!ownsOutputDocument(context, run) || !sameOutputRun(runtime.retainedRun(), run) ||
            !delivery?.config.autoSave || delivery.status !== 'pending' ||
            !['reviewing', 'completed'].includes(run.status) || pending.has(id)) return;
        pending.add(id); // Reserve before publishing: store listeners can synchronously reenter.
        try {
            const saving = updateProductionRunDelivery(run, { ...delivery, status: 'saving', error: undefined });
            commit(saving);
            void executeOutputDelivery(runtime, saving, context).catch(runtime.report).finally(() => {
                pending.delete(id);
                onSettled();
            });
        } catch (error) { pending.delete(id); runtime.report(error); }
    };
    const retry = (detail: ProductionDeliveryRetryDetail) => {
        const runId = String(detail?.runId || '').trim(), current = runtime.retainedRun();
        if (!runId || !current || current.id !== runId || !current.delivery ||
            !ownsOutputDocument(runtime.context(), current)) return;
        if (pending.has(key(current))) { runtime.error('成品仍在保存中，请等待本次保存结束后再重试'); return; }
        const directory = String(detail.directory || current.delivery.config.directory || '').trim();
        if (!directory) { runtime.error('请先选择新的成品输出目录'); return; }
        const next = updateProductionRunDelivery(current, {
            ...current.delivery, config: { ...current.delivery.config, directory, autoSave: true },
            status: 'pending', error: undefined,
        });
        commit(next);
        // A dismissed card is still retained and can explicitly retry its delivery.
        start(next);
    };
    return { start, retry };
}
