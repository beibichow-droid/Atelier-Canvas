import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DesktopTitlebar } from './DesktopTitlebar';
import { CANVAS_WINDOW_RESIZE_SETTLE_MS } from '../../utils/canvasWindowResize';

const mocks = vi.hoisted(() => ({
    effects: [] as Array<() => void | (() => void)>,
    isMaximized: vi.fn(),
    setState: vi.fn(),
}));
vi.mock('react', async original => ({
    ...await original<typeof import('react')>(),
    useState: (value: unknown) => [typeof value === 'function' ? value() : value, mocks.setState],
    useEffect: (effect: () => void | (() => void)) => { mocks.effects.push(effect); },
}));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ isMaximized: mocks.isMaximized }) }));
vi.mock('../../i18n/uiLanguage', () => ({ useUiLanguage() {}, tUi: (text: string) => text }));

let target: EventTarget;
let cleanup: () => void;
beforeEach(async () => {
    vi.useFakeTimers();
    mocks.effects = [];
    mocks.isMaximized.mockReset().mockResolvedValue(false);
    mocks.setState.mockReset();
    target = new EventTarget();
    vi.stubGlobal('window', Object.assign(target, { __TAURI__: {} }));
    vi.stubGlobal('document', { documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {} } } });
    DesktopTitlebar({ isDark: true });
    cleanup = mocks.effects[0]() as () => void;
    await vi.dynamicImportSettled();
    expect(mocks.isMaximized).toHaveBeenCalledTimes(1);
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('queries the native maximize state once after a continuous window resize', async () => {
    mocks.isMaximized.mockResolvedValue(true);
    for (let i = 0; i < 30; i++) {
        target.dispatchEvent(new Event('resize'));
        await vi.advanceTimersByTimeAsync(16);
    }
    expect(mocks.isMaximized).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CANVAS_WINDOW_RESIZE_SETTLE_MS);
    await vi.dynamicImportSettled();
    expect(mocks.isMaximized).toHaveBeenCalledTimes(2);
    expect(mocks.setState).toHaveBeenLastCalledWith(true);
});

it('cancels pending queries and removes the resize listener on unmount', async () => {
    target.dispatchEvent(new Event('resize'));
    cleanup();
    target.dispatchEvent(new Event('resize'));
    await vi.advanceTimersByTimeAsync(CANVAS_WINDOW_RESIZE_SETTLE_MS);
    expect(mocks.isMaximized).toHaveBeenCalledTimes(1);
});

it('ignores a query that resolves after unmount', async () => {
    let resolve: (maximized: boolean) => void = () => {};
    mocks.isMaximized.mockImplementation(() => new Promise<boolean>(done => { resolve = done; }));
    target.dispatchEvent(new Event('resize'));
    await vi.advanceTimersByTimeAsync(CANVAS_WINDOW_RESIZE_SETTLE_MS);
    await vi.dynamicImportSettled();
    cleanup();
    mocks.setState.mockClear();
    resolve(true);
    await Promise.resolve();
    expect(mocks.setState).not.toHaveBeenCalled();
});
