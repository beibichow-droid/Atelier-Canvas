import { describe, expect, it } from 'vitest';
import { buildFloatingPromptHostTransform } from './useFloatingPromptPanelBoundary';
import { GEN_FLOATING_PROMPT_PANEL_HOST_STYLE } from '../constants/genPromptComposerLayout';

describe('floating prompt scales with canvas', () => {
    it('uses world-fixed vertical gap (not 1/zoom screen lock)', () => {
        expect(buildFloatingPromptHostTransform(0, 1)).toBe(
            'translate(calc(-50% + 0px), 18px)',
        );
        expect(buildFloatingPromptHostTransform(0, 0.5)).toBe(
            'translate(calc(-50% + 0px), 18px)',
        );
        expect(buildFloatingPromptHostTransform(40, 2)).toBe(
            'translate(calc(-50% + 20px), 18px)',
        );
    });

    it('keeps the 760px width while capping narrow viewports', () => {
        expect(GEN_FLOATING_PROMPT_PANEL_HOST_STYLE.width).toBe('min(760px, 90vw)');
        expect(GEN_FLOATING_PROMPT_PANEL_HOST_STYLE.maxWidth).toBe(GEN_FLOATING_PROMPT_PANEL_HOST_STYLE.width);
        expect(GEN_FLOATING_PROMPT_PANEL_HOST_STYLE.flexShrink).toBe(0);
    });
});
