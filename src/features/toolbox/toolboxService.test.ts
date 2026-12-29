import { describe, expect, it, vi } from 'vitest';
import { getToolboxTool, listToolboxTools, prepareToolboxRun, validateToolboxInput, type ToolboxRunContext } from './toolboxService';
import { DESIGN_TOOLS } from '../interiorDesign/interiorDesign';
import { patternTools } from '../patternStudio/patternCatalog';
import { describeAgentTool } from '../../utils/agentToolRegistry';
import { decideAgentToolApproval } from '../../utils/agentRuntimePermission';

vi.mock('../interiorDesign/interiorDesignRuntime', async original => ({ ...await original<typeof import('../interiorDesign/interiorDesignRuntime')>(), storeInteriorResult: vi.fn(async (url, _label, _id, size) => ({ url, ...size })) }));
vi.mock('../../app/studioShell/studioFalToolsRun', () => ({ runStudioFalTool: vi.fn(async () => [{ url: 'https://result.test/fal.png' }]) }));
import { runStudioFalTool } from '../../app/studioShell/studioFalToolsRun';
import { storeInteriorResult } from '../interiorDesign/interiorDesignRuntime';

function context(): ToolboxRunContext {
    return { image: vi.fn(async index => { if (index > 2) throw new Error('missing attachment'); return { name: `image-${index}`, url: `https://input.test/${index}.png`, width: 100, height: 80 }; }),
        video: vi.fn(async () => ({ name: 'video', url: 'https://input.test/video.mp4', width: 100, height: 80 })),
        model: () => ({ config: { id: 'gpt-image-2', type: 'Image', provider: 'GPT', modelName: 'gpt-image-2', url: '', key: '' }, ratio: '16:9', resolution: '2K', platformGroup: 'auto' }),
        editImage: vi.fn(async () => ['https://result.test/image.png']), progress: vi.fn(), remoteTask: vi.fn() };
}

describe('toolbox service', () => {
    it('discovers all tools and explicitly separates callable operations from interactive panels', () => {
        const tools = listToolboxTools();
        expect(tools).toHaveLength(72); expect(new Set(tools.map(tool => tool.id)).size).toBe(72);
        expect(tools.find(tool => tool.id === 'character-parts')).toMatchObject({ category: '游戏', execution: 'interactive' });
        for (const id of ['product-clone', 'ecommerce-suite', 'fashion-suite', 'batch-suite']) {
            expect(tools.find(tool => tool.id === id)).toMatchObject({ category: '电商创作', execution: 'interactive' });
        }
        expect(tools.filter(tool => tool.execution !== 'interactive')).toHaveLength(65);
        expect(tools.find(tool => tool.id === 'see-through')).toMatchObject({ execution: 'native' });
    });
    it.each(patternTools.map(tool => tool.id))('%s exposes complete valid defaults from the real engine', async id => {
        const tool = await getToolboxTool(id);
        const defaults = Object.fromEntries(Object.entries(tool.defaults).filter(([, value]) => value !== undefined));
        await expect(validateToolboxInput(id, defaults)).resolves.toMatchObject({ execution: 'local' });
        expect(JSON.stringify(tool).length).toBeLessThan(24000);
    });
    it('does not confuse output dimensions with shape width and height', async () => {
        const tool = await getToolboxTool('y2k-ring');
        expect(tool.parameters.properties.width.maximum).toBe(600);
        expect(tool.parameters.properties.output_width.maximum).toBe(4096);
        await expect(validateToolboxInput('halftone-dots', { maskShape: 'image' })).rejects.toThrow('不在可选值');
    });
    it.each(DESIGN_TOOLS.map(tool => tool.id))('%s executes the original spatial design logic without a panel', async id => {
        const ctx = context(), spec = await getToolboxTool(id);
        const input = { source: 1, ...(spec.parameters.required.includes('reference') ? { reference: 2 } : {}), ...(id === 'outdoor-material' ? { scale: 1.5 } : {}) };
        const prepared = await prepareToolboxRun(id, input, ctx);
        expect(ctx.editImage).not.toHaveBeenCalled();
        const result = await prepared.run('receipt');
        expect(ctx.editImage).toHaveBeenCalledWith('https://input.test/1.png', prepared.prompt, expect.any(Object), id === 'outdoor-material' ? 'Auto' : '16:9', '2K', expect.objectContaining({ rawPrompt: true, onRemoteTaskId: ctx.remoteTask }));
        expect(result).toMatchObject({ studioTool: 'interior-design', interiorDesign: { tool: id } });
        if (id === 'outdoor-material') expect(storeInteriorResult).toHaveBeenLastCalledWith('https://result.test/image.png', expect.any(String), 'receipt', { width: 150, height: 120, factor: 1.5 });
    });
    it('reuses Fal runners for composition, instruction editing and video lighting', async () => {
        for (const id of ['product', 'instruct', 'relight']) {
            const ctx = context();
            const prepared = await prepareToolboxRun(id, { source: 1, references: [2], prompt: '保持主体' }, ctx);
            await prepared.run('fal-receipt');
            expect(runStudioFalTool).toHaveBeenLastCalledWith(id, expect.objectContaining({ primary: { name: id === 'relight' ? 'video' : 'image-1', url: id === 'relight' ? 'https://input.test/video.mp4' : 'https://input.test/1.png', width: 100, height: 80 }, references: [expect.objectContaining({ url: 'https://input.test/2.png' })] }), 'fal-receipt', ctx.progress);
        }
    });
    it('rejects unknown parameters, invalid references, unavailable tools and invalid mode combinations before execution', async () => {
        const ctx = context();
        for (const [id, input] of [['barcode', { output_width: 100000 }], ['barcode', { __imageRefs: { path: 'C:/secret' } }], ['edit', { source: 1, prompt: '' }], ['edit', { source: 3, prompt: 'edit' }], ['interior-style', { source: 1, reference: 1 }], ['see-through', {}], ['instruct', { source: 1, references: [2], mask: 2, prompt: 'edit' }], ['product', { source: 1, references: [2], mode: 'product-holding' }]] as const) {
            await expect(prepareToolboxRun(id, input, ctx)).rejects.toThrow();
        }
        expect(ctx.editImage).not.toHaveBeenCalled();
    });
    it('treats local outputs as writes and keeps execution under the existing access mode', () => {
        vi.stubGlobal('localStorage', { getItem: () => null });
        expect(describeAgentTool('run_toolbox_tool', 'barcode').capability.generates).toBe(false);
        expect(describeAgentTool('run_toolbox_tool', 'interior-render').capability.generates).toBe(true);
        expect(decideAgentToolApproval({ tool: 'run_toolbox_tool', action: 'barcode', agent: 'local-skill', fileMode: 'ask', outsideWorkspace: true }).decision).toBe('ask');
        expect(decideAgentToolApproval({ tool: 'run_toolbox_tool', action: 'barcode', agent: 'local-skill', fileMode: 'full' }).decision).toBe('allow');
    });
    it('classifies an asset flow from its actual steps, retaining generation review for unknown or draw steps', () => {
        expect(describeAgentTool('run_toolbox_tool', 'asset-flow', { steps: [{ kind: 'slant' }, { kind: 'twins' }] }).capability.generates).toBe(false);
        for (const steps of [[], [{ kind: 'draw' }], [{ kind: 'slant' }, { kind: 'draw' }], [{ kind: 'unknown' }]]) {
            expect(describeAgentTool('run_toolbox_tool', 'asset-flow', { steps }).capability.generates).toBe(true);
        }
    });
});
