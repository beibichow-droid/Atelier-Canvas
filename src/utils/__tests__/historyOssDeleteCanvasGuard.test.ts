import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import type { MediaHostingOssConfig } from '../mediaHostingOss';

const mocks = vi.hoisted(() => ({
    isTauri: true,
    projects: [] as Array<{ id: string; name: string; updatedAt: number; nodeCount: number }>,
    payloads: new Map<string, string | null>(),
    patches: new Map<string, string | null>(),
    payloadErrorIds: new Set<string>(),
    deletedKeys: [] as string[],
    cfg: {
        enabled: true,
        provider: 'qiniu',
        qiniuDomain: 'qiaodoumayijiang.online',
        bucket: 'test-bucket',
        endpoint: 's3.example.com',
        accessKeyId: 'ak',
        accessKeySecret: 'sk',
    } as MediaHostingOssConfig,
}));

vi.mock('../tauriProxy', () => ({
    isTauriEnvironment: () => mocks.isTauri,
}));

vi.mock('../projectFileStore', () => ({
    listProjectsFromFilesystem: async () => mocks.projects,
    getProjectPayloadFromFilesystem: async (id: string) => {
        if (mocks.payloadErrorIds.has(id)) throw new Error('disk read failed');
        return mocks.payloads.get(id) ?? null;
    },
    getProjectAutosavePatchFromFilesystem: async (id: string) => mocks.patches.get(id) ?? null,
}));

vi.mock('../mediaHostingOss', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../mediaHostingOss')>();
    return {
        ...actual,
        loadMediaHostingOssConfig: () => mocks.cfg,
        getMediaHostingProvider: () => 'qiniu',
        isGlobalOssUploadEnabled: () => true,
        isMediaHostingConfigured: () => true,
        normalizeQiniuDomain: (d?: string) => String(d || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase(),
        repairQiniuPublicUrl: (u: string) => u,
    };
});

vi.mock('../mediaHostingBackupStorage', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../mediaHostingBackupStorage')>();
    return {
        ...actual,
        mediaHostingDeleteObject: async (key: string) => {
            mocks.deletedKeys.push(key);
        },
    };
});

vi.mock('../globalOssMaterial', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../globalOssMaterial')>();
    return {
        ...actual,
        isOssPublicHttpUrl: (u?: string | null) => typeof u === 'string' && u.includes('qiaodoumayijiang.online'),
        normalizeOssPublicHttpUrl: (u?: string | null) => String(u || ''),
    };
});

import { collectReferencedOwnedOssKeysAcrossProjects } from '../projectCloudMediaCleanup';
import { deleteGlobalOssUrlsForHistoryItem } from '../historyOssBackup';

describe('history OSS deletion canvas reference guard', () => {
    beforeEach(() => {
        mocks.isTauri = true;
        mocks.projects = [{ id: 'proj_16', name: '幻兽小剧场16', updatedAt: 1, nodeCount: 1 }];
        mocks.payloads.clear();
        mocks.patches.clear();
        mocks.payloadErrorIds.clear();
        mocks.deletedKeys = [];
    });

    it('detects referenced keys in autosave-patch.json even with query strings', async () => {
        const posterKey = 'canvas-materials/thumbnails/1794503030226-poster-list.webp';
        const unusedKey = 'canvas-materials/thumbnails/unused-poster-list.webp';
        mocks.payloads.set('proj_16', JSON.stringify({ nodes: [] }));
        mocks.patches.set(
            'proj_16',
            JSON.stringify({
                upserts: [
                    {
                        id: 'v1',
                        videoPosterUrl: `https://qiaodoumayijiang.online/${posterKey}?imageView2/2/w/256`,
                    },
                ],
            }),
        );

        const found = await collectReferencedOwnedOssKeysAcrossProjects(
            [posterKey, unusedKey],
            mocks.cfg,
        );
        expect([...found]).toEqual([posterKey]);
    });

    it('skips deleting global OSS files still referenced by a canvas project and deletes unreferenced ones', async () => {
        const referencedMp4 = 'https://qiaodoumayijiang.online/canvas-materials/videos/keep.mp4';
        const referencedPoster = 'https://qiaodoumayijiang.online/canvas-materials/thumbnails/keep-poster-list.webp';
        const unreferencedPoster = 'https://qiaodoumayijiang.online/canvas-materials/thumbnails/orphan-poster-list.webp';
        mocks.payloads.set(
            'proj_16',
            JSON.stringify({
                nodes: [
                    {
                        id: 'v1',
                        content: referencedPoster,
                        settings: { _ossRemoteUrl: referencedMp4 },
                    },
                ],
            }),
        );

        const item = {
            id: 'h1',
            type: 'video',
            url: referencedMp4,
            videoPosterUrl: referencedPoster,
            thumbnailUrl: unreferencedPoster,
        } as HistoryItem;

        await deleteGlobalOssUrlsForHistoryItem(item);
        expect(mocks.deletedKeys).toEqual(['canvas-materials/thumbnails/orphan-poster-list.webp']);
    });

    it('fails closed and deletes nothing when a project cannot be read', async () => {
        mocks.payloadErrorIds.add('proj_16');
        const item = {
            id: 'h2',
            type: 'video',
            url: 'https://qiaodoumayijiang.online/canvas-materials/videos/maybe-used.mp4',
        } as HistoryItem;

        await deleteGlobalOssUrlsForHistoryItem(item);
        expect(mocks.deletedKeys).toEqual([]);
    });

    it('fails closed and deletes nothing outside Tauri', async () => {
        mocks.isTauri = false;
        const item = {
            id: 'h3',
            type: 'video',
            url: 'https://qiaodoumayijiang.online/canvas-materials/videos/web.mp4',
        } as HistoryItem;

        await deleteGlobalOssUrlsForHistoryItem(item);
        expect(mocks.deletedKeys).toEqual([]);
    });
});
