import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startStudioSidebarResize } from './studioSidebarResize';
import { getStudioSidebarWidth, setStudioSidebarWidth, subscribeStudioShell } from './studioShellStore';

describe('studio sidebar resize', () => {
    let target: EventTarget;
    let frames: Map<number, FrameRequestCallback>;
    let root: { dataset: Record<string, string>; style: { setProperty: ReturnType<typeof vi.fn> } };
    let slot: { style: { setProperty: ReturnType<typeof vi.fn>; removeProperty: ReturnType<typeof vi.fn> } };
    let dock: typeof slot;
    let persist: ReturnType<typeof vi.fn>;
    let notify: ReturnType<typeof vi.fn>;
    let finish: (() => void) | undefined;
    let unsubscribe: () => void;
    const pointer = (type: string, clientX: number, pointerId = 1) => {
        target.dispatchEvent(Object.assign(new Event(type), { clientX, pointerId }));
    };
    const tick = () => {
        const callbacks = [...frames.values()];
        frames.clear();
        callbacks.forEach(callback => callback(0));
    };

    beforeEach(() => {
        target = new EventTarget();
        frames = new Map();
        let frameId = 0;
        root = { dataset: {}, style: { setProperty: vi.fn() } };
        slot = { style: { setProperty: vi.fn(), removeProperty: vi.fn() } };
        dock = { style: { setProperty: vi.fn(), removeProperty: vi.fn() } };
        persist = vi.fn();
        notify = vi.fn();
        vi.stubGlobal('window', Object.assign(target, { innerWidth: 1280 }));
        vi.stubGlobal('document', { documentElement: root, querySelector: (selector: string) => selector === '.studio-sidebar-slot' ? slot : dock });
        vi.stubGlobal('localStorage', { setItem: persist });
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++frameId, cb); return frameId; });
        vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
        setStudioSidebarWidth(248);
        persist.mockClear();
        root.style.setProperty.mockClear();
        unsubscribe = subscribeStudioShell(notify);
    });

    afterEach(() => {
        finish?.();
        finish = undefined;
        unsubscribe();
        vi.unstubAllGlobals();
    });

    it('coalesces pointer bursts without persistence or React notifications until release', () => {
        finish = startStudioSidebarResize(248, 1);
        for (let x = 249; x <= 348; x++) pointer('pointermove', x);
        expect(frames.size).toBe(1);
        expect(root.style.setProperty).not.toHaveBeenCalled();
        tick();
        expect(slot.style.setProperty).toHaveBeenCalledExactlyOnceWith('--studio-sidebar-w', '348px');
        expect(dock.style.setProperty).toHaveBeenCalledExactlyOnceWith('--studio-frame-left', '354px');
        expect(root.style.setProperty).not.toHaveBeenCalled();
        expect(getStudioSidebarWidth()).toBe(248);
        expect(persist).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
        pointer('pointermove', 360);
        pointer('pointerup', 370);
        expect(frames.size).toBe(0);
        expect(getStudioSidebarWidth()).toBe(370);
        expect(persist).toHaveBeenCalledExactlyOnceWith('qiaodoumayi_studio_sidebar_w', '370');
        expect(notify).toHaveBeenCalledTimes(1);
        expect(root.dataset.studioSidebarResizing).toBeUndefined();
        expect(slot.style.removeProperty).toHaveBeenCalledWith('--studio-sidebar-w');
        expect(dock.style.removeProperty).toHaveBeenCalledWith('--studio-frame-left');
    });

    it('ignores other pointers and clamps a cancelled drag to the current viewport', () => {
        window.innerWidth = 720;
        finish = startStudioSidebarResize(248, 1);
        pointer('pointermove', 800, 2);
        pointer('pointerup', 800, 2);
        expect(frames.size).toBe(0);
        pointer('pointermove', 900);
        tick();
        expect(slot.style.setProperty).toHaveBeenLastCalledWith('--studio-sidebar-w', '400px');
        pointer('pointercancel', 0);
        expect(getStudioSidebarWidth()).toBe(400);
        expect(notify).toHaveBeenCalledTimes(1);
    });

    it('flushes on blur or unmount and removes all listeners and queued frames', () => {
        finish = startStudioSidebarResize(248, 1);
        pointer('pointermove', 300);
        target.dispatchEvent(new Event('blur'));
        finish();
        pointer('pointermove', 400);
        pointer('pointerup', 400);
        expect(getStudioSidebarWidth()).toBe(300);
        expect(frames.size).toBe(0);
        expect(notify).toHaveBeenCalledTimes(1);
        expect(root.dataset.studioSidebarResizing).toBeUndefined();
    });

    it('restores the original visible width without an unnecessary store write', () => {
        finish = startStudioSidebarResize(248, 1);
        pointer('pointermove', 300);
        tick();
        pointer('pointerup', 248);
        expect(slot.style.setProperty).toHaveBeenLastCalledWith('--studio-sidebar-w', '248px');
        expect(persist).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
    });
});
