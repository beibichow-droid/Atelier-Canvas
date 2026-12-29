import { simplifyLassoPoints01 } from '../../types/moveObject';
import type { CharacterPart, Point } from './characterParts';

export function partControlIndices(part: CharacterPart, width: number, height: number): number[] {
    if (part.editPoints?.length) return part.editPoints;
    const { polygon } = part;
    const unit = Math.max(width, height);
    const points = polygon.map(([x, y]) => ({ x: x * width / (1000 * unit), y: y * height / (1000 * unit) }));
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const closed = [...points, points[0]];
    let tolerance = Math.max(1.2 / unit, span * .008);
    let corners = simplifyLassoPoints01(closed, tolerance).slice(0, -1);
    while (corners.length < 3 && tolerance > .05 / unit) {
        tolerance *= .5;
        corners = simplifyLassoPoints01(closed, tolerance).slice(0, -1);
    }
    while (corners.length > 20) {
        tolerance *= 1.35;
        const fewer = simplifyLassoPoints01(closed, tolerance).slice(0, -1);
        if (fewer.length < 3) break;
        corners = fewer;
    }
    if (corners.length < 3) return polygon.map((_, i) => i);
    let previous = -1;
    return corners.map(p => {
        previous = points.findIndex((q, i) => i > previous && q.x === p.x && q.y === p.y);
        return previous;
    });
}

export function changePartOutline(part: CharacterPart, polygon: Point[], editPoints: number[]): CharacterPart {
    return { ...part, polygon, editPoints, manualOutline: true, occlusionPolygon: undefined };
}

export function movePartControl(part: CharacterPart, controls: number[], index: number, point: Point): CharacterPart {
    const { polygon } = part, length = polygon.length;
    const [x, y] = polygon[index], dx = point[0] - x, dy = point[1] - y;
    if (!dx && !dy) return part;
    const at = controls.indexOf(index), wrap = (i: number) => (i + length) % length;
    const left = wrap(index - controls[(at + controls.length - 1) % controls.length]);
    const right = wrap(controls[(at + 1) % controls.length] - index);
    const clamp = (n: number) => Math.max(0, Math.min(1000, n));
    return changePartOutline(part, polygon.map(([px, py], i) => {
        const a = wrap(index - i), b = wrap(i - index);
        const weight = a < left ? 1 - a / left : b < right ? 1 - b / right : 0;
        return weight ? [clamp(px + dx * weight), clamp(py + dy * weight)] : polygon[i];
    }), controls);
}

export function nearestPartEdge(polygon: Point[], [x, y]: Point, width: number, height: number) {
    let nearest: { index: number; point: Point; fraction: number; distance: number } | undefined;
    polygon.forEach(([ax, ay], i) => {
        const [bx, by] = polygon[(i + 1) % polygon.length];
        const dx = (bx - ax) * width, dy = (by - ay) * height;
        const length = dx * dx + dy * dy;
        if (!length) return;
        const fraction = Math.max(0, Math.min(1, ((x - ax) * width * dx + (y - ay) * height * dy) / length));
        const point: Point = [ax + (bx - ax) * fraction, ay + (by - ay) * fraction];
        const distance = Math.hypot((x - point[0]) * width, (y - point[1]) * height) / 1000;
        if (!nearest || distance < nearest.distance) nearest = { index: i, point, fraction, distance };
    });
    return nearest;
}
