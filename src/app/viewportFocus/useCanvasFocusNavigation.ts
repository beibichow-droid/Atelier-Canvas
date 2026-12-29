import { useCallback, useEffect } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CanvasNode, NodeGroup, ViewState } from '../../types';
import { canvasViewCenteredOnWorld } from '../../utils/canvasRenderScale';
import { getGroupFrameBounds } from '../../utils/groupHelpers';
import { getFollowViewForNodes } from '../../config/canvas';
import {
    LOCATE_ANIMATION_MAX_NODES_DEFAULT,
    resolveLocateAnimationDuration,
} from './locateAnimation';

type Options = {
    groups: NodeGroup[];
    nodesRef: MutableRefObject<CanvasNode[]>;
    viewRef: MutableRefObject<ViewState>;
    viewportSize: { width: number; height: number };
    /** 侧栏打开后的可见画布，Agent 跟随用这块区域的中心，而不是整窗中心。 */
    visibleViewport?: { width: number; height: number };
    focusAnimation: { start: (view: ViewState, duration?: number) => void };
    setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setFocusRippleNodeId: Dispatch<SetStateAction<string | null>>;
    setFocusRippleNonce: Dispatch<SetStateAction<number>>;
    locateAnimationMaxNodes?: number;
};

/** 节点/分组定位命令；动画的文档生命周期仍由 useCanvasFocusAnimation 管理。 */
export function useCanvasFocusNavigation({
    groups, nodesRef, viewRef, viewportSize, visibleViewport, focusAnimation,
    setSelectedGroupId, setSelectedNodeId, setSelectedNodeIds,
    setFocusRippleNodeId, setFocusRippleNonce,
    locateAnimationMaxNodes = LOCATE_ANIMATION_MAX_NODES_DEFAULT,
}: Options) {
    const centerViewToNode = useCallback((targetNode: CanvasNode) => {
        const screen = visibleViewport && visibleViewport.width > 0 ? visibleViewport : viewportSize;
        const collapsedGroup = groups.find((g) => g.collapsed && g.nodeIds.includes(targetNode.id));
        let nodeCenterX: number;
        let nodeCenterY: number;

        if (collapsedGroup && collapsedGroup.collapsedX != null && collapsedGroup.collapsedY != null) {
            nodeCenterX = collapsedGroup.collapsedX;
            nodeCenterY = collapsedGroup.collapsedY;
        } else {
            nodeCenterX = targetNode.x + (targetNode.width || 320) / 2;
            nodeCenterY = targetNode.y + (targetNode.height || 200) / 2;
        }

        // 定位只抬下限、不主动放大：已放大看细节时保持当前尺度
        const zoom = Math.max(viewRef.current.zoom, 0.3);
        const toView: ViewState = canvasViewCenteredOnWorld(
            nodeCenterX,
            nodeCenterY,
            zoom,
            screen,
        );


        if (collapsedGroup) {
            setSelectedGroupId(collapsedGroup.id);
            setSelectedNodeId(null);
            setSelectedNodeIds(new Set());
        } else {
            setSelectedNodeId(targetNode.id);
            setSelectedNodeIds(new Set([targetNode.id]));
            setFocusRippleNodeId(targetNode.id);
            setFocusRippleNonce(prev => prev + 1);
        }

        focusAnimation.start(toView, resolveLocateAnimationDuration(nodesRef.current.length, locateAnimationMaxNodes));
    }, [viewportSize, visibleViewport, focusAnimation, nodesRef, viewRef, setSelectedNodeId, setSelectedNodeIds, setSelectedGroupId, setFocusRippleNodeId, setFocusRippleNonce, groups, locateAnimationMaxNodes]);

    useEffect(() => {
        const onProductionNodeFocus = (event: Event) => {
            const detail = (event as CustomEvent<{ nodeId?: string; nodeIds?: string[] }>).detail;
            const ids = [
                ...((detail?.nodeIds || []).map((id) => String(id || '').trim()).filter(Boolean)),
                String(detail?.nodeId || '').trim(),
            ].filter(Boolean);
            const unique = [...new Set(ids)];
            const targets = unique
                .map((nodeId) => nodesRef.current.find((item) => item.id === nodeId))
                .filter((node): node is CanvasNode => Boolean(node));
            if (!targets.length) return;
            if (targets.length === 1) {
                centerViewToNode(targets[0]);
                return;
            }
            const screen = visibleViewport && visibleViewport.width > 0 ? visibleViewport : viewportSize;
            const toView = getFollowViewForNodes(targets, screen, viewRef.current.zoom);
            if (!toView) {
                centerViewToNode(targets[targets.length - 1]);
                return;
            }
            setSelectedNodeId(targets[targets.length - 1].id);
            setSelectedNodeIds(new Set(targets.map((node) => node.id)));
            setFocusRippleNodeId(targets[targets.length - 1].id);
            setFocusRippleNonce((prev) => prev + 1);
            focusAnimation.start(toView, resolveLocateAnimationDuration(nodesRef.current.length, locateAnimationMaxNodes));
        };
        window.addEventListener('productionNodeFocusRequested', onProductionNodeFocus);
        return () => window.removeEventListener('productionNodeFocusRequested', onProductionNodeFocus);
    }, [centerViewToNode, focusAnimation, locateAnimationMaxNodes, nodesRef, setFocusRippleNodeId, setFocusRippleNonce, setSelectedNodeId, setSelectedNodeIds, viewRef, viewportSize, visibleViewport]);

    const centerViewToGroup = useCallback((group: NodeGroup) => {
        let worldCx: number;
        let worldCy: number;

        if (group.collapsed && group.collapsedX != null && group.collapsedY != null) {
            worldCx = group.collapsedX;
            worldCy = group.collapsedY;
        } else {
            const bounds = getGroupFrameBounds(group, nodesRef.current);
            if (bounds.width <= 0 || bounds.height <= 0) return;
            worldCx = bounds.x + bounds.width / 2;
            worldCy = bounds.y + bounds.height / 2;
        }

        const zoom = Math.max(viewRef.current.zoom, 0.3);
        const toView: ViewState = canvasViewCenteredOnWorld(
            worldCx,
            worldCy,
            zoom,
            visibleViewport && visibleViewport.width > 0 ? visibleViewport : viewportSize,
        );


        setSelectedGroupId(group.id);
        setSelectedNodeId(null);
        setSelectedNodeIds(new Set());

        focusAnimation.start(toView, resolveLocateAnimationDuration(nodesRef.current.length, locateAnimationMaxNodes));
    }, [viewportSize, visibleViewport, focusAnimation, nodesRef, viewRef, setSelectedGroupId, setSelectedNodeId, setSelectedNodeIds, locateAnimationMaxNodes]);

    return { centerViewToNode, centerViewToGroup };
}
