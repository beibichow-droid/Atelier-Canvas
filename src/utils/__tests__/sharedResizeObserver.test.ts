import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteCanvasWindowResize, resetCanvasWindowResizeForTests } from '../canvasWindowResize';

const updateNodeSizeCache = vi.fn();

vi.mock('../../hooks/useEdgeSystem', () => ({ updateNodeSizeCache }));

type ResizeObserverCallbackForTest = ConstructorParameters<typeof ResizeObserver>[0];

let resizeCallback: ResizeObserverCallbackForTest | null = null;
const observe = vi.fn();
const unobserve = vi.fn();

class ResizeObserverMock {
    constructor(callback: ResizeObserverCallbackForTest) {
        resizeCallback = callback;
    }

    observe = observe;
    unobserve = unobserve;
    disconnect = vi.fn();
}

const registeredElements: Element[] = [];

function createElement(width: number, height: number): HTMLElement {
    const element = { offsetWidth: width, offsetHeight: height } as HTMLElement;
    registeredElements.push(element);
    return element;
}

function notifyResize(...elements: HTMLElement[]): void {
    const entries = elements.map((target) => ({
        target,
        contentRect: { width: target.offsetWidth, height: target.offsetHeight },
    })) as ResizeObserverEntry[];
    resizeCallback?.(entries, {} as ResizeObserver);
}

describe('sharedResizeObserver', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.clearAllMocks();
        Object.defineProperty(globalThis, 'ResizeObserver', {
            configurable: true,
            value: ResizeObserverMock,
        });
    });

    afterEach(async () => {
        const { unregisterSharedResizeObserver } = await import('../sharedResizeObserver');
        for (const element of registeredElements.splice(0)) {
            unregisterSharedResizeObserver(element);
        }
        resetCanvasWindowResizeForTests();
        vi.runOnlyPendingTimers();
        vi.useRealTimers();
    });

    it('does not read node size while the window size is still changing', async () => {
        const { registerSharedResizeObserver } = await import('../sharedResizeObserver');
        const element = createElement(400, 240);
        const onEdgeUpdate = vi.fn();

        registerSharedResizeObserver(element, 'node-window', onEdgeUpdate);
        noteCanvasWindowResize();
        notifyResize(element);

        expect(updateNodeSizeCache).not.toHaveBeenCalled();
        expect(onEdgeUpdate).not.toHaveBeenCalled();

        vi.advanceTimersByTime(200);
        expect(updateNodeSizeCache).not.toHaveBeenCalled();
        expect(onEdgeUpdate).not.toHaveBeenCalled();

        notifyResize(element);
        expect(updateNodeSizeCache).toHaveBeenCalledWith('node-window', 400, 240);
    });

    it('does not rewrite node size while the canvas view is interacting', async () => {
        const { setCanvasPanning } = await import('../canvasDragState');
        const { registerSharedResizeObserver } = await import('../sharedResizeObserver');
        setCanvasPanning(false, { skipNotify: true });
        const element = createElement(400, 240);
        const onEdgeUpdate = vi.fn();

        registerSharedResizeObserver(element, 'node-pan', onEdgeUpdate);
        setCanvasPanning(true, { skipNotify: true });
        notifyResize(element);

        expect(updateNodeSizeCache).not.toHaveBeenCalled();
        expect(onEdgeUpdate).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);

        setCanvasPanning(false, { skipNotify: true });
        notifyResize(element);
        expect(updateNodeSizeCache).toHaveBeenCalledWith('node-pan', 400, 240);
    });

    it('updates size caches immediately and batches edge refreshes into one timer', async () => {
        const { registerSharedResizeObserver } = await import('../sharedResizeObserver');
        const first = createElement(320, 180);
        const second = createElement(640, 360);
        const onEdgeUpdate = vi.fn();

        registerSharedResizeObserver(first, 'node-a', onEdgeUpdate);
        registerSharedResizeObserver(second, 'node-b', onEdgeUpdate);
        notifyResize(first, second);

        expect(updateNodeSizeCache).toHaveBeenCalledTimes(2);
        expect(updateNodeSizeCache).toHaveBeenNthCalledWith(1, 'node-a', 320, 180);
        expect(updateNodeSizeCache).toHaveBeenNthCalledWith(2, 'node-b', 640, 360);
        expect(onEdgeUpdate).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(1);

        vi.advanceTimersByTime(150);

        expect(onEdgeUpdate).toHaveBeenCalledTimes(2);
        expect(onEdgeUpdate).toHaveBeenCalledWith('node-a');
        expect(onEdgeUpdate).toHaveBeenCalledWith('node-b');
    });

    it('uses a trailing batch and refreshes each dirty node only once', async () => {
        const { registerSharedResizeObserver } = await import('../sharedResizeObserver');
        const first = createElement(320, 180);
        const second = createElement(640, 360);
        const onEdgeUpdate = vi.fn();

        registerSharedResizeObserver(first, 'node-a', onEdgeUpdate);
        registerSharedResizeObserver(second, 'node-b', onEdgeUpdate);
        notifyResize(first);
        vi.advanceTimersByTime(100);
        notifyResize(first, second);

        expect(vi.getTimerCount()).toBe(1);
        vi.advanceTimersByTime(149);
        expect(onEdgeUpdate).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);

        expect(onEdgeUpdate).toHaveBeenCalledTimes(2);
        expect(onEdgeUpdate).toHaveBeenCalledWith('node-a');
        expect(onEdgeUpdate).toHaveBeenCalledWith('node-b');
    });

    it('does not let a continuously resizing node delay another settled node', async () => {
        const { registerSharedResizeObserver } = await import('../sharedResizeObserver');
        const changing = createElement(320, 180);
        const settled = createElement(640, 360);
        const onEdgeUpdate = vi.fn();

        registerSharedResizeObserver(changing, 'node-changing', onEdgeUpdate);
        registerSharedResizeObserver(settled, 'node-settled', onEdgeUpdate);
        notifyResize(settled);
        vi.advanceTimersByTime(100);
        notifyResize(changing);
        vi.advanceTimersByTime(50);

        expect(onEdgeUpdate).toHaveBeenCalledTimes(1);
        expect(onEdgeUpdate).toHaveBeenCalledWith('node-settled');
        expect(vi.getTimerCount()).toBe(1);

        vi.advanceTimersByTime(100);
        expect(onEdgeUpdate).toHaveBeenCalledTimes(2);
        expect(onEdgeUpdate).toHaveBeenCalledWith('node-changing');
    });

    it('drops pending refreshes for elements that unmount before the batch flushes', async () => {
        const { registerSharedResizeObserver, unregisterSharedResizeObserver } = await import('../sharedResizeObserver');
        const first = createElement(320, 180);
        const second = createElement(640, 360);
        const onEdgeUpdate = vi.fn();

        registerSharedResizeObserver(first, 'node-a', onEdgeUpdate);
        registerSharedResizeObserver(second, 'node-b', onEdgeUpdate);
        notifyResize(first, second);
        unregisterSharedResizeObserver(second);
        vi.advanceTimersByTime(150);

        expect(onEdgeUpdate).toHaveBeenCalledTimes(1);
        expect(onEdgeUpdate).toHaveBeenCalledWith('node-a');
        expect(unobserve).toHaveBeenCalledWith(second);
    });
});
