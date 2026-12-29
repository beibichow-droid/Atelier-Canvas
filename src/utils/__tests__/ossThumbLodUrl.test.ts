import { describe, expect, it, beforeEach, vi } from 'vitest';
import * as canvasStorageMode from '../canvasStorageMode';
import {
    applyOssImageResizeProcess,
    getOssThumbLodEdge,
    getOssThumbLodEdgeForDisplay,
    holdOssThumbDisplayEdge,
    isOssThumbLodTinyZoom,
    markOssImageProcessBroken,
    resetOssImageProcessBrokenForTests,
    resolveCompactUiThumbnailUrl,
    resolveOssSelectedCrispUrl,
    shouldApplyOssThumbLod,
    stripOssImageProcessParams,
    urlHasOssImageProcess,
} from '../ossThumbLodUrl';
import { handleOssThumbLodMediaError } from '../useOssCanvasThumbLodUrl';

const THUMB =
    'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.webp';
const ORIGINAL =
    'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/a.png';
const CUSTOM =
    'https://qiaodoumayijiang.online/canvas-materials/thumbnails/preview.webp';

describe('ossThumbLodUrl', () => {
    beforeEach(() => {
        resetOssImageProcessBrokenForTests();
    });

    it('keeps POS and signed S3 thumbnails unchanged at every display size', () => {
        for (const url of [
            'https://s3.piflow.xyz:9443/bucket/thumbnails/a.png',
            'https://custom.example/bucket/thumbnails/a.png?X-Amz-Signature=abc&X-Amz-Expires=604800',
        ]) {
            expect(shouldApplyOssThumbLod(url)).toBe(false);
            expect(applyOssImageResizeProcess(url, 128)).toBe(url);
            expect(resolveCompactUiThumbnailUrl(url, 256)).toBe(url);
        }
    });

    it('keeps far zoom on 128, mid band on 256, and unlocks 512 at normal zoom', () => {
        expect(getOssThumbLodEdge(0.13)).toBe(128);
        expect(getOssThumbLodEdge(0.25)).toBe(128);
        expect(getOssThumbLodEdge(0.4)).toBe(128);
        expect(getOssThumbLodEdge(0.46)).toBe(256);
        expect(getOssThumbLodEdge(0.75)).toBe(256);
        expect(getOssThumbLodEdge(0.76)).toBe(256);
        expect(getOssThumbLodEdge(0.8)).toBe(256);
        expect(getOssThumbLodEdge(0.85)).toBe(512);
        expect(getOssThumbLodEdge(1)).toBe(512);
        expect(getOssThumbLodEdge(1.3)).toBe(512);
        expect(getOssThumbLodEdge(1.31)).toBe(512);
    });

    it('sizes the transition-band thumbnail from screen pixels and DPR', () => {
        // 小节点 260×180 在 0.85x 1x DPR 下物理长边 221px，仍留在 256px
        expect(getOssThumbLodEdgeForDisplay(0.85, 260, 180, 1)).toBe(256);
        // 高分屏 2x DPR 下物理长边 442px，按需升到 512px
        expect(getOssThumbLodEdgeForDisplay(0.85, 260, 180, 2)).toBe(512);
        expect(getOssThumbLodEdgeForDisplay(0.85, 100, 80, 1)).toBe(128);
        // 远景大卡片不能把 128px 缩略图放大到数百像素；仍封顶 256。
        expect(getOssThumbLodEdgeForDisplay(0.3, 1200, 900, 2)).toBe(256);
        // 中段：大节点按落屏像素升到 256，小节点留在 128。
        expect(getOssThumbLodEdgeForDisplay(0.5, 1200, 900, 2)).toBe(256);
        expect(getOssThumbLodEdgeForDisplay(0.5, 160, 120, 1)).toBe(128);
        expect(getOssThumbLodEdgeForDisplay(0.85)).toBe(512);
        expect(getOssThumbLodEdgeForDisplay(1.4)).toBe(512);
    });

    it('fits far-zoom thumbnails to physical pixels without promoting small cards', () => {
        expect(getOssThumbLodEdgeForDisplay(0.15, 880, 360, 1)).toBe(256);
        expect(getOssThumbLodEdgeForDisplay(0.15, 444, 250, 2)).toBe(256);
        expect(getOssThumbLodEdgeForDisplay(0.15, 444, 250, 1)).toBe(128);
        expect(getOssThumbLodEdgeForDisplay(0.1, 200, 100, 1)).toBe(128);
        expect(getOssThumbLodEdgeForDisplay(0.4, 4000, 2000, 3)).toBe(256);
        expect(getOssThumbLodEdgeForDisplay(0.15)).toBe(128);
    });

    it('holds the current display edge across a narrow pixel boundary', () => {
        expect(holdOssThumbDisplayEdge(140, 256, 128)).toBe(128);
        expect(holdOssThumbDisplayEdge(150, 256, 128)).toBe(256);
        expect(holdOssThumbDisplayEdge(120, 128, 256)).toBe(256);
        expect(holdOssThumbDisplayEdge(100, 128, 256)).toBe(128);
        expect(getOssThumbLodEdgeForDisplay(0.85, 164.7, 1, 1, 128)).toBe(128);
        expect(getOssThumbLodEdgeForDisplay(0.5, 1200, 900, 2, 512)).toBe(256);
    });

    it('caps dense projects to 256 below normal zoom and unlocks 512 at >= 0.85', () => {
        const g = globalThis as unknown as { __NODE_COUNT__?: number };
        const prev = g.__NODE_COUNT__;
        g.__NODE_COUNT__ = 200;
        try {
            expect(getOssThumbLodEdge(0.67)).toBe(256);
            expect(getOssThumbLodEdge(0.84)).toBe(256);
            expect(getOssThumbLodEdge(0.85)).toBe(512);
            expect(getOssThumbLodEdge(1.3)).toBe(512);
            expect(getOssThumbLodEdge(1.31)).toBe(512);
        } finally {
            if (prev === undefined) {
                delete g.__NODE_COUNT__;
            } else {
                g.__NODE_COUNT__ = prev;
            }
        }
    });

    it('does not change LOD when visible count crosses old thresholds', () => {
        const g = globalThis as unknown as { __VISIBLE_NODE_COUNT__?: number };
        const prev = g.__VISIBLE_NODE_COUNT__;
        g.__VISIBLE_NODE_COUNT__ = 140;
        try {
            expect(getOssThumbLodEdge(0.4)).toBe(128);
            expect(getOssThumbLodEdge(0.84)).toBe(512);
            expect(getOssThumbLodEdge(1.3)).toBe(512);
            expect(getOssThumbLodEdge(1.31)).toBe(512);
        } finally {
            if (prev === undefined) {
                delete g.__VISIBLE_NODE_COUNT__;
            } else {
                g.__VISIBLE_NODE_COUNT__ = prev;
            }
        }
    });

    it('detects tiny zoom for pan unload class', () => {
        expect(isOssThumbLodTinyZoom(0.13)).toBe(true);
        expect(isOssThumbLodTinyZoom(0.24)).toBe(true);
        expect(isOssThumbLodTinyZoom(0.25)).toBe(false);
    });

    it('only applies LOD to thumbnails/', () => {
        expect(shouldApplyOssThumbLod(THUMB)).toBe(true);
        expect(shouldApplyOssThumbLod(CUSTOM)).toBe(true);
        expect(shouldApplyOssThumbLod(ORIGINAL)).toBe(false);
        expect(shouldApplyOssThumbLod('blob:http://local/1')).toBe(false);
    });

    it('appends x-oss-process longest-edge resize below full edge', () => {
        const out = applyOssImageResizeProcess(THUMB, 128);
        expect(out).toBe(`${THUMB}?x-oss-process=image/resize,l_128`);
        expect(urlHasOssImageProcess(out)).toBe(true);
    });

    it('replaces the resize operation on a Qiniu thumbnail with its native LOD', () => {
        const thumb = 'https://cdn.qiniucdn.com/canvas-materials/thumbnails/a.webp';
        const legacy = `${thumb}?v=1&x-oss-process=image/resize,l_256`;
        const resized = applyOssImageResizeProcess(legacy, 128);
        expect(resized).toBe(`${thumb}?v=1&imageView2/2/w/128/h/128`);
        expect(stripOssImageProcessParams(resized)).toBe(`${thumb}?v=1`);
    });

    it('uses webp format (preserving alpha with smaller payload) when resizing png thumbnails', () => {
        const pngThumb =
            'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/thumbnails/a.png';
        expect(applyOssImageResizeProcess(pngThumb, 128)).toBe(
            `${pngThumb}?x-oss-process=image/resize,l_128/format,webp`,
        );
    });

    it('does not append process at full 512 edge', () => {
        expect(applyOssImageResizeProcess(THUMB, 512)).toBe(THUMB);
    });

    it('strips existing process before re-applying', () => {
        const once = applyOssImageResizeProcess(THUMB, 128);
        const twice = applyOssImageResizeProcess(once, 256);
        expect(twice).toContain('l_256');
        expect(twice.match(/x-oss-process=/g)?.length).toBe(1);
        expect(stripOssImageProcessParams(twice)).toBe(THUMB);
    });

    it('strips qiniu imageView2 list-cover params', () => {
        const cover = `${ORIGINAL}?imageView2/2/w/512`;
        expect(stripOssImageProcessParams(cover)).toBe(ORIGINAL);
    });

    it('skips process after markOssImageProcessBroken', () => {
        markOssImageProcessBroken();
        expect(applyOssImageResizeProcess(THUMB, 128)).toBe(THUMB);
    });

    it('leaves images/ originals untouched', () => {
        expect(applyOssImageResizeProcess(ORIGINAL, 128)).toBe(ORIGINAL);
    });

    it('caps compact UI thumbnails at 256 without touching bare originals', () => {
        expect(resolveCompactUiThumbnailUrl(THUMB)).toContain('l_256');
        expect(resolveCompactUiThumbnailUrl(ORIGINAL)).toBe(ORIGINAL);
        expect(
            resolveCompactUiThumbnailUrl(
                `${ORIGINAL}?x-oss-process=image/resize,l_512`,
            ),
        ).toContain('l_256');
    });

    it('upgrades only large selected Aliyun OSS images to 768/1024 webp and guards error fallback', () => {
        const modeSpy = vi.spyOn(canvasStorageMode, 'isCanvasOssDisplayMode').mockReturnValue(true);
        try {
            // 物理长边 ≤ 512px 不做 1024px 增强
            expect(resolveOssSelectedCrispUrl(THUMB, ORIGINAL, 512)).toBe('');
            // 513~768px 选 768px webp；> 768px 选 1024px webp
            expect(resolveOssSelectedCrispUrl(THUMB, ORIGINAL, 640)).toBe(
                `${ORIGINAL}?x-oss-process=image/resize,l_768/format,webp`,
            );
            expect(resolveOssSelectedCrispUrl(THUMB, ORIGINAL, 900)).toBe(
                `${ORIGINAL}?x-oss-process=image/resize,l_1024/format,webp`,
            );
            // 七牛 / POS / 预签名 S3 严格拒绝
            expect(
                resolveOssSelectedCrispUrl(THUMB, 'https://cdn.qiniucdn.com/images/a.png', 900),
            ).toBe('');
            expect(
                resolveOssSelectedCrispUrl(THUMB, 'https://s3.piflow.xyz:9443/bucket/images/a.png', 900),
            ).toBe('');
            expect(
                resolveOssSelectedCrispUrl(THUMB, `${ORIGINAL}?X-Amz-Signature=abc`, 900),
            ).toBe('');

            // images/?x-oss-process=... 失败时必须回退到 thumbnails/，绝不剥参回退到裸原图
            let nextSrc = '';
            const handled = handleOssThumbLodMediaError(
                `${ORIGINAL}?x-oss-process=image/resize,l_1024/format,webp`,
                (s) => { nextSrc = s; },
                THUMB,
            );
            expect(handled).toBe(true);
            expect(nextSrc).toBe(THUMB);
        } finally {
            modeSpy.mockRestore();
        }
    });
});
