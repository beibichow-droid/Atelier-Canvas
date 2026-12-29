import { describe, expect, it } from 'vitest';
import type { Episode } from '../../hooks/useScriptWriter';
import { applyEpisodeUpdate, assertSceneStoryboards, decodeScriptText, episodeSource, episodeTaskPrompt, parseScriptScenes, parseScriptShots, reorderEpisodes } from './scriptWriterWorkflow';
import { collectScriptOutputs } from './scriptWriterTransfer';

const episode: Episode = { id: 'a', index: 1, title: '灯塔', outline: '本集梗概', content: '小满：我会回来。' };
const shot = { shot_no: 99, shot_type: '中景', scene: '灯塔', drama_action: '△推门', dialogue: '小满：我会回来。', camera: '固定', duration: 3, visual_prompt: 'lighthouse', ratio: '16:9', description: '中景平视固定机位, ARRI Alexa 65, 50mm — 焦点落在门把\n@小满（推门）"我会回来。"' };

describe('script creation workflow', () => {
    it('keeps synopsis, existing story and screenplay independent, including empty edits', () => {
        expect(episodeSource({ ...episode, content: '' })).toBe('本集梗概');
        const result = applyEpisodeUpdate(episode, { expandedScript: 'SCENE 1\n【场景】灯塔\n小满：我会回来。' });
        expect(result.outline).toBe(episode.outline);
        expect(result.content).toBe(episode.content);
        expect(result.scenes?.[0].content).toContain('小满：我会回来。');
        expect(applyEpisodeUpdate(result, { expandedScript: '' }).scenes).toEqual([]);
        expect(episodeSource({ ...episode, outline: undefined })).toBe(episode.content);
    });
    it('syncs scene edits back to screenplay and preserves only unchanged concept prompts', () => {
        const scene = { sceneNumber: 1, content: '△推门', conceptPrompt4: '旧提示词' };
        const original = { ...episode, scenes: [scene] };
        expect(applyEpisodeUpdate(original, { expandedScript: 'SCENE 1\n△推门' }).scenes?.[0].conceptPrompt4).toBe('旧提示词');
        expect(applyEpisodeUpdate(original, { expandedScript: 'SCENE 1\n△关门' }).scenes?.[0].conceptPrompt4).toBeUndefined();
        expect(applyEpisodeUpdate(original, { scenes: [{ ...scene, content: '△关门' }] }).expandedScript).toBe('SCENE 1\n△关门');
        expect(applyEpisodeUpdate({ ...original, expandedScript: '原始剧本排版' }, { scenes: [{ ...scene, conceptPrompt4: '新提示词' }] }).expandedScript).toBe('原始剧本排版');
        expect(parseScriptScenes('【场次1】\n△开门\n\nSCENE 2\n【景别】中景\n△走出').map(s => s.sceneNumber)).toEqual([1, 2]);
    });
    it('validates the full shot table before appending and owns sequential numbering', () => {
        const first = parseScriptShots('```json\n' + JSON.stringify([shot]) + '\n```');
        const next = parseScriptShots(JSON.stringify([shot, shot]), first);
        expect(next.map(s => s.shot_no)).toEqual([1, 2, 3]);
        expect(next[0]).toBe(first[0]);
        expect(first).toHaveLength(1);
        expect(() => parseScriptShots('[]', first)).toThrow('为空');
        expect(() => parseScriptShots(JSON.stringify([shot, { ...shot, dialogue: null }]), first)).toThrow('不完整');
        expect(() => parseScriptShots(JSON.stringify([{ ...shot, duration: -1 }]))).toThrow('不完整');
        expect(() => parseScriptShots(JSON.stringify([{ ...shot, description: '小满推门' }]), [], ['小满'])).toThrow('未加 @');
        expect(() => parseScriptShots(JSON.stringify([{ ...shot, description: shot.description.replace('@小满', '@陌生人') }]), [], ['小满'])).toThrow('不在角色花名册');
        expect(next[1].dialogue).toBe(episode.content);
    });
    it('moves only within the episode category and preserves identities and content', () => {
        const other = { ...episode, id: 'b', index: 2 };
        const segment = { ...episode, id: 'segment', segmentDetail: {} as NonNullable<Episode['segmentDetail']> };
        const items = [episode, segment, other];
        expect(reorderEpisodes(items, 'a', -1)).toBe(items);
        expect(reorderEpisodes(items, 'missing', 1)).toBe(items);
        const next = reorderEpisodes(items, 'a', 1);
        expect(next.map(ep => [ep.id, ep.index])).toEqual([['b', 1], ['segment', 1], ['a', 2]]);
        expect(next[2].content).toBe(episode.content);
        expect(items[0]).toBe(episode);
    });
    it('decodes UTF-8 BOM, UTF-16 and common GB18030 Chinese files', () => {
        expect(decodeScriptText(new Uint8Array([239, 187, 191, ...new TextEncoder().encode('中文')]))).toBe('中文');
        expect(decodeScriptText(new Uint8Array([255, 254, 45, 78, 135, 101]))).toBe('中文');
        expect(decodeScriptText(new Uint8Array([254, 255, 78, 45, 101, 135]))).toBe('中文');
        expect(decodeScriptText(new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]))).toBe('中文');
    });
    it('feeds the right source and append context into each generation stage', () => {
        expect(episodeTaskPrompt('story', '全剧大纲', episode)).toContain('本集梗概');
        expect(episodeTaskPrompt('script', '', episode)).toContain(episode.content);
        expect(episodeTaskPrompt('script', '', episode)).toContain('角色肖像');
        expect(episodeTaskPrompt('shots', '', episode, { roster: ['小满'] })).toContain('@小满（推门走进来，在门槛停住）');
        expect(episodeTaskPrompt('shots', '', episode, { roster: ['小满'] })).toContain('【角色花名册】小满');
        const prompt = episodeTaskPrompt('shots', '', { ...episode, expandedScript: '场次剧本原文', shots: [{ ...shot, shot_no: 4 }] }, { count: 6, append: true });
        expect(prompt).toContain('场次剧本原文');
        expect(prompt).toContain('从 5 编号');
        expect(prompt).toContain('6 个分镜');
        expect(prompt).toContain('台词逐字');
        expect(episodeTaskPrompt('script', '', episode, { roster: ['小满'] })).toContain('禁止裸写');
        expect(() => assertSceneStoryboards('SCENE 1\n【人物】小满\n中景平视固定机位, ARRI Alexa 65, 50mm — 灯塔门\n@小满（推门）"我会回来。"', ['小满'])).not.toThrow();
        expect(() => assertSceneStoryboards('SCENE 1\n小满推开门。', ['小满'])).toThrow('未通过');
    });
    it('preserves all stages through storage and sends individual shots with dialogue', () => {
        const project = JSON.parse(JSON.stringify({ id: 'p', name: '测试', outline: '大纲', episodeCount: 1, createdAt: 1, updatedAt: 1, episodes: [{ ...episode, expandedScript: 'SCENE 1\n正文', shots: parseScriptShots(JSON.stringify([shot])) }] }));
        const outputs = collectScriptOutputs(project);
        expect(outputs[0].text).toContain('本集梗概');
        expect(outputs[0].text).toContain('SCENE 1');
        expect(outputs[1].id).toBe('storyboard:a:1');
        expect(outputs[1].prompt).toContain('小满：我会回来。');
        expect(outputs[1].prompt).toContain('lighthouse');
    });
});
