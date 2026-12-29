import { describe, expect, it } from 'vitest';
import { CompactLightStackBacks, GenResultStackBacks, stackBackCount } from '../GenResultStackFrame';

describe('stackBackCount', () => {
    it('hides backs for a single result', () => {
        expect(stackBackCount(0)).toBe(0);
        expect(stackBackCount(1)).toBe(0);
    });

    it('caps decorative backs at 3', () => {
        expect(stackBackCount(2)).toBe(1);
        expect(stackBackCount(3)).toBe(2);
        expect(stackBackCount(8)).toBe(3);
    });
});

describe('GenResultStackBacks', () => {
    it('renders nothing for a single result', () => {
        expect(GenResultStackBacks({ count: 1, isDark: true })).toBeNull();
    });

    it('renders decorative backs for multi results', () => {
        const el = GenResultStackBacks({ count: 4, isDark: true });
        expect(el).not.toBeNull();
        expect(el?.props['data-compact-stack-backs']).toBe(true);
        expect(el?.props.children).toHaveLength(3);
    });
});

describe('CompactLightStackBacks', () => {
    it('skips a single-result light shell', () => {
        expect(CompactLightStackBacks({ backs: 0, isDark: true })).toBeNull();
    });

    it('keeps a fixed 3-slot host for CSS', () => {
        const el = CompactLightStackBacks({ backs: 2, isDark: true });
        expect(el?.props['data-compact-light-stack']).toBe(2);
        expect(el?.props.children).toHaveLength(3);
    });
});
