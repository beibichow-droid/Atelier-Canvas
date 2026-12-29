import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDoodleWidthShortcut } from './doodleWidthShortcut';
import { isEditingShortcutTarget, readModZShortcut } from './keyboardEventPolicy';

function key(code: string, init: Partial<KeyboardEvent> = {}) {
    return { code, key: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
        repeat: false, isComposing: false, target: null, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...init } as unknown as KeyboardEvent;
}
function target(tagName: string, editable = false) {
    return { tagName, isContentEditable: editable } as unknown as EventTarget;
}
function widthFixture() {
    vi.useFakeTimers(); let brush = 2.75, eraser = 10;
    const state = { activeTool: 'doodle', subTool: 'brush' as 'brush' | 'eraser' | 'select',
        setBrushWidth: (next: number | ((w: number) => number)) => { brush = typeof next === 'function' ? next(brush) : next; },
        setEraserWidth: (next: number | ((w: number) => number)) => { eraser = typeof next === 'function' ? next(eraser) : next; } };
    const runtime = createDoodleWidthShortcut(() => state, {
        every: (fn, ms) => Number(setInterval(fn, ms)), clear: id => clearInterval(id),
    });
    return { state, runtime, brush: () => brush, eraser: () => eraser };
}
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('doodle held-width interaction', () => {
    it('keeps original rounding, 55ms repeat, and clamp ranges', () => {
        const f = widthFixture(), e = key('Equal'); f.runtime.keydown(e);
        expect(f.brush()).toBe(3.5); expect(e.preventDefault).toHaveBeenCalledOnce();
        vi.advanceTimersByTime(110); expect(f.brush()).toBe(4.5);
        vi.advanceTimersByTime(4000); expect(f.brush()).toBe(16);
        f.runtime.keydown(key('Minus')); vi.advanceTimersByTime(4000); expect(f.brush()).toBe(1);
        f.runtime.cancel(); f.state.subTool = 'eraser'; f.runtime.keydown(key('NumpadAdd'));
        expect(f.eraser()).toBe(11); vi.advanceTimersByTime(4000); expect(f.eraser()).toBe(48);
        f.runtime.keydown(key('NumpadSubtract')); vi.advanceTimersByTime(4000); expect(f.eraser()).toBe(4);
    });
    it('does not multiply timers for native key repeats or opposing keys', () => {
        const f = widthFixture(); f.runtime.keydown(key('Equal'));
        f.runtime.keydown(key('Equal', { repeat: true })); expect(vi.getTimerCount()).toBe(1); expect(f.brush()).toBe(3.5);
        f.runtime.keydown(key('Minus')); expect(vi.getTimerCount()).toBe(1); expect(f.brush()).toBe(3);
        f.runtime.keyup(key('Minus')); vi.advanceTimersByTime(200); expect(f.brush()).toBe(3);
    });
    it('releases plus-without-code, and cancellation is idempotent', () => {
        const f = widthFixture(); f.runtime.keydown(key('', { key: '+' }));
        f.runtime.keyup(key('', { key: '+' })); f.runtime.cancel(); f.runtime.cancel();
        expect(vi.getTimerCount()).toBe(0); vi.advanceTimersByTime(500); expect(f.brush()).toBe(3.5);
    });
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT', 'DIV']) {
        it(`leaves editing ${tag} alone and stops a previous hold`, () => {
            const f = widthFixture(); f.runtime.keydown(key('Equal'));
            const event = key('Equal', { target: target(tag, tag === 'DIV') }); f.runtime.keydown(event);
            expect(event.preventDefault).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
            vi.advanceTimersByTime(200); expect(f.brush()).toBe(3.5);
        });
    }
    for (const flag of ['ctrlKey', 'metaKey', 'altKey', 'isComposing'] as const) {
        it(`does not consume ${flag} or keep repeating under it`, () => {
            const f = widthFixture(); f.runtime.keydown(key('Equal'));
            const event = key('Equal', { [flag]: true }); f.runtime.keydown(event);
            expect(event.preventDefault).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
        });
    }
    it('does nothing outside brush/eraser and reads the latest bindings', () => {
        const f = widthFixture(); f.state.activeTool = 'select'; const event = key('Equal');
        f.runtime.keydown(event); expect(f.brush()).toBe(2.75); expect(event.preventDefault).not.toHaveBeenCalled();
        f.state.activeTool = 'doodle'; f.state.subTool = 'select'; f.runtime.keydown(event); expect(vi.getTimerCount()).toBe(0);
        f.state.subTool = 'brush'; f.runtime.keydown(event); f.state.activeTool = 'text';
        vi.advanceTimersByTime(55); expect(f.brush()).toBe(3.5); expect(vi.getTimerCount()).toBe(0);
    });
});

describe('keyboard event policy', () => {
    it('safely handles window/null targets and inherited editable state', () => {
        expect(isEditingShortcutTarget(null)).toBe(false);
        expect(isEditingShortcutTarget({} as EventTarget)).toBe(false);
        expect(isEditingShortcutTarget(target('SPAN', true))).toBe(true);
    });
    it('maps Cmd/Ctrl+Z and Shift+Z, and leaves inputs / handled keys alone', () => {
        expect(readModZShortcut(key('z', { ctrlKey: true, key: 'z' }))).toBe('undo');
        expect(readModZShortcut(key('z', { metaKey: true, key: 'z' }))).toBe('undo');
        expect(readModZShortcut(key('z', { ctrlKey: true, shiftKey: true, key: 'Z' }))).toBe('redo');
        expect(readModZShortcut(key('z', { ctrlKey: true, key: 'y' }))).toBe(null);
        expect(readModZShortcut(key('z', { ctrlKey: true, key: 'z', target: target('TEXTAREA') }))).toBe(null);
        expect(readModZShortcut(key('z', { ctrlKey: true, key: 'z', defaultPrevented: true }))).toBe(null);
    });
});
