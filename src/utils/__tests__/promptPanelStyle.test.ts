import { afterEach, describe, expect, it } from 'vitest';
import {
    PROMPT_PANEL_STYLE_OPTIONS,
    PROMPT_PANEL_STYLES,
    getPromptPanelStyle,
    hydratePromptPanelStyleFromStorage,
    parsePromptPanelStyle,
    setPromptPanelStyle,
} from '../promptPanelStyle';

describe('promptPanelStyle', () => {
    const initial = getPromptPanelStyle();

    afterEach(() => {
        setPromptPanelStyle(initial);
    });

    it('falls back to default for unknown or empty values', () => {
        expect(parsePromptPanelStyle(null)).toBe('default');
        expect(parsePromptPanelStyle('')).toBe('default');
        expect(parsePromptPanelStyle('unknown')).toBe('default');
        for (const id of PROMPT_PANEL_STYLES) {
            expect(parsePromptPanelStyle(id)).toBe(id);
        }
    });

    it('includes default plus all four lightweight presets in options', () => {
        expect(PROMPT_PANEL_STYLE_OPTIONS.map((opt) => opt.id)).toEqual([
            'default',
            'glass',
            'linear',
            'split',
            'zen',
        ]);
    });

    it('updates state, localStorage, and documentElement dataset', () => {
        setPromptPanelStyle('glass');
        expect(getPromptPanelStyle()).toBe('glass');
        if (typeof document !== 'undefined') {
            expect(document.documentElement.dataset.promptPanelStyle).toBe('glass');
        }

        setPromptPanelStyle('split');
        expect(getPromptPanelStyle()).toBe('split');
        if (typeof document !== 'undefined') {
            expect(document.documentElement.dataset.promptPanelStyle).toBe('split');
        }

        setPromptPanelStyle('default');
        expect(getPromptPanelStyle()).toBe('default');
        if (typeof document !== 'undefined') {
            expect(document.documentElement.dataset.promptPanelStyle).toBeUndefined();
        }
    });

    it('hydrates stored style after disk localStorage mirror restores', () => {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem('qiaodoumayi_prompt_panel_style', 'zen');
        expect(hydratePromptPanelStyleFromStorage()).toBe('zen');
        expect(getPromptPanelStyle()).toBe('zen');
        if (typeof document !== 'undefined') {
            expect(document.documentElement.dataset.promptPanelStyle).toBe('zen');
        }
    });
});
