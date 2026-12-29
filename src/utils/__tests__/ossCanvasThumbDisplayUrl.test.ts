import { expect, it, vi } from 'vitest';
vi.mock('../canvasStorageMode', () => ({ isCanvasOssDisplayMode: () => true }));
import { isOssCanvasImagePreloadUrl, resolveOssCanvasThumbDisplayUrl, applyOssImageResizeProcess,
    getOssThumbLodEdge, getOssThumbLodEdgeForDisplay, resolveOssCanvasThumbFixedEdgeUrl } from '../ossThumbLodUrl';
it.each([0.15, 0.4, 0.75, 0.76, 0.9, 1, 1.5])('预加载与显示选档一致，缩放 %s', zoom => {
    for (const width of [64, 200, 500]) for (const dpr of [1, 2]) {
        const source = 'https://bucket/thumbnails/a.webp';
        const old = applyOssImageResizeProcess(source, Math.min(Math.max(256, getOssThumbLodEdge(zoom)),
            getOssThumbLodEdgeForDisplay(zoom > 0.75 && zoom < 1 ? 0.85 : zoom, width, 100, dpr)));
        expect(resolveOssCanvasThumbDisplayUrl(source, zoom, { worldWidth: width, worldHeight: 100, devicePixelRatio: dpr })).toBe(old);
    }
});
it('allows a large far-zoom card to exceed the fallback 128px cap', () => {
    const source = 'https://bucket/thumbnails/a.webp';
    expect(resolveOssCanvasThumbDisplayUrl(source, 0.15,
        { worldWidth: 880, worldHeight: 360, devicePixelRatio: 1 }, 128)).toContain('l_256');
});
it.each(['https://bucket/videos/a.mp4', 'https://bucket/thumbnails/a.mp4', 'https://bucket/images/a.png',
    'https://bucket/result.png', 'data:image/png;base64,AAA', 'blob:123'])('拒绝非缩略图预加载 %s', source => {
    expect(isOssCanvasImagePreloadUrl(source)).toBe(false);
});
it.each(['https://bucket/thumbnails/a.webp', 'https://bucket/images/a.png?x-oss-process=image/resize,l_512',
    'https://bucket/images/a.png?imageView2/2/w/512', 'https://bucket/videos/a.mp4?x-oss-process=video/snapshot,t_1,f_jpg'])('允许已知缩略图及封面 %s', source => {
    expect(isOssCanvasImagePreloadUrl(source)).toBe(true);
    if (!source.includes('/thumbnails/')) expect(resolveOssCanvasThumbDisplayUrl(source, 0.85)).toBe(source);
});
it('远景轻壳固定档位：同一张图在任意缩放下地址不变', () => {
    const source = 'https://bucket/thumbnails/a.webp';
    const fixed = resolveOssCanvasThumbFixedEdgeUrl(source, 128);
    expect(fixed).toBe(applyOssImageResizeProcess(source, 128));
    expect(resolveOssCanvasThumbFixedEdgeUrl(`${source}?x-oss-process=image/resize,l_256`, 128)).toBe(fixed);
    expect(resolveOssCanvasThumbFixedEdgeUrl('https://bucket/images/a.png', 128)).toBe('https://bucket/images/a.png');
    expect(resolveOssCanvasThumbFixedEdgeUrl('', 128)).toBe('');
});
