import { apiConfigManager } from '../../config/api.manager';
import type { HistoryItem } from '../../types';
import { getToolboxTool, listToolboxTools, prepareToolboxRun, type ToolboxMedia } from '../../features/toolbox/toolboxService';
import { toolboxKnowledge } from '../../features/toolbox/toolboxExtendedDefinitions';
import { ToolboxPartialError } from '../../features/toolbox/toolboxArtifacts';
import { historySqliteGetById, historySqliteUpsert } from '../../utils/historySqlite';
import { buildEditImageConfigList } from '../../utils/paintToolModelIds';
import { studioGenerationOptions } from './studioGeneration';
import { dispatchHarnessGeneration, ensureHarnessImageRuntime, observeHarnessImageHistory, openHarnessImages, runHarnessEditImage, type HarnessImageContext, type HarnessImageReference } from './studioHarnessImages';

export type HarnessToolboxReference = HarnessImageReference & { status?: 'completed'; files?: string[]; result?: unknown };
const submissions = new Map<string, { toolId: string; result: Promise<HarnessToolboxReference> }>();
export type HarnessToolboxInput = { tool_id: string; operation_id: string; parameters: Record<string, unknown> };
const videoFiles = (context: HarnessImageContext) => context.files.filter(file => /^video\//.test(file.type || ''));

export async function harnessToolboxInfo(context: HarnessImageContext, id?: string, query = '', offset = 0) {
    if (!id) {
        const all = listToolboxTools().filter(tool => !query || `${tool.id} ${tool.label} ${tool.description} ${tool.category}`.toLowerCase().includes(query.toLowerCase()));
        const start = Math.max(0, Math.floor(offset) || 0);
        return { tools: all.slice(start, start + 10), total: all.length, nextOffset: start + 10 < all.length ? start + 10 : undefined, note: '按 nextOffset 续读。local 本地算法；native 需要桌面组件；image/video 可能调用付费模型；document 结构化文稿。先 get_toolbox_tool 读取知识、参数和示例再执行。' };
    }
    return { ...await getToolboxTool(id), catalog: await toolboxKnowledge(id, query, offset), preferences: context.prefs,
        images: context.files.filter(file => file.isImage).map((file, index) => ({ index: index + 1, name: file.name })),
        videos: videoFiles(context).map((file, index) => ({ index: index + 1, name: file.name })),
        files: context.files.map((file, index) => ({ index: index + 1, name: file.name, type: file.type })) };
}

async function readFile(context: HarnessImageContext, index: number): Promise<File> {
    const file = context.files[index - 1];
    if (!Number.isInteger(index) || index < 1 || !file) throw new Error(`当前会话没有文件 ${index}`);
    const { assetStore } = await import('../../utils/assetStore'); await assetStore.init();
    const local = file._documentAssetId ? await (await import('../../utils/chatDocumentPreview')).readChatDocumentSource(file)
        : !file._ossRemoteUrl && file._assetId ? await assetStore.getAssetBlob(file._assetId) : undefined;
    const url = file._ossRemoteUrl || file.url;
    const blob = local || (url ? await (await import('../../hooks/useGeneration/helpers')).getBlobFromUrl(url, { compressForApi: false }) : undefined);
    if (!blob) throw new Error(`原始附件 ${file.name} 无法读取`);
    return new File([blob], file.name, { type: file.type || blob.type });
}

/** Only conversation-owned attachments are resolved; arbitrary model-supplied paths/URLs are not accepted. */
async function readMedia(context: HarnessImageContext, index: number, video = false): Promise<ToolboxMedia> {
    const file = (video ? videoFiles(context) : context.files.filter(file => file.isImage))[index - 1];
    if (!Number.isInteger(index) || index < 1 || !file) throw new Error(`当前会话没有${video ? '视频' : '图片'} ${index}`);
    const { assetStore } = await import('../../utils/assetStore');
    await assetStore.init();
    const local = !file._ossRemoteUrl && file._assetId ? await assetStore.getAssetUrl(file._assetId) : '';
    const url = file._ossRemoteUrl || local || file.url;
    if (!url) throw new Error(`原始素材 ${file.name} 无法读取，不能使用缩略图替代`);
    const { getImageDimensions } = await import('../../utils/image');
    const size = video ? { w: 0, h: 0 } : await getImageDimensions(url);
    if (!video && (!size.w || !size.h)) throw new Error(`无法读取原图尺寸：${file.name}`);
    return { name: file.name, url, assetId: local ? file._assetId : undefined, width: size.w, height: size.h };
}

function resolveModel(context: HarnessImageContext, input: Record<string, unknown>) {
    const prefs = context.prefs;
    const modelId = (!prefs.auto && prefs.modelId) || String(input.model || prefs.modelId || '');
    const config = buildEditImageConfigList(apiConfigManager.getConfigs().filter(model => model.enabled !== false), false).find(model => model.id === modelId);
    if (!config) throw new Error('请选择支持改图的图像模型，或读取 get_image_generation 后指定 model');
    const options = studioGenerationOptions(config);
    const fixedRatio = prefs.resolvedRatio || (!prefs.auto && prefs.ratio !== '智能' ? prefs.ratio : undefined);
    const ratio = String(fixedRatio || input.ratio || 'Auto');
    const resolution = String(prefs.sizeLocked && prefs.resolution || input.resolution || prefs.resolution || '2K');
    if (ratio !== 'Auto' && options.ratios.length && !options.ratios.includes(ratio)) throw new Error('此模型不支持所选比例');
    if (options.resolutions.length && !options.resolutions.includes(resolution)) throw new Error('此模型不支持所选分辨率');
    return { config: { ...config, url: apiConfigManager.getResolvedModelBaseUrl(config.id) || config.url }, ratio, resolution, platformGroup: prefs.platformGroup };
}

export async function submitHarnessToolbox(context: HarnessImageContext, input: HarnessToolboxInput, signal?: AbortSignal): Promise<HarnessToolboxReference> {
    signal?.throwIfAborted();
    context = { ...context, files: structuredClone(context.files), prefs: structuredClone(context.prefs) };
    input = structuredClone(input);
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(input.operation_id || '')) throw new Error('operation_id 必须是 1–64 位字母、数字、下划线或横线，同一项工作重试时保持不变');
    // The receipt identifies the operation, not mutable arguments. A retry cannot accidentally bill twice.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([context.scope, context.messageId, input.operation_id])));
    const requestId = `htool-${Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 32)}`;
    const active = submissions.get(requestId);
    if (active) {
        if (active.toolId !== input.tool_id) throw new Error('operation_id 已用于另一工具，请查询原记录');
        return active.result;
    }
    const pending = (async () => {
        const reference = { requestId, historyIds: [`${requestId}-0`], shotId: input.operation_id };
        if (input.tool_id === 'script') {
            const previous = await (await import('./studioToolboxDocuments')).readToolboxDocument(context, requestId);
            if (previous) return previous;
        }
        const existing = await historySqliteGetById(reference.historyIds[0]);
        if (existing) {
            if (existing.harnessImage?.scope !== context.scope || existing.harnessImage.messageId !== context.messageId) throw new Error('工具记录与当前回复不一致');
            if (existing.harnessImage.toolbox?.id !== input.tool_id) throw new Error('operation_id 已用于另一工具，请查询原记录');
            observeHarnessImageHistory([existing], true, true);
            await context.onCreated(reference);
            return reference;
        }
        let item: HistoryItem;
        let writes = Promise.resolve();
        const persist = async (value: HistoryItem) => {
            if (await historySqliteUpsert([value]) !== 1) throw new Error('工具任务记录保存失败；保留原任务，不要重复执行');
            observeHarnessImageHistory([value], true);
        };
        const remoteTask = (remoteTaskId: string) => { if (item) { item = { ...item, remoteTaskId }; const checkpoint = item; writes = writes.then(() => persist(checkpoint)); void writes.catch(() => {}); } };
        const prepared = await prepareToolboxRun(input.tool_id, input.parameters, {
            file: index => readFile(context, index), image: index => readMedia(context, index), video: index => readMedia(context, index, true), model: params => resolveModel(context, params),
            editImage: (source, prompt, model, ratio, resolution, options) => runHarnessEditImage(source, prompt, model, ratio, resolution, { ...options, onRemoteTaskId: id => { if (options?.onRemoteTaskId !== remoteTask) options?.onRemoteTaskId?.(id); remoteTask(id); } }),
            progress: progress => { if (item) { item = { ...item, progress }; observeHarnessImageHistory([item]); } },
            remoteTask,
        });
        if (prepared.document) {
            if (input.tool_id === 'script' && !context.workspaceRoot) throw new Error('文稿交付需要绑定工作区');
            signal?.throwIfAborted();
            const result = await prepared.document(requestId);
            if (result.files.length) return (await import('./studioToolboxDocuments')).saveToolboxDocument(context, requestId, result);
            return { requestId, historyIds: [], status: 'completed' as const, files: [], result: result.details };
        }
        await ensureHarnessImageRuntime(signal);
        signal?.throwIfAborted();
        const now = Date.now();
        item = { id: reference.historyIds[0], type: prepared.tool.execution === 'video' ? 'video' : 'image', url: '', status: 'generating', progress: 0,
            modelName: `工具 · ${prepared.tool.label}`, prompt: prepared.prompt, time: new Date(now).toLocaleTimeString(), timestamp: now, startTime: now,
            harnessImage: { scope: context.scope, messageId: context.messageId, requestId, modelId: prepared.modelId, ratio: '', resolution: '', phase: 'running', prompt: prepared.prompt,
                shotId: input.operation_id, toolbox: { id: input.tool_id, parameters: structuredClone(input.parameters) },
                ...(context.workspaceRoot ? { workspaceRoot: context.workspaceRoot, workspaceSaveState: 'pending' } : {}) } };
        if (prepared.node) {
            prepared.node.settings = { ...prepared.node.settings, harnessImageHistoryId: item.id };
            item.sourceNodeId = prepared.node.id;
        }
        await persist(item);
        try {
            await context.onCreated(reference);
            await dispatchHarnessGeneration({ nodes: prepared.node ? [prepared.node] : [], connections: [], history: [item] }, signal);
        } catch (error) {
            item = { ...item, status: 'failed', errorMsg: '提交已中止，尚未运行工具' }; await persist(item); throw error;
        }
        if (prepared.node) { openHarnessImages(context.scope, requestId); return reference; }
        // Accepted jobs outlive the LLM turn; publication keeps the original scope and message.
        void (async () => {
            try {
                const output = await prepared.run(item.id);
                if (!output.url) throw new Error('工具未返回可读取的产物');
                const { toolboxFiles, details, ...media } = output;
                item = { ...item, ...media, id: reference.historyIds[0], type: output.type || item.type,
                    harnessImage: { ...item.harnessImage!, toolbox: { ...item.harnessImage!.toolbox!, files: toolboxFiles, details } }, status: 'completed', progress: 100, errorMsg: undefined };
            } catch (error) {
                if (error instanceof ToolboxPartialError) {
                    const { toolboxFiles, details, ...media } = error.output;
                    item = { ...item, ...media, id: reference.historyIds[0], harnessImage: { ...item.harnessImage!, toolbox: { ...item.harnessImage!.toolbox!, files: toolboxFiles, details } } };
                }
                item = { ...item, status: 'failed', errorMsg: `${error instanceof Error ? error.message : String(error)}；已保留任务记录，不会自动重新执行。` };
            }
            await writes.catch(() => {}); // Older remote checkpoints must finish before either terminal result.
            try {
                await persist(item);
                await dispatchHarnessGeneration({ nodes: [], connections: [], history: [item] });
            } catch (error) {
                // Keep the real output in memory even if persistence fails; never rerun the provider.
                observeHarnessImageHistory([{ ...item, errorMsg: `结果保存失败：${error instanceof Error ? error.message : String(error)}` }]);
            }
        })();
        openHarnessImages(context.scope, requestId);
        return reference;
    })();
    submissions.set(requestId, { toolId: input.tool_id, result: pending });
    try { return await pending; } catch (error) { submissions.delete(requestId); throw error; }
}

export const harnessToolboxTools = [
    { name: 'list_toolbox_tools', description: '发现 Atelier 工具页的全部功能、用途与自动执行范围。按需求搜索，按 nextOffset 续读；不知道工具 ID 时先调用。', properties: { query: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, required: [] },
    { name: 'get_toolbox_tool', description: '读取一个工具的算法知识、参数 schema、默认值、示例和会话素材编号。动作/瓦片/角色部件目录可用 query 搜索和 offset 翻页。必须先读再执行；不要猜参数或把打开面板当执行。', properties: { tool_id: { type: 'string' }, query: { type: 'string' }, offset: { type: 'integer', minimum: 0 } }, required: ['tool_id'] },
    { name: 'run_toolbox_tool', description: '按已读取的 schema 调用工具原有逻辑，后台处理并保存真实结果到当前回复、生成历史和工作区。模型工具可能计费，遵守用户需求和当前授权；本地绘制不调用模型。operation_id 是本轮该项工作的固定 ID，重试不得换 ID。返回凭据仅代表受理，使用 get_image_generation(request_id) 查询原任务，不重复提交。', properties: { tool_id: { type: 'string' }, operation_id: { type: 'string' }, parameters: { type: 'object', additionalProperties: true } }, required: ['tool_id', 'operation_id', 'parameters'] },
].map(tool => ({ type: 'function' as const, function: { name: tool.name, description: tool.description, parameters: { type: 'object', properties: tool.properties, required: tool.required, additionalProperties: false } } }));
