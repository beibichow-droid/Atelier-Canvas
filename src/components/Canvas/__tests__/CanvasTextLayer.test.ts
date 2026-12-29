import { describe, expect, it } from 'vitest';
import type { CanvasTextBox } from '../../../app/canvasDoodle';
import {
    getCanvasTextDecoration,
    shouldShowCanvasTextBorder,
} from '../CanvasTextLayer';

const text = {
    underline: false,
    strike: false,
} as CanvasTextBox;

describe('CanvasTextLayer helpers', () => {
    it('builds combined text decoration without empty CSS values', () => {
        expect(getCanvasTextDecoration(text)).toBe('none');
        expect(getCanvasTextDecoration({ ...text, underline: true })).toBe('underline');
        expect(getCanvasTextDecoration({ ...text, underline: true, strike: true })).toBe(
            'underline line-through',
        );
    });

    it('shows the border for every interactive text state', () => {
        const base = { isEditing: false, isSelected: false, isHovered: false, isDragging: false };
        expect(shouldShowCanvasTextBorder(base)).toBe(false);
        expect(shouldShowCanvasTextBorder({ ...base, isHovered: true })).toBe(true);
        expect(shouldShowCanvasTextBorder({ ...base, isDragging: true })).toBe(true);
    });
});
