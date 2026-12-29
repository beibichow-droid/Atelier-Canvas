export type DoodlePoint = { x: number; y: number };

export interface DoodleStrokeBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export function getStrokeBounds(points: DoodlePoint[], halfWidth: number): DoodleStrokeBounds {
    if (points.length === 0) {
        return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }
    let minX = points[0].x;
    let minY = points[0].y;
    let maxX = points[0].x;
    let maxY = points[0].y;
    for (let i = 1; i < points.length; i++) {
        const p = points[i];
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
    }
    return {
        minX: minX - halfWidth,
        minY: minY - halfWidth,
        maxX: maxX + halfWidth,
        maxY: maxY + halfWidth,
    };
}

export function unionBounds(boxes: DoodleStrokeBounds[]): DoodleStrokeBounds | null {
    if (boxes.length === 0) return null;
    let minX = boxes[0].minX;
    let minY = boxes[0].minY;
    let maxX = boxes[0].maxX;
    let maxY = boxes[0].maxY;
    for (let i = 1; i < boxes.length; i++) {
        const b = boxes[i];
        minX = Math.min(minX, b.minX);
        minY = Math.min(minY, b.minY);
        maxX = Math.max(maxX, b.maxX);
        maxY = Math.max(maxY, b.maxY);
    }
    return { minX, minY, maxX, maxY };
}

export function distPointToSegment(p: DoodlePoint, a: DoodlePoint, b: DoodlePoint): number {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const apx = p.x - a.x;
    const apy = p.y - a.y;
    const ab2 = abx * abx + aby * aby;
    if (ab2 < 1e-9) return Math.hypot(apx, apy);
    let t = (apx * abx + apy * aby) / ab2;
    t = Math.max(0, Math.min(1, t));
    const qx = a.x + t * abx;
    const qy = a.y + t * aby;
    return Math.hypot(p.x - qx, p.y - qy);
}

/** 点到折线的最短距离 */
export function distPointToPolyline(p: DoodlePoint, pts: DoodlePoint[]): number {
    if (pts.length === 0) return Infinity;
    if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y);
    let d = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
        d = Math.min(d, distPointToSegment(p, pts[i], pts[i + 1]));
    }
    return d;
}

export function hitTestStroke(world: DoodlePoint, points: DoodlePoint[], width: number, extra = 6): boolean {
    const thr = Math.max(width / 2 + extra, 8);
    return distPointToPolyline(world, points) <= thr;
}

export function rectIntersectsBounds(
    rx0: number,
    ry0: number,
    rx1: number,
    ry1: number,
    b: DoodleStrokeBounds
): boolean {
    const x0 = Math.min(rx0, rx1);
    const y0 = Math.min(ry0, ry1);
    const x1 = Math.max(rx0, rx1);
    const y1 = Math.max(ry0, ry1);
    return !(x1 < b.minX || x0 > b.maxX || y1 < b.minY || y0 > b.maxY);
}

export function translatePoints(pts: DoodlePoint[], dx: number, dy: number): DoodlePoint[] {
    return pts.map(p => ({ x: p.x + dx, y: p.y + dy }));
}

/** 将点的包围盒从 oldBox 仿射映射到 newBox（用于缩放选区） */
export function mapPointsToNewBox(
    pts: DoodlePoint[],
    oldBox: DoodleStrokeBounds,
    newBox: DoodleStrokeBounds
): DoodlePoint[] {
    const ow = Math.max(oldBox.maxX - oldBox.minX, 1e-6);
    const oh = Math.max(oldBox.maxY - oldBox.minY, 1e-6);
    const nw = newBox.maxX - newBox.minX;
    const nh = newBox.maxY - newBox.minY;
    return pts.map(p => ({
        x: newBox.minX + ((p.x - oldBox.minX) / ow) * nw,
        y: newBox.minY + ((p.y - oldBox.minY) / oh) * nh,
    }));
}

/** 橡皮：擦除路径附近点，拆成多条子折线 */
/** 拖动缩放手柄时更新包围盒（世界坐标） */
export function resizeBoundsByHandle(
    b: DoodleStrokeBounds,
    handle: string,
    wx: number,
    wy: number,
    minSize = 12
): DoodleStrokeBounds {
    let { minX, minY, maxX, maxY } = b;
    switch (handle) {
        case 'nw':
            minX = Math.min(wx, maxX - minSize);
            minY = Math.min(wy, maxY - minSize);
            break;
        case 'n':
            minY = Math.min(wy, maxY - minSize);
            break;
        case 'ne':
            maxX = Math.max(wx, minX + minSize);
            minY = Math.min(wy, maxY - minSize);
            break;
        case 'e':
            maxX = Math.max(wx, minX + minSize);
            break;
        case 'se':
            maxX = Math.max(wx, minX + minSize);
            maxY = Math.max(wy, minY + minSize);
            break;
        case 's':
            maxY = Math.max(wy, minY + minSize);
            break;
        case 'sw':
            minX = Math.min(wx, maxX - minSize);
            maxY = Math.max(wy, minY + minSize);
            break;
        case 'w':
            minX = Math.min(wx, maxX - minSize);
            break;
        default:
            break;
    }
    return { minX, minY, maxX, maxY };
}

export function eraserSplitStroke(
    points: DoodlePoint[],
    eraserPath: DoodlePoint[],
    radius: number
): DoodlePoint[][] {
    if (points.length === 0 || eraserPath.length === 0) return points.length ? [points] : [];
    const erased = points.map(p => {
        let d = Infinity;
        for (const q of eraserPath) {
            d = Math.min(d, Math.hypot(p.x - q.x, p.y - q.y));
        }
        for (let i = 0; i < eraserPath.length - 1; i++) {
            d = Math.min(d, distPointToSegment(p, eraserPath[i], eraserPath[i + 1]));
        }
        return d <= radius;
    });
    const chunks: DoodlePoint[][] = [];
    let cur: DoodlePoint[] = [];
    for (let i = 0; i < points.length; i++) {
        if (erased[i]) {
            if (cur.length >= 2) chunks.push(cur);
            cur = [];
        } else {
            cur.push(points[i]);
        }
    }
    if (cur.length >= 2) chunks.push(cur);
    return chunks;
}
