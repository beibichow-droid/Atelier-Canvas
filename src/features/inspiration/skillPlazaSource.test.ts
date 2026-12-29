import { describe, expect, it } from 'vitest';
import { DEFAULT_SOURCES, isListedInspirationCase, sourceUrl } from './inspirationLibrary';
import { lovartCases, syncLovartSource } from './skillPlazaSource';

describe('Lovart skills', () => {
    it('lists the exported Lovart skills with cover, video, and skill text', async () => {
        const source = DEFAULT_SOURCES.find(entry => entry.id === 'lovart-skills')!;
        expect(source).toMatchObject({ name: 'Lovart', model: 'Lovart', kind: 'image', format: 'lovart' });
        expect(sourceUrl(source)).toBe('https://www.lovart.ai/zh/skills');
        const snapshot = await syncLovartSource(new AbortController().signal);
        expect(snapshot.items.length).toBe(539);
        expect(snapshot.items.map(item => item.title)).toEqual(expect.arrayContaining(['海报设计', '角色设定板', 'Banner 设计']));
        const poster = snapshot.items.find(item => item.title === '海报设计')!;
        expect(poster.author).toBe('LiamHustle01');
        expect(poster.video).toContain('e7c9952d16e6f8f1fa039ca557bf092e80c07093a9e45277f0a3c92f58e0ec6d.mp4');
        expect(poster.images[0]).toContain('.webp');
        expect(poster.prompt).toContain('poster-differentiated-compiler');
        expect(poster.tags).toEqual(expect.arrayContaining(['Lovart', '官方', '广告创意']));
        expect(poster.url).toBe('https://www.lovart.ai/zh/skills/poster-differentiated-compiler');
        const retouch = snapshot.items.find(item => item.title === '电商精修设计师')!;
        expect(retouch.prompt).toContain('白底');
        expect(snapshot.items.every(item => item.prompt.length >= 40 && (item.images.length > 0 || !!item.video))).toBe(true);
        expect(snapshot.items.every(isListedInspirationCase)).toBe(true);
        expect(isListedInspirationCase({ ...lovartCases()[0], sourceId: 'other', images: [], video: '' })).toBe(false);
    });
});
