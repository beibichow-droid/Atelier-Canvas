import { useEffect, type MutableRefObject } from 'react';
import type { CanvasNode, NodeGroup } from '../../types';
import { getCollapsedGroupCardHalfExtents, resolveExpandedGroupIdAtPoint } from '../../utils/groupHelpers';
import { setHoveredGroupId } from '../../utils/hoveredGroupStore';
import { getCanvasPanning, getCanvasZooming, isCanvasViewInteracting, isCanvasPanPending, isCanvasPanClassRemovalPending } from '../../utils/canvasDragState';

type Options = {
    groupsRef: MutableRefObject<NodeGroup[]>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    clientToCanvasWorld: (x: number, y: number) => { x: number; y: number } | null;
};
/** 分组悬停只在空闲期按世界坐标命中；窗口事件合帧，不读取 DOM 布局。 */
export function useCanvasGroupHover({ groupsRef, nodesRef, clientToCanvasWorld }: Options) {
    useEffect(() => {
        const hoverHitTestBlocked = () => {
            if (isCanvasViewInteracting() || getCanvasPanning() || getCanvasZooming()) return true;
            if (isCanvasPanPending() || isCanvasPanClassRemovalPending()) return true;
            if (typeof document === 'undefined') return false;
            const body = document.body;
            return (
                body.classList.contains('canvas-release-settle') ||
                body.classList.contains('canvas-panning') ||
                body.classList.contains('canvas-interacting')
            );
        };

        const syncHoveredGroupFromClient = (clientX: number, clientY: number) => {
            const world = clientToCanvasWorld(clientX, clientY);
            if (!world) {
                // store 内部已有值去重（相等不 emit），直接传值即可
                setHoveredGroupId(null);
                return;
            }

            const groups = groupsRef.current;
            const nodes = nodesRef.current;
            const outputHoverWidth = 88;
            const outputHoverHalfHeight = 44;

            for (let i = groups.length - 1; i >= 0; i--) {
                const g = groups[i];
                if (!g.collapsed || g.stackMode !== 'card') continue;
                if (g.collapsedX == null || g.collapsedY == null) continue;
                const { halfWidth, halfHeight } = getCollapsedGroupCardHalfExtents(g, nodes);
                const left = g.collapsedX - halfWidth;
                const top = g.collapsedY - halfHeight;
                const right = g.collapsedX + halfWidth;
                const bottom = g.collapsedY + halfHeight;
                const centerY = g.collapsedY;
                const insideFrame =
                    world.x >= left &&
                    world.x <= right &&
                    world.y >= top &&
                    world.y <= bottom;
                const insideOutputSensor =
                    world.x >= right &&
                    world.x <= right + outputHoverWidth &&
                    world.y >= centerY - outputHoverHalfHeight &&
                    world.y <= centerY + outputHoverHalfHeight;
                if (insideFrame || insideOutputSensor) {
                    setHoveredGroupId(g.id);
                    return;
                }
            }

            const next = resolveExpandedGroupIdAtPoint(
                world.x,
                world.y,
                groups,
                nodes,
            );
            setHoveredGroupId(next);
        };
        let pendingClientX = -1;
        let pendingClientY = -1;
        let hoverRaf = 0;
        const flushHover = () => {
            hoverRaf = 0;
            if (hoverHitTestBlocked()) {
                pendingClientX = -1;
                pendingClientY = -1;
                return;
            }
            if (pendingClientX < 0) return;
            const x = pendingClientX;
            const y = pendingClientY;
            pendingClientX = -1;
            pendingClientY = -1;
            syncHoveredGroupFromClient(x, y);
        };
        const onMove = (e: MouseEvent) => {
            if (hoverHitTestBlocked()) {
                if (hoverRaf !== 0) {
                    cancelAnimationFrame(hoverRaf);
                    hoverRaf = 0;
                }
                pendingClientX = -1;
                pendingClientY = -1;
                return;
            }
            pendingClientX = e.clientX;
            pendingClientY = e.clientY;
            if (hoverRaf !== 0) return;
            hoverRaf = requestAnimationFrame(flushHover);
        };
        window.addEventListener('mousemove', onMove, { passive: true });
        return () => {
            window.removeEventListener('mousemove', onMove);
            if (hoverRaf !== 0) cancelAnimationFrame(hoverRaf);
        };
    }, [clientToCanvasWorld, groupsRef, nodesRef]);
}
