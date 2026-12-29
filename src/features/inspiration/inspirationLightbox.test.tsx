import { describe, expect, it } from 'vitest';
import { buildScriptCanvasNodes } from '../../app/studioShell/scriptWriterCanvasSend';
import { buildInputImageLightboxPayload } from '../../utils/inputImageLightbox';
import { enrichLightboxItem } from '../../app/lightboxPresentation/enrichLightboxItem';
import { healLightboxOriginal } from '../../app/lightboxPresentation/healLightboxOriginal';
import { wantsOssOriginal } from '../../app/lightboxPresentation/lightboxOriginalPolicy';
import { externalLightboxImageUrl } from '../../utils/lightboxExternalImage';

describe('inspiration reference lightbox', () => {
    it.each([
        ['pose', 'https://ai-pose-gallery.anhao.app/img/full_single_P021_front.png'],
        ['costume', 'https://ai-costume-gallery.pages.dev/png/SPR-0059.png'],
    ])('opens a saved %s reference without OSS recovery or local assets', async (id, url) => {
        const { nodes } = buildScriptCanvasNodes([
            { id, title: id, category: '参考', text: '', prompt: '', referenceImage: url },
        ], [], () => id);
        const saved = JSON.parse(JSON.stringify(nodes));
        const payload = await buildInputImageLightboxPayload(saved[0]);
        expect(payload?.url).toBe(url);
        expect(wantsOssOriginal(payload!)).toBe(false);
        const item = enrichLightboxItem(healLightboxOriginal(payload!, saved, true).item, saved)!;
        expect(item).toMatchObject({ url, originalUrl: url, preferDisplayUrls: true });
        expect(item._assetId).toBeUndefined();
        expect(item._globalOssUrlOnly).toBeUndefined();
        expect(externalLightboxImageUrl(item)).toBe(url);
    });

    it('keeps OSS, local assets, edited images and multi-image results on their existing paths', () => {
        const url = 'https://ai-pose-gallery.anhao.app/img/full_single_P021_front.png';
        const item = { type: 'image' as const, url, originalUrl: url, preferDisplayUrls: true };
        for (const extra of [
            { url: 'https://bucket.oss-cn-hangzhou.aliyuncs.com/images/original.png', originalUrl: '' },
            { _assetId: 'local-original' }, { mjImages: [url, url] }, { type: 'video' as const },
            { url: 'blob:edited', originalUrl: 'blob:edited' },
        ]) expect(externalLightboxImageUrl({ ...item, ...extra })).toBe('');
    });
});
