import { describe, expect, it, vi } from 'vitest';
import {
    isOssSessionBlobEntryAlive,
    remapOssSessionBlobUrlIfDead,
} from '../ossUrlLocalCache';

describe('ossUrlLocalCache blob alive without fetch', () => {
    it('treats empty or revoked entries as dead', () => {
        expect(isOssSessionBlobEntryAlive({ blobUrl: '', revoked: false })).toBe(false);
        expect(isOssSessionBlobEntryAlive({ blobUrl: 'blob:http://localhost/a', revoked: true })).toBe(false);
        expect(isOssSessionBlobEntryAlive({ blobUrl: 'blob:http://localhost/a', revoked: false })).toBe(true);
    });

    it('remaps dead entries by createObjectURL without fetch', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
            throw new Error('fetch must not be used for blob probe');
        });
        const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:http://localhost/fresh');
        const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

        const entry = {
            blob: new Blob(['x'], { type: 'image/png' }),
            blobUrl: 'blob:http://localhost/dead',
            revoked: true,
            urlGeneration: 1,
        };
        const next = await remapOssSessionBlobUrlIfDead(entry);
        expect(next).toBe('blob:http://localhost/fresh');
        expect(entry.blobUrl).toBe('blob:http://localhost/fresh');
        expect(entry.revoked).toBe(false);
        expect(entry.urlGeneration).toBe(2);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(createSpy).toHaveBeenCalledTimes(1);

        // 存活条目不重建
        createSpy.mockClear();
        const same = await remapOssSessionBlobUrlIfDead(entry);
        expect(same).toBe('blob:http://localhost/fresh');
        expect(createSpy).not.toHaveBeenCalled();

        fetchSpy.mockRestore();
        createSpy.mockRestore();
        revokeSpy.mockRestore();
    });
});
