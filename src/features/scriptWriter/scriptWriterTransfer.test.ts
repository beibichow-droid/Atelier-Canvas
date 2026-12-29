import { describe, expect, it } from 'vitest';
import type { ScriptProject } from '../../hooks/useScriptWriter';
import { bindStoryboard, collectScriptOutputs, episodeStoryboards, scriptGenerationPrompt, settingImagePrompt, storyboardImagePrompt } from './scriptWriterTransfer';
import { recordScriptRevision } from './scriptWriterRevisions';
import { buildScriptCanvasNodes } from '../../app/studioShell/scriptWriterCanvasSend';

const project: ScriptProject = {
    id: 'project-a', name: '海边来信', outline: '女孩修复灯塔。', episodeCount: 1, createdAt: 1, updatedAt: 2,
    episodes: [{ id: 'episode-a', index: 1, title: '来信', content: '原始分集', expandedScript: '完整剧本与台词', scenes: [
        { sceneNumber: 1, location: '灯塔', content: '镜头缓缓推进', conceptPrompt4: '四宫格灯塔', conceptPrompt9: '九宫格灯塔' },
    ] }],
    extraction: { characters: [{ id: 'hero', name: '小满', role: '主角', description: '灯塔守望者', visualPrompt: '少女角色三视图' }], scenes: [], props: [] },
};

describe('script output transfers', () => {
    it('preserves the expanded screenplay and exports each generated concept without inventing missing grids', () => {
        const outputs = collectScriptOutputs(project);
        expect(outputs).toHaveLength(5);
        expect(outputs[0].text).toContain('原始分集');
        expect(outputs[0].text).toContain('完整剧本与台词');
        expect(outputs.filter(item => item.category === '概念图').map(item => item.prompt)).toEqual(['四宫格灯塔', '九宫格灯塔']);
        expect(new Set(outputs.map(item => item.id)).size).toBe(outputs.length);
    });
    it('sends only selected content and keeps canvas descriptions separate from generation prompts', () => {
        const selected = collectScriptOutputs(project).filter(item => item.category === '角色');
        const { nodes } = buildScriptCanvasNodes(selected, [], () => 'new-text', { x: 50, y: 60 });
        expect(nodes).toHaveLength(1);
        expect(nodes[0].prompt).toBe('少女角色三视图');
        expect(nodes[0]).toMatchObject({ id: 'new-text', type: 'gen-image', x: 50, y: 60, nodeName: '角色 · 小满' });
        const episode = collectScriptOutputs(project).find(item => item.category === '剧本');
        expect(buildScriptCanvasNodes([episode!], [], () => 'script-node').nodes[0].nodeName).toBe('Ep1 [来信]');
        expect(nodes[0].settings?.text).toBeUndefined();
        expect(scriptGenerationPrompt(selected)).toBe('少女角色三视图');
        expect(scriptGenerationPrompt(selected)).not.toContain('原始分集');
    });
    it('lays out multiple canvas nodes without changing the source or existing graph', () => {
        let seq = 0;
        const before = JSON.stringify(project);
        const outputs = collectScriptOutputs(project);
        const { nodes } = buildScriptCanvasNodes(outputs, [], () => `new-${++seq}`);
        expect(nodes.map(node => `${node.x},${node.y}`)).toEqual(['200,200', '610,200', '1020,200', '200,540', '610,540']);
        expect(JSON.stringify(project)).toBe(before);
        expect(scriptGenerationPrompt(outputs.slice(1, 3))).toContain('【');
    });
});

describe('storyboard binding', () => {
    it('挂上一镜、场景、角色和道具，长名字不会被短名字截走', () => {
        const extraction = {
            characters: [
                { id: 'short', name: '林', role: '配角', description: '短名', visualPrompt: '' },
                { id: 'hero', name: '林夏', role: '主角', description: '黑衣长发', visualPrompt: '' },
            ],
            scenes: [{ id: 'place', name: '村口', description: '暴雨泥路', visualPrompt: '' }],
            props: [{ id: 'phone', name: '手机', description: '旧手机', owner: '林夏', visualPrompt: '' }],
        };
        const previous = { sceneNumber: 1, location: '老宅', content: '推开门。' };
        const scene = { sceneNumber: 2, location: '外/村口/暴雨', characters: '林夏', content: '林夏掏出手机。' };
        const bound = bindStoryboard(scene, extraction, previous);
        expect(bound.characters.map(item => item.name)).toEqual(['林夏']);
        expect(bound.place?.name).toBe('村口');
        expect(bound.props.map(item => item.name)).toEqual(['手机']);
        const prompt = bound.prompt;
        expect(prompt.indexOf('上一镜')).toBeLessThan(prompt.indexOf('场景'));
        expect(prompt.indexOf('场景')).toBeLessThan(prompt.indexOf('角色'));
        expect(prompt.indexOf('角色')).toBeLessThan(prompt.indexOf('道具'));
        const outputs = episodeStoryboards({ ...project.episodes[0], scenes: [previous, scene] }, extraction);
        const board = outputs.find(item => item.category === '分镜图');
        expect(outputs.filter(item => item.category === '分镜图')).toHaveLength(1);
        expect(board?.prompt).toContain('场景：村口');
        expect(board?.prompt).toContain('角色：林夏');
        expect(board?.refs).toEqual(['board:episode-a:1', '村口', '林夏', '手机']);
        expect(settingImagePrompt(extraction.props[0], 'prop')).toContain('道具静物');
        expect(settingImagePrompt(extraction.scenes[0], 'scene')).toContain('不要人物');
        expect(storyboardImagePrompt(previous, extraction).ready).toBe(false);
        let seq = 0;
        const tagged = buildScriptCanvasNodes([
            { id: 'character:hero', title: '林夏', category: '角色', text: '', prompt: '肖像' },
            { id: 'scene:place', title: '村口', category: '场景', text: '', prompt: '空镜' },
            board!,
        ], [], () => `n-${++seq}`);
        expect(tagged.connections.map(item => item.to)).toEqual([tagged.nodes[2].id, tagged.nodes[2].id]);
        expect(tagged.nodes[2].prompt).toContain('@1 场景 · 村口');
        expect(tagged.nodes[2].prompt).toContain('@2 角色 · 林夏');
    });
});

describe('script creation revisions', () => {
    it('does not record empty projects or duplicate results', () => {
        const empty = { ...project, episodes: [], extraction: undefined };
        expect(recordScriptRevision(empty, '空草稿', () => 'r')).toBe(empty);
        const recorded = recordScriptRevision(project, '扩写剧本', () => 'r1', 10);
        expect(recordScriptRevision(recorded, '再次记录', () => 'r2', 20)).toBe(recorded);
    });
    it('keeps previous results immutable and survives the existing JSON persistence format', () => {
        const first = recordScriptRevision(project, '扩写剧本', () => 'r1', 10);
        const next = { ...first, episodes: [{ ...first.episodes[0], expandedScript: '改写后的剧本' }] };
        const second = recordScriptRevision(next, '再次扩写', () => 'r2', 20);
        const restored = JSON.parse(JSON.stringify(second)) as ScriptProject;
        expect(restored.revisions?.map(item => item.id)).toEqual(['r2', 'r1']);
        expect(restored.revisions?.[1].content.episodes[0].expandedScript).toBe('完整剧本与台词');
        expect(restored.revisions?.[0].content).not.toHaveProperty('revisions');
        expect(first.revisions).toHaveLength(1);
    });
});
