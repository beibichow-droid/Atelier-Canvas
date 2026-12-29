import { clamp } from './math';
import type { PatternState, Point } from './types';

export function brushDiameter(state: PatternState) {
    return Number.isFinite(state.__brushSize) ? clamp(state.__brushSize, 4, 400) : 64;
}

// Sweep the whole segment so fast pointer moves do not leave gaps between events.
export function dotBrush(state: PatternState, point: Point) {
    const from: Point = state.__brushPoint || point, radius = brushDiameter(state) / 2;
    state.__brushPoint = point;
    const dx = point.x - from.x, dy = point.y - from.y, length2 = dx * dx + dy * dy;
    return { from, radius, contains(x: number, y: number) {
        const t = clamp(((x - from.x) * dx + (y - from.y) * dy) / (length2 || 1));
        return (x - from.x - t * dx) ** 2 + (y - from.y - t * dy) ** 2 <= radius * radius;
    } };
}
