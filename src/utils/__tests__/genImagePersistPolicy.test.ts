import { describe, expect, it } from 'vitest';
import {
    shouldInternRemoteGenUrlAsContentRef,
    shouldInternRemoteGenVideoAsContentRef,
} from '../genImagePersistPolicy';

describe('genImagePersistPolicy', () => {
    it('interns blob / data URLs that would otherwise stay as giant V8 strings', () => {
        expect(shouldInternRemoteGenUrlAsContentRef('data:image/png;base64,AAAA')).toBe(true);
        expect(shouldInternRemoteGenUrlAsContentRef('blob:http://localhost/abc')).toBe(true);
    });

    it('does not intern Fal / CDN https results (already downloaded locally)', () => {
        expect(
            shouldInternRemoteGenUrlAsContentRef(
                'https://v3.fal.media/files/rabbit/abc123.png',
            ),
        ).toBe(false);
        expect(shouldInternRemoteGenUrlAsContentRef('http://cdn.example/out.jpg')).toBe(false);
        expect(shouldInternRemoteGenUrlAsContentRef('')).toBe(false);
    });

    it('never interns video results as content_ref / data URL', () => {
        expect(
            shouldInternRemoteGenVideoAsContentRef(
                'https://v3.fal.media/files/rabbit/out.mp4',
            ),
        ).toBe(false);
        expect(shouldInternRemoteGenVideoAsContentRef('data:video/mp4;base64,AAAA')).toBe(false);
        expect(shouldInternRemoteGenVideoAsContentRef('blob:http://localhost/vid')).toBe(false);
        expect(shouldInternRemoteGenVideoAsContentRef('')).toBe(false);
    });
});
