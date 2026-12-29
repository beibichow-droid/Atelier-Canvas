import { describe, expect, it, vi } from 'vitest';
import { getToolboxTool, listToolboxTools, prepareToolboxRun, validateToolboxInput, type ToolboxRunContext } from './toolboxService';
import { extendedToolKinds, toolboxKnowledge } from './toolboxExtendedDefinitions';

const context = (): ToolboxRunContext => ({ image: async index => ({ url: `https://test.invalid/${index}.png`, name: `${index}.png`, width: 128, height: 128 }), video: async () => ({ url: 'https://test.invalid/video.mp4', name: 'video.mp4', width: 128, height: 128 }), model: () => ({ config: { id: 'gpt-image-2', type: 'Image', provider: 'GPT', modelName: 'gpt-image-2', url: '', key: '' }, ratio: '1:1', resolution: '2K' }), editImage: vi.fn(), remoteTask: vi.fn(), progress: vi.fn() });

describe('remaining toolbox knowledge and contracts', () => {
    it('publishes an executable catalog entry for each of the 34 extended adapters', () => {
        expect(Object.keys(extendedToolKinds)).toHaveLength(34);
        const catalog = new Map(listToolboxTools().map(tool => [tool.id, tool.execution]));
        for (const [id, execution] of Object.entries(extendedToolKinds)) expect(catalog.get(id)).toBe(execution);
    });
    it.each(Object.keys(extendedToolKinds))('%s provides a valid example, knowledge, and bounded on-demand schema', async id => {
        const spec = await getToolboxTool(id);
        expect('knowledge' in spec && spec.knowledge.length).toBeGreaterThan(0);
        if (!('example' in spec)) throw new Error('missing example');
        await expect(validateToolboxInput(id, spec.example)).resolves.toBeDefined();
        expect(JSON.stringify(spec).length).toBeLessThan(20000);
        await expect(validateToolboxInput(id, { ...spec.example, apiKey: 'cannot inject credentials' })).rejects.toThrow('不支持参数');
    });
    it('uses the real action catalog, not preview identities, and paginates without loss', async () => {
        const { CHARACTER_ACTIONS } = await import('../characterActions/characterActions');
        const entries: unknown[] = []; let offset = 0;
        do { const page = await toolboxKnowledge('character-actions', '', offset); entries.push(...page.records); offset = page.nextOffset ?? -1; } while (offset >= 0);
        expect(entries).toHaveLength(CHARACTER_ACTIONS.length);
        expect(new Set(entries.map(x => (x as { id: string }).id)).size).toBe(CHARACTER_ACTIONS.length);
        const result = await toolboxKnowledge('character-actions', CHARACTER_ACTIONS[0].name);
        expect(result.records).toContainEqual(expect.objectContaining({ id: CHARACTER_ACTIONS[0].id, frames: CHARACTER_ACTIONS[0].frames }));
        expect(JSON.stringify(result)).not.toContain('/poses/');
    });
    it('exposes Blob 47 and Wang 16 canonical mappings', async () => {
        expect((await toolboxKnowledge('tile-adjust', 'blob')).total).toBe(47);
        expect((await toolboxKnowledge('tile-adjust', 'wang')).total).toBe(16);
    });
    it('rejects nested key injection, invalid frame coordinates and unknown action ids', async () => {
        await expect(validateToolboxInput('pixel-optimize', { source: 1, options: { apiKey: 'secret' } })).rejects.toThrow('不支持参数');
        await expect(validateToolboxInput('local-edit', { source: 1, marks: [{ x: 200, y: .2, name: 'coat', mode: 'remove' }] })).rejects.toThrow('超出范围');
        await expect(prepareToolboxRun('character-actions', { source: 1, action: 'invented' }, context())).rejects.toThrow('未知动作');
    });
    it('runs the original script parser and returns real documents, never a fake image', async () => {
        const ctx = context();
        const prepared = await prepareToolboxRun('script', { task: 'story', title: '小岛', content: '小岛上住着一位信使。' }, ctx);
        const output = await prepared.document!('doc');
        expect(output.files.map(x => x.name)).toEqual(['小岛.md', '小岛.json']);
        expect(await output.files[0].blob.text()).toBe('小岛上住着一位信使。');
        expect(JSON.parse(await output.files[1].blob.text()).story).toBe('小岛上住着一位信使。');
        expect(ctx.editImage).not.toHaveBeenCalled();
        await expect(prepareToolboxRun('script', { task: 'shots', content: '[{"duration":0}]' }, ctx)).rejects.toThrow();
    });
});
