import { describe, expect, it } from 'vitest';
import { resolveHeldOssDisplayUrl } from '../useOssCanvasThumbLodUrl';

describe('resolveHeldOssDisplayUrl', () => {
    it('keeps the current image until the next variant has decoded', () => {
        expect(resolveHeldOssDisplayUrl('thumb-256', 'thumb-512', false)).toBe('thumb-256');
        expect(resolveHeldOssDisplayUrl('thumb-256', 'thumb-512', true)).toBe('thumb-512');
    });

    it('shows the first url and clears immediately', () => {
        expect(resolveHeldOssDisplayUrl('', 'thumb-256', false)).toBe('thumb-256');
        expect(resolveHeldOssDisplayUrl('thumb-256', '', false)).toBe('');
        expect(resolveHeldOssDisplayUrl('thumb-256', 'thumb-256', false)).toBe('thumb-256');
    });
});
