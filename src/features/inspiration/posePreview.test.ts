import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PosePreview } from './PosePreview';
import type { InspirationCase } from './inspirationLibrary';

const hooks = vi.hoisted(() => ({ refs: 0, effects: [] as Array<() => void | (() => void)>, row: {
    scrollLeft: 0, scrollWidth: 460, clientWidth: 260, scrollTo: vi.fn(),
    querySelectorAll: () => [0, 1, 2, 3, 4].map(i => ({ offsetLeft: 108 + i * 50, offsetWidth: 44 })),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
} }));
vi.mock('react', async original => ({ ...await original<object>(),
    useRef: (value: unknown) => ({ current: hooks.refs++ === 0 ? hooks.row : value }),
    useEffect: (effect: () => void | (() => void)) => hooks.effects.push(effect),
}));
beforeEach(() => {
    hooks.refs = 0; hooks.effects = []; hooks.row.scrollLeft = 0; hooks.row.scrollWidth = 460;
    vi.clearAllMocks();
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
});
afterEach(() => vi.unstubAllGlobals());

function mount(index = 0) {
    const onSelect = vi.fn();
    const item = { title: '姿势', poseViews: ['front', 'diag', 'side', 'high', 'low'].map(id => ({ id, angle: id, image: `https://example.com/${id}.png`, thumbnail: `https://example.com/${id}.jpg` })) } as InspirationCase;
    renderToStaticMarkup(createElement(PosePreview, { item, index, onSelect }));
    const cleanup = hooks.effects[0]();
    const listener = (name: string) => hooks.row.addEventListener.mock.calls.find(call => call[0] === name)![1];
    return { cleanup, listener, onSelect };
}
const wheel = (deltaY: number) => ({ deltaX: 0, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() });

it('accumulates smooth wheel movement and selects the actually centered view, including both ends', () => {
    const { listener, onSelect, cleanup } = mount();
    const event = wheel(120);
    listener('wheel')(event);
    expect(hooks.row.scrollTo).toHaveBeenLastCalledWith({ left: 60, behavior: 'smooth' });
    listener('wheel')(wheel(120));
    expect(hooks.row.scrollTo).toHaveBeenLastCalledWith({ left: 120, behavior: 'smooth' });
    expect(onSelect).not.toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    for (const position of [40, 100, 200, 0]) { hooks.row.scrollLeft = position; listener('scroll')(); }
    expect(onSelect.mock.calls.map(call => call[0])).toEqual([1, 2, 4, 0]);
    listener('scrollend')();
    listener('wheel')(wheel(-120));
    expect(hooks.row.scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'smooth' });
    cleanup?.();
    expect(hooks.row.removeEventListener.mock.calls.map(call => call[0])).toEqual(['wheel', 'scroll', 'scrollend', 'pointerdown']);
});

it('centers the initial selection, honors reduced motion and leaves zoom/non-overflow gestures alone', () => {
    const { listener, cleanup } = mount(2);
    expect(hooks.row.scrollLeft).toBe(100);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    listener('wheel')({ ...wheel(-1), deltaMode: 1 });
    expect(hooks.row.scrollTo).toHaveBeenLastCalledWith({ left: 92, behavior: 'auto' });
    hooks.row.scrollTo.mockClear();
    listener('wheel')({ ...wheel(120), ctrlKey: true });
    hooks.row.scrollWidth = hooks.row.clientWidth;
    listener('wheel')(wheel(120));
    expect(hooks.row.scrollTo).not.toHaveBeenCalled();
    cleanup?.();
});
