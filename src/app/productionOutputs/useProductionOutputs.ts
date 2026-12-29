import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { getActiveProductionRun, getRetainedProductionRun, publishProductionRun, subscribeProductionRun } from '../../stores/productionRunStore';
import { getProductionQueueJobs, subscribeProductionQueue } from '../../stores/productionJobQueueStore';
import { openProductionCenter } from '../../stores/productionCenterStore';
import { loadProductionRunCheckpoint, saveProductionRunCheckpoint } from '../../utils/productionRunCheckpoint';
import { saveProductionRunOutputs } from '../../utils/productionRecipeOutput';
import { createProductionOutputController } from './productionOutputController';
import { subscribeProductionOutputs } from './productionOutputSubscription';
import type { ProductionOutputRuntime } from './productionOutputTypes';

interface Bindings {
    projectId: string | null; projectLoading: boolean;
    projectIdRef: { current: string | null };
    nodes: CanvasNode[]; connections: Connection[]; history: HistoryItem[];
    nodesRef: { current: CanvasNode[] }; connectionsRef: { current: Connection[] }; historyRef: { current: HistoryItem[] };
    success: ProductionOutputRuntime['success']; error: ProductionOutputRuntime['error'];
}
/** Stable subscriptions; document commits trigger a coalesced reconcile, not re-registration. */
export function useProductionOutputs(bindings: Bindings) {
    const latest = useRef(bindings), session = useRef<object>({}), mounted = useRef(false);
    useLayoutEffect(() => { latest.current = bindings; });
    useLayoutEffect(() => { session.current = {}; }, [bindings.projectId, bindings.projectLoading]);
    const [controller] = useState(() => createProductionOutputController({
        context: () => {
            const b = latest.current;
            return { session: session.current, projectId: b.projectId,
                ready: mounted.current && !b.projectLoading && b.projectIdRef.current === b.projectId,
                nodes: b.nodesRef.current, connections: b.connectionsRef.current, history: b.historyRef.current };
        },
        activeRun: getActiveProductionRun, retainedRun: getRetainedProductionRun, jobs: getProductionQueueJobs,
        publish: publishProductionRun, checkpoint: (run) => { saveProductionRunCheckpoint({ run }); },
        readCheckpoint: (projectId) => loadProductionRunCheckpoint(projectId)?.run ?? null,
        save: saveProductionRunOutputs,
        success: (message) => latest.current.success(message),
        error: (message, duration) => latest.current.error(message, duration),
        openCenter: (runId) => openProductionCenter('current', { runId }),
        schedule: (callback, ms) => window.setTimeout(callback, ms), cancel: (timer) => window.clearTimeout(timer),
        report: (error) => console.error('[ProductionOutputs]', error),
    }));
    useEffect(() => {
        mounted.current = true;
        const unsubscribe = subscribeProductionOutputs({ target: window,
            queue: subscribeProductionQueue, runs: subscribeProductionRun,
            changed: controller.request, retry: controller.retry,
            report: (error) => console.error('[ProductionOutputs]', error) });
        controller.start();
        return () => { mounted.current = false; session.current = {}; controller.stop(); unsubscribe(); };
    }, [controller]);
    useEffect(() => { controller.request(); }, [controller, bindings.nodes, bindings.connections, bindings.history,
        bindings.projectId, bindings.projectLoading]);
}
