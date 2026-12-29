import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { CanvasNode } from '../../types';

vi.mock('../mediaHostingOss', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../mediaHostingOss')>();
    return {
        ...actual,
        isGlobalOssUploadEnabled: vi.fn(() => true),
        getMediaHostingProvider: () => 'qiniu' as const,
    };
});

vi.mock('../canvasStorageMode', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../canvasStorageMode')>();
    return {
        ...actual,
        isCanvasLocalCacheMode: vi.fn(() => false),
        isCanvasOssDisplayMode: vi.fn(() => true),
    };
});

import { isGlobalOssUploadEnabled } from '../mediaHostingOss';
import { isCanvasLocalCacheMode } from '../canvasStorageMode';
import {
    pickInputImageOriginalLazyRef,
    resolveInputImageUrlForDownstream,
    sanitizeCanvasNodeOnLoad,
} from '../globalOssMaterial';
import { isDeadSessionBlobUrl } from '../helpers';
import { projectNodesNeedMediaReviveAfterOpen } from '../projectLocalAssetResolve';

const THUMB =
    'https://qiaodoumayijiang.online/canvas-materials/thumbnails/old-list.webp';
const REMOTE =
    'https://qiaodoumayijiang.online/canvas-materials/images/old.png';
const DEAD_BLOB = 'blob:http://localhost:5173/99fcabde-c0d7-42dc-a9ed-b4cbd2c9232e';

function createInputImage(overrides: Partial<CanvasNode> = {}): CanvasNode {
    return {
        id: 'img-1',
        type: 'input-image',
        x: 0,
        y: 0,
        width: 220,
        height: 220,
        content: DEAD_BLOB,
        settings: {
            _ossUrlOnlyMode: true,
            _ossRemoteUrl: REMOTE,
            _ossThumbnailUrl: THUMB,
            _blobUrl: DEAD_BLOB,
            _canvasDisplayPreviewUrl: 'blob:http://localhost:5173/dead-preview',
        },
        ...overrides,
    } as CanvasNode;
}

describe('旧项目 ossURL 模式失效 blob', () => {
    beforeEach(() => {
        vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(true);
        vi.mocked(isCanvasLocalCacheMode).mockReturnValue(false);
    });

    it('isDeadSessionBlobUrl 识别未登记的跨会话 blob', () => {
        expect(isDeadSessionBlobUrl(DEAD_BLOB)).toBe(true);
        expect(isDeadSessionBlobUrl(REMOTE)).toBe(false);
        expect(isDeadSessionBlobUrl('')).toBe(false);
    });

    it('打开旧上传节点时清掉残留的上传中标记，避免画面已在但顶栏不出现', () => {
        const next = sanitizeCanvasNodeOnLoad(createInputImage({
            settings: {
                _ossUrlOnlyMode: true,
                _ossRemoteUrl: REMOTE,
                _ossThumbnailUrl: THUMB,
                _blobUrl: DEAD_BLOB,
                _ossUploading: true,
                _dropPreviewPending: true,
                _cropSplitPending: true,
            },
        }));
        const st = (next.settings || {}) as Record<string, unknown>;
        expect(st._ossUploading).toBe(false);
        expect(st._dropPreviewPending).toBe(false);
        expect(st._cropSplitPending).toBe(false);
        expect(next.content).toBe(THUMB);
    });

    it('sanitizeCanvasNodeOnLoad 用 OSS 缩略图替换 content，并清掉死 blob 字段', () => {
        const next = sanitizeCanvasNodeOnLoad(createInputImage());
        expect(next.content).toBe(THUMB);
        const st = (next.settings || {}) as Record<string, unknown>;
        expect(st._blobUrl).toBe('');
        expect(st._canvasDisplayPreviewUrl).toBe('');
        expect(st._ossRemoteUrl).toBe(REMOTE);
        expect(st._ossThumbnailUrl).toBe(THUMB);
    });

    it('resolveInputImageUrlForDownstream 在 OSS 模式不返回死 _blobUrl', () => {
        const url = resolveInputImageUrlForDownstream(createInputImage());
        expect(url).toBe(REMOTE);
        expect(url.startsWith('blob:')).toBe(false);
    });

    it('pickInputImageOriginalLazyRef 优先 OSS 原图，不回落死 blob', () => {
        expect(pickInputImageOriginalLazyRef(createInputImage())).toBe(REMOTE);
        expect(
            pickInputImageOriginalLazyRef(
                createInputImage({
                    content: DEAD_BLOB,
                    settings: { _blobUrl: DEAD_BLOB },
                }),
            ),
        ).toBe('');
    });

    it('打开后仍挂死 blob 的节点需要走媒体恢复', () => {
        expect(
            projectNodesNeedMediaReviveAfterOpen([
                createInputImage({
                    settings: { _blobUrl: DEAD_BLOB },
                }),
            ]),
        ).toBe(true);
    });
});
