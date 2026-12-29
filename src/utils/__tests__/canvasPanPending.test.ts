import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    resetCanvasInteracting,
    setCanvasPanPending,
    isCanvasPanPending,
    freezeCanvasViewportCull,
    getCanvasViewportCullFreeze,
    releaseCanvasViewportCullFreeze,
    isCanvasViewInteracting,
    setCanvasPanning,
} from '../canvasDragState';

const bodyClasses = new Set<string>();
const shieldClasses = new Set<string>();
const classListFor = (classes: Set<string>) => ({
    add: (...names: string[]) => names.forEach((name) => classes.add(name)),
    remove: (...names: string[]) => names.forEach((name) => classes.delete(name)),
    contains: (name: string) => classes.has(name),
    toggle: (name: string, force?: boolean) => {
        const on = force === undefined ? !classes.has(name) : force;
        if (on) classes.add(name);
        else classes.delete(name);
        return on;
    },
});
const classList = classListFor(bodyClasses);
const shieldClassList = classListFor(shieldClasses);

describe('setCanvasPanPending', () => {
    beforeEach(() => {
        bodyClasses.clear();
        shieldClasses.clear();
        Object.defineProperty(globalThis, 'document', {
            configurable: true,
            value: {
                body: { classList },
                querySelector: () => null,
                getElementById: (id: string) =>
                    id === 'canvas-pan-hit-shield' ? { classList: shieldClassList } : null,
            },
        });
    });

    afterEach(() => {
        bodyClasses.clear();
        shieldClasses.clear();
        resetCanvasInteracting({ force: true });
    });

    it('does not promote canvas-world on pending pan', () => {
        const world = {
            style: { willChange: '' },
            hasAttribute: () => false,
            setAttribute: () => {},
            removeAttribute: () => {},
        };
        document.querySelector = (selector: string) => (selector === '.canvas-world' ? world : null);
        setCanvasPanPending(true, { x: 0, y: 0, zoom: 1 });
        expect(world.style.willChange).toBe('');
    });

    it('toggles only the dedicated shield instead of invalidating the body subtree', () => {
        setCanvasPanPending(true);
        expect(bodyClasses.has('canvas-pan-pending')).toBe(false);
        expect(shieldClasses.has('canvas-pan-hit-shield--active')).toBe(true);
        expect(shieldClasses.has('canvas-pan-hit-shield--grabbing')).toBe(false);
        expect(isCanvasPanPending()).toBe(true);
        setCanvasPanPending(false);
        expect(bodyClasses.has('canvas-pan-pending')).toBe(false);
        expect(shieldClasses.has('canvas-pan-hit-shield--active')).toBe(false);
        expect(isCanvasPanPending()).toBe(false);
    });

    it('shows the grab cursor only after live panning starts', () => {
        setCanvasPanPending(true);
        expect(shieldClasses.has('canvas-pan-hit-shield--grabbing')).toBe(false);
        setCanvasPanning(true, { skipNotify: true });
        expect(shieldClasses.has('canvas-pan-hit-shield--grabbing')).toBe(true);
        setCanvasPanning(false);
        expect(shieldClasses.has('canvas-pan-hit-shield--grabbing')).toBe(false);
    });

    it('changes the shield cursor without invalidating the canvas descendants', () => {
        const shieldStyle = { setProperty: vi.fn(), removeProperty: vi.fn() };
        const canvasStyle = { setProperty: vi.fn(), removeProperty: vi.fn() };
        document.getElementById = ((id: string) => id === 'canvas-pan-hit-shield'
            ? { classList: shieldClassList, style: shieldStyle }
            : id === 'canvas-bg' ? { classList: classListFor(new Set<string>()), style: canvasStyle } : null) as typeof document.getElementById;
        setCanvasPanPending(true);
        setCanvasPanning(true, { skipNotify: true });
        expect(shieldStyle.setProperty).toHaveBeenCalledWith('cursor', 'var(--canvas-pan-grab-cursor, grabbing)', 'important');
        setCanvasPanning(false, { skipNotify: true });
        expect(shieldStyle.removeProperty).toHaveBeenCalledWith('cursor');
        expect(canvasStyle.setProperty).not.toHaveBeenCalled();
        expect(canvasStyle.removeProperty).not.toHaveBeenCalled();
    });

    it('counts pending pan as interacting so generation progress waits for the drag', () => {
        expect(isCanvasViewInteracting()).toBe(false);
        setCanvasPanPending(true, { x: 0, y: 0, zoom: 1 });
        expect(isCanvasViewInteracting()).toBe(true);
        setCanvasPanPending(false);
        expect(isCanvasViewInteracting()).toBe(false);
    });

    it('freezes the cull viewport on pending pan and keeps the first snapshot', () => {
        setCanvasPanPending(true, { x: 12, y: 34, zoom: 1.5 });
        expect(getCanvasViewportCullFreeze()).toEqual({ x: 12, y: 34, zoom: 1.5 });
        freezeCanvasViewportCull({ x: 99, y: 99, zoom: 2 });
        expect(getCanvasViewportCullFreeze()).toEqual({ x: 12, y: 34, zoom: 1.5 });
        setCanvasPanPending(false);
        expect(getCanvasViewportCullFreeze()).toBeNull();
    });

    it('drops the hit shield as soon as live panning ends', () => {
        setCanvasPanPending(true);
        setCanvasPanning(true, { skipNotify: true });
        expect(isCanvasPanPending()).toBe(true);
        setCanvasPanning(false);
        expect(isCanvasPanPending()).toBe(false);
        expect(shieldClasses.has('canvas-pan-hit-shield--active')).toBe(false);
    });

    it('clears pan-pending when interacting state is force-reset', () => {
        setCanvasPanPending(true, { x: 1, y: 2, zoom: 1 });
        document.body.classList.add('canvas-pan-lite');
        resetCanvasInteracting({ force: true });
        expect(getCanvasViewportCullFreeze()).toBeNull();
        expect(bodyClasses.has('canvas-pan-pending')).toBe(false);
        expect(bodyClasses.has('canvas-pan-lite')).toBe(false);
        expect(shieldClasses.has('canvas-pan-hit-shield--active')).toBe(false);
        expect(shieldClasses.has('canvas-pan-hit-shield--grabbing')).toBe(false);
    });
});
