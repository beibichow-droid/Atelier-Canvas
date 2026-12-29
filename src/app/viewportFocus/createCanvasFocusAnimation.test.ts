import { expect, it, vi } from 'vitest';
import { createCanvasFocusAnimation } from './createCanvasFocusAnimation';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import type { ViewState } from '../../types';
function fixture() {
    const document = createGenerationDocumentSession(); document.replace('p', false);
    let value: ViewState = { x: 0, y: 0, zoom: 1 }, id = 0;
    const view = { current: value }, callbacks: Array<(time: number) => void> = [], writes: Array<() => void> = [];
    const setView = vi.fn((update: ViewState | ((before: ViewState) => ViewState)) => {
        writes.push(() => { value = typeof update === 'function' ? update(value) : update; }); });
    const cancel = vi.fn();
    const animation = createCanvasFocusAnimation(() => ({ document, view, setView, now: () => 0,
        request: cb => { callbacks.push(cb); return id++; }, cancel }));
    animation.activate(); document.subscribe(animation.cancel);
    return { animation, document, view, callbacks, setView, cancel, get value() { return value; }, flush() { while (writes.length) writes.shift()!(); } };
}
it('jumps immediately when duration is 0', () => {
    const f = fixture();
    f.animation.start({ x: 40, y: 80, zoom: 1.5 }, 0);
    expect(f.callbacks).toHaveLength(0);
    f.flush();
    expect(f.value).toEqual({ x: 40, y: 80, zoom: 1.5 });
});
it('skips rAF when the camera is already on the target', () => {
    const f = fixture();
    f.animation.start({ x: 0, y: 0, zoom: 1 });
    expect(f.callbacks).toHaveLength(0);
    expect(f.setView).not.toHaveBeenCalled();
});
it('keeps 380ms cubic interpolation and commits the final frame exactly once', () => {
    const f = fixture(); f.animation.start({ x: 100, y: 200, zoom: 2 });
    f.callbacks[0](190); f.flush(); expect(f.value).toEqual({ x: 50, y: 100, zoom: 1.5 });
    f.callbacks[1](380); f.flush(); expect(f.value).toEqual({ x: 100, y: 200, zoom: 2 }); expect(f.setView).toHaveBeenCalledTimes(2);
});
it.each(['new-focus', 'cancel', 'switch', 'unmount'] as const)('%s rejects old callbacks including frame ID zero', mode => {
    const f = fixture(); f.animation.start({ x: 100, y: 200, zoom: 2 }); const old = f.callbacks[0];
    if (mode === 'new-focus') f.animation.start({ x: 400, y: 400, zoom: 1 });
    if (mode === 'cancel') f.animation.cancel(); if (mode === 'switch') f.document.replace('next', false); if (mode === 'unmount') f.animation.dispose();
    old(200); f.flush(); expect(f.value).toEqual({ x: 0, y: 0, zoom: 1 }); expect(f.cancel).toHaveBeenCalledWith(0);
});
it('switch before React consumes a queued frame rejects that state write', () => {
    const f = fixture(); f.animation.start({ x: 100, y: 200, zoom: 2 }); f.callbacks[0](190);
    f.document.replace('next', false); f.flush(); expect(f.value).toEqual({ x: 0, y: 0, zoom: 1 });
});
