import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaHostingOssConfig } from '../mediaHostingOss';

const projectPayloads = new Map<string, string | null>();
const projectPatches = new Map<string, string | null>();
let projectMetas: Array<{ id: string; name: string; updatedAt: number; nodeCount: number }> = [];
const deletedKeys: string[] = [];
let throwOnProjectId: string | null = null;
let deleteErrorKey: string | null = null;
let notFoundKey: string | null = null;

vi.mock('../projectFileStore', () => ({
    listProjectsFromFilesystem: vi.fn(async () => projectMetas),
    getProjectPayloadFromFilesystem: vi.fn(async (id: string) => {
        if (throwOnProjectId === id) throw new Error('disk read failed');
        return projectPayloads.get(id) ?? null;
    }),
    getProjectAutosavePatchFromFilesystem: vi.fn(async (id: string) => projectPatches.get(id) ?? null),
}));

vi.mock('../mediaHostingBackupStorage', () => ({
    mediaHostingDeleteObject: vi.fn(async (key: string) => {
        if (notFoundKey === key) throw new Error('404 NoSuchKey');
        if (deleteErrorKey === key) throw new Error('500 internal error');
        deletedKeys.push(key);
    }),
    isMediaHostingNotFoundError: (err: unknown) => /404|NoSuchKey/i.test(String(err)),
}));

vi.mock('../tauriProxy', () => ({
    isTauriEnvironment: () => true,
}));

import {
    deletePlannedOwnedOssKeys,
    extractOwnedOssObjectKey,
    planOwnedOssMediaDeletionForProject,
} from '../projectCloudMediaCleanup';

const qiniuCfg: MediaHostingOssConfig = {
    provider: 'qiniu',
    bucket: 'my-bucket',
    endpoint: 'z2',
    accessKeyId: 'AK123',
    accessKeySecret: 'SK456',
    prefix: 'canvas-materials',
    globalUploadEnabled: true,
    materialPrefix: 'canvas-materials',
    cloudinaryCloudName: '',
    cloudinaryApiKey: '',
    cloudinaryApiSecret: '',
    cloudinaryFolder: '',
    qiniuDomain: 'cdn.mine.example.com',
};

const aliyunCfg: MediaHostingOssConfig = {
    ...qiniuCfg,
    provider: 'aliyun-oss',
    bucket: 'my-ali-bucket',
    endpoint: 'oss-cn-hangzhou.aliyuncs.com',
    qiniuDomain: '',
};

describe('projectCloudMediaCleanup', () => {
    beforeEach(() => {
        projectPayloads.clear();
        projectPatches.clear();
        projectMetas = [];
        deletedKeys.length = 0;
        throwOnProjectId = null;
        deleteErrorKey = null;
        notFoundKey = null;
    });

    it('only extracts deletable media keys strictly owned by the current user hosting domain/bucket', () => {
        expect(
            extractOwnedOssObjectKey('https://cdn.mine.example.com/canvas-materials/videos/v1.mp4?vframe/jpg/offset/1', qiniuCfg),
        ).toBe('canvas-materials/videos/v1.mp4');
        expect(
            extractOwnedOssObjectKey('https://cdn.mine.example.com/canvas-materials/images/pic%201.png', qiniuCfg),
        ).toBe('canvas-materials/images/pic 1.png');
        // 他人分享域名 / 第三方域名 / 公开分享目录 / 项目目录 / 非媒体 JSON 必须拒绝
        expect(extractOwnedOssObjectKey('https://cdn.sharer.example.com/canvas-materials/videos/v1.mp4', qiniuCfg)).toBeNull();
        expect(extractOwnedOssObjectKey('https://cdn.mine.example.com/shared-canvases/abc123/m/videos/vid_1.mp4', qiniuCfg)).toBeNull();
        expect(extractOwnedOssObjectKey('https://cdn.mine.example.com/project%20management/p1/img.png', qiniuCfg)).toBeNull();
        expect(extractOwnedOssObjectKey('https://cdn.mine.example.com/canvas-materials/index.json', qiniuCfg)).toBeNull();
        expect(extractOwnedOssObjectKey('https://cdn.mine.example.com/canvas-materials/../secret.png', qiniuCfg)).toBeNull();

        // 阿里云 OSS 严格匹配 bucket.endpoint
        expect(
            extractOwnedOssObjectKey('https://my-ali-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/a.webp', aliyunCfg),
        ).toBe('canvas-materials/images/a.webp');
        expect(
            extractOwnedOssObjectKey('https://other-bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/a.webp', aliyunCfg),
        ).toBeNull();
    });

    it('keeps media still referenced by another local canvas and skips external URLs', async () => {
        projectMetas = [
            { id: 'copy_id', name: '十万次心跳（副本）', updatedAt: 2, nodeCount: 2 },
            { id: 'orig_id', name: '十万次心跳', updatedAt: 1, nodeCount: 2 },
        ];
        projectPayloads.set('copy_id', JSON.stringify({
            nodes: [
                {
                    content: 'https://cdn.mine.example.com/canvas-materials/videos/shared.mp4',
                    settings: { _ossRemoteUrl: 'https://cdn.mine.example.com/canvas-materials/videos/only_copy.mp4' },
                },
                {
                    content: 'https://other-person.example.com/canvas-materials/images/theirs.png',
                },
            ],
        }));
        projectPayloads.set('orig_id', JSON.stringify({
            nodes: [
                {
                    content: 'https://cdn.mine.example.com/canvas-materials/videos/shared.mp4',
                },
            ],
        }));

        const plan = await planOwnedOssMediaDeletionForProject('copy_id', qiniuCfg);
        expect(plan.totalFound).toBe(2);
        expect(plan.skippedSharedCount).toBe(1);
        expect(plan.keysToDelete).toEqual(['canvas-materials/videos/only_copy.mp4']);
    });

    it('aborts conservatively if reading another local canvas fails', async () => {
        projectMetas = [
            { id: 'copy_id', name: '副本', updatedAt: 2, nodeCount: 1 },
            { id: 'broken_id', name: '损坏画布', updatedAt: 1, nodeCount: 1 },
        ];
        projectPayloads.set('copy_id', JSON.stringify({
            nodes: [{ content: 'https://cdn.mine.example.com/canvas-materials/images/only.png' }],
        }));
        throwOnProjectId = 'broken_id';

        await expect(planOwnedOssMediaDeletionForProject('copy_id', qiniuCfg)).rejects.toThrow('无法完整核对其他画布');
    });

    it('ignores 404 objects, counts real deletion errors, and reports progress without aborting the batch', async () => {
        notFoundKey = 'canvas-materials/images/gone.png';
        deleteErrorKey = 'canvas-materials/images/fail.png';
        const events: Array<{ phase: string; current: number; total: number }> = [];

        const res = await deletePlannedOwnedOssKeys([
            'canvas-materials/images/ok.png',
            'canvas-materials/images/gone.png',
            'canvas-materials/images/fail.png',
        ], qiniuCfg, 2, (p) => events.push({ phase: p.phase, current: p.current, total: p.total }));

        expect(deletedKeys).toEqual(['canvas-materials/images/ok.png']);
        expect(res).toEqual({ deletedCount: 1, notFoundCount: 1, failedCount: 1 });
        expect(events[0]).toEqual({ phase: 'deleting-cloud', current: 0, total: 3 });
        expect(events[events.length - 1]).toEqual({ phase: 'deleting-cloud', current: 3, total: 3 });
    });
});
