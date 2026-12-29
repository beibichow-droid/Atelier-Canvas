import { useEffect, useMemo, useRef } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup, ViewState } from '../../types';
import { buildCanvasNodeConnectionSignatures } from '../../utils/canvasNodeConnectionSignature';
import { getNodesLayoutSignature } from '../../utils/nodesLayoutSignature';
import { useOssUrlPriorityQueueManager } from '../../hooks/useOssUrlPriorityQueueManager';
import { useCanvasNodeResidency } from './useCanvasNodeResidency';
import { useCanvasNodeVisibility } from './useCanvasNodeVisibility';
import { useCanvasGroupVisibility } from './useCanvasGroupVisibility';

type Options = {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    loosenOverscan: boolean;
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    connectingNodeIds: Set<string>;
    dragNodeId: string | null;
    resizingNodeId: string | null;
    focusEditActiveSourceNodeId: string | null;
    lightboxOpen: boolean;
    isPanning: boolean;
    isDragging: boolean;
    isDraggingSelectionBoundsRef: RefObject<boolean>;
    selectedNodeIdsRef: RefObject<Set<string>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setFocusRippleNodeId: Dispatch<SetStateAction<string | null>>;
};

/** 节点索引、驻留、视口裁剪与折叠组显示共用同一条呈现管线。 */
export function useCanvasNodePresentation(options: Options) {
    const {
        nodes, connections, groups, view, viewportWidth, viewportHeight, loosenOverscan,
        selectedNodeId, selectedNodeIds, connectingNodeIds, dragNodeId, resizingNodeId,
        focusEditActiveSourceNodeId, lightboxOpen, isPanning, isDragging,
        isDraggingSelectionBoundsRef, selectedNodeIdsRef,
        setSelectedNodeIds, setSelectedNodeId, setFocusRippleNodeId,
    } = options;
    const connectedNodeIds = useMemo(() => {
        const ids = new Set<string>();
        connections.forEach((connection) => ids.add(connection.to));
        return ids;
    }, [connections]);
    const connectionSignatures = useMemo(
        () => buildCanvasNodeConnectionSignatures(connections),
        [connections],
    );
    const nodesLayoutSignature = useMemo(() => getNodesLayoutSignature(nodes), [nodes]);
    const nodesGeometryMap = useMemo(() => {
        const map = new Map<string, CanvasNode>();
        nodes.forEach((node) => map.set(node.id, node));
        return map;
        // 仅几何变化时重建，内容与运行态更新继续复用索引。
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nodesLayoutSignature]);

    const forceIncludeNodeIds = useCanvasNodeResidency({
        nodes, groups, selectedNodeId, selectedNodeIds, connectingNodeIds, dragNodeId,
        resizingNodeId, focusEditActiveSourceNodeId, lightboxOpen, isPanning, isDragging,
        isDraggingSelectionBoundsRef, selectedNodeIdsRef,
    });
    const visibility = useCanvasNodeVisibility({
        nodes, view, viewportWidth, viewportHeight, forceIncludeNodeIds, loosenOverscan,
        connectionCount: connections.length,
    });
    useOssUrlPriorityQueueManager({
        visibleNodeIds: visibility.visibleNodeIds,
        nodes,
        preloadMarginScreens: visibility.nodePreloadMarginScreens,
    });
    const visibleNodeIdsRef = useRef(visibility.visibleNodeIds);
    visibleNodeIdsRef.current = visibility.visibleNodeIds;
    useEffect(() => {
        (window as Window & { __getVisibleNodeIds?: () => ReadonlySet<string> }).__getVisibleNodeIds =
            () => visibleNodeIdsRef.current;
    }, []);
    const groupVisibility = useCanvasGroupVisibility({
        groups,
        visibleNodes: visibility.visibleNodes,
        setSelectedNodeIds,
        setSelectedNodeId,
        setFocusRippleNodeId,
    });

    return {
        connectedNodeIds,
        connectionSignatures,
        nodesLayoutSignature,
        nodesGeometryMap,
        forceIncludeNodeIds,
        ...visibility,
        ...groupVisibility,
    };
}
