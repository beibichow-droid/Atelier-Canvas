import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PoseImage } from './PoseImage';

const hooks = vi.hoisted(() => ({ cursor: 0, states: [] as unknown[], effects: [] as {
    deps: unknown[]; cleanup?: void | (() => void);
}[], pending: [] as (() => void)[] }));
vi.mock('react', async original => ({ ...await original<object>(),
    useState: (initial: unknown) => {
        const index = hooks.cursor++;
        if (!(index in hooks.states)) hooks.states[index] = typeof initial === 'function' ? initial() : initial;
        return [hooks.states[index], (value: unknown) => { hooks.states[index] = typeof value === 'function' ? value(hooks.states[index]) : value; }];
    },
    useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
        const index = hooks.cursor++;
        const previous = hooks.effects[index];
        if (previous && deps.every((value, i) => Object.is(value, previous.deps[i]))) return;
        hooks.pending.push(() => { previous?.cleanup?.(); hooks.effects[index] = { deps, cleanup: effect() }; });
    },
}));
const callbacks = new Map<number, FrameRequestCallback>();
let sequence = 0;
beforeEach(() => {
    hooks.states = []; hooks.effects = []; hooks.pending = []; callbacks.clear(); sequence = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callbacks.set(++sequence, callback); return sequence; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
});
afterEach(() => { hooks.effects.forEach(effect => effect.cleanup?.()); vi.unstubAllGlobals(); });
const views = ['front', 'side', 'high'].map(id => ({ id, angle: id, image: `https://example.com/${id}.png`, thumbnail: `https://example.com/${id}.jpg` }));
function render(index: number) {
    let result;
    for (let pass = 0; pass < 2; pass++) {
        hooks.cursor = 0;
        result = PoseImage({ view: views[index], title: '姿势' });
        hooks.pending.splice(0).forEach(effect => effect());
    }
    return result!.props.children[0].props.children as { key: string; props: { className: string; src: string; onLoad: () => void; onError: () => void } }[];
}
function paint() { const pending = [...callbacks.values()]; callbacks.clear(); pending.forEach(callback => callback(0)); }

it('keeps the old image until the requested image loads and has a transparent painted frame', () => {
    expect(render(0)).toHaveLength(1);
    let images = render(1);
    expect(images.map(image => image.props.className)).toEqual(['is-active', '']);
    images[1].props.onLoad();
    render(1); paint();
    expect(render(1)[0].props.className).toBe('is-active');
    paint(); images = render(1);
    expect(images.map(image => image.props.className)).toEqual(['', 'is-active']);
    expect(images[0].props.src).toBe(views[0].image);
});

it('cancels obsolete fades on rapid changes and waits for thumbnail fallback to load', () => {
    render(0);
    render(1)[1].props.onLoad(); render(1); paint();
    let images = render(2); paint(); paint();
    expect(render(2)[0].props.className).toBe('is-active');
    images[2].props.onError(); images = render(2);
    expect(images[2].props.src).toBe(views[2].thumbnail);
    paint(); paint(); expect(render(2)[0].props.className).toBe('is-active');
    images[2].props.onLoad(); render(2); paint(); paint();
    expect(render(2).map(image => image.props.className)).toEqual(['', '', 'is-active']);
});
