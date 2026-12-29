import { describe, expect, it } from 'vitest';
import {
    getPromptExpandMode,
    parsePromptExpandMode,
    setPromptExpandMode,
} from '../promptExpandMode';

describe('prompt expand mode', () => {
    it('keeps unknown values on the existing inline expand', () => {
        expect(parsePromptExpandMode(null)).toBe('inline');
        expect(parsePromptExpandMode('inline')).toBe('inline');
        expect(parsePromptExpandMode('popup')).toBe('popup');
        expect(parsePromptExpandMode('jimeng')).toBe('inline');
    });

    it('switches the stored choice', () => {
        const previous = getPromptExpandMode();
        setPromptExpandMode('popup');
        expect(getPromptExpandMode()).toBe('popup');
        setPromptExpandMode('inline');
        expect(getPromptExpandMode()).toBe('inline');
        setPromptExpandMode(previous);
    });
});
