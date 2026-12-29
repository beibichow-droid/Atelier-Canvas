import { describe, expect, it } from 'vitest';
import { scriptExtractionContext, draftScriptExtraction, parseScriptExtraction, mergeScriptExtractions } from './scriptWriterExtraction';
import type { Episode, ExtractionResult } from '../../hooks/useScriptWriter';

const ep: Episode = { id: 'ep-1', index: 1, title: '灯塔', content: '小满拿着来信，走进灯塔。', expandedScript: 'SCENE 1\n小满推开灯塔的门。' };
const context = scriptExtractionContext({ outline: '旧大纲', episodes: [ep] });
const raw = { characters: [{ name: '小满', role: '主角', description: '守塔人', visualPrompt: 'character sheet', sources: [{ sourceId: context.sources[0].id, quote: '小满拿着来信' }] }], scenes: [], props: [] };
const parsed = () => parseScriptExtraction(JSON.stringify(raw), context.sources);
let nextId = 0;
const id = () => `local-${++nextId}`;

describe('剧本关联设定', () => {
    it('自动使用正文和场次；不把旧大纲混入已写好的剧本', () => {
        expect(context.episodeCount).toBe(1);
        expect(context.sources.map(s => s.text)).toEqual([ep.content, ep.expandedScript]);
        expect(scriptExtractionContext({ outline: '只有大纲', episodes: [] }).sources[0].text).toBe('只有大纲');
        expect(scriptExtractionContext({ outline: '', episodes: [{ ...ep, content: '', expandedScript: '', outline: '本集梗概' }] }).sources[0].text).toBe('本集梗概');
    });
    it('长正文分段完整读取，包含尾部角色而不是截掉 8000 字后的内容', () => {
        const text = '甲'.repeat(28000) + '结尾出现小满';
        const long = scriptExtractionContext({ outline: '', episodes: [{ ...ep, content: text, expandedScript: '' }] });
        expect(long.batches.length).toBe(3);
        expect(long.sources.map(s => s.text).join('')).toBe(text);
        expect(new Set(long.sources.map(s => s.id)).size).toBe(3);
    });
    it('正文、场次、删集均改变版本；重读不改变版本', () => {
        expect(scriptExtractionContext({ outline: '', episodes: [ep] }).fingerprint).toBe(context.fingerprint);
        for (const patch of [{ content: '新正文' }, { expandedScript: '新场次' }]) {
            expect(scriptExtractionContext({ outline: '', episodes: [{ ...ep, ...patch }] }).fingerprint).not.toBe(context.fingerprint);
        }
        expect(scriptExtractionContext({ outline: '', episodes: [] }).fingerprint).not.toBe(context.fingerprint);
    });
    it('读取时长片段与仅有场次的旧项目', () => {
        const c = scriptExtractionContext({ outline: '', episodes: [{ ...ep, content: '', expandedScript: '', scenes: [{ sceneNumber: 3, content: '小满登塔', location: '灯塔' }] }] });
        expect(c.sources[0].text).toContain('SCENE 3 灯塔');
    });
    it('只接受能在真实来源逐字核对的出处', () => {
        expect(parsed().characters[0].sources).toEqual(raw.characters[0].sources);
        const recovered = parseScriptExtraction(JSON.stringify({ ...raw, characters: [{ ...raw.characters[0], sources: [] }] }), context.sources);
        expect(recovered.characters[0].description).toBe('守塔人');
        expect(recovered.characters[0].sources[0].quote).toContain('小满');
        expect(() => parseScriptExtraction(JSON.stringify({ ...raw, characters: [{ ...raw.characters[0], name: '不存在的人', sources: [] }] }), context.sources)).toThrow('出处');
    });
    it('输出被截断时保留已经写完的设定', () => {
        const cut = JSON.stringify(raw).replace('"scenes":[]', '"scenes":[{"name":"灯塔","description":"白');
        const kept = parseScriptExtraction(cut, context.sources, undefined, true);
        expect(kept.characters.map(item => item.name)).toEqual(['小满']);
        expect(kept.scenes).toEqual([]);
        expect(() => parseScriptExtraction(cut, context.sources)).toThrow();
    });
    it('无效 JSON、错误字段均不能写回', () => {
        for (const text of ['分析好了', '{}', '{bad}', JSON.stringify({ ...raw, characters: [{}] }), JSON.stringify({ ...raw, characters: '小满' })]) {
            expect(() => parseScriptExtraction(text, context.sources)).toThrow();
        }
    });
    it('跨段同名合并、沿用旧 ID，补充提取不会重复建卡或动其它分类', () => {
        const first = mergeScriptExtractions(undefined, [parsed(), parsed()], id);
        expect(first.characters).toHaveLength(1);
        expect(first.characters[0].sources).toHaveLength(1);
        const other = { ...first, scenes: [{ id: 'place', name: '灯塔', description: '白色', visualPrompt: 'lighthouse' }] };
        const updated = mergeScriptExtractions(other, [parsed()], id, 'characters');
        expect(updated.characters[0].id).toBe(first.characters[0].id);
        expect(updated.scenes).toEqual(other.scenes);
        expect(other).toEqual({ ...first, scenes: other.scenes });
    });
    it('先从场次标记列出角色场景道具，描述可以没有绘图提示词', () => {
        const text = 'SCENE 1\n【场景】灯塔\n【人物】小满、林夏\n小满：我回来了。\n林夏端上 #糖水';
        const sources = scriptExtractionContext({ outline: '', episodes: [{ ...ep, content: text, expandedScript: '' }] }).sources;
        const draft = draftScriptExtraction(sources);
        expect(draft.characters.map(item => item.name).sort()).toEqual(['小满', '林夏']);
        expect(draft.scenes.map(item => item.name)).toEqual(['灯塔']);
        expect(draft.props.map(item => item.name)).toEqual(['糖水']);
        const short = parseScriptExtraction(JSON.stringify({
            characters: [{ name: '小满', role: '主角', description: '守塔人', sources: [{ sourceId: sources[0].id, quote: '小满：我回来了' }] }],
            scenes: [], props: [],
        }), sources);
        expect(short.characters[0].visualPrompt).toBe('');
    });
    it('全量更新移除已不在剧本的新结果中出现的设定，旧对象保持可恢复', () => {
        const old: ExtractionResult = { characters: [{ id: 'old', name: '旧人物', role: '配角', description: '旧', visualPrompt: 'old' }], scenes: [], props: [] };
        const next = mergeScriptExtractions(old, [parsed()], id);
        expect(next.characters.map(c => c.name)).toEqual(['小满']);
        expect(old.characters[0].id).toBe('old');
    });
});
