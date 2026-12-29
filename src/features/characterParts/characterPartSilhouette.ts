import { simplifyLassoPoints01 } from '../../types/moveObject';
import type { Point } from './characterParts';

// Clockwise pixel edges. Each edge has a foreground pixel on its right.
const dx = [1, 0, -1, 0], dy = [0, 1, 0, -1];
const rightX = [0, -1, -1, 0], rightY = [0, 0, -1, -1];
export const signedDoubleArea = (points: Point[]) => points.reduce((sum, [x, y], i) => {
    const next = points[(i + 1) % points.length];
    return sum + x * next[1] - y * next[0];
}, 0);

/** Follow the original alpha edge between nearby points on the same visible silhouette.
 * Internal seams, occluders and disconnected accessories cannot connect two such points. */
export function fitOuterSilhouette(polygon: Point[], owner: number, front: Uint8Array, image: Pick<ImageData, 'data' | 'width' | 'height'>): Point[] {
    const { width, height, data } = image, stride = width + 1;
    const points: Point[] = polygon.map(([x, y]) => [x * width / 1000, y * height / 1000]);
    const signed = signedDoubleArea(points);
    if (signed < 0) points.reverse();
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const extent = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const reach = Math.max(5, Math.min(144, Math.ceil(extent * .16)));
    const solid = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height && data[(y * width + x) * 4 + 3] >= 8;
    const edgeId = (x: number, y: number, dir: number) => (y * stride + x) * 4 + dir;
    const vertex = (edge: number): Point => [Math.floor(edge / 4) % stride, Math.floor(edge / (4 * stride))];
    function boundary(x: number, y: number, dir: number) {
        const px = x + rightX[dir], py = y + rightY[dir];
        if (!solid(px, py) || solid(px + dy[dir], py - dx[dir])) return false;
        const label = front[py * width + px];
        return !label || label === owner;
    }
    function anchor([x, y]: Point, nx: number, ny: number) {
        const inside = solid(Math.floor(x), Math.floor(y)), step = inside ? 1 : -1;
        for (let n = 0; n <= reach; n++) {
            const px = Math.floor(x + step * n * nx), py = Math.floor(y + step * n * ny);
            if (!solid(px, py)) { if (inside) break; continue; }
            const label = front[py * width + px];
            if (label && label !== owner) break;
            let best = -1, alignment = 0;
            for (let dir = 0; dir < 4; dir++) {
                const facing = nx * dy[dir] - ny * dx[dir];
                const vx = px - rightX[dir], vy = py - rightY[dir];
                if (facing > alignment && boundary(vx, vy, dir)) { best = edgeId(vx, vy, dir); alignment = facing; }
            }
            if (best >= 0) return best;
            if (!inside) break;
        }
        return -1;
    }
    function follow(start: number, end: number, span: number): Point[] | null {
        if (start < 0 || end < 0) return null;
        const path: Point[] = [];
        let edge = start, previousDirection = -1;
        // A long trip around the body is not a local hair tip or notch.
        for (let n = 0; n <= 4 * span + 3 * reach; n++) {
            if (edge === end) return path;
            const [x, y] = vertex(edge), dir = edge % 4;
            const vx = x + dx[dir], vy = y + dy[dir];
            if (dir !== previousDirection) path.push([x, y]);
            previousDirection = dir;
            let next = -1;
            for (const turn of [1, 0, 3]) {
                const d = (dir + turn) % 4;
                if (boundary(vx, vy, d)) { next = edgeId(vx, vy, d); break; }
            }
            if (next < 0 || next === start) break;
            edge = next;
        }
        return null;
    }
    const lengths = points.map(([x, y], i) => Math.hypot(points[(i + 1) % points.length][0] - x, points[(i + 1) % points.length][1] - y));
    const spacing = Math.max(3, Math.min(18, reach / 2), lengths.reduce((sum, length) => sum + length, 0) / 512);
    const samples: Point[] = [];
    points.forEach(([x, y], i) => {
        const [bx, by] = points[(i + 1) % points.length], steps = Math.max(1, Math.ceil(lengths[i] / spacing));
        for (let j = 0; j < steps; j++) samples.push([x + (bx - x) * j / steps, y + (by - y) * j / steps]);
    });
    const count = samples.length;
    const anchors = samples.map((p, i) => {
        const a = samples[(i + count - 1) % count], b = samples[(i + 1) % count];
        const norm = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return anchor(p, (b[1] - a[1]) / norm, (a[0] - b[0]) / norm);
    });
    const arcs = samples.map(([x, y], i) => {
        const j = (i + 1) % count;
        return follow(anchors[i], anchors[j], Math.hypot(x - samples[j][0], y - samples[j][1]));
    });
    if (!arcs.some(arc => arc?.length)) return polygon;
    // A sideways spike can leave its tip outside the sampled normals. Connect the two
    // confirmed runs along the same alpha boundary, without bridging a labelled occluder.
    for (let i = 0; i < count; i++) {
        if (arcs[i] || !arcs[(i + count - 1) % count]?.length) continue;
        let j = i, span = 0;
        while (!arcs[j] && span <= reach * 2) {
            const [x, y] = samples[j], px = Math.floor(x), py = Math.floor(y);
            const label = front[py * width + px];
            if (solid(px, py) && label && label !== owner) break;
            j = (j + 1) % count;
            span += Math.hypot(x - samples[j][0], y - samples[j][1]);
        }
        if (!arcs[j] || span > reach * 2) continue;
        const bridge = follow(anchors[i], anchors[j], span);
        if (bridge) {
            arcs[i] = bridge;
            for (let k = (i + 1) % count; k !== j; k = (k + 1) % count) arcs[k] = [];
        }
    }
    const outline = samples.flatMap((p, i) => arcs[i] ?? [arcs[(i + count - 1) % count] ? vertex(anchors[i]) : p]);
    const ratio = signedDoubleArea(outline) / Math.abs(signed);
    if (!(ratio > .5 && ratio < 2)) return polygon;

    // Simplify in square source pixels so short, sharp tips survive on non-square images.
    const unit = Math.max(width, height);
    const closed = [...outline, outline[0]].map(([x, y]) => ({ x: x / unit, y: y / unit }));
    let tolerance = .8, simplified;
    do {
        simplified = simplifyLassoPoints01(closed, tolerance / unit, Infinity).slice(0, -1);
        tolerance *= 1.45;
    } while (simplified.length > 96);
    if (simplified.length < 3) return polygon;
    if (signed < 0) simplified.reverse();
    const result: Point[] = simplified.map(p => [Math.min(1000, p.x * unit * 1000 / width), Math.min(1000, p.y * unit * 1000 / height)]);
    return Math.abs(signedDoubleArea(result)) >= 1 ? result : polygon;
}
