import { afterEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ pan: false, zoom: false, listeners: new Set<() => void>() }));
vi.mock('../canvasDragState', () => ({
    getCanvasPanning: () => state.pan,
    getCanvasZooming: () => state.zoom,
    subscribeCanvasPanActivity: (listener: () => void) => { state.listeners.add(listener); listener(); return () => state.listeners.delete(listener); },
    subscribeCanvasZoomActivity: (listener: () => void) => { state.listeners.add(listener); listener(); return () => state.listeners.delete(listener); },
}));
import { registerQiaodoumayiStarFieldClient } from '../qiaodoumayiStarfield';

afterEach(() => { vi.unstubAllGlobals(); state.pan = state.zoom = false; });

it('共享动画在手势中停帧，交接不恢复，结束后从原进度继续', () => {
    let nextId = 0;
    const frames = new Map<number, FrameRequestCallback>();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++nextId, callback); return nextId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const draw = vi.fn(), lateDraw = vi.fn();
    const stop = registerQiaodoumayiStarFieldClient(draw, 100);
    const tick = (time: number) => { const pending = [...frames.values()]; frames.clear(); pending.forEach(cb => cb(time)); };
    tick(0); tick(16);
    expect(draw).toHaveBeenLastCalledWith(116);
    state.pan = true; state.listeners.forEach(cb => cb());
    expect(frames.size).toBe(0);
    const stopLate = registerQiaodoumayiStarFieldClient(lateDraw, 200);
    expect(lateDraw).toHaveBeenCalledExactlyOnceWith(200);
    state.zoom = true; state.pan = false; state.listeners.forEach(cb => cb());
    expect(frames.size).toBe(0);
    state.zoom = false; state.listeners.forEach(cb => cb());
    tick(2000);
    expect(draw).toHaveBeenLastCalledWith(116);
    stop(); stopLate();
    expect(frames.size).toBe(0);
    expect(state.listeners.size).toBe(0);
});
