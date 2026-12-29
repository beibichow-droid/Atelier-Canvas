import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    MEDIA_HOSTING_BUCKET_HIDDEN_KEY,
    MEDIA_HOSTING_DOMAIN_HIDDEN_KEY,
    isMediaHostingBucketHidden,
    isMediaHostingDomainHidden,
    isMediaHostingPublicUrlHidden,
    setMediaHostingBucketHidden,
    setMediaHostingDomainHidden,
} from '../mediaHostingOss';

describe('mediaHostingDomainHidden', () => {
    const store = new Map<string, string>();

    beforeEach(() => {
        store.clear();
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => store.get(key) ?? null,
            setItem: (key: string, value: string) => {
                store.set(key, value);
            },
            removeItem: (key: string) => {
                store.delete(key);
            },
        });
        vi.stubGlobal('window', { dispatchEvent: () => true });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('defaults to visible and persists hide for lightbox', () => {
        expect(isMediaHostingDomainHidden()).toBe(false);
        expect(isMediaHostingBucketHidden()).toBe(false);
        expect(isMediaHostingPublicUrlHidden()).toBe(false);
        setMediaHostingDomainHidden(true);
        expect(store.get(MEDIA_HOSTING_DOMAIN_HIDDEN_KEY)).toBe('1');
        expect(isMediaHostingPublicUrlHidden()).toBe(true);
        setMediaHostingDomainHidden(false);
        setMediaHostingBucketHidden(true);
        expect(store.get(MEDIA_HOSTING_BUCKET_HIDDEN_KEY)).toBe('1');
        expect(isMediaHostingPublicUrlHidden()).toBe(true);
        setMediaHostingBucketHidden(false);
        expect(isMediaHostingPublicUrlHidden()).toBe(false);
    });
});
