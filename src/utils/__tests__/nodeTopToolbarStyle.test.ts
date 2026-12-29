import { afterEach, describe, expect, it } from 'vitest';
import {
    NODE_TOP_TOOLBAR_STYLES,
    NODE_TOP_TOOLBAR_STYLE_OPTIONS,
    getNodeTopToolbarStyle,
    hydrateNodeTopToolbarStyleFromStorage,
    isNodeTopToolbarToolsMenuAttr,
    parseNodeTopToolbarStyle,
    setNodeTopToolbarStyle,
} from '../nodeTopToolbarStyle';

describe('nodeTopToolbarStyle', () => {
    const initial = getNodeTopToolbarStyle();

    afterEach(() => {
        setNodeTopToolbarStyle(initial);
    });

    it('falls back to default for unknown values and parses valid presets', () => {
        expect(parseNodeTopToolbarStyle(null)).toBe('default');
        expect(parseNodeTopToolbarStyle('')).toBe('default');
        expect(parseNodeTopToolbarStyle('legacy')).toBe('default');
        for (const id of NODE_TOP_TOOLBAR_STYLES) {
            expect(parseNodeTopToolbarStyle(id)).toBe(id);
        }
    });

    it('exposes default plus four toolbar interaction presets', () => {
        expect(NODE_TOP_TOOLBAR_STYLE_OPTIONS.map((opt) => opt.id)).toEqual([
            'default',
            'quiet',
            'linear',
            'split',
            'morph',
        ]);
    });

    it('recognizes node top toolbar tools menu portal attributes', () => {
        expect(isNodeTopToolbarToolsMenuAttr('data-gen-media-tools-menu')).toBe(true);
        expect(isNodeTopToolbarToolsMenuAttr('data-input-image-tools-menu')).toBe(true);
        expect(isNodeTopToolbarToolsMenuAttr('data-image-result-tools-menu')).toBe(true);
        expect(isNodeTopToolbarToolsMenuAttr('data-gen-media-video-frame-menu')).toBe(false);
        expect(isNodeTopToolbarToolsMenuAttr(undefined)).toBe(false);
    });

    it('updates state and syncs documentElement dataset', () => {
        setNodeTopToolbarStyle('split');
        expect(getNodeTopToolbarStyle()).toBe('split');
        if (typeof document !== 'undefined') {
            expect(document.documentElement.dataset.nodeTopToolbarStyle).toBe('split');
        }

        setNodeTopToolbarStyle('default');
        expect(getNodeTopToolbarStyle()).toBe('default');
        if (typeof document !== 'undefined') {
            expect(document.documentElement.dataset.nodeTopToolbarStyle).toBeUndefined();
        }
    });

    it('hydrates stored style after disk localStorage mirror restores', () => {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem('qiaodoumayi_node_top_toolbar_style', 'linear');
        expect(hydrateNodeTopToolbarStyleFromStorage()).toBe('linear');
        expect(getNodeTopToolbarStyle()).toBe('linear');
        if (typeof document !== 'undefined') {
            expect(document.documentElement.dataset.nodeTopToolbarStyle).toBe('linear');
        }
    });
});
