import { describe, expect, it } from 'vitest';
import { buildGenParamsFoldSummary } from '../genImageToolbarLayout';

describe('buildGenParamsFoldSummary', () => {
    it('joins up to three trimmed parts', () => {
        expect(buildGenParamsFoldSummary(['Default', 'PNG', '1×'])).toBe('Default · PNG · 1×');
        expect(buildGenParamsFoldSummary(['Default', '', 'PNG', '1×', 'extra'])).toBe('Default · PNG · 1×');
    });

    it('falls back when nothing remains', () => {
        expect(buildGenParamsFoldSummary([null, '  '])).toBe('参数');
        expect(buildGenParamsFoldSummary([], '词库')).toBe('词库');
    });
});
