import { afterEach, expect, it, vi } from 'vitest';
import { attachCanvasReferencePickMotion } from '../canvasReferencePickMotion';

afterEach(() => vi.unstubAllGlobals());

it('keeps picker hover in 2D and clears it before panning across other nodes', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    const media = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia: () => media }));
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const root = Object.assign(new EventTarget(), {
        style: { transform: 'translate(100px, 150px)' },
        getBoundingClientRect: () => ({ left: 100, top: 150, width: 200, height: 100 }),
    });
    const style = { transform: '', boxShadow: '', willChange: '', removeProperty(name: string) {
        if (name === 'transform') this.transform = '';
        if (name === 'box-shadow') this.boxShadow = '';
        if (name === 'will-change') this.willChange = '';
    } };
    const surface = { style, dataset: {} as Record<string, string> };
    const cleanup = attachCanvasReferencePickMotion(root as unknown as HTMLElement, surface as unknown as HTMLElement);
    const pointer = (type: string, buttons = 0) => root.dispatchEvent(Object.assign(new Event(type), { pointerType: 'mouse', button: 0, buttons, clientX: 300, clientY: 150 }));
    const settle = () => {
        for (let i = 0; frames.size && i < 150; i++) {
            const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback(i * 16));
        }
        expect(frames.size).toBe(0);
    };
    pointer('pointerenter'); settle();
    expect(style.transform).toBe('translate(2.240px, -1.920px) scale(1.0077)');
    expect(style.willChange).toBe('');
    pointer('pointerdown', 1);
    expect(style.transform).toBe(''); expect(frames.size).toBe(0);
    // A drag that started on the blank canvas must not animate each node it crosses.
    pointer('pointerenter', 1); pointer('pointermove', 1);
    expect(style.transform).toBe(''); expect(frames.size).toBe(0);
    pointer('pointerenter', 4); pointer('pointermove', 4);
    expect(style.transform).toBe(''); expect(frames.size).toBe(0);
    pointer('pointerup'); settle(); expect(style.transform).toContain('scale(1.0077)');
    pointer('pointerleave'); settle();
    expect(style.transform).toBe(''); expect(style.boxShadow).toBe(''); expect(style.willChange).toBe('');
    expect(root.style.transform).toBe('translate(100px, 150px)');
    media.matches = true; pointer('pointerenter'); expect(frames.size).toBe(0);
    media.matches = false; pointer('pointerenter'); expect(frames.size).toBe(1);
    cleanup(); pointer('pointerenter');
    expect(frames.size).toBe(0); expect(surface.dataset.referencePickMotion).toBeUndefined();
});
