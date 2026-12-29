import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const bodyClasses = new Set<string>();
const classList = {
    add: (...names: string[]) => names.forEach((name) => bodyClasses.add(name)),
    remove: (...names: string[]) => names.forEach((name) => bodyClasses.delete(name)),
    contains: (name: string) => bodyClasses.has(name),
};

beforeEach(() => {
    vi.useFakeTimers();
    bodyClasses.clear();
    Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: { body: { classList }, querySelector: () => null },
    });
    Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
            setTimeout,
            clearTimeout,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
            innerWidth: 1920,
            innerHeight: 1080,
            devicePixelRatio: 1,
        },
    });
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
        configurable: true,
        value: (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16),
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
        configurable: true,
        value: (id: number) => clearTimeout(id),
    });
});

afterEach(async () => {
    const { resetCanvasInteracting } = await import('../../../utils/canvasDragState');
    resetCanvasInteracting({ force: true });
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
});

describe('download gesture yield', () => {
    it('applies download progress immediately when the canvas is idle', async () => {
        const { publishDownloadCanvasProgress } = await import('../downloadGestureYield');
        const apply = vi.fn();
        publishDownloadCanvasProgress(apply);
        expect(apply).toHaveBeenCalledOnce();
    });

    it('defers download progress until the pan/zoom gesture ends', async () => {
        const { beginCanvasInteracting, endCanvasInteracting } = await import('../../../utils/canvasDragState');
        const { publishDownloadCanvasProgress } = await import('../downloadGestureYield');
        const apply = vi.fn();
        beginCanvasInteracting();
        publishDownloadCanvasProgress(apply);
        expect(apply).not.toHaveBeenCalled();
        endCanvasInteracting();
        await vi.advanceTimersByTimeAsync(160);
        expect(apply).toHaveBeenCalledOnce();
    });

    it('waits for the current canvas gesture before the next download decode', async () => {
        const { beginCanvasInteracting, endCanvasInteracting } = await import('../../../utils/canvasDragState');
        const { waitForDownloadCanvasGestureIdle } = await import('../downloadGestureYield');
        beginCanvasInteracting();
        let resumed = false;
        const waiting = waitForDownloadCanvasGestureIdle().then(() => {
            resumed = true;
        });
        await vi.advanceTimersByTimeAsync(100);
        expect(resumed).toBe(false);
        endCanvasInteracting();
        await vi.advanceTimersByTimeAsync(160);
        await waiting;
        expect(resumed).toBe(true);
    });

    it('download host yields to gestures and does not Context the canvas', () => {
        const source = readFileSync(resolve(__dirname, '../../../hooks/useNodeOperations.ts'), 'utf8');
        expect(source).toContain('publishDownloadCanvasProgress');
        expect(source).toContain('waitForDownloadCanvasGestureIdle');
        expect(source).not.toContain('createContext');
        expect(source).not.toContain("from '../App'");
    });
});
