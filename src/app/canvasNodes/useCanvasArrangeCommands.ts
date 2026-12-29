import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { CanvasNode, NodeGroup } from '../../types';
import {
    applyAlignment,
    arrangeNodesGrid,
    arrangeNodesHorizontal,
    arrangeNodesVertical,
    getArrangeAnchorFromSelectionFrame,
    type AlignMode,
    type ArrangeAnchor,
    type ArrangeMode,
} from '../../utils/canvasAlignment';
import { getGroupFrameBounds } from '../../utils/groupHelpers';

/**
 * Selection / group arrange commands owned by the composition root.
 * Does not own the document store or toolbar chrome.
 */
export function useCanvasArrangeCommands(options: {
    nodes: CanvasNode[];
    groups: NodeGroup[];
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
}) {
    const { nodes, groups, selectedNodeId, selectedNodeIds, setNodes } = options;

    const handleAlign = useCallback(
        (mode: AlignMode) => {
            const ids = new Set(selectedNodeIds);
            if (selectedNodeId) ids.add(selectedNodeId);
            if (ids.size < 2) return;
            setNodes((prev) => applyAlignment(prev, ids, mode, selectedNodeId ?? undefined));
        },
        [selectedNodeId, selectedNodeIds, setNodes],
    );

    const handleArrangeSelected = useCallback(
        (mode: ArrangeMode, anchor: ArrangeAnchor) => {
            if (selectedNodeIds.size < 2) return;
            setNodes((prev) => {
                if (mode === 'grid') return arrangeNodesGrid(prev, selectedNodeIds, anchor);
                if (mode === 'horizontal') return arrangeNodesHorizontal(prev, selectedNodeIds, anchor);
                return arrangeNodesVertical(prev, selectedNodeIds, anchor);
            });
        },
        [selectedNodeIds, setNodes],
    );

    const handleArrangeGroup = useCallback(
        (groupId: string, mode: ArrangeMode) => {
            const group = groups.find((g) => g.id === groupId);
            if (!group || group.nodeIds.length < 2) return;
            const idSet = new Set(group.nodeIds);
            const bounds = getGroupFrameBounds(group, nodes);
            const anchor = getArrangeAnchorFromSelectionFrame(bounds);
            setNodes((prev) => {
                if (mode === 'grid') return arrangeNodesGrid(prev, idSet, anchor);
                if (mode === 'horizontal') return arrangeNodesHorizontal(prev, idSet, anchor);
                return arrangeNodesVertical(prev, idSet, anchor);
            });
        },
        [groups, nodes, setNodes],
    );

    return { handleAlign, handleArrangeSelected, handleArrangeGroup };
}
