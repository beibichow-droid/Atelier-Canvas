import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    AT_MENTION_DROPDOWN_MAX_HEIGHT,
    computeAtMentionDropdownPosition,
} from '../atMentionDropdownPosition';

function caretRect(left: number, top: number, height = 18): DOMRect {
    return {
        left,
        top,
        right: left,
        bottom: top + height,
        width: 0,
        height,
        x: left,
        y: top,
        toJSON() {
            return this;
        },
    } as DOMRect;
}

describe('computeAtMentionDropdownPosition', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('places the menu just after the caret when there is room below', () => {
        vi.stubGlobal('innerWidth', 1280);
        vi.stubGlobal('innerHeight', 720);
        const pos = computeAtMentionDropdownPosition(caretRect(40, 80), null, 280, 340, 180);
        expect(pos.left).toBe(44);
        expect(pos.top).toBe(104);
    });

    it('hugs the caret above using actual height instead of maxHeight', () => {
        vi.stubGlobal('innerWidth', 1280);
        vi.stubGlobal('innerHeight', 720);
        const pos = computeAtMentionDropdownPosition(
            caretRect(40, 680),
            null,
            280,
            AT_MENTION_DROPDOWN_MAX_HEIGHT,
            180,
        );
        expect(pos.left).toBe(44);
        expect(pos.top).toBe(680 - 180 - 6);
    });

    it('keeps an edit-image asset menu above the composer and inside its workspace', () => {
        vi.stubGlobal('innerWidth', 1440);
        vi.stubGlobal('innerHeight', 900);
        const pos = computeAtMentionDropdownPosition(
            caretRect(720, 620),
            null,
            280,
            340,
            180,
            {
                preferAbove: true,
                boundaryRect: { left: 80, top: 40, right: 1200, bottom: 700 },
            },
        );
        expect(pos.top).toBe(620 - 180 - 6);
        expect(pos.left).toBeGreaterThanOrEqual(80);
        expect(pos.left + 280).toBeLessThanOrEqual(1200);
    });
});
