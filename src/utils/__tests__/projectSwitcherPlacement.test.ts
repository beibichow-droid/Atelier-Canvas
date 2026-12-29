import { describe, expect, it } from 'vitest';
import {
    PROJECT_SWITCHER_CHROME_HEIGHT,
    PROJECT_SWITCHER_GAP,
    PROJECT_SWITCHER_LIST_MAX_HEIGHT,
    PROJECT_SWITCHER_MARGIN,
    PROJECT_SWITCHER_MIN_LIST_HEIGHT,
    PROJECT_SWITCHER_PANEL_WIDTH,
    resolveProjectSwitcherCeiling,
    resolveProjectSwitcherListMaxHeight,
} from '../projectSwitcherPlacement';

const menu = { left: 16, top: 50, width: PROJECT_SWITCHER_PANEL_WIDTH };

describe('resolveProjectSwitcherCeiling', () => {
    it('uses the window bottom when the toolbar sits in another column', () => {
        expect(resolveProjectSwitcherCeiling(menu, 800, [{
            left: 400, top: 200, right: 456, bottom: 560, width: 56, height: 360,
        }])).toBe(800 - PROJECT_SWITCHER_MARGIN);
    });

    it('stops above a side toolbar in the same column', () => {
        expect(resolveProjectSwitcherCeiling(menu, 800, [{
            left: 16, top: 360, right: 72, bottom: 700, width: 56, height: 340,
        }])).toBe(360 - PROJECT_SWITCHER_MARGIN);
    });

    it('ignores a full-height sidebar that already covers the menu from above', () => {
        expect(resolveProjectSwitcherCeiling(menu, 800, [{
            left: 0, top: 8, right: 240, bottom: 780, width: 240, height: 772,
        }])).toBe(800 - PROJECT_SWITCHER_MARGIN);
    });
});

describe('resolveProjectSwitcherListMaxHeight', () => {
    it('keeps the original list length when the window is tall and clear', () => {
        expect(resolveProjectSwitcherListMaxHeight({
            menuTop: menu.top,
            menuLeft: menu.left,
            viewportHeight: 900,
        })).toBe(PROJECT_SWITCHER_LIST_MAX_HEIGHT);
    });

    it('shortens when a windowed sidebar toolbar sits under the menu', () => {
        const height = resolveProjectSwitcherListMaxHeight({
            menuTop: menu.top,
            menuLeft: menu.left,
            viewportHeight: 520,
            obstacles: [{ left: 16, top: 280, right: 72, bottom: 500, width: 56, height: 220 }],
        });
        expect(height).toBe(280 - PROJECT_SWITCHER_MARGIN - menu.top - PROJECT_SWITCHER_CHROME_HEIGHT);
        expect(height).toBeLessThan(PROJECT_SWITCHER_LIST_MAX_HEIGHT);
        expect(height).toBeGreaterThanOrEqual(PROJECT_SWITCHER_MIN_LIST_HEIGHT);
    });

    it('grows toward the toolbar when the window has extra room', () => {
        const height = resolveProjectSwitcherListMaxHeight({
            menuTop: menu.top,
            menuLeft: menu.left,
            viewportHeight: 1200,
            obstacles: [{ left: 16, top: 720, right: 72, bottom: 1100, width: 56, height: 380 }],
        });
        expect(height).toBeGreaterThan(PROJECT_SWITCHER_LIST_MAX_HEIGHT);
        expect(height).toBe(720 - PROJECT_SWITCHER_MARGIN - menu.top - PROJECT_SWITCHER_CHROME_HEIGHT);
    });

    it('never drops below the minimum in a very short window', () => {
        expect(resolveProjectSwitcherListMaxHeight({
            menuTop: menu.top + PROJECT_SWITCHER_GAP,
            menuLeft: menu.left,
            viewportHeight: 200,
        })).toBe(PROJECT_SWITCHER_MIN_LIST_HEIGHT);
    });
});
