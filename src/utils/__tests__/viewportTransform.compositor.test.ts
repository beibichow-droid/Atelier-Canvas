import { describe, expect, it } from 'vitest';
import {
    formatViewportTransform,
    primeCanvasWorldCompositor,
    releaseCanvasWorldCompositor,
} from '../viewportTransform';
import { shouldPrimeCanvasWorldCompositorOnPan } from '../../app/canvasInteraction/canvasPanPolicy';

describe('canvas-world compositor prime/release', () => {
    it('formats the world transform with translate plus scale, without a 3d layer', () => {
        expect(formatViewportTransform({ x: 12.5, y: -8, zoom: 1.25 }).transform)
            .toBe('translate(13px, -8px) scale(1.25)');
    });

    it('primes and releases will-change on the given element', () => {
        const el = { style: { willChange: '' } } as HTMLElement;
        primeCanvasWorldCompositor(el);
        expect(el.style.willChange).toBe('transform');
        releaseCanvasWorldCompositor(el);
        expect(el.style.willChange).toBe('');
    });

    it('primes world compositor for mid/far zoom or dense near-zoom pans without priming sparse or extreme zoom-in', () => {
        expect(shouldPrimeCanvasWorldCompositorOnPan({ zoom: 0.35, visibleNodeCount: 4 })).toBe(true);
        expect(shouldPrimeCanvasWorldCompositorOnPan({ zoom: 0.5, visibleNodeCount: 52 })).toBe(true);
        expect(shouldPrimeCanvasWorldCompositorOnPan({ zoom: 0.75, visibleNodeCount: 1 })).toBe(true);
        expect(shouldPrimeCanvasWorldCompositorOnPan({ zoom: 1.0, visibleNodeCount: 20 })).toBe(true);
        expect(shouldPrimeCanvasWorldCompositorOnPan({ zoom: 1.0, visibleNodeCount: 5 })).toBe(false);
        expect(shouldPrimeCanvasWorldCompositorOnPan({ zoom: 2.0, visibleNodeCount: 52 })).toBe(false);
        expect(shouldPrimeCanvasWorldCompositorOnPan({ zoom: 0, visibleNodeCount: 52 })).toBe(false);
    });
});
