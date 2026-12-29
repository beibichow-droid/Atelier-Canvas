import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import catalog from './costumeCatalog.json';
import { costumeCases, costumeReferenceOutput, costumeSnapshot, syncCostumeSource } from './costumeSource';
import { DEFAULT_SOURCES, emptyLibrary, filterInspirationCases, sourceUrl } from './inspirationLibrary';
import { PoseImage } from './PoseImage';
import { buildScriptCanvasNodes } from '../../app/studioShell/scriptWriterCanvasSend';

const fetch = vi.hoisted(() => vi.fn());
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: fetch }));

it('includes the eight Chinese categories and keeps every original URL and stable ID', async () => {
    const { items } = await costumeSnapshot();
    expect(items).toHaveLength(1407);
    expect(new Set(items.map(item => item.id)).size).toBe(1407);
    expect(Object.fromEntries(['春季', '夏季', '秋季', '冬季', '内衣', '派对', '泳装', '性感风格'].map(category => [category, items.filter(item => item.tags[0] === category).length])))
        .toEqual({ 春季: 215, 夏季: 254, 秋季: 244, 冬季: 253, 内衣: 199, 派对: 48, 泳装: 54, 性感风格: 140 });
    for (const item of items) {
        const id = item.id.split(':')[1];
        expect(item.referenceImage?.image).toBe(`https://ai-costume-gallery.pages.dev/png/${id}.png`);
        expect(item.referenceImage?.thumbnail).toBe(`https://ai-costume-gallery.pages.dev/img/${id}.webp`);
        expect(item.images).toEqual([`https://ai-costume-gallery.pages.dev/thumbs/${id}.webp`]);
    }
    const library = emptyLibrary(); library.snapshots['ai-costume-gallery'] = { items, syncedAt: 1 }; library.favorites = [items[0].id];
    expect(filterInspirationCases(library, { model: '服装参考', source: 'ai-costume-gallery', tag: '春季', query: '牛仔', favorites: true })).toEqual([items[0]]);
    expect(sourceUrl(DEFAULT_SOURCES.find(source => source.format === 'costume')!)).toBe('https://ai-costume-gallery.pages.dev/');
});

it('previews and sends a portrait URL reference without a local asset or invented image dimensions', () => {
    const item = costumeCases(catalog)[0];
    const html = renderToStaticMarkup(createElement(PoseImage, { view: item.referenceImage!, title: item.title }));
    expect(html).toContain(item.referenceImage!.image);
    const output = costumeReferenceOutput(item);
    const { nodes, connections } = buildScriptCanvasNodes([output], [], () => 'costume');
    expect(nodes[0]).toMatchObject({ type: 'input-image', width: 225, height: 337.5, content: item.referenceImage!.image, prompt: item.prompt,
        settings: { ratio: '2:3', disableThumbnailCreationOnImport: true, _ossRemoteUrl: item.referenceImage!.image, _ossUrlOnlyMode: true } });
    expect(nodes[0].settings?.imageSize).toBeUndefined();
    expect(nodes[0]._contentAssetId).toBeUndefined();
    expect(nodes[0].settings?._assetId).toBeUndefined();
    expect(connections).toEqual([]);
    expect(() => costumeReferenceOutput({ ...item, referenceImage: undefined })).toThrow();
});

it('rejects malformed metadata and paths without executing embedded scripts', async () => {
    expect(() => costumeCases({ rows: catalog })).toThrow();
    for (const changed of [{ id: '../evil' }, { 原寸: 'https://example.com/image.png' }, { カテゴリ: 'unknown' }]) {
        expect(() => costumeCases([{ ...catalog[0], ...changed }])).toThrow();
    }
    expect(costumeCases([catalog[0], catalog[0]])).toHaveLength(1);
    fetch.mockResolvedValueOnce(new Response(`<script>\nconst D=${JSON.stringify(catalog)};\nthrow new Error('must not run');\n</script>`));
    expect((await syncCostumeSource(new AbortController().signal)).items).toHaveLength(1407);
    expect(fetch.mock.calls[0][0]).toBe('https://ai-costume-gallery.pages.dev/');
    for (const body of ['<html>site changed</html>', 'const D=[];', 'const D=[execute()];']) {
        fetch.mockResolvedValueOnce(new Response(body));
        await expect(syncCostumeSource(new AbortController().signal)).rejects.toThrow();
    }
    fetch.mockResolvedValueOnce(new Response('', { status: 503 }));
    await expect(syncCostumeSource(new AbortController().signal)).rejects.toThrow('503');
    const controller = new AbortController(); controller.abort();
    fetch.mockResolvedValueOnce(new Response(`const D=${JSON.stringify(catalog)};`));
    await expect(syncCostumeSource(controller.signal)).rejects.toThrow();
});
