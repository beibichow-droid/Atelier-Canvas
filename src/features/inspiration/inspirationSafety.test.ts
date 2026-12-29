import { describe, expect, it } from 'vitest';
import { DEFAULT_SOURCES, emptyLibrary, filterInspirationCases, parseInspirationSource, type InspirationCase } from './inspirationLibrary';
import { isInspirationCaseAllowed } from './inspirationSafety';
import { mokeCases, parseMokeCase } from './mokeSource';
import catalog from './mokeCatalog.json';
import seed from './mokeSeed.json';

const safe: InspirationCase = { id: 'safe', sourceId: DEFAULT_SOURCES[1].id, title: '服装海报', description: '', prompt: 'Fashion portrait, no nudity. 完整穿着，禁止色情。', tags: ['Fashion'], images: ['https://example.com/cover.jpg'], video: '', author: 'A', url: 'https://example.com' };

describe('inspiration content boundary', () => {
    it('blocks labels, positive sexual prompts and upstream flags before rendering, including cached favorites', () => {
        const cases = [
            { ...safe, id: 'tag', tags: ['NSFW'] }, { ...safe, id: 'text', prompt: '全裸人物写真' },
            { ...safe, id: 'flag', nsfw: true }, { ...safe, id: 'english', prompt: 'An erotic nude portrait' },
            { ...safe, id: 'mixed', prompt: 'no nudity. Another scene: sexual content' },
        ];
        expect(isInspirationCaseAllowed(safe)).toBe(true);
        expect(isInspirationCaseAllowed({ ...safe, id: 'compound', prompt: '角色情绪、光影的戏剧性交织、跨段姿态连续性交接、标志性建筑、代表性交通工具、港口交易、创造性交流，deep V（不露点），**禁止:** 全裸、禁止任何形式的性行为或性器官，bottomless glowing violet abyss' })).toBe(true);
        expect(isInspirationCaseAllowed({ ...safe, id: 'film-terms', prompt: 'Use a naked transition instead of naked emotion labels. Risky sexual or graphic content routes away.' })).toBe(true);
        expect(isInspirationCaseAllowed({ ...safe, id: 'still-blocked', prompt: '全裸人物写真' })).toBe(false);
        const flovaKept = { ...safe, id: 'flova-skills:747d41c19d2e47f9b9ff5a1df6ce354d', sourceId: 'flova-skills', title: '暧昧氛围感短片', prompt: '禁止生成裸体资产图' };
        expect(isInspirationCaseAllowed(flovaKept)).toBe(true);
        expect(isInspirationCaseAllowed({ ...flovaKept, id: 'other:1', sourceId: 'other' })).toBe(false);
        const jimengKept = { ...safe, id: 'jimeng-skills:19492364725004', sourceId: 'jimeng-skills', title: '第一视角生活化互动视频', prompt: '禁止生成裸体资产图' };
        expect(isInspirationCaseAllowed(jimengKept)).toBe(true);
        expect(isInspirationCaseAllowed({ ...jimengKept, id: 'jimeng-skills:other' })).toBe(false);
        const lovartKept = { ...safe, id: 'lovart-skills:amazon', sourceId: 'lovart-skills', title: 'Amazon 商品套图', prompt: 'contains nudity' };
        expect(isInspirationCaseAllowed(lovartKept)).toBe(true);
        expect(isInspirationCaseAllowed({ ...lovartKept, id: 'lovart-skills:other' })).toBe(false);
        for (const item of cases) expect(isInspirationCaseAllowed(item)).toBe(false);
        const library = emptyLibrary(); library.snapshots[safe.sourceId] = { items: [...cases, safe], syncedAt: 1 };
        library.favorites = cases.map(item => item.id);
        const filters = { model: '', source: '', query: '', tag: '', favorites: false };
        expect(filterInspirationCases(library, filters)).toEqual([safe]);
        expect(filterInspirationCases(library, { ...filters, favorites: true })).toEqual([]);
        expect(filterInspirationCases(library, { ...filters, tag: 'NSFW' })).toEqual([]);
        expect(parseInspirationSource(DEFAULT_SOURCES[1], JSON.stringify([{ title: '成人案例', prompt: 'explicit porn', category: 'NSFW', preview: safe.images[0] }]))).toEqual([]);
        expect(library.snapshots[safe.sourceId].items).toHaveLength(6); // Original cache is not destructively erased.
    });
    it('imports public MOKE documents as inert text, retaining attribution and excluding blocked/private versions', () => {
        const item = { visibility: 'PUBLIC', security_is_safe: true, version_status: 'PUBLISHED', owner_id: 'moke:author', owner_display_name: 'Author', summary: '镜头设计' };
        const result = parseMokeCase(catalog[0], { item }, '# Prompt\n\n<script>not executed</script>');
        expect(result?.prompt).toContain('<script>not executed</script>');
        expect(result?.url).toContain('https://www.mokeaigc.com/skills/author/');
        expect(parseMokeCase(catalog[0], { item: { ...item, security_is_safe: false } }, 'prompt')).toBeNull();
        expect(parseMokeCase(catalog[0], { item: { ...item, visibility: 'PRIVATE' } }, 'prompt')).toBeNull();
        expect(() => parseMokeCase(catalog[0], { item }, '<!doctype html>login')).toThrow('格式');
        expect(seed.items).toHaveLength(187);
        expect(seed.items.every(isInspirationCaseAllowed)).toBe(true);
        const cases = mokeCases();
        expect(cases.length).toBeGreaterThan(15000);
        expect(cases.every(isInspirationCaseAllowed)).toBe(true);
        expect(new Set(cases.map(item => item.id)).size).toBe(cases.length);
        expect(cases.some(item => item.id === 'moke-skills:prompt/pdf-film-5a95252b646f')).toBe(true);
        expect(cases.every(item => item.images.length > 0 || !!item.video || !!item.prompt.trim())).toBe(true);
        expect(seed.items.some(item => /\/(?:director-seedance-prompt|score-and-mix-picture|jimeng-sd2-prompting|ai-video-prompt-director|creative-production-ledger|reference-lut-generator|pre-publish-security)/.test(item.id))).toBe(false);
    });
});
