import { describe, expect, it } from 'vitest';
import { summarizeDebugValue } from '../debugValueSummary';

describe('summarizeDebugValue', () => {
    it('replaces large data URLs without retaining their contents', () => {
        const dataUrl = `data:image/png;base64,${'A'.repeat(20_000)}`;
        const summary = summarizeDebugValue({ image: dataUrl }) as { image: string };

        expect(summary.image).toContain('data:image/png;base64,');
        expect(summary.image).toContain(`${dataUrl.length} chars`);
        expect(summary.image.length).toBeLessThan(100);
    });

    it('summarizes nested arrays and circular objects', () => {
        const value: Record<string, unknown> = { values: Array.from({ length: 25 }, (_, i) => i) };
        value.self = value;

        const summary = summarizeDebugValue(value) as {
            values: unknown[];
            self: string;
        };

        expect(summary.values).toHaveLength(21);
        expect(summary.values[20]).toBe('[+5 items]');
        expect(summary.self).toBe('[Circular]');
    });
});
