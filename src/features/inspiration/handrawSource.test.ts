import { describe, expect, it } from 'vitest';
import catalog from './handrawCatalog.json';
import { DEFAULT_SOURCES, emptyLibrary, filterInspirationCases, inspirationCanvasOutput, isListedInspirationCase, sourceUrl } from './inspirationLibrary';
import { handrawCases, handrawSnapshot, syncHandrawSource } from './handrawSource';

const IMAGE = 'https://raw.githubusercontent.com/yang0/handraw-style/master/';

describe('handraw style gallery', () => {
    it('lists numbered styles, layouts and colors with covers and bilingual prompts', async () => {
        const { items } = await handrawSnapshot();
        expect(items).toHaveLength(573);
        expect(items.filter(item => item.tags.includes('手绘风格'))).toHaveLength(367);
        expect(items.filter(item => item.tags.includes('排版图型'))).toHaveLength(170);
        expect(items.filter(item => item.tags.includes('主题色'))).toHaveLength(36);
        expect(new Set(items.map(item => item.id)).size).toBe(573);
        expect(items.every(isListedInspirationCase)).toBe(true);
        const style = items.find(item => item.id === 'handraw-style:FA-001')!;
        expect(style).toMatchObject({
            title: 'FA-001 · Playful Deadpan Doodle', author: 'Gemma Correll',
            url: 'https://github.com/yang0/handraw-style', tags: ['国际社论幽默', '手绘风格'],
            images: [`${IMAGE}images/individual/FA/FA-001.webp`],
        });
        expect(style.description).toContain('原编号 001');
        expect(style.prompt).toContain('风格名称：Playful Deadpan Doodle。主题：【请在此输入画面主题，或在生图模型中垫入你的照片】。参考作者与风格名称：Gemma Correll。核心风格特征：松散黑线');
        expect(style.prompt).toContain('避免统一的可爱微笑');
        expect(style.prompt).toContain('Style name: Playful Deadpan Doodle. Theme: [Enter theme here, or attach your photo in the image AI].');
        expect(style.prompt).not.toContain('FA-001');
        const shown = items.find(item => item.id === 'handraw-style:FA-016')!;
        expect(shown.prompt).toContain('风格名称：Raw Emotional Internet Doodle。');
        expect(shown.prompt).toContain('参考作者与风格名称：Rubyetc。核心风格特征：粗糙黑线、极简人体、心理情绪、自嘲式互联网漫画');
        expect(shown.prompt).not.toContain('#FA-016');
        const layout = items.find(item => item.id === 'handraw-style:SC-001')!;
        expect(layout.images[0]).toBe(`${IMAGE}images/layouts/social-cards/SC-001.webp`);
        expect(layout.prompt.startsWith('小红书社媒卡。排版采用上文下图结构：')).toBe(true);
        expect(layout.prompt).toContain('出图   。    文字参与构图，图文一体】');
        expect(layout.prompt).not.toContain('图型：SC-001');
        const product = items.find(item => item.id === 'handraw-style:EC-001')!;
        expect(product.prompt.startsWith('电商单品主图。核心任务：第一眼看清商品。')).toBe(true);
        expect(product.prompt).not.toContain('图文一体');
        const bare = items.find(item => item.id === 'handraw-style:FC-001')!;
        expect(bare.prompt).toContain(`参考图：${IMAGE}images/individual/FC/FC-001.webp。所附图片仅用于参考画风。`);
        const color = items.find(item => item.id === 'handraw-style:C-01')!;
        expect(color).toMatchObject({ title: 'C-01 · 克莱因蓝', author: 'yang0', tags: ['经典蓝系', '主题色'] });
        expect(color.images[0]).toBe(`${IMAGE}images/colors/C-01.webp`);
        expect(color.prompt).toContain('主题色：克莱因蓝（Klein Blue）。');
        expect(color.prompt).not.toContain('C-01');
        expect(inspirationCanvasOutput(style).prompt).toBe(style.prompt);
        const library = emptyLibrary();
        library.snapshots['handraw-style'] = { items, syncedAt: 1 };
        library.favorites = [layout.id];
        expect(filterInspirationCases(library, { model: '手绘风格', source: 'handraw-style', tag: '社媒卡', query: '上文下图', favorites: true })).toEqual([layout]);
        expect(sourceUrl(DEFAULT_SOURCES.find(entry => entry.id === 'handraw-style')!)).toBe('https://github.com/yang0/handraw-style');
    });
    it('rejects a changed catalog and serves the bundled copy without a network request', async () => {
        const broken = { ...(catalog as unknown[])[0] as object, image: 'https://example.com/other.webp' };
        expect(() => handrawCases([broken])).toThrow('保留');
        expect(() => handrawCases([catalog[0], catalog[0]])).toThrow('保留');
        expect((await syncHandrawSource(new AbortController().signal)).items).toHaveLength(573);
        const controller = new AbortController();
        controller.abort();
        await expect(syncHandrawSource(controller.signal)).rejects.toThrow();
    });
});
