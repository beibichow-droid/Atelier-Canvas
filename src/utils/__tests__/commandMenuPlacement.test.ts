import { describe, expect, it } from 'vitest';
import { clampCommandMenuToViewport } from '../commandMenuPlacement';

describe('clampCommandMenuToViewport', () => {
    it('keeps the menu at the pointer when it fits down-right', () => {
        expect(clampCommandMenuToViewport({
            anchorX: 120,
            anchorY: 80,
            menuWidth: 232,
            menuHeight: 280,
            viewportWidth: 1280,
            viewportHeight: 720,
        })).toEqual({
            left: 120,
            top: 80,
            maxHeight: 696,
            transformOrigin: '0px 0px',
        });
    });

    it('flips left and up when the pointer is near the bottom-right corner', () => {
        const placement = clampCommandMenuToViewport({
            anchorX: 1240,
            anchorY: 680,
            menuWidth: 232,
            menuHeight: 280,
            viewportWidth: 1280,
            viewportHeight: 720,
        });
        expect(placement.left).toBe(1008);
        expect(placement.top).toBe(400);
        expect(placement.transformOrigin).toBe('232px 280px');
    });

    it('clamps into the gutter when the menu cannot fully flip', () => {
        const placement = clampCommandMenuToViewport({
            anchorX: 40,
            anchorY: 40,
            menuWidth: 400,
            menuHeight: 800,
            viewportWidth: 360,
            viewportHeight: 200,
            gutter: 12,
        });
        expect(placement.left).toBe(12);
        expect(placement.top).toBe(12);
        expect(placement.maxHeight).toBe(176);
        expect(placement.transformOrigin).toBe('28px 28px');
    });
});
