import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import catalog from './poseCatalog.json';
import { DEFAULT_SOURCES, emptyLibrary, filterInspirationCases } from './inspirationLibrary';
import { poseCases, poseReferenceOutput, poseSnapshot, syncPoseSource } from './poseSource';
import { PosePreview } from './PosePreview';
import { buildScriptCanvasNodes } from '../../app/studioShell/scriptWriterCanvasSend';

const fetch = vi.hoisted(() => vi.fn());
vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: fetch }));

describe('pose references', () => {
    it('groups the curated catalog into stable poses and sorts five labeled views', async () => {
        const snapshot = await poseSnapshot();
        expect(snapshot.items).toHaveLength(233);
        expect(snapshot.items.reduce((sum, item) => sum + item.poseViews!.length, 0)).toBe(1164);
        expect(['全身单人・标准系', '全身单人・性感系', '上半身单人'].map(system => {
            const items = snapshot.items.filter(item => item.tags.includes(system));
            return [items.length, items.reduce((sum, item) => sum + item.poseViews!.length, 0)];
        })).toEqual([[73, 365], [80, 399], [80, 400]]);
        expect(snapshot.items.some(item => item.tags.includes('双人缠绵'))).toBe(false);
        for (const item of snapshot.items) for (const view of item.poseViews!) {
            expect(view.id.replace(/_[^_]+$/, '')).toBe(item.id.replace('ai-pose-gallery:', ''));
            expect(view.image).toBe(`https://ai-pose-gallery.anhao.app/img/${view.id}.png`);
            expect(view.thumbnail).toBe(`https://ai-pose-gallery.anhao.app/thumbs/${view.id}.jpg`);
            expect(view.angle).toBe(({ front: '正面', diag: '斜侧', side: '侧面', high: '俯视', low: '仰视' } as Record<string, string>)[view.id.split('_').at(-1)!]);
        }
        const first = snapshot.items[0];
        expect(first.id).toBe('ai-pose-gallery:full_single_P001');
        expect(first.poseViews!.map(view => view.angle)).toEqual(['正面', '斜侧', '侧面', '俯视', '仰视']);
        expect(first.images[0]).toContain('/thumbs/full_single_P001_front.jpg');
        expect(first.poseViews![0].image).toContain('/img/full_single_P001_front.png');
        expect(poseCases([...catalog].reverse()).find(item => item.id === first.id)?.poseViews).toEqual(first.poseViews);
    });
    it('rejects changed formats, unsafe paths and non-curated categories; deduplicates views', () => {
        expect(() => poseCases({ data: catalog })).toThrow();
        expect(() => poseCases([{ ...catalog[0], 原图: 'https://example.com/other.png' }])).toThrow();
        expect(() => poseCases([{ ...catalog[0], 体系: '双人缠绵' }])).toThrow();
        expect(poseCases([catalog[0], catalog[0]])[0].poseViews).toHaveLength(1);
    });
    it('filters by pose type, action, angle, keywords and favorites using existing library filters', () => {
        const library = emptyLibrary();
        const items = poseCases(catalog);
        library.snapshots['ai-pose-gallery'] = { items, syncedAt: 1 };
        library.favorites = [items[0].id];
        expect(filterInspirationCases(library, { model: '姿势参考', source: 'ai-pose-gallery', tag: '斜侧', query: 'P001 坐姿', favorites: true })).toEqual([items[0]]);
    });
    it('renders and exports the selected original image with matching angle and prompt', () => {
        const item = poseCases(catalog)[0];
        const output = poseReferenceOutput(item, 2);
        expect(output.referenceImage).toContain('/img/full_single_P001_side.png');
        const { nodes, connections } = buildScriptCanvasNodes([output], [], () => 'reference');
        expect(nodes).toHaveLength(1);
        expect(nodes[0]).toMatchObject({ type: 'input-image', content: output.referenceImage, prompt: output.prompt,
            settings: { imageSize: '900×1200', disableThumbnailCreationOnImport: true, _ossUrlOnlyMode: true, _ossRemoteUrl: output.referenceImage } });
        expect(nodes[0]._contentAssetId).toBeUndefined();
        expect(nodes[0].settings?._assetId).toBeUndefined();
        expect(connections).toEqual([]);
        expect(() => buildScriptCanvasNodes([{ ...output, referenceImage: 'file:///C:/private.png' }], [], () => 'unsafe')).toThrow();
        expect(output.prompt).toContain('视角：侧面');
        expect(() => poseReferenceOutput(item, 99)).toThrow();
        const html = renderToStaticMarkup(createElement(PosePreview, { item, index: 2, onSelect: () => {} }));
        expect(html).toContain('full_single_P001_side.png');
        expect(html).toContain('aria-pressed="true"');
        expect(html).toContain('姿势视角');
    });
    it('syncs fresh metadata and rejects failed, empty and aborted updates', async () => {
        const source = DEFAULT_SOURCES.find(item => item.format === 'pose')!;
        fetch.mockResolvedValueOnce(new Response(JSON.stringify(catalog)));
        expect((await syncPoseSource(source, new AbortController().signal)).items).toHaveLength(233);
        expect(fetch.mock.calls[0][0]).toContain('/data/pose-zh.json');
        fetch.mockResolvedValueOnce(new Response('', { status: 503 }));
        await expect(syncPoseSource(source, new AbortController().signal)).rejects.toThrow('503');
        fetch.mockResolvedValueOnce(new Response('[]'));
        await expect(syncPoseSource(source, new AbortController().signal)).rejects.toThrow('保留');
        const controller = new AbortController(); controller.abort();
        fetch.mockResolvedValueOnce(new Response(JSON.stringify(catalog)));
        await expect(syncPoseSource(source, controller.signal)).rejects.toThrow();
    });
});
