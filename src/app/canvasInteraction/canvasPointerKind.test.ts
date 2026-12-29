import { expect, it } from 'vitest';
import {
    isTouchLike,
    shouldAcceptCanvasPanButton,
    shouldHonorCanvasStageMouseLeave,
    shouldIgnoreCanvasMouseWhileTouchGesture,
} from './canvasPointerKind';

it('treats touch and pen as the same coarse pointer, not mouse', () => {
    expect(isTouchLike('touch')).toBe(true);
    expect(isTouchLike('pen')).toBe(true);
    expect(isTouchLike('mouse')).toBe(false);
    expect(isTouchLike(undefined)).toBe(false);
});

it('keeps left/middle click for mouse pan, and does not filter touch/pen buttons', () => {
    expect(shouldAcceptCanvasPanButton(0, 'mouse')).toBe(true);
    expect(shouldAcceptCanvasPanButton(1, 'mouse')).toBe(true);
    expect(shouldAcceptCanvasPanButton(2, 'mouse')).toBe(false);
    expect(shouldAcceptCanvasPanButton(2, 'touch')).toBe(true);
    expect(shouldAcceptCanvasPanButton(2, 'pen')).toBe(true);
});

it('drops compatibility mouse only while a live touch gesture owns the canvas', () => {
    expect(shouldIgnoreCanvasMouseWhileTouchGesture(false)).toBe(false);
    expect(shouldIgnoreCanvasMouseWhileTouchGesture(true)).toBe(true);
});

it('honors stage mouseleave only for a hoverable mouse, never during touch', () => {
    expect(shouldHonorCanvasStageMouseLeave({ hoverable: true, touchGestureActive: false })).toBe(true);
    expect(shouldHonorCanvasStageMouseLeave({ hoverable: false, touchGestureActive: false })).toBe(false);
    expect(shouldHonorCanvasStageMouseLeave({ hoverable: true, touchGestureActive: true })).toBe(false);
});
