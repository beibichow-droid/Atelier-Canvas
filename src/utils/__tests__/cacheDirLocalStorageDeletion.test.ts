import { expect, it, vi } from 'vitest';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { flushDiskLocalStorage, getDiskMirroredValue, removeDiskMirroredKey, setDiskMirroredValue } from '../cacheDirLocalStorage';

vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: {
    isAvailable: () => true, writeDiskLocalStorageEntry: vi.fn(), removeDiskLocalStorageEntry: vi.fn(),
} }));

it('serializes credential writes and deletion so a delayed old write cannot restore a key', async () => {
    let finishOldWrite!: () => void;
    const oldWrite = new Promise<void>((resolve) => { finishOldWrite = resolve; });
    let disk: string | null = null;
    vi.mocked(localCacheManager.writeDiskLocalStorageEntry).mockImplementation(async (_key, value) => {
        if (value === 'old-key') await oldWrite;
        disk = value;
    });
    vi.mocked(localCacheManager.removeDiskLocalStorageEntry).mockImplementation(async () => { disk = null; });
    const key = 'qiaodoumayi_saved_api_keys';
    setDiskMirroredValue(key, 'old-key');
    await Promise.resolve();
    setDiskMirroredValue(key, '[]');
    expect(getDiskMirroredValue(key)).toBe('[]');
    await Promise.resolve();
    expect(localCacheManager.writeDiskLocalStorageEntry).toHaveBeenCalledTimes(1);
    finishOldWrite();
    await vi.waitFor(() => expect(disk).toBe('[]'));
    removeDiskMirroredKey(key);
    await vi.waitFor(() => expect(disk).toBeNull());
});

it('prevents a directory switch after a failed queued save and permits a successful retry', async () => {
    vi.mocked(localCacheManager.writeDiskLocalStorageEntry).mockRejectedValueOnce(new Error('disk full'));
    setDiskMirroredValue('qiaodoumayi_studio_home_chat', 'latest conversation');
    await expect(flushDiskLocalStorage()).rejects.toThrow('disk full');
    vi.mocked(localCacheManager.writeDiskLocalStorageEntry).mockResolvedValueOnce();
    setDiskMirroredValue('qiaodoumayi_studio_home_chat', 'latest conversation');
    await expect(flushDiskLocalStorage()).resolves.toBeUndefined();
});

it('clears the current draft independently of a failed write for another key', async () => {
    const key = 'qiaodoumayi_character_parts_v1', other = 'other-draft';
    vi.mocked(localCacheManager.writeDiskLocalStorageEntry).mockRejectedValueOnce(new Error('unrelated write failed'));
    setDiskMirroredValue(other, 'other work');
    await expect(flushDiskLocalStorage()).rejects.toThrow('unrelated write failed');

    vi.mocked(localCacheManager.removeDiskLocalStorageEntry).mockRejectedValueOnce(new Error('draft removal failed'));
    removeDiskMirroredKey(key);
    await expect(flushDiskLocalStorage(key)).rejects.toThrow('draft removal failed');
    removeDiskMirroredKey(key);
    await expect(flushDiskLocalStorage(key)).resolves.toBeUndefined();

    setDiskMirroredValue(other, 'other work');
    await flushDiskLocalStorage();
});
