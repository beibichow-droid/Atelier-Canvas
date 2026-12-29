import { describe, expect, it, vi, beforeEach } from 'vitest';

const storageMode = vi.hoisted(() => ({ local: true }));

vi.mock('../canvasStorageMode', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../canvasStorageMode')>();
    return {
        ...actual,
        isCanvasLocalCacheMode: () => storageMode.local,
    };
});

import {
    acceptAnimatedImageCanvasDisplayUrl,
    acceptCanvasLightShellDisplayUrl,
    isUsableLocalCacheContentRefThumb,
    isCanvasLightShellVideoFileUrl,
    pickSafeCanvasLightShellUrl,
    shouldAllowVideoFileOnCanvasLightShell,
    shouldResolveCanvasDisplayOriginal,
} from '../canvasDisplayLoadPolicy';

describe('canvasDisplayLoadPolicy', () => {
    beforeEach(() => {
        storageMode.local = true;
    });

    it('only allows audio originals on the display layer', () => {
        expect(shouldResolveCanvasDisplayOriginal('image')).toBe(false);
        expect(shouldResolveCanvasDisplayOriginal('video')).toBe(false);
        expect(shouldResolveCanvasDisplayOriginal('audio')).toBe(true);
    });

    it('never allows video files on light-shell async resolve', () => {
        expect(shouldAllowVideoFileOnCanvasLightShell()).toBe(false);
    });

    it('detects video file display URLs', () => {
        expect(isCanvasLightShellVideoFileUrl('https://cdn.example/videos/a.mp4')).toBe(true);
        expect(isCanvasLightShellVideoFileUrl('asset://localhost/C:/cache/videos/x.mp4')).toBe(true);
        expect(
            isCanvasLightShellVideoFileUrl(
                'http://asset.localhost/D%3A/cache/thumbnails/preview_a.webp',
            ),
        ).toBe(false);
        expect(isCanvasLightShellVideoFileUrl('data:image/webp;base64,AAAA')).toBe(false);
    });

    it('only accepts thumbnail-shaped URLs for local light shell', () => {
        expect(
            pickSafeCanvasLightShellUrl('http://asset.localhost/cache/thumbnails/preview_abc.webp'),
        ).toContain('thumbnails');
        expect(pickSafeCanvasLightShellUrl('http://asset.localhost/cache/images/abc.png')).toBe('');
        expect(pickSafeCanvasLightShellUrl('http://asset.localhost/cache/videos/abc.mp4')).toBe('');
        expect(pickSafeCanvasLightShellUrl('blob:https://example.com/dead')).toBe('');
        expect(pickSafeCanvasLightShellUrl('data:image/webp;base64,AAAA')).toContain('data:image');
        expect(
            pickSafeCanvasLightShellUrl(`data:image/png;base64,${'A'.repeat(512 * 1024)}`),
        ).toBe('');
        expect(
            pickSafeCanvasLightShellUrl('https://example.com/canvas-materials/images/8k.png'),
        ).toBe('');
        expect(
            pickSafeCanvasLightShellUrl(
                'https://example.com/canvas-materials/thumbnails/task.webp',
            ),
        ).toContain('/thumbnails/');
    });

    it('acceptCanvasLightShellDisplayUrl rejects video files', () => {
        expect(acceptCanvasLightShellDisplayUrl('https://cdn.example/videos/a.mp4')).toBe('');
        expect(
            acceptCanvasLightShellDisplayUrl(
                'http://asset.localhost/cache/thumbnails/preview_abc.webp',
            ),
        ).toContain('thumbnails');
    });

    it('rejects untrusted blob URLs so OSS light shell does not hit ERR_FILE_NOT_FOUND', () => {
        expect(pickSafeCanvasLightShellUrl('blob:http://localhost:5173/dead-blob')).toBe('');
        expect(acceptCanvasLightShellDisplayUrl('blob:http://localhost:5173/dead-blob')).toBe('');
        expect(
            acceptCanvasLightShellDisplayUrl(
                'https://cdn.example/canvas-materials/thumbnails/ok.webp',
            ),
        ).toContain('/thumbnails/');
    });

    it('OSS light shell rejects bare images/ and oversized dataURL (no blind path rewrite)', () => {
        storageMode.local = false;
        const bare =
            'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/task.png';
        expect(pickSafeCanvasLightShellUrl(bare)).toBe('');
        expect(acceptCanvasLightShellDisplayUrl(bare)).toBe('');
        // 禁止 images→thumbnails 盲替换（对象名常不同）
        expect(acceptCanvasLightShellDisplayUrl(bare)).not.toContain('/thumbnails/');

        const processed =
            'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/task.png?x-oss-process=image/resize,l_512';
        expect(acceptCanvasLightShellDisplayUrl(processed)).toBe(processed);

        const misplacedList =
            'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/task-list.webp';
        expect(acceptCanvasLightShellDisplayUrl(misplacedList)).toContain('/thumbnails/');

        expect(
            acceptCanvasLightShellDisplayUrl(`data:image/png;base64,${'A'.repeat(200 * 1024)}`),
        ).toBe('');
        expect(acceptCanvasLightShellDisplayUrl('data:image/webp;base64,AAAA')).toContain(
            'data:image',
        );
        expect(
            acceptCanvasLightShellDisplayUrl(
                'https://cdn.example/canvas-materials/thumbnails/ok.webp',
            ),
        ).toContain('/thumbnails/');
    });

    it('rejects full-frame originals stored as content_ref thumbs', () => {
        const original = 'http://asset.localhost/E%3A%2Fcache%2Fimages%2Fframe.jpg';
        const preview = 'http://asset.localhost/E%3A%2Fcache%2Fthumbnails%2Fpreview_frame.webp';
        const huge = `data:image/jpeg;base64,${'A'.repeat(200 * 1024)}`;
        expect(isUsableLocalCacheContentRefThumb(original)).toBe(false);
        expect(isUsableLocalCacheContentRefThumb(huge)).toBe(false);
        expect(isUsableLocalCacheContentRefThumb(preview)).toBe(true);
        expect(isUsableLocalCacheContentRefThumb('data:image/webp;base64,AAAA', true)).toBe(true);
    });

    it('animated display gate stays independent of light-shell pickSafe', () => {
        storageMode.local = false;
        const gif =
            'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/anim.gif';
        // 动图路径可绑原文件；轻壳闸门仍拒裸 images/
        expect(acceptAnimatedImageCanvasDisplayUrl(gif)).toBe(gif);
        expect(acceptCanvasLightShellDisplayUrl(gif)).toBe('');
    });
});
