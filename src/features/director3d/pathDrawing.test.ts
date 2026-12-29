import { describe, expect, it } from 'vitest';
import { advanceDraft, applyObjectPathGesture, applyPathGesture, canAdvance, canConfirmObjectPath, initialDraft, initialObjectDraft, controlPointsFrom } from './pathDrawing';

describe('pathDrawing', () => {
    it('starts free mode on the look-at path', () => {
        expect(initialDraft('free').step).toBe('draw_target');
        expect(initialDraft('fixed_camera').step).toBe('place');
    });

    it('adds lifted points and advances to review', () => {
        let draft = initialDraft('fixed_target');
        draft = applyPathGesture(draft, { type: 'up', ground: [1, 0, 2], clientY: 100, startClientY: 196 });
        expect(draft.targetPoints[0][1]).toBeCloseTo(2);
        expect(canAdvance(draft)).toBe(true);
        draft = advanceDraft(draft);
        expect(draft.step).toBe('draw_camera');
        draft = applyPathGesture(draft, { type: 'up', ground: [0, 0, 0], clientY: 200, startClientY: 200 });
        draft = applyPathGesture(draft, { type: 'up', ground: [2, 0, 0], clientY: 200, startClientY: 200 });
        expect(canAdvance(draft)).toBe(true);
        draft = advanceDraft(draft);
        expect(draft.step).toBe('review');
    });

    it('collects object move points', () => {
        let draft = initialObjectDraft('car-1');
        draft = applyObjectPathGesture(draft, { type: 'up', ground: [0, 0, 0], clientY: 200, startClientY: 200 });
        draft = applyObjectPathGesture(draft, { type: 'up', ground: [2, 0, 0], clientY: 200, startClientY: 200 });
        expect(canConfirmObjectPath(draft)).toBe(true);
        expect(draft.points).toHaveLength(2);
    });

    it('reduces a baked path to a few control points keeping both ends', () => {
        const baked = Array.from({ length: 49 }, (_, i) => [i / 4, 1.6, 0] as [number, number, number]);
        const points = controlPointsFrom([...baked, baked[48]], 8);
        expect(points).toHaveLength(8);
        expect(points[0]).toEqual([0, 1.6, 0]);
        expect(points[7]).toEqual([12, 1.6, 0]);
        expect(controlPointsFrom([[0, 0, 0], [0, 0, 0], [1, 0, 0]])).toEqual([[0, 0, 0], [1, 0, 0]]);
    });
});
