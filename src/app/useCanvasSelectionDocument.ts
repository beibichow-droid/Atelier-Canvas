import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { syncMirroredCanvasSelectedNodeIds } from '../utils/canvasSelectionGuard';

export function isCanvasBoxSelectMultiChrome(
    showBoxSelectBounds: boolean,
    selectedCount: number,
): boolean {
    return showBoxSelectBounds && selectedCount >= 2;
}

/**
 * Selection document: node/connection highlight and box-select chrome.
 * Graph nodes/edges stay on document hooks. Pan/drag/resize stay in the interaction session.
 */
export function useCanvasSelectionDocument() {
    const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
    const [selectedNodeIds, updateSelectedNodeIds] = useState<Set<string>>(() => new Set());
    const setSelectedNodeIds = useCallback((action: SetStateAction<Set<string>>) => {
        updateSelectedNodeIds(previous => {
            const next = typeof action === 'function' ? action(previous) : action;
            if (next === previous || next.size !== previous.size) return next;
            // 面板开关、点选与松手可能重复发布同一选区；保留引用也保留选中顺序。
            const ids = previous.values();
            for (const id of next) if (id !== ids.next().value) return next;
            return previous;
        });
    }, []);
    const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
    const [showCollectionForBoxSelect, setShowCollectionForBoxSelect] = useState(false);
    const [showBoxSelectBounds, setShowBoxSelectBounds] = useState(false);
    const selectedNodeIdRef = useRef(selectedNodeId);
    const selectedNodeIdsRef = useRef(selectedNodeIds);
    const selectedConnectionIdRef = useRef(selectedConnectionId);
    selectedNodeIdRef.current = selectedNodeId;
    selectedNodeIdsRef.current = selectedNodeIds;
    selectedConnectionIdRef.current = selectedConnectionId;

    useEffect(() => {
        syncMirroredCanvasSelectedNodeIds(selectedNodeIds);
    }, [selectedNodeIds]);

    useEffect(() => {
        if (selectedNodeIds.size === 0) {
            setShowCollectionForBoxSelect(false);
            setShowBoxSelectBounds(false);
        }
    }, [selectedNodeIds.size]);

    return {
        selectedNodeId,
        setSelectedNodeId,
        selectedNodeIds,
        setSelectedNodeIds,
        selectedNodeIdRef,
        selectedNodeIdsRef,
        selectedConnectionId,
        setSelectedConnectionId,
        selectedConnectionIdRef,
        showCollectionForBoxSelect,
        setShowCollectionForBoxSelect,
        showBoxSelectBounds,
        setShowBoxSelectBounds,
    };
}
