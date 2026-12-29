import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startStudioTreeDrag } from './studioTreeDrag';

const classes = () => {
    const values = new Set<string>();
    return { add: (...names: string[]) => names.forEach(name => values.add(name)), remove: (...names: string[]) => names.forEach(name => values.delete(name)), contains: (name: string) => values.has(name) };
};
const rect = (left = 0, top = 0, width = 200, height = 40) => ({ left, top, width, height, right: left + width, bottom: top + height });
function makeRow(id: string, top = 0, group = 'canvas:a', left = 0) {
    return Object.assign(new EventTarget(), {
        dataset: { treeDragId: id, treeDragGroup: group, canvasDropProject: undefined as string | undefined },
        style: { transform: '' }, classList: classes(),
        setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn(),
        closest: () => list,
        getBoundingClientRect: vi.fn(() => rect(left, top)),
    });
}
let events: EventTarget;
let rows: ReturnType<typeof makeRow>[];
let folder: ReturnType<typeof makeRow> | null;
let frames: Map<number, FrameRequestCallback>;
let list: ReturnType<typeof makeList>;
let finish: (() => void) | undefined;
const makeList = () => Object.assign(new EventTarget(), {
    scrollTop: 0, classList: classes(), contains: () => true,
    getBoundingClientRect: vi.fn(() => rect(0, 0, 500, 300)),
    querySelectorAll: () => rows,
});
const pointer = (type: string, x = 100, y = 60, pointerId = 1) => events.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { clientX: x, clientY: y, pointerId }));
const tick = (time = 16) => {
    const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(time));
};
const begin = (pointerType = 'mouse') => {
    const drop = vi.fn();
    finish = startStudioTreeDrag(rows[0] as unknown as HTMLElement, { clientX: 100, clientY: 20, pointerId: 1, pointerType }, drop);
    return drop;
};
beforeEach(() => {
    vi.useFakeTimers();
    events = new EventTarget(); frames = new Map(); folder = null;
    list = makeList(); rows = [makeRow('a'), makeRow('b', 40), makeRow('c', 80)];
    let frameId = 0;
    vi.stubGlobal('window', Object.assign(events, { setTimeout, clearTimeout }));
    vi.stubGlobal('document', { body: { style: { cursor: '' }, dataset: {} }, elementFromPoint: vi.fn(() => ({ closest: () => folder })) });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});
afterEach(() => { finish?.(); vi.runOnlyPendingTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('preserves clicks and touch scrolling before the long press threshold', () => {
    const drop = begin(); pointer('pointerup', 100, 20); vi.advanceTimersByTime(500);
    expect(drop).not.toHaveBeenCalled(); expect(frames.size).toBe(0);
    begin('touch'); pointer('pointermove'); vi.advanceTimersByTime(500);
    expect(rows[0].classList.contains('is-dragging')).toBe(false);
});

it('coalesces pointer events into one frame and does no work while stationary', () => {
    const drop = begin();
    for (let y = 35; y <= 70; y++) pointer('pointermove', 100, y);
    expect(document.elementFromPoint).not.toHaveBeenCalled(); expect(frames.size).toBe(1);
    tick();
    expect(document.elementFromPoint).toHaveBeenCalledTimes(1);
    expect(rows[0].style.transform).toBe('translate3d(0px, 50px, 0)');
    expect(rows[1].style.transform).toBe('translate3d(0px, -40px, 0)');
    expect(frames.size).toBe(0);
    expect(rows[0].getBoundingClientRect).toHaveBeenCalledTimes(1);
    pointer('pointermove', 100, 100); tick();
    expect(rows[1].getBoundingClientRect).toHaveBeenCalledTimes(1);
    expect(rows[2].style.transform).toBe('translate3d(0px, -40px, 0)');
    pointer('pointerup', 100, 100);
    expect(drop).toHaveBeenCalledExactlyOnceWith({ id: 'c', placement: 'after' });
    expect(rows.every(row => row.style.transform === '')).toBe(true);
    expect(rows[0].releasePointerCapture).toHaveBeenCalledWith(1);
    expect(events.dispatchEvent(new Event('click', { cancelable: true }))).toBe(false);
});

it('uses stable slot geometry even when preview transforms change the hit element', () => {
    const drop = begin(); pointer('pointermove', 100, 70); tick();
    rows[1].getBoundingClientRect.mockReturnValue(rect(0, 0));
    pointer('pointermove', 100, 70); tick(); pointer('pointerup', 100, 70);
    expect(drop).toHaveBeenCalledExactlyOnceWith({ id: 'b', placement: 'after' });
});

it('uses the pickup scroll position when focus scrolls the list after pointerdown', () => {
    const drop = begin();
    list.scrollTop = 40;
    rows.forEach((row, index) => row.getBoundingClientRect.mockReturnValue(rect(0, index * 40 - 40)));
    pointer('pointermove', 100, 60); tick();
    expect(rows[0].style.transform).toBe('translate3d(0px, 80px, 0)');
    pointer('pointerup', 100, 60);
    expect(drop).toHaveBeenCalledWith({ id: 'c', placement: 'after' });
});

it.each(['other', ''])('accepts a folder drop into %j and clears displaced neighbours', id => {
    const drop = begin(); pointer('pointermove'); tick();
    folder = makeRow('folder', 0, 'project'); folder.dataset.canvasDropProject = id;
    pointer('pointermove'); tick();
    expect(folder.classList.contains('is-drop-inside')).toBe(true);
    expect(rows[1].style.transform).toBe('');
    pointer('pointerup');
    expect(drop).toHaveBeenCalledExactlyOnceWith({ id, placement: 'inside' });
    expect(folder.classList.contains('is-drop-inside')).toBe(false);
});

it('keeps same-folder sorting and excludes other sorting groups', () => {
    folder = makeRow('folder', 0, 'project'); folder.dataset.canvasDropProject = 'a';
    rows[2].dataset.treeDragGroup = 'pinned';
    const drop = begin(); pointer('pointermove'); tick();
    expect(folder.classList.contains('is-drop-inside')).toBe(false);
    pointer('pointerup', 100, 100); expect(drop).not.toHaveBeenCalled();
});

it('moves grid cards along both axes and previews row wrapping', () => {
    list.classList.add('studio-projects-grid');
    rows = [makeRow('a'), makeRow('b', 0, 'canvas:a', 220), makeRow('c', 60)];
    const drop = begin(); pointer('pointermove', 150, 90); tick();
    expect(rows[0].style.transform).toBe('translate3d(50px, 70px, 0)');
    expect(rows[1].style.transform).toBe('translate3d(-220px, 0px, 0)');
    expect(rows[2].style.transform).toBe('translate3d(220px, -60px, 0)');
    pointer('pointerup', 150, 90);
    expect(drop).toHaveBeenCalledWith({ id: 'c', placement: 'after' });
});

it('keeps the insertion gap open while crossing grid gutters and tolerates midpoint jitter', () => {
    list.classList.add('studio-projects-grid');
    rows = [makeRow('a'), makeRow('b', 0, 'canvas:a', 220), makeRow('c', 60)];
    const drop = begin();
    pointer('pointermove', 150, 85); tick();
    const shifted = rows[2].style.transform;
    for (const y of [41, 49, 59, 61]) {
        pointer('pointermove', 150, y); tick();
        expect(rows[2].style.transform).toBe(shifted);
    }
    for (const x of [101, 99, 103, 97]) {
        pointer('pointermove', x, 85); tick();
        expect(rows[2].style.transform).toBe(shifted);
    }
    pointer('pointerup', 99, 85);
    expect(drop).toHaveBeenCalledWith({ id: 'c', placement: 'after' });
});

it('changes insertion side once the pointer deliberately crosses the midpoint', () => {
    list.classList.add('studio-projects-grid');
    rows = [makeRow('a'), makeRow('b', 0, 'canvas:a', 220), makeRow('c', 60)];
    const drop = begin();
    pointer('pointermove', 150, 85); tick();
    pointer('pointermove', 80, 85); tick();
    expect(rows[2].style.transform).toBe('');
    pointer('pointerup', 80, 85);
    expect(drop).toHaveBeenCalledWith({ id: 'c', placement: 'before' });
});

it('makes room for expanded folders of different heights', () => {
    rows.forEach(row => { row.dataset.treeDragGroup = 'project'; });
    rows[0].getBoundingClientRect.mockReturnValue(rect(0, 0, 200, 80));
    rows[1].getBoundingClientRect.mockReturnValue(rect(0, 88, 200, 40));
    rows[2].getBoundingClientRect.mockReturnValue(rect(0, 136, 200, 60));
    begin(); pointer('pointermove', 100, 180); tick();
    expect(rows[1].style.transform).toBe('translate3d(0px, -88px, 0)');
    expect(rows[2].style.transform).toBe('translate3d(0px, -88px, 0)');
});

it.each(['pointercancel', 'blur', 'Escape', 'resize', 'unmount', 'outside'])('cancels safely on %s', action => {
    const drop = begin(); pointer('pointermove'); tick();
    if (action === 'pointercancel') pointer('pointercancel');
    else if (action === 'Escape') events.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    else if (action === 'unmount') finish!();
    else if (action === 'outside') pointer('pointerup', 700, 60);
    else events.dispatchEvent(new Event(action));
    expect(drop).not.toHaveBeenCalled();
    expect(rows.every(row => row.style.transform === '')).toBe(true);
    expect(rows[1].classList.contains('is-drop-after')).toBe(false);
    expect(frames.size).toBe(0);
});

it('filters other pointers and suppresses the release click after Escape', () => {
    const drop = begin(); vi.advanceTimersByTime(420);
    pointer('pointerup', 100, 60, 2); expect(rows[0].classList.contains('is-dragging')).toBe(true);
    events.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    pointer('pointerup'); expect(events.dispatchEvent(new Event('click', { cancelable: true }))).toBe(false);
    pointer('pointerdown'); expect(events.dispatchEvent(new Event('click', { cancelable: true }))).toBe(true);
    expect(drop).not.toHaveBeenCalled();
});

it('scrolls only at an edge and stops scheduling when it reaches the scroll limit', () => {
    let scrollTop = 0;
    Object.defineProperty(list, 'scrollTop', { get: () => scrollTop, set: (value: number) => { scrollTop = Math.min(12, Math.max(0, value)); } });
    begin(); pointer('pointermove', 100, 295); tick();
    expect(list.scrollTop).toBeCloseTo(6); expect(frames.size).toBe(1);
    expect(rows[0].style.transform).toBe('translate3d(0px, 281px, 0)');
    tick(33); tick(50); tick(67);
    expect(list.scrollTop).toBe(12); expect(frames.size).toBe(0);
    finish!(); list.dispatchEvent(new Event('scroll')); expect(frames.size).toBe(0);
});
