import { describe, expect, it } from 'vitest';
import { getNodeMediaFillClass, getViewportMediaShellClass } from '../viewportMediaShell';

describe('viewportMediaShell', () => {
    it('uses the same dark node fill as the media shell', () => {
        expect(getViewportMediaShellClass(true)).toContain('bg-[#1f1f1f]');
        expect(getNodeMediaFillClass(true)).toBe('bg-[#1f1f1f]');
    });

    it('uses white node fill in light theme', () => {
        expect(getNodeMediaFillClass(false)).toBe('bg-white');
    });
});
