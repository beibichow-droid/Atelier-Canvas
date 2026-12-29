import { beforeEach, expect, it, vi } from 'vitest';

const library = vi.hoisted(() => ({
    saved: [] as Array<{ id: string; name: string; content: string; description?: string }>,
    files: [] as Array<{ id: string; name: string; absPath: string; category: string; rootLabel?: string }>,
    bodies: new Map<string, string>(),
}));

vi.mock('../../config/savedSkills', () => ({
    getSavedSkills: () => library.saved,
}));
vi.mock('../../config/localFileSkills', () => ({
    ensureLocalFileSkillIndex: async () => library.files,
    getLocalFileSkillIndex: () => library.files,
    findLocalFileSkill: (id?: string, name?: string) => {
        const query = String(name || id || '').trim().toLowerCase();
        return library.files.find((item) => item.id === id || item.id === query || item.name.toLowerCase() === query) || null;
    },
    readLocalFileSkillContent: async (path: string) => library.bodies.get(path) || '',
}));

import { listCanvasLibrarySkills, loadCanvasLibrarySkill, localSkillContentPage } from '../localSkillInstructions';

beforeEach(() => {
    library.saved = [];
    library.files = [];
    library.bodies.clear();
});

it('lists canvas skills without their full body and loads the selected one', async () => {
    library.saved = [{ id: 'skill-poster', name: '海报', description: '做主视觉', content: 'secret poster steps' }];
    library.files = [{ id: 'localfile:C:/skills/ui.md', name: '界面', absPath: 'C:/skills/ui.md', category: '游戏', rootLabel: '技能库' }];
    library.bodies.set('C:/skills/ui.md', 'secret ui steps');

    const catalog = await listCanvasLibrarySkills();
    expect(catalog.map((item) => item.path)).toEqual(['canvas:skill-poster', 'canvas:localfile:C:/skills/ui.md']);
    expect(JSON.stringify(catalog)).not.toContain('secret');

    expect(await loadCanvasLibrarySkill('canvas:skill-poster')).toMatchObject({
        name: '海报',
        content: 'secret poster steps',
        source: 'canvas',
    });
    expect(await loadCanvasLibrarySkill('canvas:localfile:C:/skills/ui.md')).toMatchObject({
        name: '界面',
        content: 'secret ui steps',
        basePath: 'C:/skills',
    });
});

it('keeps skills beyond the first 24 available for Bot assignment and loading', async () => {
    library.saved = Array.from({ length: 30 }, (_, i) => ({ id: `saved-${i}`, name: `技能 ${i}`, content: `正文 ${i}` }));
    library.files = Array.from({ length: 40 }, (_, i) => ({ id: `localfile:C:/skills/${i}.md`, name: `本地技能 ${i}`, absPath: `C:/skills/${i}.md`, category: '技能库' }));
    library.bodies.set('C:/skills/39.md', '最后一个 UI 技能');
    const catalog = await listCanvasLibrarySkills();
    expect(catalog).toHaveLength(70);
    expect(catalog.map(skill => skill.path)).toContain('canvas:saved-29');
    expect(catalog.at(-1)?.path).toBe('canvas:localfile:C:/skills/39.md');
    expect((await loadCanvasLibrarySkill(catalog.at(-1)!.path)).content).toBe('最后一个 UI 技能');
    expect(catalog.every(skill => !('content' in skill))).toBe(true);
});

it('preserves the actual local skill directory while cached skills have no companion directory', async () => {
    library.saved = [{ id: 'cached', name: '缓存技能', content: 'See references/xiaohongshu.md' }];
    library.files = [{ id: 'localfile:C:/技能/封面设计/SKILL.md', name: '封面设计', absPath: 'C:\\技能\\封面设计\\SKILL.md', category: '' }];
    library.bodies.set('C:\\技能\\封面设计\\SKILL.md', 'See references/xiaohongshu.md');
    expect((await loadCanvasLibrarySkill(library.files[0].id)).basePath).toBe('C:/技能/封面设计');
    expect((await loadCanvasLibrarySkill('canvas:cached')).basePath).toBeUndefined();
});

it('loads long saved and local-file skills without dropping their middle or ending', async () => {
    const content = `开头\n${'长技能内容😀\n'.repeat(50000)}最后一条规则`;
    library.saved = [{ id: 'long', name: '长技能', content }];
    library.files = [{ id: 'localfile:C:/skills/long.md', name: '长文件技能', absPath: 'C:/skills/long.md', category: '' }];
    library.bodies.set('C:/skills/long.md', content);
    for (const path of ['canvas:long', 'canvas:localfile:C:/skills/long.md']) {
        expect((await loadCanvasLibrarySkill(path)).content).toBe(content);
    }
});

it('reads every character through page offsets, including CRLF and emoji at page boundaries', () => {
    const content = `ab😀\r\n${'连续规则😀\r\n'.repeat(10000)}末尾`;
    const pages: string[] = [];
    let offset = 0;
    for (;;) {
        const page = localSkillContentPage(content, { offset, limit: offset === 0 ? 3 : 1000000 });
        expect(page.totalChars).toBe(content.length);
        expect(page.content.length).toBeLessThanOrEqual(16000);
        expect(page.content).not.toMatch(/[\uD800-\uDBFF]$/);
        pages.push(page.content);
        if (!page.truncated) { expect(page.nextOffset).toBeNull(); break; }
        expect(page.nextOffset).toBeGreaterThan(offset);
        offset = page.nextOffset!;
    }
    expect(pages[0]).toBe('ab');
    expect(pages.join('')).toBe(content);
    expect(localSkillContentPage(content, { offset: content.length })).toMatchObject({ content: '', nextOffset: null, truncated: false });
});
