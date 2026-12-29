import { afterEach, describe, expect, it } from 'vitest';
import {
    clearCanvasTouchGesture,
    clearCanvasTouchNodeGesture,
    isAnyCanvasTouchGestureActive,
    isTouchCompatibilityMouseEvent,
    markCanvasTouchGesture,
    markCanvasTouchNodeGesture,
    shouldEndNodeDragFromReleasedButtons,
} from '../canvasTouchTarget';

describe('canvasTouchTarget node-drag mouse abort', () => {
    afterEach(() => {
        clearCanvasTouchNodeGesture();
        clearCanvasTouchGesture();
    });

    it('treats sourceCapabilities.firesTouchEvents as a touch compatibility mouse event', () => {
        expect(isTouchCompatibilityMouseEvent({ sourceCapabilities: { firesTouchEvents: true } })).toBe(true);
        expect(isTouchCompatibilityMouseEvent({ sourceCapabilities: { firesTouchEvents: false } })).toBe(false);
        expect(isTouchCompatibilityMouseEvent({})).toBe(false);
    });

    it('does not end a node drag when the primary button is still down', () => {
        expect(shouldEndNodeDragFromReleasedButtons({ buttons: 1 }, false)).toBe(false);
    });

    it('ends a real mouse drag when buttons drops to 0', () => {
        expect(shouldEndNodeDragFromReleasedButtons({ buttons: 0 }, false)).toBe(true);
    });

    it('does not end a touch node drag on compatibility mousemove with buttons 0', () => {
        markCanvasTouchNodeGesture();
        expect(shouldEndNodeDragFromReleasedButtons({ buttons: 0 })).toBe(false);
        expect(
            shouldEndNodeDragFromReleasedButtons(
                { buttons: 0, sourceCapabilities: { firesTouchEvents: true } },
                false,
            ),
        ).toBe(false);
    });

    it('treats blank-canvas touch pan as a live gesture for mouse-echo guards', () => {
        markCanvasTouchGesture();
        expect(isAnyCanvasTouchGestureActive()).toBe(true);
        expect(shouldEndNodeDragFromReleasedButtons({ buttons: 0 })).toBe(false);
    });
});
