import { describe, expect, it, vi } from 'vitest';
import {
    bindWindowCaptureReleases,
    createCanvasMarqueeWindowSession,
    createCanvasPanWindowSession,
} from './canvasGestureWindowSession';

function emit(target: EventTarget, type: string, props: Record<string, unknown> = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
        clientX: 10,
        clientY: 20,
        buttons: 1,
        ...props,
    });
    target.dispatchEvent(event);
    return event;
}

describe('canvas pan window session', () => {
    it('attaches mousemove once and ignores moves after detach', () => {
        const target = new EventTarget();
        const onMove = vi.fn();
        const add = vi.spyOn(target, 'addEventListener');
        const session = createCanvasPanWindowSession({ target, onMove });
        session.attachMove();
        session.attachMove();
        expect(add).toHaveBeenCalledTimes(1);
        expect(add).toHaveBeenCalledWith('mousemove', expect.any(Function), { capture: true, passive: true });
        expect(session.isMoveAttached()).toBe(true);
        emit(target, 'mousemove');
        expect(onMove).toHaveBeenCalledTimes(1);
        session.detachMove();
        session.detachMove();
        emit(target, 'mousemove');
        expect(onMove).toHaveBeenCalledTimes(1);
        expect(session.isMoveAttached()).toBe(false);
    });
});

describe('canvas marquee window session', () => {
    it('follows while the left button is down and commits on capture release', () => {
        const target = new EventTarget();
        const onMove = vi.fn();
        const onRelease = vi.fn();
        const add = vi.spyOn(target, 'addEventListener');
        const remove = vi.spyOn(target, 'removeEventListener');
        const unbind = createCanvasMarqueeWindowSession({ target, onMove, onRelease }).bind();
        expect(add).toHaveBeenCalledTimes(3);
        emit(target, 'mousemove', { buttons: 0 });
        expect(onMove).not.toHaveBeenCalled();
        emit(target, 'mousemove');
        expect(onMove).toHaveBeenCalledTimes(1);
        emit(target, 'mouseup', { clientX: -40, clientY: 80 });
        expect(onRelease).toHaveBeenCalledTimes(1);
        unbind();
        expect(remove).toHaveBeenCalledTimes(3);
    });
});

describe('bindWindowCaptureReleases', () => {
    it('listens on capture for mouseup, pointerup and pointercancel', () => {
        const target = new EventTarget();
        const handler = vi.fn();
        const add = vi.spyOn(target, 'addEventListener');
        const remove = vi.spyOn(target, 'removeEventListener');
        const unbind = bindWindowCaptureReleases(handler, target);
        expect(add.mock.calls.map((call) => [call[0], call[2]])).toEqual([
            ['mouseup', true],
            ['pointerup', true],
            ['pointercancel', true],
        ]);
        emit(target, 'pointerup');
        expect(handler).toHaveBeenCalledTimes(1);
        unbind();
        expect(remove.mock.calls.map((call) => [call[0], call[2]])).toEqual([
            ['mouseup', true],
            ['pointerup', true],
            ['pointercancel', true],
        ]);
    });
});
