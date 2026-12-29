import type { ApiConfig } from '../../config/api.types';
import type { HistoryItem } from '../../types';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { DESIGN_TOOLS, designNeedsReference, interiorDraft, INTERIOR_OPTIONS, OUTDOOR_OPTIONS, type InteriorToolId } from '../interiorDesign/interiorDesign';
import { patternTools } from '../patternStudio/patternCatalog';
import { COMMERCE_TOOLS } from '../commerce/commerce';
import { LISTING_TOOLS } from '../commerce/listingSuite';
import { creationTools, gameTools } from './toolboxCatalog';
import { extendedToolDefinition, extendedToolKinds } from './toolboxExtendedDefinitions';
import { checkField, object, type Field } from './toolboxSchema';
import type { ExtendedPrepared } from './toolboxExtendedAdapters';

export function listToolboxTools() {
    return [
        ...[...COMMERCE_TOOLS, ...LISTING_TOOLS].map(tool => ({ ...tool, category: '电商创作' })),
        ...creationTools.map(tool => ({ ...tool, category: '图像与创作' })),
        ...DESIGN_TOOLS.map(tool => ({ ...tool, category: '空间设计' })),
        ...gameTools.map(tool => ({ ...tool, category: '游戏' })),
        ...patternTools.map(({ icon: _icon, ...tool }) => ({ ...tool, category: '图案' })),
    ].map(tool => ({ ...tool, execution: toolboxExecution(tool.id),
        ...(toolboxExecution(tool.id) === 'interactive' ? { limitation: tool.id === 'psd-workbench' ? '在工坊导入 PSD 后，通过画布 MCP 的 canvas_psd_read / canvas_psd_edit 读取图层并执行修改。' : '尚未接入自动执行；需要在工具面板设置选区、工程或时间轴。不能声称已调用完成。' } : {}) }));
}

export function toolboxExecution(id: string, parameters?: unknown): 'local' | 'image' | 'video' | 'native' | 'document' | 'interactive' {
    const steps = parameters && typeof parameters === 'object' ? (parameters as Record<string, unknown>).steps : undefined;
    if (id === 'asset-flow' && Array.isArray(steps) && steps.length && steps.every(step => step && ['slant', 'islands', 'tighten', 'board', 'cells', 'tiles', 'twins'].includes(step.kind))) return 'local';
    if (Object.hasOwn(extendedToolKinds, id)) return extendedToolKinds[id];
    if (patternTools.some(tool => tool.id === id)) return 'local';
    if (id === 'relight') return 'video';
    if (DESIGN_TOOLS.some(tool => tool.id === id) || ['product', 'instruct', 'edit'].includes(id)) return 'image';
    return 'interactive';
}

const text = (description: string, maxLength = 1200): Field => ({ type: 'string', description, maxLength });
const number = (minimum: number, maximum: number, integer = false): Field => ({ type: integer ? 'integer' : 'number', minimum, maximum });
const choice = (values: (string | number)[], description?: string): Field => ({ type: typeof values[0] === 'number' ? 'number' : 'string', enum: values, description });
const image: Field = { type: 'integer', minimum: 1, description: '当前会话图片编号（get_image_generation 中的 index），必须使用真实附件或已完成作品编号。' };

/** Read schemas on demand: the model does not receive 62 large schemas every turn. */
export async function getToolboxTool(id: string) {
    const tool = listToolboxTools().find(tool => tool.id === id);
    if (!tool) throw new Error(`未知工具：${id}，先调用 list_toolbox_tools`);
    if (Object.hasOwn(extendedToolKinds, id)) return { ...tool, note: '先理解 knowledge 和 example，再填写参数；本地/原生/模型执行遵守各自前置条件。', ...await extendedToolDefinition(id) };
    const properties: Record<string, Field> = {};
    const required: string[] = [];
    let defaults: Record<string, unknown> = {};
    let note = '';
    if (tool.execution === 'local') {
        const { generators } = await import('../patternStudio/engine');
        const { restorePattern } = await import('../patternStudio/patternRuntime');
        const generator = generators.find(item => item.meta.id === id)!;
        const state = restorePattern(generator);
        for (const field of generator.groups.flatMap(group => group.fields)) {
            if (!field.key || ['button', 'image', 'note', 'divider'].includes(field.type)) continue;
            properties[field.key] = field.type === 'range' || field.type === 'number' ? { ...number(field.min ?? -10000, field.max ?? 10000), description: field.label }
                : field.type === 'select' ? choice(field.options!.map(([value]) => value).filter(value => value !== 'image'), field.label)
                : field.type === 'switch' ? { type: 'boolean', description: field.label } : text(field.label || field.key, field.type === 'color' ? 40 : 1000);
            const raw = generator.readField ? generator.readField(state, field.key) : state[field.key];
            defaults[field.key] = field._oneBased ? Number(raw ?? 0) + 1 : raw;
            if (field._oneBased && Array.isArray(state.layers)) properties[field.key].maximum = Math.max(1, state.layers.length);
        }
        Object.assign(properties, { output_width: { ...number(64, 4096, true), description: '输出画布宽度' }, output_height: { ...number(64, 4096, true), description: '输出画布高度' } });
        Object.assign(defaults, { output_width: generator.meta.designSize.width, output_height: generator.meta.designSize.height });
        note = '本地绘制透明 PNG，复用工具页绘制引擎。支持参数化图案；图片采样、画笔和手工隐藏单元格暂不开放。条形码仅供装饰，不是商品识别码。';
    } else if (tool.execution !== 'interactive') {
        Object.assign(properties, { source: image, prompt: text('修改说明'), model: text('模型 ID；空间设计和整图修改沿用当前会话模型', 200), ratio: text('模型支持的比例', 40), resolution: text('模型支持的分辨率', 40) });
        required.push('source');
        if (DESIGN_TOOLS.some(item => item.id === id)) {
            const draft = interiorDraft(id as InteriorToolId);
            defaults = Object.fromEntries(Object.entries(draft).filter(([key]) => !['source', 'reference', 'platformGroup'].includes(key)));
            for (const key of ['addFixture', 'addPerson', 'closedSpace', 'interiorLight', 'colorRef', 'autoPrompt', 'motionBlur']) properties[key] = { type: 'boolean' };
            for (const [key, options] of Object.entries({ ...INTERIOR_OPTIONS, ...OUTDOOR_OPTIONS })) properties[key] = choice(options.map(option => option.value), options.map(option => `${option.value}: ${option.label}`).join('；'));
            properties.strength = number(0, 1);
            if (id === 'outdoor-material') properties.scale = choice([1, 1.5, 2], '按原图像素输出倍率');
            if (designNeedsReference(id as InteriorToolId)) { properties.reference = image; required.push('reference'); }
        } else if (id === 'edit') {
            properties.references = { type: 'array', items: image, maxItems: 4 };
            required.push('prompt');
            note = '整图修改，复用原有改图执行器。带标记/选区的局部修改请读取 local-edit 的参数，不能假装保留了选区。';
        } else {
            const { createFalToolDraft, falToolModels } = await import('../../app/studioShell/studioFalTools');
            const draft = createFalToolDraft(id as 'product' | 'instruct' | 'relight');
            defaults = { model: draft.model, prompt: draft.prompt, ratio: draft.ratio, ...(id === 'relight' ? { resolution: draft.resolution, relightMode: draft.relightMode, frames: draft.frames, autoFrames: draft.autoFrames, steps: draft.steps, guidance: draft.guidance, strength: draft.strength } : { seed: draft.seed }) };
            properties.model = choice(falToolModels(draft, id as 'product' | 'instruct' | 'relight').map(model => model.id));
            properties.references = { type: 'array', items: image, maxItems: id === 'relight' ? 1 : 3 };
            properties.seed = number(0, 2147483647, true);
            if (id === 'product') { properties.mode = choice(['try-on', 'fibo-edit', 'product-holding']); defaults.mode = draft.mode; }
            if (id === 'instruct') { properties.mask = image; required.push('prompt'); }
            if (id === 'relight') {
                delete properties.ratio;
                properties.source = { ...image, description: '当前会话视频编号（get_toolbox_tool 返回 videos），不是图片编号。' };
                Object.assign(properties, { relightMode: choice(['relight', 'restyle']), resolution: choice(['480p', '720p']), frames: number(17, 241, true), autoFrames: { type: 'boolean' }, steps: number(2, 40, true), guidance: number(1, 10), strength: number(0, 2), segmentation: text('分割对象描述') });
                required.push('references');
            } else delete properties.resolution;
            note = '使用此专用工具的 Fal 模型及已配置渠道 Key，可能计费；不是普通会话生图模型。一次输出一项。';
        }
    }
    return { ...tool, note, defaults, parameters: { type: 'object', properties, required, additionalProperties: false } };
}

export async function validateToolboxInput(id: string, input: unknown) {
    const tool = await getToolboxTool(id);
    if (tool.execution === 'interactive') throw new Error(`${tool.label} ${tool.limitation}`);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('parameters 必须是对象');
    const params = input as Record<string, unknown>;
    checkField(params, object(tool.parameters.properties, tool.parameters.required), 'parameters');
    if (['edit', 'instruct'].includes(id) && !String(params.prompt || '').trim()) throw new Error('请填写修改说明');
    return tool;
}

export type ToolboxMedia = { name: string; url: string; assetId?: string; width: number; height: number };
export type ToolboxRunContext = {
    /** Canvas MCP publishes the selected PNG directly, without a chat workspace for sidecar files. */
    canvasOutput?: { characterSize?: number };
    file?: (index: number) => Promise<File>;
    image: (index: number) => Promise<ToolboxMedia>;
    video: (index: number) => Promise<ToolboxMedia>;
    model: (input: Record<string, unknown>) => { config: ApiConfig; ratio: string; resolution: string; platformGroup?: string };
    editImage: EditImageRunner;
    progress: (value: number) => void;
    remoteTask: (id: string) => void;
};

/** Captures validated inputs before submission; never reads or mounts tool panels. */
export async function prepareToolboxRun(id: string, input: Record<string, unknown>, context: ToolboxRunContext): Promise<ExtendedPrepared & { tool: Awaited<ReturnType<typeof getToolboxTool>> }> {
    const tool = await validateToolboxInput(id, input);
    const params = structuredClone(input);
    if (Object.hasOwn(extendedToolKinds, id)) return { tool, ...await (await import('./toolboxExtendedAdapters')).prepareExtendedTool(id, { ...tool.defaults, ...params }, context) };
    if (tool.execution === 'local') {
        const [{ generators }, runtime, { storePatternResult }] = await Promise.all([import('../patternStudio/engine'), import('../patternStudio/patternRuntime'), import('../patternStudio/patternResult')]);
        const generator = generators.find(item => item.meta.id === id)!;
        const state = runtime.restorePattern(generator);
        for (const field of generator.groups.flatMap(group => group.fields)) if (field.key && Object.hasOwn(params, field.key)) runtime.changePatternField(generator, state, field, params[field.key]);
        state.__size = { width: params.output_width ?? generator.meta.designSize.width, height: params.output_height ?? generator.meta.designSize.height };
        return { tool, modelId: 'toolbox-local', prompt: tool.label, run: async (_taskId: string): Promise<Partial<HistoryItem>> => {
            const canvas = runtime.renderPattern(generator, state).toCanvas(1);
            const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('图案导出失败')), 'image/png'));
            return storePatternResult(blob, tool.label, { width: canvas.width, height: canvas.height });
        } };
    }
    const source = await (id === 'relight' ? context.video : context.image)(params.source as number);
    if (DESIGN_TOOLS.some(item => item.id === id)) {
        const [{ interiorProblem, interiorPrompt, materialOutputSize }, { runInteriorDesign, storeInteriorResult }] = await Promise.all([import('../interiorDesign/interiorDesign'), import('../interiorDesign/interiorDesignRuntime')]);
        const model = context.model(params);
        const draft = { ...interiorDraft(id as InteriorToolId), ...params, model: model.config.id, ratio: id === 'outdoor-material' ? 'Auto' : model.ratio, resolution: model.resolution, platformGroup: model.platformGroup || 'auto', source,
            reference: params.reference ? await context.image(params.reference as number) : null };
        const problem = interiorProblem(id as InteriorToolId, draft); if (problem) throw new Error(problem);
        return { tool, modelId: model.config.id, prompt: interiorPrompt(id as InteriorToolId, draft), run: async (taskId: string) => {
            const result = await runInteriorDesign(id as InteriorToolId, draft, model.config, context.editImage, context.progress, context.remoteTask);
            return { ...await storeInteriorResult(result.url, tool.label, taskId, id === 'outdoor-material' ? materialOutputSize(draft)! : undefined), studioTool: 'interior-design' as const, interiorDesign: { tool: id as InteriorToolId, draft } };
        } };
    }
    const refs = await Promise.all(((params.references || []) as number[]).map(context.image));
    if (id === 'edit') {
        const model = context.model(params);
        return { tool, modelId: model.config.id, prompt: String(params.prompt), run: async (taskId: string) => {
            const urls = await context.editImage(source.url, String(params.prompt), model.config, model.ratio, model.resolution, { refImages: refs.map(ref => ref.url), platformGroup: model.platformGroup, onProgress: context.progress, onRemoteTaskId: context.remoteTask });
            if (!urls?.[0]) throw new Error('改图未返回图片');
            const { storeInteriorResult } = await import('../interiorDesign/interiorDesignRuntime');
            return storeInteriorResult(urls[0], tool.label, taskId);
        } };
    }
    const kind = id as 'product' | 'instruct' | 'relight';
    const [{ createFalToolDraft, falToolInputError, falToolModels }, { runStudioFalTool }] = await Promise.all([import('../../app/studioShell/studioFalTools'), import('../../app/studioShell/studioFalToolsRun')]);
    const draft = { ...createFalToolDraft(kind), ...params, primary: source, references: refs, mask: params.mask ? await context.image(params.mask as number) : null };
    const problem = falToolInputError(kind, draft); if (problem) throw new Error(problem);
    if (!falToolModels(draft, kind).some(model => model.id === draft.model)) throw new Error('该模式不支持所选 Fal 模型');
    return { tool, modelId: draft.model, prompt: draft.prompt || tool.label, run: async (taskId: string) => {
        const results = await runStudioFalTool(kind, draft, taskId, context.progress);
        if (!results[0]?.url) throw new Error('工具未返回结果');
        return { ...results[0], studioTool: kind };
    } };
}
