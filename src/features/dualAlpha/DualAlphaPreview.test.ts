import { describe, expect, it } from 'vitest';
import { zoomDualAlphaPreview } from './DualAlphaPreview';

describe('dual alpha preview zoom', () => {
    it('keeps the image point under the cursor fixed after panning, zooming in and zooming out', () => {
        const camera = { zoom: 2, x: 120, y: -60 }, cursor = { x: 230, y: 150 };
        const enlarged = zoomDualAlphaPreview(camera, cursor, 1.8, .5);
        expect((cursor.x - enlarged.x) / enlarged.zoom).toBeCloseTo((cursor.x - camera.x) / camera.zoom);
        expect((cursor.y - enlarged.y) / enlarged.zoom).toBeCloseTo((cursor.y - camera.y) / camera.zoom);
        const restored = zoomDualAlphaPreview(enlarged, cursor, 1 / 1.8, .5);
        expect(restored.zoom).toBeCloseTo(camera.zoom);
        expect(restored.x).toBeCloseTo(camera.x);
        expect(restored.y).toBeCloseTo(camera.y);
    });

    it('bounds repeated wheel input and includes both fit and actual size for extreme aspect ratios', () => {
        const camera = { zoom: 1, x: 0, y: 0 }, cursor = { x: 0, y: 0 };
        expect(zoomDualAlphaPreview(camera, cursor, 100, .5).zoom).toBe(16);
        expect(zoomDualAlphaPreview(camera, cursor, .001, .5).zoom).toBe(.1);
        expect(zoomDualAlphaPreview({ ...camera, zoom: 100 }, cursor, 1, .01).zoom).toBe(100);
        expect(zoomDualAlphaPreview({ ...camera, zoom: .01 }, cursor, 1, 100).zoom).toBe(.01);
    });
});
