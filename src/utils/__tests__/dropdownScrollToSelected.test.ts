import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    DROPDOWN_OPTION_KEY_ATTR,
    DROPDOWN_OPTION_SELECTED_ATTR,
    scrollDropdownMenuToSelected,
} from '../dropdownScrollToSelected';

type FakeEl = {
    style: { overflowY: string };
    scrollTop: number;
    scrollLeft: number;
    scrollWidth: number;
    clientWidth: number;
    parentElement: FakeEl | null;
    querySelector: (selector: string) => FakeEl | null;
    getBoundingClientRect: () => {
        top: number;
        bottom: number;
        left: number;
        right: number;
        width: number;
        height: number;
    };
    getAttribute?: (name: string) => string | null;
};

function fakeEl(init: {
    overflowY?: string;
    top: number;
    height: number;
    scrollTop?: number;
    attr?: Record<string, string>;
    child?: FakeEl;
}): FakeEl {
    const node: FakeEl = {
        style: { overflowY: init.overflowY ?? 'visible' },
        scrollTop: init.scrollTop ?? 0,
        scrollLeft: 0,
        scrollWidth: 200,
        clientWidth: 200,
        parentElement: null,
        querySelector: () => init.child ?? (init.attr ? node : null),
        getBoundingClientRect: () => ({
            top: init.top,
            bottom: init.top + init.height,
            left: 0,
            right: 200,
            width: 200,
            height: init.height,
        }),
        getAttribute: (name) => init.attr?.[name] ?? null,
    };
    return node;
}

describe('scrollDropdownMenuToSelected', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    function stubDom() {
        const body = {};
        const documentElement = {};
        vi.stubGlobal('document', { body, documentElement });
        vi.stubGlobal('window', {
            getComputedStyle: (el: FakeEl) => ({ overflowY: el.style.overflowY }),
        });
    }

    it('does not move scrollTop when the selected item is already fully visible (nearest)', () => {
        stubDom();
        const item = fakeEl({
            top: 140,
            height: 28,
            attr: { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' },
        });
        const menu = fakeEl({ overflowY: 'auto', top: 100, height: 200, scrollTop: 80, child: item });
        item.parentElement = menu;

        scrollDropdownMenuToSelected(menu as unknown as HTMLElement);
        expect(menu.scrollTop).toBe(80);
    });

    it('scrolls the overflow ancestor, not an inner wrapper', () => {
        stubDom();
        const item = fakeEl({
            top: 360,
            height: 28,
            attr: { [DROPDOWN_OPTION_KEY_ATTR]: 'jimeng' },
        });
        const wrap = fakeEl({ overflowY: 'visible', top: 100, height: 400, child: item });
        const menu = fakeEl({ overflowY: 'auto', top: 100, height: 200, scrollTop: 0 });
        item.parentElement = wrap;
        wrap.parentElement = menu;

        scrollDropdownMenuToSelected(wrap as unknown as HTMLElement, { selectedKey: 'jimeng' });
        expect(menu.scrollTop).toBe(92);
        expect(wrap.scrollTop).toBe(0);
    });
});
