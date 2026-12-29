import { describe, expect, it } from 'vitest';
import {
    areCanvasViewsEquivalent,
    normalizeCanvasView,
    resolveCanvasViewportBarZoom,
} from '../useCanvasInteractionController';

describe('canvas interaction controller view helpers', () => {
    it('preserves finite floating-point precision used by the DOM transform', () => {
        expect(normalizeCanvasView({ x: 10.126, y: -20.555, zoom: 1.234567 })).toEqual({
            x: 10.126,
            y: -20.555,
            zoom: 1.234567,
        });
    });

    it('replaces non-finite coordinates with safe transform defaults', () => {
        expect(normalizeCanvasView({ x: Number.NaN, y: Infinity, zoom: Number.NaN })).toEqual({
            x: 0,
            y: 0,
            zoom: 1,
        });
    });

    it('suppresses React catch-up commits inside the visual tolerance', () => {
        expect(areCanvasViewsEquivalent(
            { x: 10, y: 20, zoom: 1 },
            { x: 10.5, y: 19.5, zoom: 1.0001 },
        )).toBe(true);
    });

    it('detects meaningful pan and zoom changes', () => {
        expect(areCanvasViewsEquivalent(
            { x: 10, y: 20, zoom: 1 },
            { x: 10.51, y: 20, zoom: 1 },
        )).toBe(false);
        expect(areCanvasViewsEquivalent(
            { x: 10, y: 20, zoom: 1 },
            { x: 10, y: 20, zoom: 1.0002 },
        )).toBe(false);
    });

    it('keeps the viewport world center fixed when zooming from the toolbar', () => {
        expect(resolveCanvasViewportBarZoom(
            { x: 100, y: 50, zoom: 1 },
            2,
            { width: 1000, height: 600 },
        )).toEqual({ x: -300, y: -200, zoom: 2 });
    });

    it('returns the same reference when toolbar zoom has no meaningful change', () => {
        const view = { x: 100, y: 50, zoom: 1 };
        expect(resolveCanvasViewportBarZoom(view, 1.00001, { width: 1000, height: 600 })).toBe(view);
    });
});
