import type { CanvasNode, ViewState } from '../types';

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export function getMinimapContentBounds(nodes: CanvasNode[]): Bounds | null {
    if (!nodes.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const node of nodes) {
        const x = Number.isFinite(node.x) ? node.x : 0;
        const y = Number.isFinite(node.y) ? node.y : 0;
        const width = Number.isFinite(node.width) && node.width > 0 ? node.width : 200;
        const height = Number.isFinite(node.height) && node.height > 0 ? node.height : 120;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + width);
        maxY = Math.max(maxY, y + height);
    }
    return { minX, minY, maxX, maxY };
}

/** 即梦式取景：节点 ∪ 真实视口；无视口时生成可复用的节点位图坐标系。 */
export function createMinimapProjection(
    content: Bounds | null,
    width: number,
    height: number,
    padding = 5,
    view?: ViewState,
    viewportWidth = 0,
    viewportHeight = 0,
) {
    let bounds = content ?? { minX: 0, minY: 0, maxX: 1, maxY: 1 };
    if (view) {
        const zoom = view.zoom > 0 ? view.zoom : 1;
        const minX = -view.x / zoom, minY = -view.y / zoom;
        const maxX = minX + viewportWidth / zoom, maxY = minY + viewportHeight / zoom;
        bounds = content ? {
            minX: Math.min(content.minX, minX), minY: Math.min(content.minY, minY),
            maxX: Math.max(content.maxX, maxX), maxY: Math.max(content.maxY, maxY),
        } : { minX, minY, maxX, maxY };
    }
    const worldW = Math.max(bounds.maxX - bounds.minX, 1);
    const worldH = Math.max(bounds.maxY - bounds.minY, 1);
    const ratio = Math.max(worldW / width, worldH / height);
    const viewWidth = ratio * (width + 2 * padding);
    const viewHeight = ratio * (height + 2 * padding);
    const scale = Math.min(width / viewWidth, height / viewHeight);
    const offsetX = width / 2 - (bounds.minX + worldW / 2) * scale;
    const offsetY = height / 2 - (bounds.minY + worldH / 2) * scale;
    return {
        bounds, worldW, worldH, width, height, scale, offsetX, offsetY,
        toMinimapX: (x: number) => x * scale + offsetX,
        toMinimapY: (y: number) => y * scale + offsetY,
        toWorldX: (x: number) => (x - offsetX) / scale,
        toWorldY: (y: number) => (y - offsetY) / scale,
    };
}

/** 像素坐标的矩形洞，与视口描边共用同一个矩形。 */
export function minimapMaskPath(width: number, height: number, rect: { x: number; y: number; width: number; height: number }) {
    const { x, y, width: w, height: h } = rect;
    return `M0 0H${width}V${height}H0Z M${x} ${y}h${w}v${h}h${-w}Z`;
}
