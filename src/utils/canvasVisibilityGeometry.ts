import type { CanvasNode } from '../types';
import { canvasNodeResistsOffscreenCull } from './canvasViewportMountPolicy';
import { isNodeGeneratingVisualActive } from './canvasNodeGeneratingVisual';

export type CanvasVisibilityNodePayload = {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    type: string;
    isGenerating?: boolean;
    resistOffscreenCull?: boolean;
};

type CanvasVisibilityView = { x: number; y: number; zoom: number };

/**
 * Worker 是异步优化层，不是屏内节点是否存在的最终真相。
 * 当前严格视口与 forceInclude 在主线程同步兜底，防止旧/延迟 Worker 结果制造空画布。
 */
export function shouldMountCanvasNodeFromWorkerResult(
    node: Pick<CanvasNode, 'id' | 'x' | 'y' | 'width' | 'height' | 'type' | 'isGenerating' | 'settings'>,
    workerVisibleNodeIds: ReadonlySet<string>,
    forceIncludeNodeIds: ReadonlySet<string>,
    view: CanvasVisibilityView,
    viewportWidth: number,
    viewportHeight: number,
): boolean {
    if (workerVisibleNodeIds.has(node.id) || forceIncludeNodeIds.has(node.id)) return true;
    if (canvasNodeResistsOffscreenCull(node, isNodeGeneratingVisualActive(node.id))) return true;
    if (viewportWidth <= 0 || viewportHeight <= 0) return true;
    const z = view.zoom > 0 ? view.zoom : 1;
    const w = node.width ?? 260;
    const h = node.height ?? 200;
    const screenX = node.x * z + view.x;
    const screenY = node.y * z + view.y;
    return (
        screenX + w * z >= 0 &&
        screenX <= viewportWidth &&
        screenY + h * z >= 0 &&
        screenY <= viewportHeight
    );
}

export function canvasVisibilityNodePayload(n: CanvasNode): CanvasVisibilityNodePayload {
    return {
        id: n.id,
        x: n.x,
        y: n.y,
        width: n.width ?? 260,
        height: n.height ?? 200,
        type: n.type,
        isGenerating: !!n.isGenerating,
        resistOffscreenCull: canvasNodeResistsOffscreenCull(n, isNodeGeneratingVisualActive(n.id)),
    };
}

function payloadGeometryEquals(old: CanvasVisibilityNodePayload, n: CanvasNode): boolean {
    const w = n.width ?? 260;
    const h = n.height ?? 200;
    return (
        old.x === n.x &&
        old.y === n.y &&
        old.width === w &&
        old.height === h &&
        old.type === n.type &&
        old.isGenerating === !!n.isGenerating &&
        old.resistOffscreenCull === canvasNodeResistsOffscreenCull(n, isNodeGeneratingVisualActive(n.id))
    );
}

/** 生成进度/content 回填只换数组引用时，几何未变，不必重算可见集 */
export function canvasVisibilityGeometryChanged(
    prev: Map<string, CanvasVisibilityNodePayload>,
    nodes: CanvasNode[],
): boolean {
    if (prev.size !== nodes.length) return true;
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const old = prev.get(n.id);
        if (!old || !payloadGeometryEquals(old, n)) return true;
    }
    return false;
}
