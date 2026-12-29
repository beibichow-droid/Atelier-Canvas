import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getActiveProductionRun, publishProductionRun } from '../../stores/productionRunStore';
import { loadProductionRunCheckpoint, reconcileProductionCheckpointWithCanvas, saveProductionRunCheckpoint } from '../../utils/productionRunCheckpoint';
import { createProjectRecoveryController, type ProjectRecoveryRuntime } from './projectRecoveryController';

export function useProjectRecovery(document: ProjectRecoveryRuntime['document'], projectId: string | null,
    loading: boolean, nodeCount: number, getState: ProjectRecoveryRuntime['getState']) {
    const latest = useRef({ document, getState });
    useLayoutEffect(() => { latest.current = { document, getState }; }, [document, getState]);
    const [controller] = useState(() => createProjectRecoveryController(() => ({
        ...latest.current, load: loadProductionRunCheckpoint, reconcile: reconcileProductionCheckpointWithCanvas,
        save: saveProductionRunCheckpoint, getActive: getActiveProductionRun, publish: publishProductionRun,
    })));
    useEffect(() => { controller.recover(); }, [controller, projectId, loading, nodeCount, getState]);
}
