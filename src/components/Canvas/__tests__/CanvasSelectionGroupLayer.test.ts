import { describe, expect, it } from 'vitest';
import {
    getCanvasFocusRippleGeometry,
    getCanvasSelectionMarqueeStyle,
} from '../CanvasSelectionGroupLayer';

describe('CanvasSelectionGroupLayer helpers', () => {
    it('keeps the focus ripple centered and within the original size limits', () => {
        expect(getCanvasFocusRippleGeometry({ x: 100, y: 40, width: 320, height: 200 })).toEqual({
            left: 260,
            top: 140,
            size: 432,
        });
        expect(getCanvasFocusRippleGeometry({ x: 0, y: 0, width: 800, height: 50 }).size).toBe(600);
        expect(getCanvasFocusRippleGeometry({ x: 0, y: 0, width: 40, height: 30 }).size).toBe(140);
    });

    it('normalizes reverse marquee drag bounds only after direct-DOM selection ends', () => {
        const selection = { startX: 180, startY: 140, endX: 20, endY: 40 };
        expect(getCanvasSelectionMarqueeStyle(selection, true)).toBeUndefined();
        expect(getCanvasSelectionMarqueeStyle(selection, false)).toEqual({
            left: 20,
            top: 40,
            width: 160,
            height: 100,
        });
    });
});
