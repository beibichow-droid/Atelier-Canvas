import { describe, expect, it } from 'vitest';
import { DEFAULT_SOURCES, isListedInspirationCase, sourceUrl } from './inspirationLibrary';
import { xyqCases, syncXyqSource } from './xyqSource';

describe('小云雀技能', () => {
    it('lists the exported Xiaoyunqie skills with cover, video, and skill text', async () => {
        const source = DEFAULT_SOURCES.find(entry => entry.id === 'xyq-skills')!;
        expect(source).toMatchObject({ name: '小云雀', model: '小云雀', kind: 'video', format: 'xyq' });
        expect(sourceUrl(source)).toBe('https://xyq.jianying.com/skill');
        const snapshot = await syncXyqSource(new AbortController().signal);
        expect(snapshot.items).toHaveLength(221);
        expect(new Set(snapshot.items.map(item => item.id)).size).toBe(221);
        expect(snapshot.items.map(item => item.title)).toEqual(expect.arrayContaining(['音乐MV分镜创作', '萌宠视频', '反转短剧带货视频']));
        expect(snapshot.items.some(item => item.title === '民国短剧导演' || item.title === '爆款复刻')).toBe(false);
        const mv = snapshot.items.find(item => item.title === '音乐MV分镜创作')!;
        expect(mv.author).toBe('官方');
        expect(mv.video).toContain('xyq-video.jianying.com');
        expect(mv.images[0]).toContain('byteimg.com');
        expect(mv.prompt).toContain('音乐视频');
        expect(mv.tags).toEqual(expect.arrayContaining(['小云雀', '音乐MV']));
        expect(mv.url).toBe('https://xyq.jianying.com/skill?skill_id=sk_official_10aafbda75379710');
        const pet = snapshot.items.find(item => item.title === '萌宠视频')!;
        expect(pet.prompt).toContain('宠物或动物');
        expect(pet.video).toContain('xyq-video.jianying.com');
        expect(snapshot.items.find(item => item.title === '韦斯安德森-电影美学')?.video).toBe('');
        expect(snapshot.items.every(item => [...item.prompt.trim()].length >= 80)).toBe(true);
        expect(snapshot.items.some(item => !item.video && item.images.length > 0)).toBe(true);
        expect(snapshot.items.every(item => item.prompt.trim() && item.images.length > 0)).toBe(true);
        expect(snapshot.items.every(isListedInspirationCase)).toBe(true);
        expect(isListedInspirationCase({ ...xyqCases()[0], sourceId: 'other', images: [], video: '' })).toBe(false);
    });
});
