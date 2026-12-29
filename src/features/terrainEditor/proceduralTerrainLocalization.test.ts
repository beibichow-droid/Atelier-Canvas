import { describe, expect, it } from 'vitest';
import french from '../../../third_party/procedural-terrains/src/i18n/fr.json';
import chinese from '../../../third_party/procedural-terrains/src/i18n/zh.json';
// @ts-expect-error The vendored JavaScript studio has no TypeScript declaration.
import { translateText, setLanguage, getLocale, matchesTranslatedSearch } from '../../../third_party/procedural-terrains/src/i18n/language.js';
// @ts-expect-error The vendored JavaScript studio has no TypeScript declaration.
import { searchSettings } from '../../../third_party/procedural-terrains/src/components/panels/settingsSearch.js';

describe('原版地形中文', () => {
    it('覆盖原版词库并保留所有动态占位符', () => {
        const slots = (value: string) => (value.match(/\{\d+\}/g) || []).sort();
        for (const key of Object.keys(french)) {
            const value = (chinese as Record<string, string>)[key];
            expect(value, key).toBeTruthy(); expect(slots(value), key).toEqual(slots(key));
        }
    });
    it('切换语言不会混用缓存，工程名称和格式参数保持原文', () => {
        const message = 'Export blocked: my-world.ptrterrain';
        const zh = translateText(message, undefined, 'zh'), fr = translateText(message, undefined, 'fr');
        expect(zh).toBe('导出被阻止：my-world.ptrterrain');
        expect(fr).toContain('my-world.ptrterrain'); expect(fr).not.toBe(zh);
        expect(translateText(message, undefined, 'en')).toBe(message);
        expect(translateText(message, undefined, 'zh')).toBe(zh);
        expect(translateText(' Terrain ', undefined, 'zh')).toBe(' 地形 ');
        expect(translateText('{0} nodes', { 0: 18 }, 'zh')).toContain('18');
    });
    it('中文关键词可搜索原版参数，日期使用中文区域', () => {
        setLanguage('zh', { persist: false });
        expect(getLocale()).toBe('zh-CN'); expect(matchesTranslatedSearch('地形', 'Terrain')).toBe(true);
        expect(matchesTranslatedSearch('Noise', 'Noise Layers')).toBe(true);
        expect(searchSettings('高度').some((entry: { settingId: string }) => entry.settingId === 'terrain.heightScale')).toBe(true);
        expect(searchSettings('height').length).toBeGreaterThan(0);
        setLanguage('fr', { persist: false });
        expect(searchSettings('échelle').length).toBeGreaterThan(0);
        expect(searchSettings('echelle').length).toBeGreaterThan(0);
        setLanguage('en', { persist: false });
    });
});
