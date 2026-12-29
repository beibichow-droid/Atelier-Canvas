import { describe, expect, it } from 'vitest';
import { DEFAULT_SOURCES, isListedInspirationCase, sourceUrl } from './inspirationLibrary';
import { jimengCases, syncJimengSource } from './jimengSource';

describe('Jimeng skills', () => {
    it('lists the exported Jimeng skills with cover, video, and skill text', async () => {
        const source = DEFAULT_SOURCES.find(entry => entry.id === 'jimeng-skills')!;
        expect(source).toMatchObject({ name: 'Jimeng', model: 'Jimeng', kind: 'video', format: 'jimeng' });
        expect(sourceUrl(source)).toBe('https://jimeng.jianying.com/ai-tool/explore');
        const snapshot = await syncJimengSource(new AbortController().signal);
        expect(snapshot.items.length).toBeGreaterThanOrEqual(250);
        expect(snapshot.items.map(item => item.title)).toEqual(expect.arrayContaining(['电影级长镜头', '叙事短片导演分镜', '电影感唯美旅拍视频', '第一视角生活化互动视频']));
        expect(snapshot.items.some(item => item.title === '电影感生图skill' || item.title === '发型试用试镜生成' || item.title === 'STORM复刻' || item.title === '第三人称GTA游戏')).toBe(false);
        const restored = snapshot.items.find(item => item.title === '电影感唯美旅拍视频')!;
        expect(restored.prompt).toContain('旅拍');
        expect(restored.tags).toContain('同源补全');
        const shot = snapshot.items.find(item => item.title === '电影级长镜头')!;
        expect(shot.author).toBe('即梦AI');
        expect(shot.video).toContain('vlabvod.com');
        expect(shot.images[0]).toContain('resize:720');
        expect(shot.prompt).toContain('长镜头导演');
        expect(shot.tags).toEqual(expect.arrayContaining(['Jimeng', '影视短片']));
        expect(shot.url).toBe('https://jimeng.jianying.com/ai-tool/explore?skill_id=21228507900428');
        expect(snapshot.items.every(item => item.prompt.length >= 40 && item.images.length > 0)).toBe(true);
        expect(snapshot.items.every(isListedInspirationCase)).toBe(true);
        expect(isListedInspirationCase({ ...jimengCases()[0], sourceId: 'other', images: [], video: '' })).toBe(false);
    });
});