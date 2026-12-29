import { describe, expect, it } from 'vitest';
import {
    isNodeShellCompactPreviewControlHit,
    isNodeShellConnectorHit,
    isNodeShellFocusEditChromeHit,
    isNodeShellFormOrContentEditableHit,
    isNodeShellNativeFormControlHit,
    isNodeShellPortalSplitModalHit,
    isNodeShellSideToolHit,
    isNodeShellTouchForwardChromeHit,
    isNodeShellVideoTimelineInteractiveHit,
    shouldSkipFocusEditTargetPrompt,
} from '../canvasNodeWrapperHitTest';

function fakeEl(opts: {
    tag?: string;
    editable?: boolean;
    closestToken?: string;
    inputType?: string;
}): HTMLElement {
    const tag = opts.tag ?? 'DIV';
    const el = {
        tagName: tag,
        isContentEditable: opts.editable ?? false,
        type: opts.inputType,
        closest(selector: string) {
            const token = opts.closestToken;
            if (!token) return null;
            return selector.includes(token) ? el : null;
        },
    };
    return el as unknown as HTMLElement;
}

describe('node shell hit-test policy', () => {
    it('lets layer drag surfaces own touch gestures while the board background can drag the node', () => {
        expect(isNodeShellTouchForwardChromeHit(fakeEl({ closestToken: '[data-edit-image-move-surface]' }))).toBe(true);
        expect(isNodeShellTouchForwardChromeHit(fakeEl({ tag: 'DIV' }))).toBe(false);
    });
    it('ignores double-clicks on side tools when opening the lightbox', () => {
        expect(isNodeShellSideToolHit(fakeEl({ closestToken: 'data-one-click-layer-panel' }))).toBe(true);
        expect(isNodeShellSideToolHit(fakeEl({ closestToken: 'sketch-toolbar' }))).toBe(true);
        expect(isNodeShellSideToolHit(fakeEl({ closestToken: 'data-compact-gen-preview' }))).toBe(false);
    });
    it('treats native form tags as drag exclusions', () => {
        expect(isNodeShellNativeFormControlHit(fakeEl({ tag: 'INPUT' }))).toBe(true);
        expect(isNodeShellNativeFormControlHit(fakeEl({ tag: 'BUTTON' }))).toBe(true);
        expect(isNodeShellNativeFormControlHit(fakeEl({ tag: 'DIV' }))).toBe(false);
        expect(isNodeShellNativeFormControlHit(fakeEl({ closestToken: 'textarea' }))).toBe(true);
    });

    it('does not start node drag from connector chrome', () => {
        expect(isNodeShellConnectorHit(fakeEl({ closestToken: '.connector' }))).toBe(true);
        expect(isNodeShellConnectorHit(fakeEl({ closestToken: '.node-input-connector-hit' }))).toBe(true);
        expect(isNodeShellConnectorHit(fakeEl({ tag: 'DIV' }))).toBe(false);
    });

    it('keeps focus-edit chrome and prompt-panel skips distinct', () => {
        expect(isNodeShellFocusEditChromeHit(fakeEl({ closestToken: '.connector' }))).toBe(true);
        expect(isNodeShellFormOrContentEditableHit(fakeEl({ closestToken: '[contenteditable="true"]' }))).toBe(true);
        expect(shouldSkipFocusEditTargetPrompt(fakeEl({ closestToken: '[data-gen-prompt-panel]' }))).toBe(true);
        expect(isNodeShellFocusEditChromeHit(fakeEl({ closestToken: '[data-gen-prompt-panel]' }))).toBe(false);
    });

    it('recognizes split-modals and compact preview controls', () => {
        expect(isNodeShellPortalSplitModalHit(fakeEl({ closestToken: '[data-free-split-modal]' }))).toBe(true);
        expect(isNodeShellCompactPreviewControlHit(fakeEl({ closestToken: '[data-simple-video-controls]' }))).toBe(true);
        expect(isNodeShellCompactPreviewControlHit(fakeEl({ tag: 'DIV' }))).toBe(false);
        expect(isNodeShellVideoTimelineInteractiveHit(fakeEl({ closestToken: '[data-video-timeline-interactive]' }))).toBe(true);
        expect(isNodeShellVideoTimelineInteractiveHit(fakeEl({ closestToken: '[data-video-timeline-workspace]' }))).toBe(true);
        expect(isNodeShellVideoTimelineInteractiveHit(fakeEl({ tag: 'DIV' }))).toBe(false);
    });
});
