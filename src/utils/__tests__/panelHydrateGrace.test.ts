import { afterEach, describe, expect, it } from 'vitest';
import {
    PANEL_CLOSE_GRACE_MS,
    __resetPanelHydrateGraceForTest,
    isPanelHydrateGraceActive,
    markPanelHydrateGrace,
} from '../panelHydrateGrace';

describe('panelHydrateGrace', () => {
    afterEach(() => {
        __resetPanelHydrateGraceForTest();
    });

    it('is inactive by default', () => {
        expect(isPanelHydrateGraceActive()).toBe(false);
    });

    it('covers close-to-canvas window so reclaim does not run immediately', () => {
        markPanelHydrateGrace(PANEL_CLOSE_GRACE_MS);
        expect(isPanelHydrateGraceActive()).toBe(true);
        expect(isPanelHydrateGraceActive(Date.now() + 1_000)).toBe(true);
        expect(isPanelHydrateGraceActive(Date.now() + PANEL_CLOSE_GRACE_MS + 50)).toBe(false);
    });

    it('extends rather than shortens an existing grace', () => {
        markPanelHydrateGrace(5_000);
        markPanelHydrateGrace(1_000);
        expect(isPanelHydrateGraceActive(Date.now() + 3_000)).toBe(true);
    });
});
