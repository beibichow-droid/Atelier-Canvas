import { afterEach, expect, it, vi } from 'vitest';
import {
    ATELIER_BINDINGS,
    JIMENG_BINDINGS,
    applyInteractionPreset,
    canvasWheelGesture,
    emptyCanvasGestureHints,
    gestureKeyLabels,
    getCanvasInteractionBindings,
    normalizeCanvasInteraction,
    patchInteractionBinding,
    setCanvasInteractionBindings,
} from './canvasInteractionProfile';

const memory = new Map<string, string>();

afterEach(() => {
    memory.clear();
    delete (globalThis as { __qiaodoumayiCanvasInteraction?: unknown }).__qiaodoumayiCanvasInteraction;
    vi.unstubAllGlobals();
});

it('lets a later gesture read the scheme that settings just saved', () => {
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => { memory.set(key, value); },
    });
    setCanvasInteractionBindings(JIMENG_BINDINGS);
    delete (globalThis as { __qiaodoumayiCanvasInteraction?: unknown }).__qiaodoumayiCanvasInteraction;
    expect(getCanvasInteractionBindings()).toMatchObject({
        blankDrag: 'marquee',
        wheel: 'pan',
        rightDrag: 'pan',
    });
    setCanvasInteractionBindings(ATELIER_BINDINGS);
    expect(getCanvasInteractionBindings().wheel).toBe('zoom');
});

it('keeps the current canvas as the default and jimeng as the other preset', () => {
    expect(ATELIER_BINDINGS.blankDrag).toBe('pan');
    expect(ATELIER_BINDINGS.wheel).toBe('zoom');
    expect(JIMENG_BINDINGS.blankDrag).toBe('marquee');
    expect(JIMENG_BINDINGS.wheel).toBe('pan');
    expect(JIMENG_BINDINGS.ctrlWheelZoom).toBe(true);
    expect(JIMENG_BINDINGS.rightDrag).toBe('pan');
    expect(JIMENG_BINDINGS.spaceHand).toBe('pan');
});

it('collapses a custom edit back onto a preset when the fields match', () => {
    const custom = patchInteractionBinding(ATELIER_BINDINGS, 'wheel', 'pan');
    expect(custom.preset).toBe('custom');
    expect(patchInteractionBinding(JIMENG_BINDINGS, 'blankDrag', 'pan').preset).toBe('custom');
    const restored = patchInteractionBinding(custom, 'wheel', 'zoom');
    expect(restored).toEqual(ATELIER_BINDINGS);
    expect(applyInteractionPreset(custom, 'jimeng')).toEqual(JIMENG_BINDINGS);
    expect(applyInteractionPreset(ATELIER_BINDINGS, 'custom').preset).toBe('custom');
});

it('reads saved presets and drops unknown custom fields back to the current canvas', () => {
    expect(normalizeCanvasInteraction({ preset: 'jimeng', wheel: 'zoom' })).toEqual(JIMENG_BINDINGS);
    expect(normalizeCanvasInteraction({ preset: 'nope' })).toEqual(ATELIER_BINDINGS);
    expect(normalizeCanvasInteraction({
        preset: 'custom',
        blankDrag: 'marquee',
        wheel: 'pan',
        ctrlWheelZoom: true,
        rightDrag: 'sideways',
    })).toMatchObject({
        preset: 'custom',
        blankDrag: 'marquee',
        wheel: 'pan',
        ctrlWheelZoom: true,
        rightDrag: 'menu',
    });
});

it('maps the wheel the way each canvas does', () => {
    expect(canvasWheelGesture(ATELIER_BINDINGS, {
        ctrlKey: false, metaKey: false, shiftKey: true, deltaX: 0, deltaY: 40, mac: false,
    })).toEqual({ mode: 'zoom', deltaX: 0, deltaY: 40, zoomStep: 'atelier' });
    expect(canvasWheelGesture(JIMENG_BINDINGS, {
        ctrlKey: false, metaKey: false, shiftKey: false, deltaX: 0, deltaY: 40, mac: false,
    })).toEqual({ mode: 'pan', deltaX: 0, deltaY: 40 });
    expect(canvasWheelGesture(JIMENG_BINDINGS, {
        ctrlKey: true, metaKey: false, shiftKey: false, deltaX: 0, deltaY: 40, mac: false,
    })).toEqual({ mode: 'zoom', deltaX: 0, deltaY: 40, zoomStep: 'classic' });
    expect(canvasWheelGesture(JIMENG_BINDINGS, {
        ctrlKey: false, metaKey: false, shiftKey: true, deltaX: 0, deltaY: 40, mac: false,
    })).toEqual({ mode: 'pan', deltaX: 40, deltaY: 0 });
    expect(canvasWheelGesture(JIMENG_BINDINGS, {
        ctrlKey: false, metaKey: false, shiftKey: true, deltaX: 12, deltaY: 0, mac: true,
    })).toEqual({ mode: 'pan', deltaX: 12, deltaY: 0 });
});

it('rewrites the empty-canvas hints from the active bindings', () => {
    expect(emptyCanvasGestureHints(ATELIER_BINDINGS, 'Ctrl').map((item) => item.keys)).toEqual([
        '左键空白 / 中键',
        '滚轮 / 双指捏合',
        '双击画布',
    ]);
    expect(gestureKeyLabels(JIMENG_BINDINGS, 'Ctrl')).toMatchObject({
        拖动画布: '中键 / 右键拖动 / 空格+左键',
        缩放: 'Ctrl+滚轮 / 双指捏合',
        创建节点: '双击画布',
        框选: '左键拖空白',
    });
    expect(emptyCanvasGestureHints(JIMENG_BINDINGS, 'Ctrl').slice(2)).toEqual([
        { label: '创建节点', keys: '双击画布' },
        { label: '框选', keys: '左键拖空白' },
    ]);
});
