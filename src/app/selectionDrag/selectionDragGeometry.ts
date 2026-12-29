import type { CanvasNode } from '../../types';

export type DragPoint = { x: number; y: number };
export type DragPositions = Map<string, DragPoint>;

// Heavy/editor nodes stay under React's original parent; moving them into a
// compositor group can rerasterize their full subtree and flash.
const DIRECT_TYPES = new Set([
    'text-node', 'novel-input', 'custom-agent', 'gen-speech', 'gen-music', 'director-3d', 'previs-stage', 'gen-3d', 'world-3d', 'three-d-studio',
    'storyboard-chart-node', 'script-parse', 'jimeng-super-resolution', 'topaz-upscale', 'fal-rembg',
    'virtual-try-on', 'motion-control', 'video-relight', 'rh-app', 'rh-comfy',
]);
export function splitSelectionDragMembers(ids: Set<string>, nodes: CanvasNode[]) {
    const index = new Map(nodes.map(node => [node.id, node]));
    const groupIds = new Set<string>(), directIds = new Set<string>();
    for (const id of ids) {
        const node = index.get(id);
        (!node || DIRECT_TYPES.has(node.type) ? directIds : groupIds).add(id);
    }
    return { groupIds, directIds };
}
export function collectSelectionDragPositions(
    ids: Set<string>, nodes: CanvasNode[], resolve: (id: string, fallback: DragPoint) => DragPoint,
): DragPositions {
    const positions: DragPositions = new Map();
    for (const node of nodes) if (ids.has(node.id)) positions.set(node.id, resolve(node.id, { x: node.x, y: node.y }));
    return positions;
}
export function offsetSelectionDragPositions(anchors: DragPositions, delta: DragPoint): DragPositions {
    return new Map([...anchors].map(([id, point]) => [id, { x: point.x + delta.x, y: point.y + delta.y }]));
}

/**
 * qiaodomayi `$5o`：整组共用一个吸附偏移。只咬第一个锚点的目标格点，全组加同一份 offset。
 * 必须在拖动循环里逐帧调用；松手不得再吸附，否则会跳一格。
 */
export function applyGroupDragSnapDelta(
    delta: DragPoint,
    anchors: DragPositions,
    opts: { snapToGrid: boolean; snapGrid: number },
): DragPoint {
    if (!opts.snapToGrid || !Number.isFinite(opts.snapGrid) || opts.snapGrid <= 0 || anchors.size === 0) {
        return delta;
    }
    const first = anchors.values().next().value;
    if (!first) return delta;
    const rawX = first.x + delta.x;
    const rawY = first.y + delta.y;
    const snappedX = Math.round(rawX / opts.snapGrid) * opts.snapGrid;
    const snappedY = Math.round(rawY / opts.snapGrid) * opts.snapGrid;
    const offsetX = snappedX - rawX;
    const offsetY = snappedY - rawY;
    if (offsetX === 0 && offsetY === 0) return delta;
    return { x: delta.x + offsetX, y: delta.y + offsetY };
}
/** Patch latest document fields; settling an already committed drag is a true no-op. */
export function applySelectionDragPositions(nodes: CanvasNode[], positions: DragPositions): CanvasNode[] {
    let changed = false;
    const next = nodes.map(node => {
        const point = positions.get(node.id);
        if (!point || (node.x === point.x && node.y === point.y)) return node;
        changed = true;
        return { ...node, x: point.x, y: point.y };
    });
    return changed ? next : nodes;
}
