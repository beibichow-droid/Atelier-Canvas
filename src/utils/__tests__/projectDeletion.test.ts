import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { deleteProjectFromFilesystem } from '../projectFileStore';
import { invoke } from '@tauri-apps/api/core';
import { readDir, readFile, remove } from '@tauri-apps/plugin-fs';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({ readFile: vi.fn(), remove: vi.fn(), mkdir: vi.fn(), readDir: vi.fn() }));

vi.mock('../../hooks/useCacheDirectory', () => ({
    localCacheManager: { isAvailable: vi.fn(), getDirectoryPathTauri: vi.fn(), getDirectoryHandle: vi.fn() },
}));

describe('project deletion', () => {
    beforeEach(() => vi.resetAllMocks());

    it('rejects unavailable storage instead of reporting success', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(false);
        await expect(deleteProjectFromFilesystem('fixture')).rejects.toThrow('项目文件系统不可用');
    });

    it('rejects a missing authorized directory handle', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        await expect(deleteProjectFromFilesystem('fixture')).rejects.toThrow('资源缓存目录不可用');
    });

    it('propagates filesystem removal errors without updating the index', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        const removeEntry = vi.fn().mockRejectedValue(new Error('权限已撤销'));
        const getFileHandle = vi.fn();
        vi.mocked(localCacheManager.getDirectoryHandle).mockReturnValue({
            getDirectoryHandle: vi.fn().mockResolvedValue({ removeEntry, getFileHandle }),
        } as unknown as FileSystemDirectoryHandle);
        await expect(deleteProjectFromFilesystem('fixture')).rejects.toThrow('权限已撤销');
        expect(removeEntry).toHaveBeenCalledWith('fixture', { recursive: true });
        expect(getFileHandle).not.toHaveBeenCalled();
    });

    it.each([undefined, new DOMException('目录不存在', 'NotFoundError')])('removes browser index entries after deleting an empty or missing directory: %s', async (failure) => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        const survivor = { id: 'keep', name: '保留', nodeCount: 2, updatedAt: 1 };
        const write = vi.fn();
        const removeEntry = failure ? vi.fn().mockRejectedValue(failure) : vi.fn();
        const getFileHandle = vi.fn().mockResolvedValue({
            getFile: async () => ({ text: async () => JSON.stringify({ version: 1, projects: [{ id: 'fixture', nodeCount: 0 }, survivor] }) }),
            createWritable: async () => ({ write, close: vi.fn() }),
        });
        vi.mocked(localCacheManager.getDirectoryHandle).mockReturnValue({
            getDirectoryHandle: vi.fn().mockResolvedValue({ removeEntry, getFileHandle }),
        } as unknown as FileSystemDirectoryHandle);
        await deleteProjectFromFilesystem('fixture');
        expect(removeEntry).toHaveBeenCalledWith('fixture', { recursive: true });
        expect(JSON.parse(write.mock.calls[0][0]).projects).toEqual([survivor]);
    });

    describe('desktop storage', () => {
        beforeEach(() => {
            vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
            vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue('D:/cache');
            vi.mocked(readDir).mockResolvedValue([]);
            vi.mocked(readFile).mockResolvedValue(new TextEncoder().encode(JSON.stringify({ version: 1, projects: [{ id: 'fixture', nodeCount: 0 }] })));
        });

        it.each([undefined, '系统找不到指定的文件。(os error 2)', '系统找不到指定的路径。(os error 3)', new Error("ENOENT: no such file or directory, rm 'fixture'")])('removes the index entry for an empty or missing directory: %s', async (failure) => {
            if (failure) vi.mocked(remove).mockRejectedValue(failure);
            await deleteProjectFromFilesystem('fixture');
            expect(remove).toHaveBeenCalledWith('D:/cache/project management/fixture', { recursive: true });
            expect(invoke).toHaveBeenCalledWith('write_project_index_atomic', expect.objectContaining({ deletedIds: ['fixture'] }));
        });

        it.each(['拒绝访问。(os error 5)', '目录不是空的。(os error 145)', 'forbidden path: D:/cache/ENOENT'])('preserves the index for real deletion failures: %s', async (failure) => {
            vi.mocked(remove).mockRejectedValue(failure);
            await expect(deleteProjectFromFilesystem('fixture')).rejects.toBe(failure);
            expect(invoke).not.toHaveBeenCalled();
        });

        it('propagates an index write failure and allows retry after the directory is gone', async () => {
            vi.mocked(invoke).mockRejectedValueOnce(new Error('索引写入失败'));
            await expect(deleteProjectFromFilesystem('fixture')).rejects.toThrow('索引写入失败');
            vi.mocked(remove).mockRejectedValueOnce('系统找不到指定的路径。(os error 3)');
            await deleteProjectFromFilesystem('fixture');
            expect(invoke).toHaveBeenCalledTimes(2);
            expect(invoke).toHaveBeenLastCalledWith('write_project_index_atomic', expect.objectContaining({ deletedIds: ['fixture'] }));
        });
    });
});
