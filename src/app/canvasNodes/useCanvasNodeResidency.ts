import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { collectNodeResidency, getEditingCanvasNodeId, type NodeResidencyInput } from './nodeResidencyPolicy';

type Options = Omit<NodeResidencyInput, 'editingNodeId' | 'selectionDragIds'> & {
    lightboxOpen: boolean;
    isPanning: boolean;
    isDragging: boolean;
    isDraggingSelectionBoundsRef: RefObject<boolean>;
    selectedNodeIdsRef: RefObject<Set<string>>;
};

function reuseIdSet(previous: Set<string>, next: Set<string>): Set<string> {
    if (previous === next) return previous;
    if (previous.size !== next.size) return next;
    for (const id of next) {
        if (!previous.has(id)) return next;
    }
    return previous;
}

export function useCanvasNodeResidency(options: Options) {
    const { lightboxOpen, resizingNodeId, connectingNodeIds,
        isDraggingSelectionBoundsRef, selectedNodeIdsRef } = options;
    const [domState, setDomState] = useState<{ editingNodeId: string | null; selectionDragIds: Set<string> }>({
        editingNodeId: null, selectionDragIds: new Set(),
    });
    const lightboxOpenRef = useRef(lightboxOpen);
    lightboxOpenRef.current = lightboxOpen;

    useEffect(() => {
        const update = () => {
            if (lightboxOpenRef.current) return;
            const editingNodeId = getEditingCanvasNodeId(document.activeElement);
            const selectionDragIds = new Set(isDraggingSelectionBoundsRef.current ? selectedNodeIdsRef.current : []);
            setDomState(previous => previous.editingNodeId === editingNodeId &&
                previous.selectionDragIds.size === selectionDragIds.size &&
                [...selectionDragIds].every(id => previous.selectionDragIds.has(id))
                ? previous : { editingNodeId, selectionDragIds });
        };
        update();
        /**
         * 只在「调整大小」时轮询：resize 期间 focus/选区会变化，而 React 状态可能滞后。
         * 平移 / 连线 / 普通节点变化不再重绑 document 监听，避免频繁解绑与重算。
         */
        const timer = resizingNodeId ? window.setInterval(update, 160) : null;
        let blurTimer: number | null = null;
        const blur = () => {
            if (blurTimer !== null) window.clearTimeout(blurTimer);
            blurTimer = window.setTimeout(update, 100);
        };
        document.addEventListener('focusin', update);
        document.addEventListener('focusout', blur);
        document.addEventListener('visibilitychange', update);
        return () => {
            if (timer !== null) window.clearInterval(timer);
            if (blurTimer !== null) window.clearTimeout(blurTimer);
            document.removeEventListener('focusin', update);
            document.removeEventListener('focusout', blur);
            document.removeEventListener('visibilitychange', update);
        };
    }, [resizingNodeId, isDraggingSelectionBoundsRef, selectedNodeIdsRef]);

    const prevResidencyRef = useRef<Set<string>>(new Set());
    return useMemo(() => {
        const next = collectNodeResidency({ ...options, ...domState });
        const stable = reuseIdSet(prevResidencyRef.current, next);
        prevResidencyRef.current = stable;
        return stable;
    }, [options.nodes, options.groups, options.selectedNodeId, options.selectedNodeIds, connectingNodeIds,
        options.dragNodeId, resizingNodeId, options.focusEditActiveSourceNodeId, domState]);
}
