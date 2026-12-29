import { describe, expect, it } from 'vitest';
import {
    applySmartPrompts,
    concatAllPrompts,
    emptyShotRow,
    markPromptsGenerating,
    parseScriptParseResult,
    readScriptParseShotCount,
    scriptParseAssetTotal,
    scriptParseMissingArtCounts,
    scriptParsePromptDoneCount,
    scriptParseReadyCount,
    scriptParseResultToMarkdown,
    scriptParseComposeUsesCredits,
    rewritePromptMentionsToSlots,
    replacePromptVisualStyle,
    applyScriptParseGlobalStyle,
    mentionizeAssetNames,
    splitAtMentionSpans,
    splitScriptSceneHighlights,
    buildScriptParseSmartPrompt,
    buildScriptParseSystemPrompt,
    CHARACTER_TURNAROUND_SPEC,
    readScriptParseConstraints,
    resolveAssetSpec,
    resolveSeedance25Rules,
    SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE,
    SCRIPT_PARSE_GLOBAL_STYLE_PRESET,
    DEFAULT_SCRIPT_PARSE_SHOT_COUNT,
    MAX_SCRIPT_PARSE_SHOT_COUNT,
    SEEDANCE_25_REF_RULES,
} from '../scriptParse';

describe('scriptParse', () => {
    it('defaults shot count to auto and clamps custom values', () => {
        expect(readScriptParseShotCount(undefined)).toBe(0);
        expect(readScriptParseShotCount({ scriptParseShotCount: 0 })).toBe(0);
        expect(readScriptParseShotCount({ scriptParseShotCount: 8 })).toBe(8);
        expect(readScriptParseShotCount({ scriptParseShotCount: 99 })).toBe(MAX_SCRIPT_PARSE_SHOT_COUNT);
        expect(DEFAULT_SCRIPT_PARSE_SHOT_COUNT).toBe(0);
        expect(MAX_SCRIPT_PARSE_SHOT_COUNT).toBe(24);
    });

    it('parses fenced JSON into 镜头 rows and assets', () => {
        const text = '```json\n{"scriptTitle":"盛唐","globalStyle":"史诗暖金","rows":[{"shotNo":1,"durationSec":8,"scene":"金銮殿早朝","shotSize":"全景","lighting":"侧窗金光","dialogue":"陛下","sfx":"朝靴","cameraMove":"缓推","refs":{"characters":["character-1-皇帝"],"scenes":["scene-1-金銮殿"],"props":[]}}],"assets":{"characters":[{"key":"character-1-皇帝","name":"皇帝","desc":"龙袍","outfit":"明黄","traits":"威严"}],"scenes":[{"key":"scene-1-金銮殿","name":"金銮殿","desc":"盛唐大殿"}],"props":[]}}\n```';
        const result = parseScriptParseResult(text, { model: 'gemini-3-pro' });
        expect(result.scriptTitle).toBe('盛唐');
        expect(result.rows).toHaveLength(1);
        expect(result.rows[0].scene).toBe('金銮殿早朝');
        expect(result.assets.characters[0].name).toBe('皇帝');
        expect(result.rows[0].prompt.status).toBe('idle');
        expect(result.rows[0].prompt.imagePrompt).toBe('');
        expect(result.model).toBe('gemini-3-pro');
        const md = scriptParseResultToMarkdown(result);
        expect(md).toContain('镜头 1');
        expect(md).toContain('金銮殿早朝');
        expect(md).toContain('## 角色');
    });

    it('concatenates dual-track prompts from shot fields and @assets', () => {
        const result = parseScriptParseResult(JSON.stringify({
            scriptTitle: 'A',
            globalStyle: '胶片暖调',
            rows: [{
                shotNo: 1,
                durationSec: 6,
                scene: '少女缓行',
                shotSize: '中景',
                lighting: '窗光',
                dialogue: '',
                sfx: '',
                cameraMove: '前推',
                refs: { characters: ['character-1-少女'], scenes: ['scene-1-图书馆'], props: [] },
            }],
            assets: {
                characters: [{ key: 'character-1-少女', name: '少女', desc: '黑发', outfit: '校服' }],
                scenes: [{ key: 'scene-1-图书馆', name: '图书馆', desc: '书架' }],
                props: [],
            },
        }));
        const withPrompts = concatAllPrompts(result);
        expect(withPrompts.rows[0].prompt.status).toBe('done');
        expect(withPrompts.rows[0].prompt.mode).toBe('concat');
        expect(withPrompts.rows[0].prompt.imagePrompt).toContain('@少女');
        expect(withPrompts.rows[0].prompt.imagePrompt).toContain('景别：中景');
        expect(withPrompts.rows[0].prompt.videoMotionPrompt).toContain('运镜：前推');
        expect(withPrompts.rows[0].prompt.videoMotionPrompt).toContain('参考图使用规则');
        expect(withPrompts.rows[0].prompt.videoMotionPrompt).toContain('出场角色');
        expect(scriptParseReadyCount(withPrompts)).toBe(1);
        expect(scriptParsePromptDoneCount(withPrompts)).toBe(1);
    });

    it('applies smart prompts by shot number and keeps empty rows', () => {
        const result = concatAllPrompts({
            scriptTitle: 'T',
            globalStyle: '',
            shotCount: 2,
            rows: [emptyShotRow(1), { ...emptyShotRow(2), scene: '收尾' }],
            assets: { characters: [], scenes: [], props: [] },
            createdAt: '2026-01-01',
        });
        const smart = applySmartPrompts(result, [
            { shotNo: 2, imagePrompt: '特写收束', videoMotionPrompt: '缓拉结束' },
        ]);
        expect(smart.rows[1].prompt.imagePrompt).toBe('特写收束');
        expect(smart.rows[1].prompt.mode).toBe('smart');
        expect(emptyShotRow(3).shotNo).toBe(3);
    });

    it('builds asset sheet prompts and @ mention chips', () => {
        const result = parseScriptParseResult(JSON.stringify({
            scriptTitle: 'T',
            globalStyle: '史诗暖金',
            rows: [{ scene: '现代沈昭昭敲键盘' }],
            assets: {
                characters: [{ name: '现代沈昭昭', desc: '职场女性', outfit: '衬衫' }],
                scenes: [],
                props: [{ name: '键盘', desc: '机械键盘' }],
            },
        }));
        expect(result.assets.characters[0].prompt).toContain('名称：现代沈昭昭');
        expect(result.assets.characters[0].prompt).toContain('描述：职场女性');
        expect(result.assets.characters[0].prompt).toContain('四视图');
        expect(result.assets.characters[0].prompt).toContain('[视觉风格：');
        expect(splitAtMentionSpans('@现代沈昭昭 敲 @键盘', result).filter((span) => span.kind === 'mention').map((span) => span.name)).toEqual([
            '现代沈昭昭',
            '键盘',
        ]);
        expect(markPromptsGenerating(result).rows[0].prompt.status).toBe('generating');
        expect(scriptParseMissingArtCounts(result).characters).toBe(1);
    });

    it('highlights character and scene names in 画面描述', () => {
        const result = parseScriptParseResult(JSON.stringify({
            scriptTitle: 'T',
            rows: [{ scene: '唐代沈昭昭走进金銮殿' }],
            assets: {
                characters: [{ name: '唐代沈昭昭' }],
                scenes: [{ name: '金銮殿' }],
                props: [],
            },
        }));
        expect(scriptParseAssetTotal(result)).toBe(2);
        expect(splitScriptSceneHighlights('唐代沈昭昭走进金銮殿', result)).toEqual([
            { text: '唐代沈昭昭', kind: 'character' },
            { text: '走进', kind: 'text' },
            { text: '金銮殿', kind: 'scene' },
        ]);
    });

    it('charges credits only for smart compose', () => {
        expect(scriptParseComposeUsesCredits('concat')).toBe(false);
        expect(scriptParseComposeUsesCredits('smart')).toBe(true);
    });

    it('rewrites @资产名 to gen-image slot tags and keeps 视觉风格', () => {
        const result = parseScriptParseResult(JSON.stringify({
            scriptTitle: 'T',
            globalStyle: '史诗暖金',
            rows: [{ scene: '@现代沈昭昭 在办公室' }],
            assets: {
                characters: [{ name: '现代沈昭昭', desc: '职场' }],
                scenes: [],
                props: [],
            },
        }));
        const slotted = rewritePromptMentionsToSlots(result.rows[0].scene, result, result.assets.characters);
        expect(slotted).toContain('@1');
        expect(slotted).not.toContain('@现代沈昭昭');
        expect(replacePromptVisualStyle('角色设定', '史诗暖金')).toContain('[视觉风格：史诗暖金]');
    });

    it('infers refs and @chips from unique short names like 沈昭昭 (现代)', () => {
        const result = parseScriptParseResult(JSON.stringify({
            scriptTitle: 'T',
            globalStyle: '热血史诗感',
            rows: [{ scene: '沈昭昭在深夜办公室伏案' }],
            assets: {
                characters: [{ name: '沈昭昭 (现代)', desc: '职场女性' }],
                scenes: [{ name: '深夜办公室', desc: '冷蓝工位' }],
                props: [],
            },
        }));
        expect(result.rows[0].refs.characters).toHaveLength(1);
        expect(result.rows[0].refs.scenes).toHaveLength(1);
        const mentioned = mentionizeAssetNames(result.rows[0].scene, result);
        expect(mentioned).toContain('@沈昭昭 (现代)');
        expect(mentioned).toContain('@深夜办公室');
        const withPrompts = concatAllPrompts(result);
        expect(withPrompts.rows[0].prompt.imagePrompt).toContain('@沈昭昭 (现代)');
        expect(withPrompts.rows[0].prompt.imagePrompt).toContain('[视觉风格：热血史诗感]');
    });

    it('seals qiaodomayi global style onto assets and both prompt tracks, then marks stale', () => {
        const result = concatAllPrompts(parseScriptParseResult(JSON.stringify({
            scriptTitle: 'T',
            globalStyle: '旧风格',
            rows: [{ scene: '开场', shotSize: '全景' }],
            assets: { characters: [{ name: '主角', desc: '黑衣' }], scenes: [], props: [] },
        })));
        expect(result.rows[0].prompt.status).toBe('done');
        const next = applyScriptParseGlobalStyle(result, SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE);
        expect(next.globalStyle).toBe(SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE);
        expect(next.assets.characters[0].prompt).toContain(`[视觉风格：${SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE}]`);
        expect(next.rows[0].prompt.imagePrompt).toMatch(/\n\n\[视觉风格：/);
        expect(next.rows[0].prompt.videoMotionPrompt).toContain(`[视觉风格：${SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE}]`);
        expect(next.rows[0].prompt.status).toBe('stale');
        const smart = applySmartPrompts(next, [{ shotNo: 1, imagePrompt: '特写收束', videoMotionPrompt: '缓拉结束' }]);
        expect(smart.rows[0].prompt.imagePrompt).toContain(`[视觉风格：${SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE}]`);
        expect(buildScriptParseSystemPrompt(0)).toContain(SCRIPT_PARSE_GLOBAL_STYLE_PRESET);
        expect(buildScriptParseSystemPrompt(0)).toContain(SCRIPT_PARSE_GLOBAL_STYLE_EXAMPLE);
    });

    it('uses custom constraints when provided, otherwise defaults', () => {
        const custom = {
            characterSpec: '自定义角色三视图',
            sceneSpec: '自定义场景四宫格',
            propSpec: '自定义道具六视图',
            seedance25Rules: '自定义SD规则：只参考形象',
        };
        expect(resolveAssetSpec('character', custom)).toBe('自定义角色三视图');
        expect(resolveAssetSpec('character')).toBe(CHARACTER_TURNAROUND_SPEC);
        expect(resolveSeedance25Rules(custom)).toBe('自定义SD规则：只参考形象');
        expect(resolveSeedance25Rules({})).toBe(SEEDANCE_25_REF_RULES);
        expect(readScriptParseConstraints({ scriptParseCharacterSpec: ' 甲 ', scriptParseSeedance25Rules: '乙' })).toEqual({
            characterSpec: '甲',
            sceneSpec: '',
            propSpec: '',
            seedance25Rules: '乙',
            globalStyle: '',
        });

        const parsed = parseScriptParseResult(JSON.stringify({
            scriptTitle: 'T',
            rows: [{ scene: '开场' }],
            assets: { characters: [{ name: '甲' }], scenes: [{ name: '夜景' }], props: [{ name: '剑' }] },
        }), { constraints: custom });
        expect(parsed.assets.characters[0].spec).toBe('自定义角色三视图');
        expect(parsed.assets.characters[0].prompt).toContain('自定义角色三视图');
        expect(parsed.assets.scenes[0].spec).toBe('自定义场景四宫格');
        expect(parsed.assets.props[0].spec).toBe('自定义道具六视图');

        const withPrompts = concatAllPrompts(parsed, undefined, custom);
        expect(withPrompts.rows[0].prompt.videoMotionPrompt).toContain('自定义SD规则：只参考形象');
        expect(withPrompts.rows[0].prompt.videoMotionPrompt).not.toContain('参考图使用规则');
        expect(buildScriptParseSystemPrompt(0, '', custom)).toContain('自定义角色三视图');
        expect(buildScriptParseSmartPrompt(parsed, undefined, custom)).toContain('自定义SD规则：只参考形象');
        expect(buildScriptParseSystemPrompt(0)).toContain(SCRIPT_PARSE_GLOBAL_STYLE_PRESET);
        const locked = parseScriptParseResult(JSON.stringify({
            scriptTitle: 'T',
            globalStyle: '模型自己写的',
            rows: [{ scene: '开场' }],
            assets: { characters: [{ name: '甲', desc: '黑衣' }], scenes: [], props: [] },
        }), { constraints: { globalStyle: '用户锁定赛博霓虹' } });
        expect(locked.globalStyle).toBe('用户锁定赛博霓虹');
        expect(locked.assets.characters[0].prompt).toContain('[视觉风格：用户锁定赛博霓虹]');
        expect(buildScriptParseSystemPrompt(0, '', { globalStyle: '用户锁定赛博霓虹' })).toContain('用户锁定赛博霓虹');
        expect(buildScriptParseSystemPrompt(0, '', { globalStyle: '用户锁定赛博霓虹' })).not.toContain('不要三个词打发');
    });
});
