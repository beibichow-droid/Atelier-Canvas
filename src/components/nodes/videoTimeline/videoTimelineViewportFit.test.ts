import { describe, expect, it } from 'vitest';
import { resolveVideoTimelineFitView } from './videoTimelineViewportFit';

describe('video timeline viewport fit', () => {
    it('centers a portrait preview and timeline without changing node geometry', () => {
        const node = { x: 1608, y: 627, width: 700, height: 86 };
        const result = resolveVideoTimelineFitView({
            node,
            viewportWidth: 2560,
            viewportHeight: 1313,
            aspectRatio: 9 / 16,
            previewWidthRatio: 0.55,
        });

        expect(result.zoom).toBe(1);
        expect(node).toEqual({ x: 1608, y: 627, width: 700, height: 86 });
        expect(result.x + (node.x + node.width / 2) * result.zoom).toBeCloseTo(1280, 5);
    });

    it('downscales the combined player and timeline when the viewport is short', () => {
        const result = resolveVideoTimelineFitView({
            node: { x: 0, y: 800, width: 900, height: 86 },
            viewportWidth: 1280,
            viewportHeight: 720,
            aspectRatio: 9 / 16,
            previewWidthRatio: 0.55,
        });

        expect(result.zoom).toBeLessThan(1);
        expect(result.zoom).toBeGreaterThan(0.05);
    });
});
