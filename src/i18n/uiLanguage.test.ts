import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from './messages.json';
import { getUiLanguage, initializeUiLanguage, isUiLanguage, setUiLanguage, tUi, UI_LANGUAGES, UI_LANGUAGE_KEY } from './uiLanguage';
import { localizeNodeHeaderLabel, resolveDenseOverviewHeaderLabel } from '../components/Canvas/nodeTitleLabels';

beforeEach(async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
    });
    await initializeUiLanguage();
});
afterEach(async () => { await setUiLanguage('zh-CN'); vi.unstubAllGlobals(); });

describe('interface language', () => {
    it('supports exactly four languages, defaults to Chinese and persists the selection', async () => {
        expect(UI_LANGUAGES.map(item => item.id)).toEqual(['zh-CN', 'en', 'ja', 'ko']);
        expect(getUiLanguage()).toBe('zh-CN');
        expect(isUiLanguage('fr')).toBe(false);
        await setUiLanguage('en');
        expect(localStorage.getItem(UI_LANGUAGE_KEY)).toBe('en');
        expect(tUi('全局设置')).toBe('Global settings');
        localStorage.setItem(UI_LANGUAGE_KEY, 'ko');
        await initializeUiLanguage();
        expect(tUi('全局设置')).toBe('전체 설정');
        localStorage.setItem(UI_LANGUAGE_KEY, 'unsupported');
        await initializeUiLanguage();
        expect(getUiLanguage()).toBe('zh-CN');
    });

    it('keeps the latest selection when a language pack is loading', async () => {
        await Promise.all([setUiLanguage('en'), setUiLanguage('ja'), setUiLanguage('zh-CN')]);
        expect(getUiLanguage()).toBe('zh-CN');
        expect(localStorage.getItem(UI_LANGUAGE_KEY)).toBe('zh-CN');
    });

    it('interpolates display copy without translating inserted user text', async () => {
        await setUiLanguage('en');
        const customName = '提示词 @1\n取消 {1}';
        expect(tUi('移除“{0}”的全部内容', customName)).toBe(`Remove all content from “${customName}”`);
        expect(tUi('未收录的自定义内容')).toBe('未收录的自定义内容');
        expect(tUi(42)).toBe(42);
        expect(tUi('  保存  ')).toBe('  Save  ');
        expect(tUi('2 个参考')).toBe('2 references');
        await setUiLanguage('ja');
        expect(tUi('2 个参考')).toBe('参照 2 件');
    });

    it('translates default node labels without changing names or numbering in saved data', async () => {
        const node = { type: 'gen-image', nodeName: '图片_3', prompt: '原始提示词 @1' };
        const snapshot = JSON.stringify(node);
        await setUiLanguage('en');
        expect(localizeNodeHeaderLabel(node, '图片_3')).toBe('Image_3');
        expect(resolveDenseOverviewHeaderLabel({ type: 'gen-image', nodeName: '生成图片_1234' })).toBe('Generate...');
        expect(localizeNodeHeaderLabel({ type: 'gen-image', nodeName: '取消' }, '取消')).toBe('取消');
        await setUiLanguage('ko');
        expect(localizeNodeHeaderLabel(node, '图片_3')).toBe('이미지_3');
        expect(JSON.stringify(node)).toBe(snapshot);
        await setUiLanguage('zh-CN');
        expect(localizeNodeHeaderLabel({ type: 'text-node' }, 'Text')).toBe('文本');
    });

    it('keeps three complete translations and the same interpolation tokens for every catalog entry', () => {
        const tokens = (text: string) => [...text.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
        for (const [source, translations] of Object.entries(messages)) {
            expect(translations, source).toHaveLength(3);
            for (const translated of translations) {
                expect(translated.trim().length, source).toBeGreaterThan(0);
                expect(tokens(translated), source).toEqual(tokens(source));
            }
        }
    });
});
