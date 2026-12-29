import { describe, expect, it } from 'vitest';
import { DEFAULT_SOURCES, isListedInspirationCase, sourceUrl } from './inspirationLibrary';
import { flovaCases, syncFlovaSource } from './flovaSource';
import catalog from './flovaCatalog.json';

describe('Flova skills', () => {
    it('uses the October 29 snapshot and labels partial skill bodies', () => {
        expect(catalog).toHaveLength(186);
        expect(catalog.some(item => item.id === 'd0626f33acbd43a5a9e95e7b2c4bfa73')).toBe(false);
        const friends = flovaCases().find(item => item.title === '老友记风格短片')!;
        expect(friends.prompt).toContain('正文预览（v2，已截断，非完整正文）');
        expect(friends.prompt).toContain('用户原剧本、原台词、人物事实和指定图片的优先级高于一切风格模板');
        expect(catalog.filter(item => item.prompt.startsWith('## 规划'))).toHaveLength(169);
        expect(catalog.filter(item => item.prompt.includes('已截断，非完整正文'))).toHaveLength(17);
    });
    it('lists the exported Flova skills with cover, video, and skill text', async () => {
        const source = DEFAULT_SOURCES.find(entry => entry.id === 'flova-skills')!;
        expect(source).toMatchObject({ name: 'Flova', model: 'Flova', kind: 'video', format: 'flova' });
        expect(sourceUrl(source)).toBe('https://flova.tv/zh-CN/skill/');
        const snapshot = await syncFlovaSource(new AbortController().signal);
        expect(snapshot.items.length).toBeGreaterThanOrEqual(150);
        expect(snapshot.items.map(item => item.title)).toEqual(expect.arrayContaining(['视频拉片复刻', '鼠标变装', '暧昧氛围感短片', '你的女友已上线 | 沉浸式POV互动视频']));
        const clip = snapshot.items.find(item => item.title === '视频拉片复刻')!;
        expect(clip.author).toBe('Flova');
        expect(clip.video).toContain('edcf72e9187641bbb133bfc621532ef8.mp4');
        expect(clip.images[0]).toContain('skill_material_thumbnails/');
        expect(clip.prompt).toContain('## 规划');
        expect(clip.tags).toEqual(expect.arrayContaining(['Flova Skill', '工具增强']));
        expect(clip.url).toBe('https://flova.tv/zh-CN/skill/?skill_id=39fbd7805da54e7e9fe41c23a97340e4');
        expect(snapshot.items.every(item => item.video || item.images.length)).toBe(true);
        expect(flovaCases().every(isListedInspirationCase)).toBe(true);
        expect(isListedInspirationCase({ ...flovaCases()[0], sourceId: 'other', images: [], video: '' })).toBe(false);
    });
});
