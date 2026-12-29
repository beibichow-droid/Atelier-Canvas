import { reconcileProductionRunAcceptance } from '../../utils/productionRunAcceptance';
import { ownsOutputDocument, sameOutputRun, type ProductionOutputRuntime } from './productionOutputTypes';
import { createProductionDeliveryController } from './productionDeliveryController';

export function createProductionOutputController(runtime: ProductionOutputRuntime) {
    let active = false, timer: number | null = null, timerEpoch = 0;
    let lastNotice = '';
    const clear = () => { timerEpoch++; if (timer !== null) runtime.cancel(timer); timer = null; };
    const schedule = (ms = 0) => {
        if (!active) return;
        clear();
        const epoch = timerEpoch;
        timer = runtime.schedule(() => {
            if (!active || timerEpoch !== epoch) return;
            timer = null;
            try { reconcile(); } catch (error) { runtime.report(error); }
        }, ms);
    };
    const delivery = createProductionDeliveryController(runtime, () => schedule());
    const reconcile = () => {
        const context = runtime.context(), run = runtime.activeRun();
        if (!run || !ownsOutputDocument(context, run)) return;
        const result = reconcileProductionRunAcceptance({
            run, nodes: context.nodes, connections: context.connections,
            history: context.history, jobs: runtime.jobs(run.id),
        });
        if (result.changed) { runtime.checkpoint(result.run); runtime.publish(result.run); }
        if (result.recheckAfterMs) schedule(result.recheckAfterMs + 32);
        delivery.start(result.run);
        if (runtime.context().session !== context.session || !ownsOutputDocument(runtime.context(), result.run) ||
            !sameOutputRun(runtime.retainedRun(), result.run)) return;
        if (result.transition !== 'reviewing' && result.transition !== 'failed') return;
        const notice = JSON.stringify([result.run.projectId ?? null, result.run.id, result.transition]);
        if (lastNotice === notice) return;
        lastNotice = notice;
        if (result.transition === 'reviewing') {
            runtime.success(result.message || '配方产物已生成，等待审核');
            runtime.openCenter(result.run.id);
        } else runtime.error(result.message || '配方产物未通过自动验收', 7000);
    };
    return {
        start: () => { active = true; schedule(); },
        stop: () => { active = false; clear(); },
        request: () => schedule(),
        retry: delivery.retry,
    };
}
