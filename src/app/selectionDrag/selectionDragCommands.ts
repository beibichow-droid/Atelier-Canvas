import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { flushSync } from 'react-dom';
import type { CanvasNode, Connection } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { updateNodePositionCache } from '../../hooks/useEdgeSystem';
import { resolveNodeWorldPosition } from '../../utils/boxSelectDragChrome';
import { applySelectionDragPositions, type DragPositions } from './selectionDragGeometry';
import { prepareSelectionDragDuplicate, duplicateSelectionDragConnections } from './selectionDragDuplicate';
import { skipCanvasNodeMountFade } from '../../utils/canvasViewportMountPolicy';

export interface SelectionDragCommandBindings {
    document: GenerationDocumentSession;
    nodesRef: MutableRefObject<CanvasNode[]>; connectionsRef: MutableRefObject<Connection[]>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>; setConnections: Dispatch<SetStateAction<Connection[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>; setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setShowBoxSelectBounds: Dispatch<SetStateAction<boolean>>; setShowCollectionForBoxSelect: Dispatch<SetStateAction<boolean>>;
    generateId(): string;
}
export function commitSelectionDragPositions(r: SelectionDragCommandBindings, updates: DragPositions, current: () => boolean) {
    if (!current()) return;
    updates.forEach((pos, id) => updateNodePositionCache(id, pos.x, pos.y));
    // Ref first, then synchronous React commit, then chrome release: no mouseup snap-back.
    r.nodesRef.current = applySelectionDragPositions(r.nodesRef.current, updates);
    flushSync(() => r.setNodes(previous => current() ? applySelectionDragPositions(previous, updates) : previous));
}
export function duplicateSelectionForDrag(r: SelectionDragCommandBindings) {
    const lease = r.document.lease();
    if (!lease.isCurrent()) return null;
    const plan = prepareSelectionDragDuplicate(
        r.selectedNodeIdsRef.current,
        r.nodesRef.current,
        r.generateId,
        resolveNodeWorldPosition,
        r.connectionsRef.current,
    );
    if (!plan) return null;
    skipCanvasNodeMountFade(plan.copyIds);
    const edges = duplicateSelectionDragConnections(r.connectionsRef.current, plan.idMap, r.generateId);
    flushSync(() => {
        r.setNodes(previous => {
            if (!lease.isCurrent()) return previous;
            const next = [...previous, ...plan.nodes];
            r.nodesRef.current = next;
            return next;
        });
        r.setConnections(previous => lease.isCurrent() && edges.length ? [...previous, ...edges] : previous);
        r.setSelectedNodeIds(previous => lease.isCurrent() ? plan.copyIds : previous);
        r.setSelectedNodeId(previous => lease.isCurrent() ? null : previous);
        if (plan.copyIds.size >= 2) {
            r.setShowBoxSelectBounds(previous => lease.isCurrent() ? true : previous);
            r.setShowCollectionForBoxSelect(previous => lease.isCurrent() ? true : previous);
        }
    });
    if (!lease.isCurrent()) return null;
    r.selectedNodeIdsRef.current = plan.copyIds;
    return plan;
}
