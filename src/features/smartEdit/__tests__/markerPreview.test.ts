import { describe, expect, it } from 'vitest';
import {
    computePreviewFrame,
    computePreviewMarkerLayout,
    MARKER_PREVIEW_HEIGHT,
    MARKER_PREVIEW_WIDTH,
} from '../markerPreview';

describe('smart edit marker preview', () => {
    it('fits the full image before zoom', () => {
        const frame = computePreviewFrame(
            { mode: 'point', x: 100, y: 80, width: 0, height: 0 },
            { width: 1000, height: 1000 },
            false,
        );
        expect(frame.source).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
        expect(frame.target.width).toBeLessThanOrEqual(MARKER_PREVIEW_WIDTH);
        expect(frame.target.height).toBeLessThanOrEqual(MARKER_PREVIEW_HEIGHT);
    });

    it('centers a point crop after zoom and pins the point', () => {
        const marker = { mode: 'point' as const, x: 310, y: 200, width: 0, height: 0 };
        const frame = computePreviewFrame(marker, { width: 1000, height: 1000 }, true);
        expect(frame.target).toEqual({
            x: 0,
            y: 0,
            width: MARKER_PREVIEW_WIDTH,
            height: MARKER_PREVIEW_HEIGHT,
        });
        const layout = computePreviewMarkerLayout(marker, frame);
        expect(layout.mode).toBe('point');
        if (layout.mode === 'point') {
            expect(layout.point.x).toBeGreaterThan(0);
            expect(layout.point.y).toBeGreaterThan(0);
        }
    });

    it('keeps a bbox fully visible and pins the bottom-right', () => {
        const marker = { mode: 'bbox' as const, x: 100, y: 80, width: 200, height: 120 };
        const frame = computePreviewFrame(marker, { width: 1000, height: 1000 }, true);
        const layout = computePreviewMarkerLayout(marker, frame);
        expect(layout.mode).toBe('box');
        if (layout.mode === 'box') {
            expect(layout.pinPoint.x).toBeCloseTo(layout.bounds.x + layout.bounds.width);
            expect(layout.pinPoint.y).toBeCloseTo(layout.bounds.y + layout.bounds.height);
        }
    });
});
