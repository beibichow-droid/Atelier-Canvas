import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HomeDotBackground } from './HomeDotBackground';
import { CANVAS_WINDOW_RESIZE_SETTLE_MS } from '../../utils/canvasWindowResize';

const hooks = vi.hoisted(() => ({ effects: [] as Array<() => void | (() => void)>, settingsOpen: false }));
vi.mock('react', async original => ({
    ...await original<typeof import('react')>(),
    useRef: (current: unknown) => ({ current }),
    useCallback: (callback: unknown) => callback,
    useEffect: (effect: () => void | (() => void)) => { hooks.effects.push(effect); },
}));
vi.mock('./studioContentTheme', () => ({ useStudioContentTheme: () => ({ isDark: true }) }));
vi.mock('../../utils/settingsStorageModalStore', () => ({ useSettingsOpen: () => hooks.settingsOpen }));

let now = 0;
let frameId = 0;
let cleanup: Array<() => void> = [];
const frames = new Map<number, FrameRequestCallback>();
const moveTo = vi.fn();
const lineTo = vi.fn();
const stroke = vi.fn();
const disconnect = vi.fn();
let surface: EventTarget;
let windowTarget: EventTarget;
let documentTarget: EventTarget & { hidden: boolean; visibilityState: string };
let motion: EventTarget & { matches: boolean };
let resize: () => void;

beforeEach(() => {
    now = 0;
    frameId = 0;
    frames.clear();
    hooks.effects = [];
    hooks.settingsOpen = false;
    moveTo.mockClear();
    lineTo.mockClear();
    stroke.mockClear();
    disconnect.mockClear();
    surface = new EventTarget();
    windowTarget = new EventTarget();
    documentTarget = Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible', documentElement: new EventTarget() });
    motion = Object.assign(new EventTarget(), { matches: false });
    const request = (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; };
    const cancel = (id: number) => { frames.delete(id); };
    vi.stubGlobal('window', Object.assign(windowTarget, { devicePixelRatio: 1, matchMedia: () => motion, requestAnimationFrame: request, cancelAnimationFrame: cancel }));
    vi.stubGlobal('document', documentTarget);
    vi.stubGlobal('requestAnimationFrame', request);
    vi.stubGlobal('cancelAnimationFrame', cancel);
    vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback; } observe() {} disconnect = disconnect; });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
});

afterEach(() => {
    cleanup.forEach(dispose => dispose());
    cleanup = [];
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function mount(emphasizePointer = true) {
    const tree = HomeDotBackground({ emphasizePointer });
    const context = { setTransform() {}, clearRect() {}, scale() {}, beginPath() {}, moveTo, lineTo, stroke, strokeStyle: '', lineWidth: 1, lineCap: 'butt' };
    // Attach the canvas and container just as React does before committing effects.
    const container = {
        clientWidth: 440, clientHeight: 330,
        parentElement: surface,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 440, height: 330 }),
    };
    (tree as unknown as { ref: { current: unknown } }).ref.current = container;
    tree.props.children.ref.current = { width: 0, height: 0, getContext: () => context };
    cleanup = hooks.effects.map(effect => effect()).filter((dispose): dispose is () => void => typeof dispose === 'function');
    return { canvas: tree.props.children.ref.current, container };
}

function frame(elapsed = 16) {
    now += elapsed;
    moveTo.mockClear();
    lineTo.mockClear();
    stroke.mockClear();
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach(callback => callback(now));
    const centers: Array<[number, number]> = [];
    for (let i = 0; i + 1 < moveTo.mock.calls.length; i += 2) {
        centers.push([moveTo.mock.calls[i + 1][0], moveTo.mock.calls[i][1]]);
    }
    return centers;
}

function move() {
    surface.dispatchEvent(Object.assign(new Event('mousemove'), { clientX: 220, clientY: 165 }));
}

it('keeps the existing bitmap during a resize burst and redraws once after settling', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { canvas, container } = mount();
    frame();
    const width = canvas.width;
    move();
    frame();
    for (let i = 0; i < 30; i++) {
        container.clientWidth += 10;
        windowTarget.dispatchEvent(new Event('resize'));
        resize();
        move();
        windowTarget.dispatchEvent(new Event('scroll'));
        expect(frame()).toHaveLength(0);
        expect(canvas.width).toBe(width);
        vi.advanceTimersByTime(16);
    }
    vi.advanceTimersByTime(CANVAS_WINDOW_RESIZE_SETTLE_MS);
    expect(frame().length).toBeGreaterThan(0);
    expect(canvas.width).toBe(container.clientWidth);
    expect(frames.size).toBe(0);
    move();
    expect(frame().length).toBeGreaterThan(0);
    expect(frames.size).toBe(1);
});

it('cancels the deferred resize redraw on unmount', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mount();
    frame();
    resize();
    cleanup.forEach(dispose => dispose());
    cleanup = [];
    vi.advanceTimersByTime(CANVAS_WINDOW_RESIZE_SETTLE_MS);
    expect(frames.size).toBe(0);
});

it('undulates around the pointer, then returns to its grid and stops requesting idle frames', () => {
    mount();
    const resting = frame();
    expect(resting.length).toBeGreaterThan(0);
    expect(frames.size).toBe(0);
    move();
    const firstWave = frame();
    const nextWave = frame(120);
    expect(firstWave).not.toEqual(resting);
    expect(nextWave).not.toEqual(firstWave);
    expect(frame(2000)).toEqual(resting);
    expect(frames.size).toBe(0);
});

it.each(['projects', 'reduced-motion'])('keeps the %s background stationary without a continuing animation', mode => {
    motion.matches = mode === 'reduced-motion';
    mount(mode !== 'projects');
    const resting = frame();
    move();
    expect(frame()).toEqual(resting);
    expect(frames.size).toBe(0);
});

it.each(['blur', 'hidden', 'surface-leave'])('stops the wave on %s', state => {
    mount();
    frame();
    move();
    frame();
    expect(frames.size).toBeGreaterThan(0);
    if (state === 'hidden') {
        documentTarget.hidden = true;
        documentTarget.visibilityState = 'hidden';
        documentTarget.dispatchEvent(new Event('visibilitychange'));
    } else if (state === 'surface-leave') surface.dispatchEvent(new Event('mouseleave'));
    else windowTarget.dispatchEvent(new Event('blur'));
    frame();
    expect(frames.size).toBe(0);
});

it('ignores mouse movement outside the homepage surface', () => {
    mount();
    frame();
    windowTarget.dispatchEvent(Object.assign(new Event('mousemove'), { clientX: 220, clientY: 165 }));
    expect(frames.size).toBe(0);
});

it('draws a static background without mouse or animation work while settings are open', () => {
    hooks.settingsOpen = true;
    mount();
    expect(stroke).toHaveBeenCalled();
    expect(frames.size).toBe(0);
    move();
    windowTarget.dispatchEvent(new Event('scroll'));
    expect(frames.size).toBe(0);
});

it('responds to reduced-motion changes and cancels pending frames and listeners on unmount', () => {
    mount();
    const resting = frame();
    move();
    expect(frame()).not.toEqual(resting);
    motion.matches = true;
    motion.dispatchEvent(new Event('change'));
    expect(frame()).toEqual(resting);
    expect(frames.size).toBe(0);
    motion.matches = false;
    motion.dispatchEvent(new Event('change'));
    move();
    expect(frames.size).toBeGreaterThan(0);
    cleanup.forEach(dispose => dispose());
    cleanup = [];
    expect(frames.size).toBe(0);
    expect(disconnect).toHaveBeenCalledOnce();
    move();
    expect(frames.size).toBe(0);
});
