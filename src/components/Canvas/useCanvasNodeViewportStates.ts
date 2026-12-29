import { useMemo, useRef } from 'react';
import type { CanvasNode, ViewState } from '../../types';
import { nextCanvasNodeStickyInView } from '../../utils/canvasViewportMountPolicy';

export type CanvasNodeViewportState = {
    isNodeDragging: boolean;
    boxSelectGroupDragging: boolean;
    mediaContentInView: boolean;
    canvasStrictInView: boolean;
    /** 与屏幕视口严格相交。平移起手按这个锁绘制，不用 280px 离开余量。 */
    panPaintKeep: boolean;
    denseOverviewActive: boolean;
};

export const EMPTY_CANVAS_NODE_VIEWPORT_STATE: CanvasNodeViewportState = Object.freeze({
    isNodeDragging: false,
    boxSelectGroupDragging: false,
    mediaContentInView: false,
    canvasStrictInView: false,
    panPaintKeep: false,
    denseOverviewActive: false,
});

/** 变换中把媒体缓冲扩到约 15% 屏宽，与预载环带对齐，入屏时图已经在。 */
export function getCanvasMediaViewportBuffer(viewportWidth: number, expanded: boolean): number {
    if (!expanded) return 32;
    return Math.max(240, Math.round(Math.max(0, viewportWidth) * 0.15));
}

export type CanvasNodeViewportStatesInput = {
    nodes: readonly CanvasNode[];
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    useExpandedMediaBuffer: boolean;
    denseOverviewActive: boolean;
    dragNodeId: string | null;
    resizingNodeId: string | null;
    selectedNodeId: string | null;
    selectedNodeIds: ReadonlySet<string>;
    isDragging: boolean;
    selectionBoundsDragging: boolean;
};

/**
 * 把连续变化的视口坐标压缩成每个节点的少量布尔状态。
 * App/节点层仍会做便宜的几何计算，但只有状态跨界的节点才需要重建完整 JSX。
 */
export function buildCanvasNodeViewportStates({
    nodes,
    view,
    viewportWidth,
    viewportHeight,
    useExpandedMediaBuffer,
    denseOverviewActive,
    dragNodeId,
    resizingNodeId,
    selectedNodeId,
    selectedNodeIds,
    isDragging,
    selectionBoundsDragging,
}: CanvasNodeViewportStatesInput): Map<string, CanvasNodeViewportState> {
    const states = new Map<string, CanvasNodeViewportState>();
    const zoom = view.zoom > 0 ? view.zoom : 1;
    const mediaViewportBuffer = getCanvasMediaViewportBuffer(viewportWidth, useExpandedMediaBuffer);

    for (const node of nodes) {
        const selected = selectedNodeId === node.id || selectedNodeIds.has(node.id);
        const isNodeDragging = Boolean(
            dragNodeId === node.id ||
                (dragNodeId && selectedNodeIds.has(node.id)) ||
                ((isDragging || selectionBoundsDragging) && selectedNodeIds.has(node.id)),
        );
        const boxSelectGroupDragging = selectionBoundsDragging && selectedNodeIds.has(node.id);
        const width = node.width ?? 260;
        const height = node.height ?? 200;
        const screenX = node.x * zoom + view.x;
        const screenY = node.y * zoom + view.y;
        const screenWidth = width * zoom;
        const screenHeight = height * zoom;
        const mediaContentInView =
            isNodeDragging ||
            (screenX + screenWidth >= -mediaViewportBuffer &&
                screenX <= viewportWidth + mediaViewportBuffer &&
                screenY + screenHeight >= -mediaViewportBuffer &&
                screenY <= viewportHeight + mediaViewportBuffer);
        const forceStrictInView =
            dragNodeId === node.id ||
            resizingNodeId === node.id ||
            selected;
        const canvasStrictInView =
            forceStrictInView ||
            nextCanvasNodeStickyInView(node.id, {
                screenX,
                screenY,
                screenW: screenWidth,
                screenH: screenHeight,
                viewportW: viewportWidth,
                viewportH: viewportHeight,
            });
        const panPaintKeep =
            screenX + screenWidth >= 0 &&
            screenX <= viewportWidth &&
            screenY + screenHeight >= 0 &&
            screenY <= viewportHeight;

        states.set(node.id, {
            isNodeDragging,
            boxSelectGroupDragging,
            mediaContentInView,
            canvasStrictInView,
            panPaintKeep,
            denseOverviewActive,
        });
    }

    return states;
}

function reuseViewportStatesMap(
    previous: Map<string, CanvasNodeViewportState> | undefined,
    next: Map<string, CanvasNodeViewportState>,
): Map<string, CanvasNodeViewportState> {
    if (!previous || previous.size !== next.size) return next;
    for (const [id, state] of next) {
        const old = previous.get(id);
        if (!old || !areCanvasNodeViewportStatesEqual(old, state)) return next;
    }
    return previous;
}

export function useCanvasNodeViewportStates(
    input: CanvasNodeViewportStatesInput,
): Map<string, CanvasNodeViewportState> {
    const prevRef = useRef<Map<string, CanvasNodeViewportState> | undefined>(undefined);
    return useMemo(
        () => {
            const next = buildCanvasNodeViewportStates(input);
            const reused = reuseViewportStatesMap(prevRef.current, next);
            prevRef.current = reused;
            return reused;
        },
        [
            input.nodes,
            input.view.x,
            input.view.y,
            input.view.zoom,
            input.viewportWidth,
            input.viewportHeight,
            input.useExpandedMediaBuffer,
            input.denseOverviewActive,
            input.dragNodeId,
            input.resizingNodeId,
            input.selectedNodeId,
            input.selectedNodeIds,
            input.isDragging,
            input.selectionBoundsDragging,
        ],
    );
}

export function areCanvasNodeViewportStatesEqual(
    previous: CanvasNodeViewportState,
    next: CanvasNodeViewportState,
): boolean {
    return (
        previous.isNodeDragging === next.isNodeDragging &&
        previous.boxSelectGroupDragging === next.boxSelectGroupDragging &&
        previous.mediaContentInView === next.mediaContentInView &&
        previous.canvasStrictInView === next.canvasStrictInView &&
        previous.panPaintKeep === next.panPaintKeep &&
        previous.denseOverviewActive === next.denseOverviewActive
    );
}
