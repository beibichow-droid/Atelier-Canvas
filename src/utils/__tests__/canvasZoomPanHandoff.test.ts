import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bodyClasses = new Set<string>();
const classList = {
    add: (...names: string[]) => names.forEach((name) => bodyClasses.add(name)),
    remove: (...names: string[]) => names.forEach((name) => bodyClasses.delete(name)),
    contains: (name: string) => bodyClasses.has(name),
};

describe('zoom to first pan handoff', () => {
    const world = {
        style: { willChange: '', transform: '' } as CSSStyleDeclaration,
        hasAttribute: () => false,
        setAttribute: vi.fn(),
        removeAttribute: vi.fn(),
    };

    beforeEach(() => {
        vi.useFakeTimers();
        bodyClasses.clear();
        world.style.willChange = '';
        Object.defineProperty(globalThis, 'document', {
            configurable: true,
            value: {
                body: { classList },
                querySelector: (sel: string) => (sel === '.canvas-world' ? world : null),
                getElementById: () => null,
            },
        });
        Object.defineProperty(globalThis, 'window', {
            configurable: true,
            value: {
                setTimeout,
                clearTimeout,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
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
        const { resetCanvasInteracting } = await import('../canvasDragState');
        resetCanvasInteracting({ force: true });
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
        Reflect.deleteProperty(globalThis, 'document');
        Reflect.deleteProperty(globalThis, 'window');
        Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
        Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
    });

    it('does not promote the world layer while zooming', async () => {
        const { setCanvasZooming } = await import('../canvasDragState');
        setCanvasZooming(true);
        expect(world.style.willChange).toBe('');
        setCanvasZooming(false, { skipNotify: true, skipDeferredFlush: true });
        await vi.advanceTimersByTimeAsync(32);
        expect(world.style.willChange).toBe('');
    });
});
