import type { CanvasNode } from '../types';
import type { EditImageLayerRecord } from '../components/nodes/inputImage/editor/editImageDomain';

export type SplitBoardLayer = EditImageLayerRecord & { locked: boolean; rotation: number; flipX: boolean; flipY: boolean };
export type SplitBoard = {
    status: 'pending' | 'ready' | 'failed';
    width: number; height: number;
    layers: SplitBoardLayer[];
    originalLayers: SplitBoardLayer[];
    detached?: Record<string, { nodeId: string; layer: SplitBoardLayer; index: number }>;
    progress?: number;
    taskId?: string;
    error?: string;
};
export const readSplitBoard = (node: CanvasNode) => node.settings?.layerSplitBoard as SplitBoard | undefined;
export type SplitLayerOrigin = { boardId: string; layerId: string };
export const readSplitLayerOrigin = (node: CanvasNode) => node.settings?.splitLayerOrigin as SplitLayerOrigin | undefined;

export function pointInsideSplitBoard(point: { x: number; y: number }, box: { x: number; y: number; width: number; height: number }) {
    return point.x >= box.x && point.y >= box.y && point.x <= box.x + box.width && point.y <= box.y + box.height;
}

/** Move one layer and its exact pre-detach transform atomically; a copied node cannot steal its return slot. */
export function detachSplitBoardLayer(nodes: CanvasNode[], boardId: string, layer: SplitBoardLayer, detached: CanvasNode): CanvasNode[] {
    const owner = nodes.find(item => item.id === boardId), board = owner && readSplitBoard(owner);
    const index = board?.layers.indexOf(layer) ?? -1;
    if (!board || index < 0 || layer.locked || board.layers.length < 2 || nodes.some(item => item.id === detached.id)) return nodes;
    const fullOrder = [...board.layers];
    Object.values(board.detached || {}).sort((a, b) => a.index - b.index).forEach(saved => fullOrder.splice(saved.index, 0, saved.layer));
    const next = { ...board, layers: board.layers.filter(item => item.id !== layer.id),
        detached: { ...board.detached, [layer.id]: { nodeId: detached.id, layer, index: fullOrder.indexOf(layer) } } };
    return [...nodes.map(item => item.id === boardId ? { ...item, settings: { ...item.settings, layerSplitBoard: next } } : item),
        { ...detached, settings: { ...detached.settings, hasCustomSize: true, splitLayerOrigin: { boardId, layerId: layer.id } satisfies SplitLayerOrigin } }];
}

export function reattachSplitBoardLayer(nodes: CanvasNode[], detachedId: string, point?: { x: number; y: number }): CanvasNode[] {
    const detachedNode = nodes.find(item => item.id === detachedId), origin = detachedNode && readSplitLayerOrigin(detachedNode);
    if (!origin) return nodes;
    const owner = nodes.find(item => item.id === origin.boardId), board = owner && readSplitBoard(owner);
    const saved = board?.detached?.[origin.layerId];
    if (!owner || !board || !saved || saved.nodeId !== detachedId || (point && !pointInsideSplitBoard(point, owner))) return nodes;
    const layers = board.layers.filter(layer => layer.id !== origin.layerId);
    const remaining = { ...board.detached }; delete remaining[origin.layerId];
    const index = saved.index - Object.values(remaining).filter(item => item.index < saved.index).length;
    layers.splice(Math.min(Math.max(0, index), layers.length), 0, saved.layer);
    return nodes.filter(item => item.id !== detachedId).map(item => item.id === owner.id
        ? { ...item, settings: { ...item.settings, layerSplitBoard: { ...board, layers, detached: remaining } } } : item);
}

export function createSplitBoardNode(source: CanvasNode, id: string): CanvasNode {
    return { id, type: 'input-image', nodeName: `${source.nodeName || '图片'}_图层`,
        x: source.x + source.width + 80, y: source.y, width: source.width, height: source.height,
        content: source.content, isGenerating: true,
        settings: { layerSplitBoard: { status: 'pending', width: 1, height: 1, layers: [], originalLayers: [], progress: 0 } satisfies SplitBoard } };
}

/** Alpha bounds preserve the original placement while making the object itself selectable. */
export function splitLayerAlphaBounds(data: Uint8ClampedArray, width: number, height: number) {
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        if (!data[(y * width + x) * 4 + 3]) continue;
        left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
    }
    return right < 0 ? { x: 0, y: 0, width, height } : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

export function moveSplitBoardLayer(layers: SplitBoardLayer[], id: string, direction: -1 | 1) {
    const index = layers.findIndex(layer => layer.id === id), target = index + direction;
    if (index < 0 || layers[index].locked || target < 0 || target >= layers.length || layers[target].locked) return layers;
    const next = [...layers]; [next[index], next[target]] = [next[target], next[index]]; return next;
}
