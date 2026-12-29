import { describe, expect, it } from 'vitest';
import { DEFAULT_SOURCES, isListedInspirationCase, sourceUrl } from './inspirationLibrary';
import { h3Cases, syncH3Source } from './h3Source';

describe('MiniMax H3 official skills', () => {
    it('lists every installed official skill and keeps its cover video', async () => {
        const source = DEFAULT_SOURCES.find(entry => entry.id === 'minimax-h3')!;
        expect(source).toMatchObject({ name: 'MiniMax H3', model: 'MiniMax H3', kind: 'video', format: 'h3' });
        expect(sourceUrl(source)).toBe('https://design.minimax.io');
        const snapshot = await syncH3Source(new AbortController().signal);
        expect(snapshot.items.length).toBeGreaterThanOrEqual(80);
        expect(snapshot.items.map(item => item.title)).toEqual(expect.arrayContaining(['H3 提示词专家', '3D动画短片', '三维质感商品广告']));
        const expert = snapshot.items.find(item => item.title === 'H3 提示词专家')!;
        expect(expert.video).toBe('https://cdn.hailuoai.com/hailuo-video-web/public_assets/adfe03a1-cff0-4380-a45c-121e39621ae1.mp4');
        expect(expert.prompt).toContain('name: h3-prompt-expert');
        expect(snapshot.items.find(item => item.title === '3D动画短片')?.video).toContain('96493a75-aa47-4163-9bf0-14ba3e0ee3fe.mp4');
        expect(snapshot.items.find(item => item.title === '三维质感商品广告')?.video).toContain('68d6aa23-0d06-48de-aa7c-087c5712df6c.mp4');
        expect(snapshot.items.every(item => item.video || item.images.length)).toBe(true);
        const drama = snapshot.items.find(item => item.title === '微短剧剧集编剧')!;
        expect(drama.video).toBe('');
        expect(drama.images[0]).toContain('x-oss-process=video/snapshot');
        expect(snapshot.items.find(item => item.title === '数字绘画延时摄影生成器')?.video).toContain('digital-drawing-timelapse');
        expect(h3Cases().every(isListedInspirationCase)).toBe(true);
        expect(isListedInspirationCase({ ...h3Cases()[1], sourceId: 'other', images: [], video: '' })).toBe(false);
    });
});
