import type { CanvasDoodleStroke } from '../canvasDoodle';
import { getStrokeBounds, unionBounds, translatePoints, mapPointsToNewBox, resizeBoundsByHandle } from '../../utils/doodleGeometry';
import type { DoodlePoint, DoodleStrokeBounds, SelectionPreview } from './doodleSelectionTypes';

export function selectionBounds(strokes: CanvasDoodleStroke[]) {
    return unionBounds(strokes.map(stroke => getStrokeBounds(stroke.points, stroke.width / 2 + 1)));
}

export function selectionBoundsForIds(strokes: CanvasDoodleStroke[], ids: readonly string[]) {
    if (ids.length === 0) return null;
    const selected = new Set(ids);
    return selectionBounds(strokes.filter(stroke => selected.has(stroke.id)));
}
export function transformSelection(strokes: CanvasDoodleStroke[], origin: DoodlePoint, current: DoodlePoint, bounds: DoodleStrokeBounds, handle?: string): SelectionPreview {
    const resized = handle ? resizeBoundsByHandle(bounds, handle, current.x, current.y) : null;
    const points = new Map(strokes.map(stroke => [stroke.id, resized
        ? mapPointsToNewBox(stroke.points, bounds, resized)
        : translatePoints(stroke.points, current.x - origin.x, current.y - origin.y)]));
    return { marquee: null, points, bounds: selectionBounds(strokes.map(stroke => ({ ...stroke, points: points.get(stroke.id)! }))) };
}
/** Patch geometry only on the latest document; preserve no-op identities and concurrent style changes. */
export function commitSelectionPoints(previous: CanvasDoodleStroke[], points: SelectionPreview['points']) {
    let changed = false;
    const next = previous.map(stroke => {
        const replacement = points.get(stroke.id);
        if (!replacement || (replacement.length === stroke.points.length && replacement.every((p, i) => p.x === stroke.points[i].x && p.y === stroke.points[i].y))) return stroke;
        changed = true; return { ...stroke, points: replacement };
    });
    return changed ? next : previous;
}
