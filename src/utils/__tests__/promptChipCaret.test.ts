import { describe, expect, it } from 'vitest';
import {
    isInvisibleChipCaretText,
    PROMPT_CHIP_CARET_ZWSP,
    stripVisibleSpacesAroundZwsp,
} from '../promptChipCaret';

describe('stripVisibleSpacesAroundZwsp', () => {
    it('drops spaces stuck to a caret anchor so delete does not eat them first', () => {
        expect(stripVisibleSpacesAroundZwsp(`${PROMPT_CHIP_CARET_ZWSP} `)).toBe(PROMPT_CHIP_CARET_ZWSP);
        expect(stripVisibleSpacesAroundZwsp(` ${PROMPT_CHIP_CARET_ZWSP}`)).toBe(PROMPT_CHIP_CARET_ZWSP);
        expect(stripVisibleSpacesAroundZwsp(` \t${PROMPT_CHIP_CARET_ZWSP} `)).toBe(PROMPT_CHIP_CARET_ZWSP);
    });
});

describe('isInvisibleChipCaretText', () => {
    it('treats ZWSP and leftover spaces as a single delete hop', () => {
        expect(isInvisibleChipCaretText(PROMPT_CHIP_CARET_ZWSP)).toBe(true);
        expect(isInvisibleChipCaretText(' ')).toBe(true);
        expect(isInvisibleChipCaretText(` ${PROMPT_CHIP_CARET_ZWSP}`)).toBe(true);
        expect(isInvisibleChipCaretText('')).toBe(false);
        expect(isInvisibleChipCaretText('@1')).toBe(false);
        expect(isInvisibleChipCaretText(' hello')).toBe(false);
    });
});
