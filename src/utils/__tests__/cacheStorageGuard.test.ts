import { describe, expect, it } from 'vitest';
import {
    cachePathsOverlap,
    decideCacheDirectoryChange,
    isAbsoluteCachePath,
    isDriveRootPath,
    isPathInsideAllowedRoots,
    pickNodeLocalAssetId,
    validateCacheDirectoryPath,
} from '../cacheStorageGuard';

describe('cacheStorageGuard', () => {
    it('rejects relative paths and drive roots', () => {
        expect(isAbsoluteCachePath('cache')).toBe(false);
        expect(isAbsoluteCachePath('D:\\HubData')).toBe(true);
        expect(isDriveRootPath('D:\\')).toBe(true);
        expect(isDriveRootPath('D:')).toBe(true);
        expect(isDriveRootPath('D:\\HubData')).toBe(false);
        expect(validateCacheDirectoryPath('HubData').ok).toBe(false);
        expect(validateCacheDirectoryPath('D:\\').ok).toBe(false);
        expect(validateCacheDirectoryPath('D:\\HubData').ok).toBe(true);
    });

    it('rejects overlapping current and next directories', () => {
        expect(cachePathsOverlap('D:\\cache', 'D:\\cache\\nested')).toBe(true);
        expect(cachePathsOverlap('D:\\cache', 'E:\\cache')).toBe(false);
        expect(validateCacheDirectoryPath('D:\\cache\\next', 'D:\\cache').ok).toBe(false);
    });

    it('switches empty and existing cache directories without migration', () => {
        expect(decideCacheDirectoryChange(null, 'D:\\new', { ok: true, empty: true }, false)).toEqual({
            mode: 'set',
        });
        expect(
            decideCacheDirectoryChange(
                'D:\\old',
                'D:\\existing',
                { ok: true, exists: true, looksInitialized: true, empty: false },
                true,
            ),
        ).toEqual({ mode: 'relink' });
        expect(
            decideCacheDirectoryChange(
                'D:\\old',
                'D:\\empty',
                { ok: true, exists: true, empty: true, looksInitialized: false },
                true,
            ),
        ).toEqual({ mode: 'relink' });
        expect(
            decideCacheDirectoryChange(
                'D:\\old',
                'D:\\photos',
                { ok: true, exists: true, empty: false, looksInitialized: false },
                true,
            ),
        ).toEqual({ ok: false, error: 'destination_not_empty' });
    });

    it('only reveals files under allowed roots', () => {
        expect(isPathInsideAllowedRoots('D:\\cache\\images\\a.png', ['D:\\cache'])).toBe(true);
        expect(isPathInsideAllowedRoots('D:\\other\\a.png', ['D:\\cache'])).toBe(false);
        expect(pickNodeLocalAssetId({ settings: { _localCacheAssetId: 'task_1' } })).toBe('task_1');
    });
});
