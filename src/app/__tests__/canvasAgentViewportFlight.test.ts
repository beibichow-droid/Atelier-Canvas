import { describe, expect, it, vi } from 'vitest';
import { createCanvasAgentViewportFlight } from '../canvasAgent/canvasAgentViewportFlight';
import type { ViewState } from '../../types';

describe('canvas agent viewport flight', () => {
    it('coalesces burst focuses into one flight of the last target', () => {
        const timers: Array<{ id: number; callback: () => void }> = [];
        let nextId = 1;
        const start = vi.fn();
        const fly = createCanvasAgentViewportFlight({
            getView: () => ({ x: 0, y: 0, zoom: 1 }),
            start,
            isInteracting: () => false,
            setTimer: (callback) => {
                const id = nextId++;
                timers.push({ id, callback });
                return id;
            },
            clearTimer: (id) => {
                const index = timers.findIndex((timer) => timer.id === id);
                if (index >= 0) timers.splice(index, 1);
            },
        });
        fly({ x: 10, y: 10, zoom: 1 });
        fly({ x: 40, y: 80, zoom: 1.2 });
        expect(timers).toHaveLength(1);
        timers[0].callback();
        expect(start).toHaveBeenCalledOnce();
        expect(start).toHaveBeenCalledWith({ x: 40, y: 80, zoom: 1.2 }, 600);
    });

    it('skips a no-op when the camera is already there and retries after interaction', () => {
        let view: ViewState = { x: 0, y: 0, zoom: 1 };
        let interacting = true;
        const timers: Array<() => void> = [];
        const start = vi.fn();
        const fly = createCanvasAgentViewportFlight({
            getView: () => view,
            start,
            isInteracting: () => interacting,
            setTimer: (callback) => {
                timers.push(callback);
                return timers.length;
            },
            clearTimer: () => undefined,
        });
        fly({ x: 12, y: 24, zoom: 1 });
        timers.shift()?.();
        expect(start).not.toHaveBeenCalled();
        expect(timers).toHaveLength(1);
        interacting = false;
        timers.shift()?.();
        expect(start).toHaveBeenCalledOnce();
        view = { x: 12, y: 24, zoom: 1 };
        fly({ x: 12, y: 24, zoom: 1 });
        timers.shift()?.();
        expect(start).toHaveBeenCalledOnce();
    });
});
