import { describe, expect, it } from 'vitest';
import {
    boxSelectClientDeltaToWorld,
    resolveBoxSelectReleaseClientPoint,
    shouldStartBoxSelectBoundsGroupDrag,
} from '../boxSelectDragPointer';

describe('boxSelectDragPointer', () => {
    it('prefers the last painted mousemove over mouseup so release does not jump', () => {
        expect(
            resolveBoxSelectReleaseClientPoint(
                { x: 100, y: 80 },
                { x: 360, y: 220 },
                { x: 372, y: 228 },
            ),
        ).toEqual({ x: 360, y: 220 });
    });

    it('falls back to the current drag start when no usable move or release point exists', () => {
        expect(
            resolveBoxSelectReleaseClientPoint(
                { x: 140, y: 90 },
                { x: Number.NaN, y: Number.NaN },
                null,
            ),
        ).toEqual({ x: 140, y: 90 });
    });

    it('keeps the screen-to-world scale frozen for the whole drag session', () => {
        expect(
            boxSelectClientDeltaToWorld(
                { x: 100, y: 100 },
                { x: 180, y: 130 },
                { x: 2, y: 2 },
            ),
        ).toEqual({ x: 160, y: 60 });
    });

    it('lets Ctrl/Cmd + left mouse pass through the existing bounds to start a new marquee', () => {
        expect(
            shouldStartBoxSelectBoundsGroupDrag({
                button: 0,
                ctrlKey: true,
                metaKey: false,
            }),
        ).toBe(false);
        expect(
            shouldStartBoxSelectBoundsGroupDrag({
                button: 0,
                ctrlKey: false,
                metaKey: true,
            }),
        ).toBe(false);
    });

    it('still starts a group drag for an unmodified left mouse press', () => {
        expect(
            shouldStartBoxSelectBoundsGroupDrag({
                button: 0,
                ctrlKey: false,
                metaKey: false,
            }),
        ).toBe(true);
    });
});
