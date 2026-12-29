import { describe, expect, it, vi } from 'vitest';
import {
    AGENT_TEXTAREA_BLANK_DRAG_THRESHOLD_PX,
    AUDIO_WAVE_DRAG_THRESHOLD_PX,
    REFERENCE_PICK_PAN_SLOP_PX,
    attachSlopWindowFollow,
    bindReferencePickClick,
    slopExceeded,
    syntheticNodeMouseDownEvent,
} from '../canvasNodeWindowPointFollow';

function emit(target: EventTarget, type: string, props: Record<string, unknown> = {}) {
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
        clientX: 10,
        clientY: 20,
        ...props,
    }));
}

describe('node shell slop follow', () => {
    it('keeps the existing deferred-drag thresholds', () => {
        expect(AUDIO_WAVE_DRAG_THRESHOLD_PX).toBe(2);
        expect(AGENT_TEXTAREA_BLANK_DRAG_THRESHOLD_PX).toBe(4);
        expect(slopExceeded({ x: 0, y: 0 }, { x: 2, y: 0 }, 2)).toBe(false);
        expect(slopExceeded({ x: 0, y: 0 }, { x: 2.1, y: 0 }, 2)).toBe(true);
        expect(slopExceeded({ x: 0, y: 0 }, { x: 5, y: 4 }, 8, 'manhattan')).toBe(true);
        expect(slopExceeded({ x: 0, y: 0 }, { x: 4, y: 4 }, 8, 'manhattan')).toBe(false);
    });

    it('starts a shell drag from the press point and drops the follow after slop', () => {
        const target = new EventTarget();
        const onSlop = vi.fn();
        const onRelease = vi.fn();
        const add = vi.spyOn(target, 'addEventListener');
        const clear = attachSlopWindowFollow({
            target,
            start: { x: 10, y: 20 },
            slopPx: 2,
            onSlop,
            onRelease,
        });
        expect(add).toHaveBeenCalledTimes(5);
        emit(target, 'mousemove', { clientX: 11, clientY: 20 });
        expect(onSlop).not.toHaveBeenCalled();
        emit(target, 'mousemove', { clientX: 13, clientY: 20 });
        expect(onSlop).toHaveBeenCalledTimes(1);
        expect(onSlop.mock.calls[0][1]).toEqual({ x: 10, y: 20 });
        emit(target, 'mouseup');
        expect(onRelease).not.toHaveBeenCalled();
        clear();
    });

    it('treats release without slop as a click, not a drag', () => {
        const target = new EventTarget();
        const onSlop = vi.fn();
        const onRelease = vi.fn();
        attachSlopWindowFollow({
            target,
            start: { x: 10, y: 20 },
            slopPx: 2,
            onSlop,
            onRelease,
        });
        emit(target, 'mouseup', { clientX: 10, clientY: 20 });
        expect(onSlop).not.toHaveBeenCalled();
        expect(onRelease).toHaveBeenCalledTimes(1);
    });
});

describe('reference pick click', () => {
    it('ignores a pan and commits a click inside slop', () => {
        const pan = new EventTarget();
        const click = new EventTarget();
        const onClick = vi.fn();
        bindReferencePickClick({ target: pan, start: { x: 0, y: 0 }, slopPx: REFERENCE_PICK_PAN_SLOP_PX, onClick });
        emit(pan, 'mouseup', { clientX: 2, clientY: 0 });
        expect(onClick).not.toHaveBeenCalled();
        bindReferencePickClick({ target: click, start: { x: 0, y: 0 }, slopPx: REFERENCE_PICK_PAN_SLOP_PX, onClick });
        emit(click, 'mouseup', { clientX: 1, clientY: 0 });
        expect(onClick).toHaveBeenCalledTimes(1);
    });
});

describe('synthetic shell mousedown', () => {
    it('keeps the press coordinates so node drag does not lag the slop', () => {
        const el = { tagName: 'DIV' } as HTMLElement;
        const event = syntheticNodeMouseDownEvent(el, 40, 50, { ctrlKey: true, metaKey: false, altKey: false });
        expect(event.clientX).toBe(40);
        expect(event.clientY).toBe(50);
        expect(event.ctrlKey).toBe(true);
        expect(event.currentTarget).toBe(el);
    });
});
