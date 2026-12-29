import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    acquireLocalObjectUrl,
    clearLocalObjectUrls,
    getBorrowedLocalObjectUrl,
    getLocalObjectUrlRegistryStats,
    getManagedLocalObjectBlob,
    invalidateLocalObjectUrl,
    safeRevokeObjectURL,
} from '../localObjectUrlRegistry';

describe('localObjectUrlRegistry', () => {
    const createObjectURL = vi.fn(() => `blob:test-${Math.random()}`);
    const revokeObjectURL = vi.fn();

    beforeEach(() => {
        clearLocalObjectUrls({ force: true });
        createObjectURL.mockClear();
        revokeObjectURL.mockClear();
        vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    });

    it('coalesces concurrent loads for the same asset', async () => {
        const loader = vi.fn(async () => new Blob(['same'], { type: 'image/png' }));
        const leases = await Promise.all(
            Array.from({ length: 20 }, () => acquireLocalObjectUrl('asset:a', loader)),
        );
        expect(loader).toHaveBeenCalledTimes(1);
        expect(createObjectURL).toHaveBeenCalledTimes(1);
        expect(new Set(leases.map((lease) => lease?.url)).size).toBe(1);
        leases.forEach((lease) => lease?.release());
    });

    it('keeps a retired URL alive until its final lease releases', async () => {
        const first = await acquireLocalObjectUrl('asset:a', async () => new Blob(['a']));
        const second = await acquireLocalObjectUrl('asset:a', async () => new Blob(['a']));
        invalidateLocalObjectUrl('asset:a');
        expect(revokeObjectURL).not.toHaveBeenCalled();
        first?.release();
        expect(revokeObjectURL).not.toHaveBeenCalled();
        second?.release();
        expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    });

    it('revokes borrowed compatibility URLs on invalidation to free pinned blobs', async () => {
        // 【内存】borrowed 条目 refs 恒为 0 且没有自动回收路径；资源被删除/覆盖时
        // invalidate 必须立即 revoke，否则旧 Blob 一直钉在 JS 堆。
        const url = await getBorrowedLocalObjectUrl('asset:a', async () => new Blob(['a']));
        expect(url).toMatch(/^blob:/);
        invalidateLocalObjectUrl('asset:a');
        expect(revokeObjectURL).toHaveBeenCalledTimes(1);
        expect(revokeObjectURL).toHaveBeenCalledWith(url);
        expect(getLocalObjectUrlRegistryStats().entries).toBe(0);
    });

    it('safeRevokeObjectURL skips managed borrowed URLs and keeps registry blob', async () => {
        const url = await getBorrowedLocalObjectUrl('asset:a', async () => new Blob(['keep-me'], { type: 'image/png' }));
        expect(url).toBeTruthy();
        safeRevokeObjectURL(url);
        expect(revokeObjectURL).not.toHaveBeenCalled();
        expect(getManagedLocalObjectBlob(url)?.size).toBeGreaterThan(0);

        const unmanaged = 'blob:unmanaged-temp';
        safeRevokeObjectURL(unmanaged);
        expect(revokeObjectURL).toHaveBeenCalledWith(unmanaged);
    });

    it('rebindManagedLocalObjectUrl issues a fresh managed URL from retained blob', async () => {
        const { rebindManagedLocalObjectUrl } = await import('../localObjectUrlRegistry');
        const url = await getBorrowedLocalObjectUrl('asset:a', async () => new Blob(['rebind'], { type: 'image/png' }));
        expect(url).toBeTruthy();
        const next = rebindManagedLocalObjectUrl(url);
        expect(next).toBeTruthy();
        expect(next).not.toBe(url);
        expect(getManagedLocalObjectBlob(next)?.size).toBeGreaterThan(0);
        expect(getManagedLocalObjectBlob(url)).toBeNull();
    });
});
