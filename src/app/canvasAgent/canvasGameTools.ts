import { gameTools } from '../../features/toolbox/toolboxCatalog';
import { checkField, choice, num, object, text } from '../../features/toolbox/toolboxSchema';
import type { EditImageRunner } from '../generation/editImage/editImageExecution';
import type { SafeCanvasAgentState } from '../../utils/canvasAgentBridgeState';
import type { ExternalCanvasDocument } from './canvasExternalRuntime';

const enabled = ['starter-character', 'pixel-character', 'free-sequence'];
export const canvasGameCatalog = {
    tools: gameTools.map(tool => ({ ...tool, runnable: enabled.includes(tool.id) })),
    workflow: '仅 runnable=true 可通过 game_run_tool 执行。用 game_get_tool(toolId) 查规则。先生成基础像素角色，再将完成回执的 result.nodeId 作为 sourceNodeId 生成预设动作表或自由序列。已有单角色图可直接使用。',
};

/** Translate the toolbox session's numbered image slot to a scoped canvas node. */
export async function describeCanvasGameTool(id: unknown) {
    const tool = canvasGameCatalog.tools.find(item => item.id === id && item.runnable);
    if (!tool) throw new Error('unsupported_game_tool: 仅开放基础像素角色、预设像素角色和自由序列');
    const { extendedToolDefinition } = await import('../../features/toolbox/toolboxExtendedDefinitions');
    const definition = await extendedToolDefinition(tool.id);
    const { source, model, resolution, ratio, ...properties } = definition.parameters.properties;
    const { source: exampleSource, ...parameters } = definition.example;
    const defaults = { ...definition.defaults };
    const sequence = tool.id === 'free-sequence';
    let examplePrompt: string;
    properties.description = text(sequence ? '动作、方向与节奏' : '角色外观、配色和特征', 2000);
    if (tool.id === 'starter-character') {
        const { STARTER_SIZES, starterPrompt, parseStarterDraft } = await import('../../features/starterCharacter/starterCharacter');
        examplePrompt = starterPrompt(parseStarterDraft(JSON.stringify({ ...parameters, matte: defaults })));
        properties.size = choice([...STARTER_SIZES], '放回画布的单张透明 PNG 长边像素');
        defaults.size = 64;
    } else if (tool.id === 'pixel-character') {
        const { PIXEL_BACKGROUNDS, pixelCharacterPrompt, parsePixelCharacterDraft } = await import('../../features/pixelCharacter/pixelCharacter');
        examplePrompt = pixelCharacterPrompt({ ...parsePixelCharacterDraft(JSON.stringify({ ...defaults, ...parameters })),
            reference: { name: '角色参考', url: '' } });
        properties.color = choice(PIXEL_BACKGROUNDS.map(item => item.color));
    } else {
        const { sequencePrompt, parseSequenceDraft } = await import('../../features/freeSequence/freeSequence');
        examplePrompt = sequencePrompt(parseSequenceDraft(JSON.stringify({ ...defaults, ...parameters })));
        properties.post = object({ ...properties.post.properties, every: num(1, 6, '抽帧步长'), columns: num(1, 12),
            scale: num(1, 100, '单帧缩放百分比'), colors: choice([0, 16, 32, 64, 128, 256], '0 不限色'),
            radius: num(0, 6), alpha: num(0, 128), strength: num(0, 100) });
    }
    return {
        ...tool, knowledge: definition.knowledge, defaults, examplePrompt,
        parameters: object(properties, definition.parameters.required),
        sourceNodeId: sequence ? '必填，提供单角色图。模型须支持角色图和格位引导图两张输入。' : '与 parameters.description 至少提供一项。',
        model: '使用目标画布 visibleModels 的改图模型 id，指定渠道传 channel。固定 1:1，resolution 可选。',
        output: 'MCP 只将处理后的一张 PNG 新增到画布，保留来源节点。原图及其他尺寸的批量导出在游戏面板使用。' +
            (sequence ? 'result.results[0].details.cells 提供每帧坐标和 delayMs。' : ''),
        example: { toolId: tool.id, model: '<visibleModels.id>', ...(exampleSource ? { sourceNodeId: '<角色节点 ID>' } : {}), parameters },
    };
}

export type CanvasGameOutput = { assetId?: string; url: string; name: string; info: Record<string, unknown> };

export async function generateCanvasGameImage(payload: Record<string, unknown>, state: SafeCanvasAgentState,
    readImage: ExternalCanvasDocument['image'], editImage: EditImageRunner, check: () => void): Promise<CanvasGameOutput> {
    const tool = await describeCanvasGameTool(payload.toolId);
    checkField(payload, object({ toolId: choice(enabled), model: text('模型 ID', 200), channel: text('渠道', 100),
        resolution: text('分辨率', 40), sourceNodeId: text('角色节点 ID', 256), parameters: tool.parameters },
    ['toolId', 'model', 'parameters']), 'game_run_tool');
    const { size, ...parameters } = payload.parameters as Record<string, unknown>;
    const source = payload.sourceNodeId;
    if (source !== undefined && !state.nodes.some(node => node.id === source && !node.isGenerating &&
        ['input-image', 'preview', 'gen-image'].includes(node.type))) throw new Error('请使用目标画布上已完成的角色图片节点');
    if (tool.id === 'free-sequence' && !source) throw new Error('自由序列需要 sourceNodeId');
    if ((!source || tool.id === 'free-sequence') && !String(parameters.description || '').trim()) throw new Error('请填写 parameters.description');
    if (parameters.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(parameters.color))) throw new Error('color 必须为 #rrggbb');
    const visible = state.visibleModels.find(item => item.id === payload.model && item.type === 'Image');
    if (!visible) throw new Error('请选择目标画布 visibleModels 中的图像模型 ID');
    if ((tool.id === 'free-sequence' || tool.id === 'pixel-character' && source) &&
        visible.imageCapabilities?.supportsMultipleImages === false) throw new Error('当前模型不支持两张参考图');

    const { apiConfigManager } = await import('../../config/api.manager');
    const { buildEditImageConfigList } = await import('../../utils/paintToolModelIds');
    const { getRatiosForModel, getResolutionsForModel } = await import('../../config/api.constants');
    const config = buildEditImageConfigList(apiConfigManager.getConfigsByType('Image'))
        .find(item => item.id === visible.id);
    if (!config) throw new Error('请选择已启用且支持改图的图像模型');
    const ratios = config.ratios?.length ? config.ratios : getRatiosForModel(config.id);
    if (ratios.length && !ratios.includes('1:1')) throw new Error('当前模型不支持 1:1');
    const resolutions = config.resolutions?.length ? config.resolutions : getResolutionsForModel(config.id);
    const preferred = tool.id === 'free-sequence' ? '2K' : '1K';
    const resolution = String(payload.resolution ?? (resolutions.includes(preferred) ? preferred : resolutions[0] || preferred));
    if (!resolution || resolutions.length && !resolutions.includes(resolution)) throw new Error('当前模型不支持所选分辨率');

    const { prepareToolboxRun } = await import('../../features/toolbox/toolboxService');
    const job = await prepareToolboxRun(tool.id, { ...parameters, ...(source ? { source: 1 } : {}) }, {
        canvasOutput: tool.id === 'starter-character' ? { characterSize: Number(size ?? tool.defaults.size) } : {},
        image: async () => {
            const { data, mimeType } = await readImage(String(source), 0);
            const url = `data:${mimeType};base64,${data}`;
            const bitmap = await createImageBitmap(await (await fetch(url)).blob());
            const { width, height } = bitmap;
            bitmap.close();
            if (width * height > 16777216) throw new Error('角色图超过 1677 万像素，请缩小后重试');
            return { name: '角色参考', url, width, height };
        },
        video: async () => { throw new Error('游戏像素工具仅支持图片'); },
        model: () => ({ config: { ...config, url: apiConfigManager.getResolvedModelBaseUrl(config.id) || config.url }, ratio: '1:1', resolution }),
        editImage: async (...args) => {
            check();
            try { return await editImage(...args); }
            catch (error) {
                const { sanitizeGenerationApiErrorMessage } = await import('../../utils/apiGenerationErrorMessage');
                const message = error instanceof Error ? error.message : String(error);
                throw new Error(sanitizeGenerationApiErrorMessage(config.key ? message.replaceAll(config.key, '***') : message));
            }
        },
        progress: () => {}, remoteTask: () => {},
    });
    check();
    const output = await job.run(crypto.randomUUID());
    if (!output.url || !output.width || !output.height) throw new Error('游戏工具没有返回可用的图片');
    return { name: tool.label, assetId: output._assetId, url: output.originalUrl || output.url,
        info: { toolId: tool.id, sourceNodeId: source, model: visible.id, resolution, width: output.width, height: output.height, details: output.details } };
}
