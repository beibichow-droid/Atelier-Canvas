import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { HistoryItem } from '../../types';
import { discardDeferredCanvasReactUpdates } from '../../utils/canvasDragState';
import { releaseAllDisplayUrlBlobMappings } from '../../utils/helpers';
import { clearAllNodeGeneratingVisuals, orphanCanvasGenerationForProjectOpen, abandonActivelyGeneratingHistoryForCanvasNodes } from '../../utils/projectOpenGenerationReconcile';
import { isStudioCanvasParked } from '../generation/canvasGenerationBackground';
import { publishProductionRun } from '../../stores/productionRunStore';
import { clearProductionRunCheckpoint } from '../../utils/productionRunCheckpoint';
import { createClearCanvasDocument, type ClearCanvasRuntime } from './clearCanvasDocument';
import { resetCanvasInteraction, type CanvasInteractionReset } from './canvasInteractionReset';

type Bindings = Pick<ClearCanvasRuntime, 'document' | 'projectIdRef' | 'collections' | 'viewport' | 'clearProjectIdentity' |
    'commitView' | 'resetName' | 'focusName' | 'markClean' | 'notify'> & {
    cancelOpen(): void;
    pendingNodeCommit: { current: boolean };
    pendingConnectionCommit: { current: boolean };
    setHistoryFromStorage: Dispatch<SetStateAction<HistoryItem[]>>;
    interaction: CanvasInteractionReset;
};
export function useClearCanvasDocument(bindings: Bindings) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [controller] = useState(() => createClearCanvasDocument(() => {
        const b = latest.current;
        return { ...b,
            discardPending: () => {
                b.cancelOpen(); discardDeferredCanvasReactUpdates();
                b.pendingNodeCommit.current = false; b.pendingConnectionCommit.current = false;
            },
            clearProduction: (id) => { publishProductionRun(null); clearProductionRunCheckpoint(id); },
            detachGeneration: (ids) => {
                clearAllNodeGeneratingVisuals();
                const drop = ids.filter((id) => !isStudioCanvasParked(id));
                if (!drop.length) return;
                orphanCanvasGenerationForProjectOpen(drop);
                b.setHistoryFromStorage((previous) => abandonActivelyGeneratingHistoryForCanvasNodes(previous, drop));
            },
            releaseResources: (preserveDisplayResources) => {
                // Import preparation has already registered the next document's preview URLs.
                if (!preserveDisplayResources) {
                    releaseAllDisplayUrlBlobMappings();
                    void import('../../utils/localObjectUrlRegistry').then((m) => m.clearLocalObjectUrls?.({ force: true })).catch(() => {});
                    void import('../../utils/projectFileStore').then((m) => m.invalidateProjectAssetDisplayUrlCache?.()).catch(() => {});
                    void import('../../utils/blobSerialization').then((m) => m.clearSyncBlobUrlCache?.()).catch(() => {});
                }
                void import('../../hooks/useNodePool').then((m) => m.destroyNodePool?.()).catch(() => {});
                void import('../../utils/connectionOptimizer').then((m) => m.clearConnectionCache?.()).catch(() => {});
                void import('../../utils/canvasDOMBatchOptimizer').then((m) => m.getCanvasDOMBatchOptimizer?.().clear()).catch(() => {});
                void import('../../utils/performanceOptimizer').then((m) => m.clearNodeUpdateQueue?.()).catch(() => {});
            },
            resetInteraction: () => resetCanvasInteraction(b.interaction),
            schedule: (callback, delay) => window.setTimeout(callback, delay), cancel: (id) => window.clearTimeout(id),
        };
    }));
    useEffect(() => () => controller.dispose(), [controller]);
    return controller.clear;
}
