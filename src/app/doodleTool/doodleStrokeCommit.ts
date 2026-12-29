import { buildDoodleBrushStrokesFromInput, type CanvasDoodleStroke } from '../canvasDoodle';
import { eraserSplitStroke } from '../../utils/doodleGeometry';
import type { DoodleDraft } from './doodleToolTypes';

/** Build IDs before React executes/replays the updater. Erasing retains untouched stroke identities. */
export function createDoodleStrokeCommit(draft: DoodleDraft, color: string, width: number, eraserWidth: number, generateId: () => string) {
    if (draft.mode === 'brush') {
        const first = draft.points[0];
        const built = draft.points.length >= 2
            ? buildDoodleBrushStrokesFromInput(draft.input, color, width)
            : first ? [{ points: [first, { x: first.x + 0.8, y: first.y }], color, width }] : [];
        const added = built.map(stroke => ({ ...stroke, id: generateId() }));
        return (previous: CanvasDoodleStroke[]) => added.length ? [...previous, ...added] : previous;
    }
    const operationId = generateId();
    return (previous: CanvasDoodleStroke[]) => {
        let changed = false;
        const next = previous.flatMap((stroke, strokeIndex) => {
            const parts = eraserSplitStroke(stroke.points, draft.points, eraserWidth / 2);
            if (parts.length === 1 && parts[0].length === stroke.points.length && parts[0].every((p, i) => p === stroke.points[i])) return [stroke];
            changed = true;
            return parts.filter(part => part.length >= 2).map((points, index) => ({
                // Do not embed the old ID: repeated erasing must not grow an ancestry chain.
                ...stroke, id: `${operationId}:${strokeIndex}:${index}`, points,
            }));
        });
        return changed ? next : previous;
    };
}
