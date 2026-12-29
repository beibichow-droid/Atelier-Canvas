import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InspirationVideo } from './InspirationVideo';

const hooks = vi.hoisted(() => ({ effects: [] as Array<() => void | (() => void)> }));
vi.mock('react', async original => ({
    ...await original<typeof import('react')>(),
    useRef: (current: unknown) => ({ current }),
    useState: (value: unknown) => [value, vi.fn()],
    useEffect: (effect: () => void | (() => void)) => { hooks.effects.push(effect); },
}));
let cleanups: Array<() => void> = [];
beforeEach(() => {
    hooks.effects = [];
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
});
afterEach(() => { cleanups.forEach(cleanup => cleanup()); cleanups = []; vi.unstubAllGlobals(); });

function mount(hovered = false) {
    const tree = InspirationVideo({ src: 'https://example.com/clip.mp4', title: '案例', onError: vi.fn() });
    const media = tree.props.children[0];
    const element = { paused: true, currentTime: 0, duration: 15, videoWidth: 1280, videoHeight: 720,
        getAttribute: () => media.props.src, removeAttribute: vi.fn(), load: vi.fn(),
        play: vi.fn(async () => {}), pause: vi.fn(),
    };
    media.ref.current = element;
    (tree as unknown as { ref: { current: unknown } }).ref.current = { matches: () => hovered };
    return { tree, media, element, commit: () => { cleanups = hooks.effects.map(effect => effect()).filter((cleanup): cleanup is () => void => typeof cleanup === 'function'); } };
}

it('keeps a hover request through mounting and metadata loading, and cancels it on leave', async () => {
    const { tree, media, element, commit } = mount();
    tree.props.onPointerEnter({ pointerType: 'mouse' });
    commit();
    media.props.onLoadedMetadata({ currentTarget: element });
    expect(element.currentTime).toBe(0);
    element.play.mockClear();
    media.props.onCanPlay();
    expect(element.play).toHaveBeenCalledOnce();
    tree.props.onPointerLeave({ pointerType: 'mouse' });
    element.play.mockClear();
    media.props.onCanPlay();
    await Promise.resolve();
    expect(element.play).not.toHaveBeenCalled();
    expect(element.pause).toHaveBeenCalled();
});

it('starts when mounted under a stationary pointer and keeps hover previews looping', () => {
    const { media, element, commit } = mount(true);
    commit();
    expect(element.play).toHaveBeenCalledOnce();
    expect(media.props.muted).toBe(true);
    expect(media.props.loop).toBe(true);
});

it('keeps touch playback explicit', () => {
    const { tree, element, commit } = mount();
    commit();
    tree.props.onPointerEnter({ pointerType: 'touch' });
    expect(element.play).not.toHaveBeenCalled();
});
