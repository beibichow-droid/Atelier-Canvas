import { describe, expect, it } from 'vitest';
import {
    applyTrackpadPinch,
    applyTrackpadWheel,
    panCanvasView,
    trackpadDistance,
    trackpadMidpoint,
    zoomCanvasViewAtOrigin,
    zoomCanvasViewAtViewportCenter,
} from '../canvasTrackpadGestures';

describe('canvas trackpad gestures', () => {
    it('pans one-to-one like blank canvas drag', () => {
        expect(panCanvasView({ x: 10, y: -4, zoom: 1 }, 12, -8)).toEqual({
            x: 22,
            y: -12,
            zoom: 1,
        });
    });

    it('keeps the origin world point stable when zooming', () => {
        const view = { x: 100, y: 40, zoom: 1 };
        const next = zoomCanvasViewAtOrigin(view, 2, 200, 120);
        expect(next.zoom).toBe(2);
        expect((200 - next.x) / next.zoom).toBeCloseTo((200 - view.x) / view.zoom, 5);
        expect((120 - next.y) / next.zoom).toBeCloseTo((120 - view.y) / view.zoom, 5);
    });

    it('zooms around the viewport center', () => {
        const view = { x: 40, y: 20, zoom: 1 };
        const next = zoomCanvasViewAtViewportCenter(view, 0.5, 800, 600);
        expect(next.zoom).toBe(0.5);
        expect((400 - next.x) / next.zoom).toBeCloseTo((400 - view.x) / view.zoom, 5);
        expect((300 - next.y) / next.zoom).toBeCloseTo((300 - view.y) / view.zoom, 5);
    });

    it('pinches: pans by midpoint and scales around viewport center', () => {
        const view = { x: 0, y: 0, zoom: 1 };
        const next = applyTrackpadPinch(view, 10, -6, 1.1, {
            zoomLocked: false,
            viewportWidth: 800,
            viewportHeight: 600,
        });
        expect(next.x).not.toBe(10);
        expect(next.zoom).toBeCloseTo(1.1, 4);
    });

    it('ignores pinch scale when zoom is locked', () => {
        const view = { x: 3, y: 4, zoom: 1 };
        expect(
            applyTrackpadPinch(view, 8, -2, 1.4, {
                zoomLocked: true,
                viewportWidth: 800,
                viewportHeight: 600,
            }),
        ).toEqual({ x: 11, y: 2, zoom: 1 });
    });

    it('maps wheel to vertical pan when zoom is locked', () => {
        expect(
            applyTrackpadWheel({ x: 0, y: 10, zoom: 1 }, 40, {
                zoomLocked: true,
                viewportWidth: 800,
                viewportHeight: 600,
            }),
        ).toEqual({ x: 0, y: -30, zoom: 1 });
    });

    it('computes midpoint and distance', () => {
        expect(trackpadMidpoint([{ x: 0, y: 0 }, { x: 10, y: 4 }])).toEqual({ x: 5, y: 2 });
        expect(trackpadDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    });
});
