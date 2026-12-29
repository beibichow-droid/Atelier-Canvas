import { useCallback, useLayoutEffect, useRef } from 'react';
import type { MutableRefObject, Dispatch, SetStateAction } from 'react';
import type { Connection } from '../../types';
import { useBoxSelectGroupDrag } from '../../hooks/useBoxSelectGroupDrag';
import { commitSelectionDragPositions, duplicateSelectionForDrag, type SelectionDragCommandBindings } from './selectionDragCommands';
import type { SelectionDragBindings } from './selectionDragTypes';

/** App composition boundary: document commands + renderer mount notification. */
export function useSelectionDrag(r: SelectionDragCommandBindings & Pick<SelectionDragBindings,
    'viewRef' | 'svgContainerRef' | 'collectionEndpointsRef' | 'intraGroupConnectionIdsRef' | 'isDraggingRef' | 'snapToGrid' | 'snapGrid'
> & { visibleConnectionsRef: MutableRefObject<Connection[]>; setMountTick: Dispatch<SetStateAction<number>> }) {
    const latest = useRef(r), mountFrame = useRef<number | null>(null);
    useLayoutEffect(() => { latest.current = r; });
    const clearMountFrame = useCallback(() => {
        if (mountFrame.current !== null) window.cancelAnimationFrame(mountFrame.current);
        mountFrame.current = null;
    }, []);
    const actions = useBoxSelectGroupDrag({
        ...r,
        onCommitPositions: (positions, current) => commitSelectionDragPositions(latest.current, positions, current),
        onDuplicateForAltDrag: () => duplicateSelectionForDrag(latest.current),
        getConnections: () => {
            const now = latest.current;
            return now.connectionsRef.current.length ? now.connectionsRef.current : now.visibleConnectionsRef.current;
        },
        onDragActiveChange: active => {
            clearMountFrame();
            const now = latest.current;
            if (!now.connectionsRef.current.length && !now.visibleConnectionsRef.current.length) return;
            // Do not block the first visual move with connectionMountPlan reconciliation.
            if (active) mountFrame.current = window.requestAnimationFrame(() => {
                mountFrame.current = null; latest.current.setMountTick(tick => tick + 1);
            });
            else now.setMountTick(tick => tick + 1);
        },
    });
    useLayoutEffect(() => clearMountFrame, [clearMountFrame]);
    return actions;
}
