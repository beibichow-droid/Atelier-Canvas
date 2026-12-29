import { describe, expect, it } from 'vitest';
import { DEFAULT_SOURCES, emptyLibrary, filterInspirationCases, inspirationCanvasOutput, isListedInspirationCase, sourceUrl } from './inspirationLibrary';
import { metasoCases, syncMetasoSource } from './metasoSource';

describe('Metaso H3 examples', () => {
    it('keeps all 75 examples, original model labels and matching media with complete prompts', async () => {
        const source = DEFAULT_SOURCES.find(entry => entry.id === 'metaso-h3')!;
        expect(source).toMatchObject({ name: '秘塔 H3', model: '秘塔 H3', kind: 'video', format: 'metaso' });
        expect(sourceUrl(source)).toBe('https://metaso.cn/minimax-h3');
        const { items } = await syncMetasoSource(new AbortController().signal);
        expect(items).toHaveLength(75);
        expect(new Set(items.map(item => item.id)).size).toBe(75);
        expect(items.every(item => item.prompt.trim() && item.images.length === 1 && item.video && isListedInspirationCase(item))).toBe(true);
        expect(items.filter(item => item.tags.includes('展示案例'))).toHaveLength(39);
        expect(items.filter(item => item.tags.includes('导演课画廊'))).toHaveLength(9);
        expect(items.filter(item => item.id.startsWith('metaso-h3:director-'))).toHaveLength(27);
        expect(items.filter(item => item.tags.includes('Seedance'))).toHaveLength(11);
        expect(items.filter(item => item.tags.includes('Seedance 2'))).toHaveLength(9);
        const first = items.find(item => item.id === 'metaso-h3:studio-01')!;
        expect(first).toMatchObject({ title: '海边悬崖的最后一朵花', images: ['https://metaso.cn/minimax-h3/video-cases/01.jpg'], video: 'https://cdn.metaso.cn/minimax-h3-example-video/01.mp4' });
        expect(first.prompt).toContain('[12-15秒｜孤独定格与渐隐收尾]');
        const director = items.find(item => item.id === 'metaso-h3:director-tear-smile--locked-85--footsteps')!;
        expect(director.prompt).toContain('Use the supplied first frame');
        expect(director.prompt).toContain('0.0-3.0s:');
        expect(director.prompt).toContain('EMOTION — TEARFUL HALF-SMILE');
        expect(director.prompt).toContain('CAMERA — locked eye-level 85mm');
        expect(director.prompt).toContain('SOUND — at 3.2s');
        expect(director.video).toContain('tear-smile--locked-85--footsteps.mp4?v=actor-anchor-v2');
        expect(inspirationCanvasOutput(first).prompt).toBe(first.prompt);
    });

    it('uses the existing search, category and favorite filters and respects cancellation', async () => {
        const library = emptyLibrary();
        const items = metasoCases();
        library.snapshots['metaso-h3'] = { items, syncedAt: 1 };
        library.favorites = [items[0].id];
        const filters = { model: '秘塔 H3', source: 'metaso-h3', tag: '展示案例', query: '悬崖', favorites: true };
        expect(filterInspirationCases(library, filters)).toEqual([items[0]]);
        expect(filterInspirationCases(library, { ...filters, query: '不存在的案例' })).toEqual([]);
        const abort = new AbortController(); abort.abort();
        await expect(syncMetasoSource(abort.signal)).rejects.toThrow();
    });
});
