import { afterEach, describe, expect, it } from 'vitest';
import {
    canvasPointerEventToWorld,
    getCachedCanvasClientRect,
    getCachedCanvasClientSize,
    getEffectiveCanvasDpr,
    invalidateCachedCanvasClientRect,
    MAX_CANVAS_DPR,
    setCachedCanvasClientRect,
    snapToDevicePixels,
} from '../canvasRenderScale';

function fakeCanvasEl(connected = true): HTMLElement {
    return {
        isConnected: connected,
        getBoundingClientRect: () => {
            throw new Error('layout read');
        },
        offsetWidth: 800,
        offsetHeight: 600,
    } as unknown as HTMLElement;
}

describe('canvasPointerEventToWorld client rect cache', () => {
    afterEach(() => {
        invalidateCachedCanvasClientRect();
    });

    it('converts from the cached rect without getBoundingClientRect', () => {
        const el = fakeCanvasEl();
        setCachedCanvasClientRect(el, { left: 10, top: 20, width: 800, height: 600 });
        const world = canvasPointerEventToWorld(10, 20, { x: 0, y: 0, zoom: 1 }, el);
        expect(world).toEqual({ x: 0, y: 0 });
    });

    it('returns null on cache miss when allowLayoutRead is false', () => {
        const el = fakeCanvasEl();
        expect(
            canvasPointerEventToWorld(10, 20, { x: 0, y: 0, zoom: 1 }, el, {
                allowLayoutRead: false,
            }),
        ).toBeNull();
    });

    it('reads canvas size from the cache without getBoundingClientRect', () => {
        const el = fakeCanvasEl();
        setCachedCanvasClientRect(el, { left: 10, top: 20, width: 800, height: 600 });
        expect(getCachedCanvasClientSize(el)).toEqual({ width: 800, height: 600 });
    });

    it('drops the cache when the source element is disconnected', () => {
        const el = fakeCanvasEl(false);
        setCachedCanvasClientRect(el, { left: 0, top: 0, width: 800, height: 600 });
        expect(getCachedCanvasClientRect(el)).toBeNull();
        expect(
            canvasPointerEventToWorld(0, 0, { x: 0, y: 0, zoom: 1 }, el, {
                allowLayoutRead: false,
            }),
        ).toBeNull();
    });
});

describe('canvas DPR sharpness helpers', () => {
    it('caps effective canvas DPR at 2', () => {
        expect(MAX_CANVAS_DPR).toBe(2);
        expect(getEffectiveCanvasDpr()).toBeLessThanOrEqual(MAX_CANVAS_DPR);
    });

    it('snaps values onto the device-pixel grid', () => {
        expect(snapToDevicePixels(10.4, 2)).toBe(10.5);
        expect(snapToDevicePixels(10.2, 1)).toBe(10);
    });
});
