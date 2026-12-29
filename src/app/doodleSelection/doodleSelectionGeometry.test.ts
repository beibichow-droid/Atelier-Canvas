import { describe, expect, it } from 'vitest';
import type { CanvasDoodleStroke } from '../canvasDoodle';
import { selectionBoundsForIds } from './doodleSelectionGeometry';

function stroke(id: string, x: number): CanvasDoodleStroke {
    return {
        id,
        color: '#000',
        width: 2,
        points: [{ x, y: 0 }, { x: x + 10, y: 10 }],
    };
}

describe('selectionBoundsForIds', () => {
    it('returns null when nothing is selected', () => {
        expect(selectionBoundsForIds([stroke('a', 0)], [])).toBeNull();
    });

    it('unions only the selected strokes', () => {
        const bounds = selectionBoundsForIds(
            [stroke('a', 0), stroke('b', 100), stroke('c', 400)],
            ['a', 'c'],
        );
        expect(bounds).not.toBeNull();
        expect(bounds!.minX).toBeLessThan(bounds!.maxX);
        expect(bounds!.minX).toBeLessThan(50);
        expect(bounds!.maxX).toBeGreaterThan(400);
    });
});
