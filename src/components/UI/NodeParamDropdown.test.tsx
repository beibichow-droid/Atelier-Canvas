import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeParamDropdown } from './NodeParamDropdown';

const hooks = vi.hoisted(() => ({ refs: [] as unknown[], layouts: [] as Array<() => void | (() => void)> }));
vi.mock('react', async importOriginal => ({
    ...await importOriginal<object>(),
    useRef: (current: unknown) => ({ current: current === null ? hooks.refs.shift() : current }),
    useCallback: (callback: unknown) => callback,
    useLayoutEffect: (effect: () => void | (() => void)) => hooks.layouts.push(effect),
    useEffect: () => {},
}));
vi.mock('react-dom', () => ({ createPortal: (content: unknown) => content }));
vi.mock('./Modal', () => ({ useModalNestedMenuZIndex: () => 9999 }));
vi.mock('./ModelBrandLogo', () => ({ ModelBrandLogo: () => null }));
vi.mock('../../i18n/uiLanguage', () => ({ useUiLanguage: () => {}, tUi: (value: unknown) => value }));
vi.mock('../../utils/dropdownScrollToSelected', () => ({ scrollDropdownMenuToSelected: () => {}, DROPDOWN_OPTION_SELECTED_ATTR: 'data-dropdown-option-selected' }));

describe('nested channel menu anchor tracking', () => {
    let rect: { left: number; right: number; top: number; bottom: number; width: number };
    let style: Record<string, string>;
    let nextFrame: FrameRequestCallback | undefined;
    const cleanups: Array<() => void> = [];

    beforeEach(() => {
        hooks.layouts.length = 0;
        nextFrame = undefined;
        rect = { left: 500, right: 820, top: 400, bottom: 700, width: 320 };
        style = {};
        vi.stubGlobal('window', { innerWidth: 1600, innerHeight: 900, addEventListener: vi.fn(), removeEventListener: vi.fn() });
        vi.stubGlobal('document', { body: {} });
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { nextFrame = callback; return 1; }));
        vi.stubGlobal('cancelAnimationFrame', vi.fn());
    });

    afterEach(() => {
        cleanups.splice(0).forEach(cleanup => cleanup());
        vi.unstubAllGlobals();
    });

    function open(nested: boolean) {
        const anchor = { getBoundingClientRect: () => rect };
        const button = { ...anchor, parentElement: null, closest: () => nested ? anchor : null };
        const menu = { style, getBoundingClientRect: () => ({ width: 240 }) };
        hooks.refs = [button, menu, null];
        NodeParamDropdown({
            scopeId: 'channel', dropdownType: 'source', value: 'official', options: [{ value: 'official', label: '官渠' }],
            isDark: true, activeDropdown: { nodeId: 'channel', type: 'source' }, setActiveDropdown: () => {}, onSelect: () => {},
            trackAnchorAnimation: false, menuLayout: 'bubbles',
        });
        for (const effect of hooks.layouts) {
            const cleanup = effect();
            if (cleanup) cleanups.push(cleanup);
        }
    }

    it('follows its parent menu after canvas movement without resize or scroll events', () => {
        open(true);
        expect(style.left).toBe('540px');
        expect(style.bottom).toBe('504px');
        rect = { ...rect, left: 390, right: 710, top: 280, bottom: 580 };
        nextFrame?.(16);
        expect(style.left).toBe('430px');
        expect(style.bottom).toBe('624px');
    });

    it('keeps stationary standalone switchers on layout events', () => {
        open(false);
        expect(style.left).toBe('540px');
        expect(requestAnimationFrame).not.toHaveBeenCalled();
        expect(window.addEventListener).toHaveBeenCalledWith('resize', expect.any(Function));
    });
});
