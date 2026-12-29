import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode, Connection } from '../../types';
import { prepareProductionRunUndo } from '../../utils/productionRunUndo';
import { createProductionUndoController, type ProductionUndoRuntime } from './productionUndoController';

interface Bindings {
    document: ProductionUndoRuntime['document'];
    nodesRef: { current: CanvasNode[] }; connectionsRef: { current: Connection[] };
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>; setConnections: Dispatch<SetStateAction<Connection[]>>;
    readRevision(): number;
    invalidate(): void;
    flushRef: { current: () => void };
    success: ProductionUndoRuntime['success']; error: ProductionUndoRuntime['error'];
}
export function useProductionRunUndo(bindings: Bindings) {
    const latest = useRef(bindings);
    useLayoutEffect(() => { latest.current = bindings; });
    const [controller] = useState(() => createProductionUndoController(() => {
        const b = latest.current;
        return { document: b.document, nodes: () => b.nodesRef.current, connections: () => b.connectionsRef.current,
            revision: b.readRevision, prepare: prepareProductionRunUndo,
            commit: (nodes, connections) => { b.nodesRef.current = nodes; b.connectionsRef.current = connections;
                b.setNodes(nodes); b.setConnections(connections); },
            invalidate: b.invalidate, flush: () => b.flushRef.current(), success: b.success, error: b.error,
            schedule: (callback) => window.setTimeout(callback, 0), cancel: (timer) => window.clearTimeout(timer),
            applied: (runId, changedCount) => window.dispatchEvent(new CustomEvent('productionRunUndoApplied', { detail: { runId, changedCount } })),
        };
    }));
    useEffect(() => {
        controller.activate();
        const handler = (event: Event) => controller.execute((event as CustomEvent).detail);
        window.addEventListener('productionRunUndoRequested', handler);
        return () => { controller.dispose(); window.removeEventListener('productionRunUndoRequested', handler); };
    }, [controller]);
}
