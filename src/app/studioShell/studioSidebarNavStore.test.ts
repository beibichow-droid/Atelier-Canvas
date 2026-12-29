import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    DEFAULT_STUDIO_NAV_ORDER,
    MINIMAL_STUDIO_NAV_HIDDEN,
    STUDIO_SIDEBAR_NAV_KEY,
    applyStudioNavPreset,
    getStudioSidebarNav,
    isStudioNavItemActive,
    isStudioSidebarNavCustomized,
    isStudioSidebarNavMinimal,
    moveStudioNavItem,
    parseStudioSidebarNav,
    reconcileStudioNavOrder,
    reorderStudioNavBefore,
    sanitizeStudioNavHidden,
    setStudioNavVisible,
    splitStudioNavGroups,
    toggleStudioNavToolsCollapsed,
    toggleStudioNavVisible,
} from './studioSidebarNavStore';

function createMemoryStorage() {
    const map = new Map<string, string>();
    return {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => { map.set(key, value); },
        removeItem: (key: string) => { map.delete(key); },
        clear: () => { map.clear(); },
    };
}

describe('studioSidebarNavStore', () => {
    let storage: ReturnType<typeof createMemoryStorage>;

    beforeEach(() => {
        storage = createMemoryStorage();
        vi.stubGlobal('localStorage', storage);
        applyStudioNavPreset('reset');
    });

    it('reconciles invalid, duplicate, and missing nav ids while preserving order', () => {
        const order = reconcileStudioNavOrder(['canvas', 'unknown', 'canvas', 'materials']);
        expect(order.slice(0, 2)).toEqual(['canvas', 'materials']);
        expect(order).toHaveLength(DEFAULT_STUDIO_NAV_ORDER.length);
        expect(new Set(order).size).toBe(DEFAULT_STUDIO_NAV_ORDER.length);
    });

    it('never hides every navigation item', () => {
        const hidden = sanitizeStudioNavHidden([...DEFAULT_STUDIO_NAV_ORDER], DEFAULT_STUDIO_NAV_ORDER);
        expect(hidden).toHaveLength(DEFAULT_STUDIO_NAV_ORDER.length - 1);
        expect(hidden).not.toContain('home');

        for (const id of DEFAULT_STUDIO_NAV_ORDER) {
            setStudioNavVisible(id, false);
        }
        const current = getStudioSidebarNav();
        expect(current.order.length - current.hidden.length).toBe(1);
    });

    it('parses corrupt payloads back to safe defaults', () => {
        expect(parseStudioSidebarNav(null)).toEqual({
            order: [...DEFAULT_STUDIO_NAV_ORDER],
            hidden: [],
            toolsCollapsed: false,
        });
        expect(parseStudioSidebarNav({ order: 'bad', hidden: [123, 'bots'], toolsCollapsed: 1 })).toEqual({
            order: [...DEFAULT_STUDIO_NAV_ORDER],
            hidden: ['bots'],
            toolsCollapsed: true,
        });
    });

    it('toggles visibility, applies minimal/all/reset presets, and persists', () => {
        toggleStudioNavVisible('bots');
        expect(getStudioSidebarNav().hidden).toEqual(['bots']);
        expect(isStudioSidebarNavCustomized(getStudioSidebarNav())).toBe(true);
        expect(JSON.parse(storage.getItem(STUDIO_SIDEBAR_NAV_KEY) || '{}').hidden).toEqual(['bots']);

        applyStudioNavPreset('minimal');
        expect(isStudioSidebarNavMinimal(getStudioSidebarNav())).toBe(true);
        expect(splitStudioNavGroups(getStudioSidebarNav()).hiddenIds).toEqual(expect.arrayContaining([...MINIMAL_STUDIO_NAV_HIDDEN]));

        toggleStudioNavToolsCollapsed();
        expect(getStudioSidebarNav().toolsCollapsed).toBe(true);

        applyStudioNavPreset('all');
        expect(getStudioSidebarNav().hidden).toEqual([]);
        expect(getStudioSidebarNav().toolsCollapsed).toBe(false);

        applyStudioNavPreset('reset');
        expect(isStudioSidebarNavCustomized(getStudioSidebarNav())).toBe(false);
    });

    it('reorders items only within the same group', () => {
        moveStudioNavItem('canvas', -1);
        expect(splitStudioNavGroups(getStudioSidebarNav()).core).toEqual(['home', 'canvas', 'projects']);

        reorderStudioNavBefore('materials', 'generation');
        expect(splitStudioNavGroups(getStudioSidebarNav()).tools[0]).toBe('materials');

        const beforeCross = getStudioSidebarNav().order;
        reorderStudioNavBefore('materials', 'home');
        expect(getStudioSidebarNav().order).toEqual(beforeCross);
    });

    it('keeps active state mapping aligned with home landing and toolbox subviews', () => {
        expect(isStudioNavItemActive('home', 'home', true)).toBe(true);
        expect(isStudioNavItemActive('home', 'home', false)).toBe(false);
        expect(isStudioNavItemActive('toolbox', 'plugins', false)).toBe(true);
        expect(isStudioNavItemActive('toolbox', 'connectors', false)).toBe(true);
        expect(isStudioNavItemActive('toolbox', 'inspiration', false)).toBe(true);
        expect(isStudioNavItemActive('bots', 'bots', false)).toBe(true);
    });
});
