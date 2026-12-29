import { describe, expect, it } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import { buildSceneNodes, parseSceneDraft, sceneModelDraft, scenePrompt, sceneRecipe, SCENE_DEFAULTS, SCENE_STYLES, SCENE_VIEWS, tagSceneHistory } from './sceneGeneration';
import { studioGenerationTaskView } from '../../app/studioShell/studioGenerationTask';
import { isCacheDirectoryContentKey } from '../../utils/cacheDirectorySwitch';
import { packHistoryForClosedPanelMemory } from '../../utils/historyListLoadPolicy';
import { toHistoryUpsertItem } from '../../utils/historySqlite';
import { planHistoryWrite } from '../../app/history/historyWritePlan';

const model: ApiConfig = { id: 'gpt-image-2', provider: '测试显示名', modelName: 'exact-provider-model', type: 'Image', key: 'private-key-never-in-recipe', url: 'https://provider.example', ratios: ['16:9', '1:1'], resolutions: ['1K', '2K'] };
const draft = { ...SCENE_DEFAULTS, description: '像素博物馆的玻璃展柜，蓝色灯光\n保留门前水池', model: model.id };

describe('scene generation through existing canvas contracts', () => {
    it('retains scene ownership and recipe through the real closed-panel write and SQL payload', () => {
        const node = buildSceneNodes(draft, model)[0], recipe = sceneRecipe(node)!;
        const item: HistoryItem = { id: 'scene-sql-task', sourceNodeId: node.id, studioTool: 'scene-generation', sceneGeneration: recipe,
            type: 'image', status: 'completed', time: '', modelName: model.modelName, prompt: scenePrompt(draft),
            url: 'https://cdn.example/images/original-4k.png', originalUrl: 'https://cdn.example/images/original-4k.png',
            thumbnailUrl: 'https://cdn.example/thumbnails/scene-list.webp', _assetId: 'scene-local-original' };
        const packed = planHistoryWrite([], [item], 'update', { open: () => false, heal: items => items, pack: packHistoryForClosedPanelMemory }).next;
        expect(packed[0]).toMatchObject({ studioTool: 'scene-generation', sceneGeneration: recipe, thumbnailUrl: item.thumbnailUrl, _assetId: item._assetId });
        expect(packed[0].url).toBe('');
        const row = JSON.parse(JSON.stringify(toHistoryUpsertItem(packed[0])));
        expect(row).toMatchObject({ id: item.id, itemType: 'image', status: 'completed', sourceNodeId: node.id, assetId: item._assetId });
        expect(row.payload.sceneGeneration).toEqual(recipe);
        expect(row.payload.studioTool).toBe('scene-generation');
    });
    it('builds four independent camera rules with three styles and preserves the scene wording', () => {
        for (const view of SCENE_VIEWS) for (const style of SCENE_STYLES) {
            const prompt = scenePrompt({ ...draft, view: view.id, style: style.id });
            expect(prompt).toContain(view.direction);
            expect(prompt).toContain(style.instruction);
            expect(prompt).toContain(draft.description);
            expect(prompt).toContain('不出现人物');
            expect(prompt).toContain('UI、文字、水印');
            if (style.id !== 'pixel') expect(prompt).not.toContain('统一为 pixel art');
        }
        expect(scenePrompt({ ...draft, view: 'isometric' })).toContain('不绘制天空、地平线或山体');
        expect(scenePrompt({ ...draft, view: 'terraria' })).toContain('地表与地下土石层');
        expect(scenePrompt({ ...draft, view: 'arcade' })).toContain('视差关系');
    });
    it('creates exactly eight distinct text-only image requests with a frozen recipe and no API credentials', () => {
        let serial = 0;
        const input = { ...draft, count: 8, platformGroup: 'saved-key:chosen' };
        const nodes = buildSceneNodes(input, model, () => `scene-${++serial}`);
        input.description = '后来输入的内容';
        expect(nodes).toHaveLength(8);
        expect(new Set(nodes.map(n => n.id)).size).toBe(8);
        expect(new Set(nodes.map(n => sceneRecipe(n)?.batchId)).size).toBe(1);
        for (const node of nodes) {
            expect(node.type).toBe('gen-image');
            expect(node.prompt).toBe(scenePrompt(draft));
            expect(node.settings).toMatchObject({ model: model.id, ratio: '1280x720', gptImage2AspectRatio: '16:9', resolution: '1K', batchCount: 1, batchSize: 1, platformGroup: input.platformGroup });
            expect(node.settings?.studioGeneration.draft.references).toEqual([]);
            expect(sceneRecipe(node)?.draft.description).toBe(draft.description);
            expect(JSON.stringify(node)).not.toContain(model.key);
            expect(JSON.stringify(node)).not.toContain('gemini.google.com');
        }
        expect(model.modelName).toBe('exact-provider-model');
    });
    it('normalizes model capabilities and rejects empty or invalid submissions', () => {
        expect(sceneModelDraft({ ...draft, ratio: '9:16', resolution: '4K' }, model)).toMatchObject({ ratio: '16:9', resolution: '1K', description: draft.description });
        expect(() => buildSceneNodes({ ...draft, description: ' \n ' }, model)).toThrow('描述');
        for (const count of [0, 9, 1.5]) expect(() => buildSceneNodes({ ...draft, count }, model)).toThrow('1–8');
        expect(() => buildSceneNodes({ ...draft, ratio: '9:16' }, model)).toThrow('比例');
    });
    it('recovers only supported draft fields and keeps drafts in their cache directory', () => {
        expect(parseSceneDraft('{')).toEqual(SCENE_DEFAULTS);
        expect(parseSceneDraft(JSON.stringify({ view: 'broken', style: 'other', count: 99, description: '保留描述', key: 'secret' }))).toEqual({ ...SCENE_DEFAULTS, count: 8, description: '保留描述' });
        expect(isCacheDirectoryContentKey('qiaodoumayi_scene_generation_v1')).toBe(true);
        expect(isCacheDirectoryContentKey('qiaodoumayi_scene_generation_v1_teaching')).toBe(true);
    });
    it('tags only this tool history, keeps async work running, and restores original assets after completion', () => {
        const node = buildSceneNodes(draft, model)[0], recipe = sceneRecipe(node)!;
        const unrelated: HistoryItem = { id: 'other', type: 'image', url: '', modelName: 'other', time: '' };
        const pending: HistoryItem = { ...unrelated, id: 'task', sourceNodeId: node.id, status: 'generating', progress: 34 };
        const recipes = new Map([[node.id, recipe]]);
        const tagged = tagSceneHistory([pending, unrelated], recipes);
        expect(tagged[0]).toMatchObject({ studioTool: 'scene-generation', sceneGeneration: recipe });
        expect(tagged[1]).toBe(unrelated);
        expect(tagSceneHistory(tagged, recipes)).toBe(tagged);
        expect(studioGenerationTaskView(node, tagged[0])).toMatchObject({ running: true, progress: 34 });
        const completed = { ...tagged[0], status: 'completed' as const, url: 'https://provider.example/original.png', _assetId: 'original-local-asset' };
        const view = studioGenerationTaskView(node, completed);
        expect(view.running).toBe(false);
        expect(view.entries[0]).toMatchObject({ originalUrl: completed.url, assetId: completed._assetId });
        expect(studioGenerationTaskView(node, { ...tagged[0], status: 'failed', errorMsg: '服务返回错误' })).toMatchObject({ running: false, error: '服务返回错误' });
    });
});
