import { afterEach, describe, expect, it } from 'vitest';
import {
    isLocalPathUnderCurrentCacheRoot,
    isTauriAssetUrlUnderCurrentCacheRoot,
    setCurrentLocalCacheRoot,
} from '../canvasStorageMode';

describe('current cache root guards', () => {
    afterEach(() => setCurrentLocalCacheRoot(null));

    it('rejects leftover Downloads cache paths after the root moves', () => {
        setCurrentLocalCacheRoot('E:/huancun');
        expect(isLocalPathUnderCurrentCacheRoot('E:/huancun/local/hero.jpg')).toBe(true);
        expect(isLocalPathUnderCurrentCacheRoot('C:/Users/zxyew/Downloads/新画布缓存/local/hero.jpg')).toBe(false);
        expect(isTauriAssetUrlUnderCurrentCacheRoot(
            'http://asset.localhost/C%3A/Users/zxyew/Downloads/%E6%96%B0%E7%94%BB%E5%B8%83%E7%BC%93%E5%AD%98/local/hero.jpg',
        )).toBe(false);
        expect(isTauriAssetUrlUnderCurrentCacheRoot('http://asset.localhost/E%3A/huancun/local/hero.jpg')).toBe(true);
    });
});
