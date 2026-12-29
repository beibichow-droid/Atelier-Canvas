import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CANVAS_NODE_DRAG_RELEASE_SETTLE_MS,
    clearCanvasNodeDragLivePositions,
    getCanvasNodeDragLivePosition,
    hasCanvasNodeDragLivePositions,
    settleCanvasNodeDragLivePositions,
    setCanvasNodeDragLivePosition,
} from '../canvasNodeDragLive';
import { syncNodesTransformToPositions } from '../boxSelectDragChrome';

describe('canvasNodeDragLive', () => {
    it('cancels release timers and clears only its own session on project replacement/unmount', () => {
        vi.useFakeTimers();
        setCanvasNodeDragLivePosition('a', 50, 60);
        const sync = vi.fn(), cancel = settleCanvasNodeDragLivePositions(['a'], sync);
        vi.advanceTimersByTime(1);
        cancel(); vi.runAllTimers();
        expect(sync).not.toHaveBeenCalled(); expect(hasCanvasNodeDragLivePositions()).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
    });
    it('a stale cancellation handle cannot erase the next gesture live positions', () => {
        vi.useFakeTimers();
        setCanvasNodeDragLivePosition('a', 50, 60);
        const cancel = settleCanvasNodeDragLivePositions(['a'], vi.fn());
        clearCanvasNodeDragLivePositions(); setCanvasNodeDragLivePosition('a', 800, 900);
        cancel(); vi.runAllTimers();
        expect(getCanvasNodeDragLivePosition('a')).toEqual({ x: 800, y: 900 });
    });
    it('clears live protection even if the final reassertion throws', () => {
        vi.useFakeTimers(); setCanvasNodeDragLivePosition('a', 50, 60);
        settleCanvasNodeDragLivePositions(['a'], () => { throw new Error('test'); });
        expect(() => vi.runAllTimers()).toThrow('test'); expect(hasCanvasNodeDragLivePositions()).toBe(false);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        clearCanvasNodeDragLivePositions();
    });

    it('keeps the latest world position available across renders', () => {
        setCanvasNodeDragLivePosition('image-node', 120, 240);
        setCanvasNodeDragLivePosition('image-node', 180, 300);

        expect(getCanvasNodeDragLivePosition('image-node')).toEqual({ x: 180, y: 300 });
        expect(hasCanvasNodeDragLivePositions()).toBe(true);
    });

    it('clears positions when the drag session ends', () => {
        setCanvasNodeDragLivePosition('video-node', 40, 80);
        clearCanvasNodeDragLivePositions();

        expect(getCanvasNodeDragLivePosition('video-node')).toBeNull();
        expect(hasCanvasNodeDragLivePositions()).toBe(false);
    });

    it('reports live protection while release settle still holds positions', () => {
        vi.useFakeTimers();
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
            frames.push(callback);
            return frames.length;
        });
        setCanvasNodeDragLivePosition('image-node', 320, 180);
        settleCanvasNodeDragLivePositions(['image-node'], () => undefined);

        expect(hasCanvasNodeDragLivePositions()).toBe(true);
        frames.shift()?.(0);
        frames.shift()?.(16);
        expect(hasCanvasNodeDragLivePositions()).toBe(true);
        vi.advanceTimersByTime(CANVAS_NODE_DRAG_RELEASE_SETTLE_MS);
        expect(hasCanvasNodeDragLivePositions()).toBe(false);
    });

    it('keeps release positions through the post-interaction settle window', () => {
        vi.useFakeTimers();
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
            frames.push(callback);
            return frames.length;
        });
        const sync = vi.fn();
        setCanvasNodeDragLivePosition('image-node', 320, 180);

        settleCanvasNodeDragLivePositions(['image-node'], sync);
        expect(getCanvasNodeDragLivePosition('image-node')).toEqual({ x: 320, y: 180 });

        frames.shift()?.(0);
        expect(sync).not.toHaveBeenCalled();
        expect(getCanvasNodeDragLivePosition('image-node')).not.toBeNull();

        frames.shift()?.(16);
        expect(sync).not.toHaveBeenCalled();
        expect(getCanvasNodeDragLivePosition('image-node')).not.toBeNull();

        vi.advanceTimersByTime(CANVAS_NODE_DRAG_RELEASE_SETTLE_MS - 1);
        expect(sync).not.toHaveBeenCalled();
        expect(getCanvasNodeDragLivePosition('image-node')).not.toBeNull();

        vi.advanceTimersByTime(1);
        expect(sync).toHaveBeenCalledOnce();
        expect(getCanvasNodeDragLivePosition('image-node')).toBeNull();
    });

    it('does not let an old release clear a new drag session', () => {
        vi.useFakeTimers();
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
            frames.push(callback);
            return frames.length;
        });
        const sync = vi.fn();
        setCanvasNodeDragLivePosition('image-node', 100, 100);
        settleCanvasNodeDragLivePositions(['image-node'], sync);

        clearCanvasNodeDragLivePositions();
        setCanvasNodeDragLivePosition('image-node', 500, 500);
        frames.shift()?.(0);
        frames.shift()?.(16);
        vi.advanceTimersByTime(CANVAS_NODE_DRAG_RELEASE_SETTLE_MS);

        expect(sync).not.toHaveBeenCalled();
        expect(getCanvasNodeDragLivePosition('image-node')).toEqual({ x: 500, y: 500 });
    });

    it('reasserts the confirmed release position instead of a stale node snapshot', () => {
        const element = {
            style: { transform: '', willChange: 'transform' },
            classList: { remove: vi.fn() },
        };
        vi.stubGlobal('document', {
            querySelector: vi.fn(() => element),
        });

        syncNodesTransformToPositions(
            new Map([['image-node', { x: 640, y: 360 }]]),
        );

        expect(element.style.transform).toBe('translate3d(640px, 360px, 0)');
        expect(element.style.willChange).toBe('');
        expect(element.classList.remove).toHaveBeenCalledWith('node-dragging-self');
    });
});
