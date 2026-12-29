/**
 * Canvas2D 静态连线命中：不走 ctx.isPointInStroke（CTM / DPR / CSS 缩放容易算错），
 * 也不为全显线挂数千条 SVG hit path。
 *
 * 点击时：空间格 → AABB → 折线距离，只测格子里的候选。mousemove 不跑这条路径。
 */

/** 与 SVG `strokeWidths.hit` 同量级的屏幕热区（世界半径 = 本值 / zoom） */
export const STATIC_CONNECTION_HIT_SCREEN_PX = 16;
export const CONNECTION_HIT_WIDTH_MIN = 8;
export const CONNECTION_HIT_WIDTH_MAX = 32;
export const CONNECTION_HIT_WIDTH_STEP = 2;
export const CONNECTION_HIT_WIDTH_DEFAULT = STATIC_CONNECTION_HIT_SCREEN_PX;

export function clampConnectionHitWidth(value: number): number {
    if (!Number.isFinite(value)) return CONNECTION_HIT_WIDTH_DEFAULT;
    return Math.min(CONNECTION_HIT_WIDTH_MAX, Math.max(CONNECTION_HIT_WIDTH_MIN, Math.round(value)));
}

export function formatConnectionHitWidthLabel(value: number): string {
    return `${clampConnectionHitWidth(value)}px`;
}

/** 贝塞尔凸包格网边长（世界坐标）；长边会跨多格 */
export const STATIC_CONNECTION_HIT_CELL = 256;

const CUBIC_HIT_SEGMENTS = 12;

export type StaticConnectionHitGeom = {
    id: string;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    x3: number;
    y3: number;
};

export type StaticConnectionHitIndex = {
    geoms: StaticConnectionHitGeom[];
    /** cellKey → geom 下标；空索引时 cells 为空 Map */
    cells: Map<string, number[]>;
    cellSize: number;
};

export const EMPTY_STATIC_CONNECTION_HIT_INDEX: StaticConnectionHitIndex = {
    geoms: [],
    cells: new Map(),
    cellSize: STATIC_CONNECTION_HIT_CELL,
};

export function staticConnectionHitThresholdWorld(
    zoom: number,
    hitScreenPx = CONNECTION_HIT_WIDTH_DEFAULT,
): number {
    const z = zoom > 0 ? zoom : 1;
    return clampConnectionHitWidth(hitScreenPx) / z;
}

export function makeStaticConnectionHitGeom(
    id: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
): StaticConnectionHitGeom {
    return {
        id,
        x0,
        y0,
        x1,
        y1,
        x2,
        y2,
        x3,
        y3,
        minX: Math.min(x0, x1, x2, x3),
        minY: Math.min(y0, y1, y2, y3),
        maxX: Math.max(x0, x1, x2, x3),
        maxY: Math.max(y0, y1, y2, y3),
    };
}

function cellKey(cx: number, cy: number): string {
    return `${cx},${cy}`;
}

export function buildStaticConnectionHitIndex(
    geoms: StaticConnectionHitGeom[],
    cellSize = STATIC_CONNECTION_HIT_CELL,
): StaticConnectionHitIndex {
    const cells = new Map<string, number[]>();
    const size = cellSize > 0 ? cellSize : STATIC_CONNECTION_HIT_CELL;
    for (let i = 0; i < geoms.length; i++) {
        const g = geoms[i];
        const minCx = Math.floor(g.minX / size);
        const maxCx = Math.floor(g.maxX / size);
        const minCy = Math.floor(g.minY / size);
        const maxCy = Math.floor(g.maxY / size);
        for (let cx = minCx; cx <= maxCx; cx++) {
            for (let cy = minCy; cy <= maxCy; cy++) {
                const key = cellKey(cx, cy);
                const bucket = cells.get(key);
                if (bucket) bucket.push(i);
                else cells.set(key, [i]);
            }
        }
    }
    return { geoms, cells, cellSize: size };
}

function dist2PointToSegment(
    px: number,
    py: number,
    ax: number,
    ay: number,
    bx: number,
    by: number,
): number {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-12) {
        const ex = px - ax;
        const ey = py - ay;
        return ex * ex + ey * ey;
    }
    let t = ((px - ax) * dx + (py - ay) * dy) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const qx = ax + t * dx;
    const qy = ay + t * dy;
    const ex = px - qx;
    const ey = py - qy;
    return ex * ex + ey * ey;
}

function cubicComponent(
    t: number,
    a: number,
    b: number,
    c: number,
    d: number,
): number {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    return uu * u * a + 3 * uu * t * b + 3 * u * tt * c + tt * t * d;
}

function dist2PointToCubic(px: number, py: number, g: StaticConnectionHitGeom): number {
    const straight =
        g.x0 === g.x1 &&
        g.y0 === g.y1 &&
        g.x2 === g.x3 &&
        g.y2 === g.y3;
    if (straight) {
        return dist2PointToSegment(px, py, g.x0, g.y0, g.x3, g.y3);
    }
    let best = Infinity;
    let prevX = g.x0;
    let prevY = g.y0;
    for (let i = 1; i <= CUBIC_HIT_SEGMENTS; i++) {
        const t = i / CUBIC_HIT_SEGMENTS;
        const x = cubicComponent(t, g.x0, g.x1, g.x2, g.x3);
        const y = cubicComponent(t, g.y0, g.y1, g.y2, g.y3);
        const d2 = dist2PointToSegment(px, py, prevX, prevY, x, y);
        if (d2 < best) best = d2;
        prevX = x;
        prevY = y;
    }
    return best;
}

function collectCandidateIndices(
    index: StaticConnectionHitIndex,
    worldX: number,
    worldY: number,
    pad: number,
): number[] {
    const { geoms, cells, cellSize } = index;
    if (geoms.length === 0) return [];
    if (cells.size === 0) {
        return geoms.map((_, i) => i);
    }
    const minCx = Math.floor((worldX - pad) / cellSize);
    const maxCx = Math.floor((worldX + pad) / cellSize);
    const minCy = Math.floor((worldY - pad) / cellSize);
    const maxCy = Math.floor((worldY + pad) / cellSize);
    const seen = new Set<number>();
    const out: number[] = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
            const bucket = cells.get(cellKey(cx, cy));
            if (!bucket) continue;
            for (const i of bucket) {
                if (seen.has(i)) continue;
                seen.add(i);
                out.push(i);
            }
        }
    }
    return out;
}

/**
 * 命中最近的一条静态线。thresholdWorld 为世界坐标半径（通常 = 屏幕 px / zoom）。
 */
export function hitTestStaticConnectionIndex(
    index: StaticConnectionHitIndex,
    worldX: number,
    worldY: number,
    thresholdWorld: number,
): string | null {
    if (!index.geoms.length) return null;
    const t = thresholdWorld > 0 ? thresholdWorld : 0;
    const t2 = t * t;
    const candidates = collectCandidateIndices(index, worldX, worldY, t);
    let bestId: string | null = null;
    let bestD2 = t2;
    for (const i of candidates) {
        const g = index.geoms[i];
        if (
            worldX < g.minX - t ||
            worldX > g.maxX + t ||
            worldY < g.minY - t ||
            worldY > g.maxY + t
        ) {
            continue;
        }
        const d2 = dist2PointToCubic(worldX, worldY, g);
        if (d2 <= bestD2) {
            bestD2 = d2;
            bestId = g.id;
        }
    }
    return bestId;
}
