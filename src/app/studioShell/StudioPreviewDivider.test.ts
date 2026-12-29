import { afterEach, expect, it, vi } from 'vitest';
import { StudioPreviewDivider } from './StudioPreviewDivider';

vi.mock('react', async (original) => ({
    ...await original<typeof import('react')>(),
    useRef: () => ({ current: null }),
    useEffect: () => {},
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));

afterEach(() => vi.unstubAllGlobals());

it('tracks the pointer immediately, bounds both panes, and stops after release', () => {
    const target = new EventTarget();
    vi.stubGlobal('window', target);
    const setProperty = vi.fn();
    const parent = { style: { setProperty }, dataset: {}, getBoundingClientRect: () => ({ width: 1200, right: 1300 }) };
    const element = StudioPreviewDivider();
    element.props.onPointerDown({ button: 0, pointerId: 1, clientX: 820, preventDefault() {}, currentTarget: { parentElement: parent, setPointerCapture() {} } });
    const pointer = (type: string, clientX: number, pointerId = 1) => target.dispatchEvent(Object.assign(new Event(type), { clientX, pointerId, preventDefault() {} }));
    pointer('pointermove', 100, 2);
    expect(setProperty).toHaveBeenLastCalledWith('--studio-preview-width', '480px');
    pointer('pointermove', 760);
    expect(setProperty).toHaveBeenLastCalledWith('--studio-preview-width', '540px');
    pointer('pointerup', 0);
    expect(setProperty).toHaveBeenLastCalledWith('--studio-preview-width', '840px');
    expect(parent.dataset).toEqual({});
    pointer('pointermove', 1200);
    expect(setProperty).toHaveBeenLastCalledWith('--studio-preview-width', '840px');
    element.props.onPointerDown({ button: 0, pointerId: 1, clientX: 2000, preventDefault() {}, currentTarget: { parentElement: parent, setPointerCapture() {} } });
    target.dispatchEvent(new Event('blur'));
    expect(setProperty).toHaveBeenLastCalledWith('--studio-preview-width', '280px');
    expect(parent.dataset).toEqual({});
});
