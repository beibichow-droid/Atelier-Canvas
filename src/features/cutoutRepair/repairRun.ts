import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { loadChatApiProtocol } from '../../utils/webSearchChat';
import { requestCanvasAccountVision } from '../../utils/toolVisionModels';
import { usesDeepSeekOfficialThinking } from '../../utils/reasoningEffort';
import { isUpstreamKeyUnavailable, sanitizeGenerationApiErrorMessage } from '../../utils/apiGenerationErrorMessage';
import type { EditImageRunner } from '../../app/generation/editImage/editImageExecution';
import { parseRepairPlan, repairPlannerPrompt, repairLayerPrompt, repairImageControls, REPAIR_EXTRACTION_VERSION, type RepairProject, type RepairLayer, type RepairMedia } from './cutoutRepair';
import { loadRepairImage, repairAnnotation, prepareRepairTarget, prepareRepairBackground, placeRepairTarget, placeRepairBackground,
    repairBlob, saveRepairMedia, ensureRepairTransparency, mergeRepairCompletion } from './repairMedia';
import { repairExtractPrompt, repairScenePrompt, parseRepairScene, repairFillPrompt, repairReviewPrompt, parseRepairReview, RepairReviewRejectedError } from './repairWorkflow';

async function askRepairVision(project: RepairProject, config: ApiConfig, signal: AbortSignal, prompt: string, images: string[],
    onDelta = (_text: string) => {}, maxTokens = 2500, onReasoning?: () => void) {
    const accountText = await requestCanvasAccountVision(config, prompt, images, signal, onDelta);
    if (accountText !== null) {
        signal.throwIfAborted();
        if (!accountText.trim()) throw new Error('看图模型没有返回识别结果。请重试，或检查所选模型通道是否支持图片输入。');
        return accountText;
    }
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(config.id);
    const apiKey = resolveNodeApiKey(config.key, apiConfigManager.getGlobalApiKey(), config.savedApiKeyId,
        { platformGroup: project.chatGroup, modelId: config.id, modelName: config.modelName, baseUrl, modelSavedApiKeyId: config.savedApiKeyId });
    if (!baseUrl || (!apiKey && !config.localNoAuth)) throw new Error('请先配置看图模型的 API 地址和 Key');
    signal.throwIfAborted();
    const apiProtocol = config.chatProtocol || loadChatApiProtocol();
    // These bounded JSON tasks need the output budget for results, not DeepSeek's default high thinking.
    const reasoningEffort = usesDeepSeekOfficialThinking(config.id, config.modelName, baseUrl) ? 'none' : undefined;
    const response = await postAgentChatRequest({ format: 'openai', apiProtocol, baseUrl, apiKey,
        modelId: config.id, modelName: config.modelName || config.id, stream: true, maxTokens, reasoningEffort, temperature: .2, signal,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, ...images.map(url => ({ type: 'image_url' as const, image_url: { url } }))] }] });
    if (!response.ok) throw new Error(`看图请求失败（HTTP ${response.status}），请检查模型是否支持图片输入。`);
    let reasoningReported = false, truncated = false;
    const text = await readAgentChatStream({ response, format: apiProtocol === 'responses' && !config.nativeChat ? 'openai-responses' : 'openai', onDelta,
        onTruncated: value => { truncated ||= value; },
        onReasoning: () => { if (!reasoningReported) { reasoningReported = true; onReasoning?.(); } } });
    signal.throwIfAborted();
    if (truncated) throw new Error('看图结果达到输出上限，未能完整返回。请缩小识别范围后重试，或切换看图模型。');
    if (!text.trim()) throw new Error(reasoningReported
        ? '看图模型只返回了思考内容，没有返回识别结果。请重试；若再次出现，请切换看图模型或通道。'
        : '看图模型没有返回识别结果。请重试，或检查所选模型通道是否支持图片输入。');
    return text;
}

export async function analyzeRepair(project: RepairProject, config: ApiConfig, signal: AbortSignal, onStatus = (_text: string) => {}, target?: RepairLayer) {
    onStatus(target ? `读取当前框选，分析「${target.name}」的细节与遮挡关系…` : '读取原图，分析目标、细节与遮挡关系…');
    const source = await loadRepairImage(project.source);
    const images = target ? [prepareRepairTarget(source, target.box).image, repairAnnotation(source, [target.box])] : [repairAnnotation(source, [])];
    let previous = '';
    const text = await askRepairVision(project, config, signal, repairPlannerPrompt(project.instruction, target), images, partial => {
        const names = [...partial.matchAll(/"name"\s*:\s*"([^"\n]*)/g)];
        const descriptions = [...partial.matchAll(/"description"\s*:\s*"([^"\n]*)/g)];
        const name = names[names.length - 1]?.[1], description = descriptions.length === names.length ? descriptions[descriptions.length - 1]?.[1] : '';
        const message = name ? `正在分析「${name}」${description ? ` · ${description.slice(0, 160)}` : ` · 第 ${names.length} 个目标`}` : 'LLM 正在返回图层计划…';
        if (message !== previous) { previous = message; onStatus(message); }
    }, 2500, () => onStatus('LLM 正在分析画面结构与遮挡关系…'));
    const layers = parseRepairPlan(text);
    if (target) {
        if (layers.length !== 1 || !layers[0].description.trim()) throw new Error('当前框选识别未返回单个目标的有效说明，请调整框或补充目标描述后重试。');
        // The user's box and layer identity remain authoritative; only refresh semantic guidance.
        return [{ ...target, name: layers[0].name, description: layers[0].description, matte: undefined, dirty: true, error: undefined }];
    }
    layers.forEach(l => onStatus(`${l.name} · ${l.description || '已定位可见轮廓'}${l.complete ? ' · 需要补全遮挡' : ''}`));
    return layers;
}

/** Save validated layers independently; a rejected background gets at most one guided correction. */
export async function runRepair(input: {
    project: RepairProject; config: ApiConfig; chatConfig?: ApiConfig; run: EditImageRunner; signal: AbortSignal;
    only?: string; onStatus: (text: string) => void;
    onPlan?: (layers: RepairLayer[]) => void | Promise<void>;
    onMatte?: (id: string, media: RepairMedia) => void | Promise<void>;
    onLayer: (id: string, media: RepairMedia) => void | Promise<void>;
    onReview?: (warning?: string) => void | Promise<void>;
    onError: (id: string, message: string) => void;
}) {
    const { project: p, config, signal, onStatus } = input;
    const imageSettings = repairImageControls(config.id, p);
    const source = await loadRepairImage(p.source);
    let selected = p.layers.filter(l => l.enabled), backgroundPlan = '';
    const needsExtraction = (layer: RepairLayer) => !layer.output || layer.dirty || !layer.matte || layer.matteVersion !== REPAIR_EXTRACTION_VERSION;
    const jobs: (RepairLayer | 'background')[] = input.only === 'background' ? ['background'] : input.only
        ? selected.filter(l => l.id === input.only)
        : [...(p.extract ? selected.filter(needsExtraction) : []),
            ...(p.fill && (!p.background || p.backgroundDirty || selected.some(needsExtraction)) ? ['background' as const] : [])];
    if (!jobs.length) throw new Error('没有待处理的图层，可选择某一层重做。');
    if (input.chatConfig) {
        onStatus('LLM 正在规划提取范围、保留物件与背景重建…');
        const plan = parseRepairScene(await askRepairVision(p, input.chatConfig, signal, repairScenePrompt(selected, p.instruction, jobs.includes('background')),
            [repairAnnotation(source, []), repairAnnotation(source, selected.map(l => l.box))], partial => {
                const summary = partial.match(/"background"\s*:\s*"([^"\n]*)/)?.[1];
                if (summary) onStatus(`背景计划 · ${summary.slice(0, 200)}`);
            }), selected, jobs.includes('background'));
        signal.throwIfAborted();
        selected = plan.targets; backgroundPlan = plan.background;
        await input.onPlan?.(selected);
    }
    const request = async (prepared: ReturnType<typeof prepareRepairTarget> | ReturnType<typeof prepareRepairBackground>, prompt: string,
        id: string, refs: string[], transparent = false, useMask = true) => {
        signal.throwIfAborted();
        const label = id === 'background' ? '背景修复' : id.endsWith('-extract') ? '彩色图层提取' : '目标遮挡补全';
        let receiving = true, lastProgress = -1;
        let urls: string[] | null;
        try { urls = await input.run(prepared.image, prompt, config, '1:1', imageSettings.resolution, {
            rawPrompt: true, preserveImageDimensions: true, platformGroup: p.imageGroup, refImages: refs,
            onProgress: value => {
                const progress = Math.max(0, Math.min(100, Math.round(value)));
                if (receiving && !signal.aborted && Number.isFinite(value) && progress !== lastProgress) { lastProgress = progress; onStatus(`${label} · ${progress}%`); }
            },
            markerMasks: useMask ? [{ nodeId: `repair-${p.id}-${id}`, mask: prepared.mask, width: prepared.size, height: prepared.size }] : undefined,
            sourceSettings: { gptImageBackground: transparent ? 'transparent' : 'opaque', gptImageOutputFormat: 'png',
                gptImage2Resolution: imageSettings.resolution, gptImageQuality: imageSettings.quality } });
        } finally { receiving = false; }
        signal.throwIfAborted();
        if (!urls?.[0]) throw new Error('模型没有返回图片');
        let image = await loadRepairImage({ url: urls[0] });
        if (transparent) { onStatus('图层 · 保留原生透明通道，必要时使用图层拆分抠图引擎…'); image = await ensureRepairTransparency(image); }
        signal.throwIfAborted();
        return image;
    };
    const visibleFor = async (layer: RepairLayer, force = false) => {
        if (layer.matte && layer.matteVersion === REPAIR_EXTRACTION_VERSION && !layer.dirty && !force) {
            return { canvas: await loadRepairImage(layer.matte), media: layer.matte };
        }
        onStatus(`「${layer.name}」· 按图层拆分逻辑提取彩色图层…`);
        const prepared = prepareRepairTarget(source, layer.box);
        const image = await request(prepared, repairExtractPrompt(layer, selected, p.instruction, prepared.size), `${layer.id}-extract`, [repairAnnotation(source, [layer.box])], true, false);
        const canvas = placeRepairTarget(image, p.width, p.height, prepared.crop);
        signal.throwIfAborted();
        const media = await saveRepairMedia(await repairBlob(canvas), `${layer.name}-可见轮廓`, `${p.id}-${layer.id}-matte`);
        signal.throwIfAborted();
        await input.onMatte?.(layer.id, media);
        return { canvas, media };
    };
    for (let index = 0; index < jobs.length; index++) {
        signal.throwIfAborted();
        const job = jobs[index], layer = job === 'background' ? job : selected.find(l => l.id === job.id)!;
        const background = layer === 'background', id = background ? 'background' : layer.id;
        onStatus(`${index + 1}/${jobs.length} · ${background ? '修复背景' : `提取「${layer.name}」`}`);
        try {
            let media: RepairMedia, backgroundWarning: string | undefined;
            if (background) {
                onStatus('背景 · 直接参考原图与场景计划，重建被遮挡区域');
                const prepared = prepareRepairBackground(source, selected.map(l => l.box));
                let correction = '';
                for (let attempt = 0; ; attempt++) {
                    onStatus(correction ? '背景 · 根据检查意见修正（1/1）…' : '背景 · 绘图模型正在重建纹理、线条与光影…');
                    const image = await request(prepared, repairFillPrompt(selected, p.instruction, correction, backgroundPlan), id, [prepared.guide]);
                    onStatus('背景 · 校正边界色差，羽化接缝，检查是否仍为原图');
                    const canvas = placeRepairBackground(source, image, prepared);
                    if (input.chatConfig) {
                        const reviewController = new AbortController(), abortReview = () => reviewController.abort(signal.reason);
                        signal.addEventListener('abort', abortReview, { once: true });
                        const timer = setTimeout(() => reviewController.abort(new Error('检查超时，请复查背景')), 20_000);
                        let review: string | undefined;
                        try {
                            signal.throwIfAborted();
                            onStatus('背景 · 保存前检查目标残留、黑影与接缝…');
                            review = await askRepairVision(p, input.chatConfig, reviewController.signal, repairReviewPrompt(selected, backgroundPlan),
                                [repairAnnotation(source, selected.map(l => l.box)), repairAnnotation(canvas, [])], partial => {
                                    const summary = partial.match(/"summary"\s*:\s*"([^"\n]*)/)?.[1];
                                    if (summary) onStatus(`背景检查 · ${summary.slice(0, 200)}`);
                                }, 700);
                        } catch (error) {
                            if (signal.aborted) throw error;
                            backgroundWarning = reviewController.signal.aborted ? '检查超时，请在当前图层复查背景' : error instanceof Error ? error.message : '背景检查未完成';
                        } finally { clearTimeout(timer); signal.removeEventListener('abort', abortReview); }
                        signal.throwIfAborted();
                        // A failed quality verdict is different from an unavailable review service.
                        if (review !== undefined) {
                            try { onStatus(`背景检查通过 · ${parseRepairReview(review)}`); }
                            catch (error) {
                                if (error instanceof RepairReviewRejectedError && attempt === 0) {
                                    correction = error.message; onStatus(`${correction} · 准备修正一次`); continue;
                                }
                                throw error;
                            }
                        }
                    }
                    signal.throwIfAborted();
                    media = await saveRepairMedia(await repairBlob(canvas), '修复背景', `${p.id}-background`);
                    break;
                }
            } else {
                const visible = await visibleFor(layer, input.only === layer.id);
                media = visible.media;
                if (layer.complete) {
                    onStatus(`「${layer.name}」· 绘图模型正在补全被遮挡部分，保留已有可见像素…`);
                    const prepared = prepareRepairTarget(visible.canvas, layer.box, true);
                    const image = await request(prepared, repairLayerPrompt(layer, p.instruction), id, [repairAnnotation(source, [layer.box])], true);
                    const canvas = mergeRepairCompletion(placeRepairTarget(image, p.width, p.height, prepared.crop), visible.canvas);
                    signal.throwIfAborted();
                    media = await saveRepairMedia(await repairBlob(canvas), layer.name, `${p.id}-${id}`);
                }
            }
            signal.throwIfAborted();
            await input.onLayer(id, media);
            onStatus(`${background ? '修复背景' : layer.name} · 已保存`);
            if (background && input.chatConfig) {
                signal.throwIfAborted();
                if (backgroundWarning) onStatus(`背景已保留，尚未核验 · ${backgroundWarning}`);
                await input.onReview?.(backgroundWarning);
            }
        } catch (error) {
            if (signal.aborted) throw error;
            const message = error instanceof RepairReviewRejectedError ? `${error.message}；本次背景未保存，已有图层保持不变。` : error instanceof Error ? error.message : '生成失败';
            input.onError(id, message);
            if (isUpstreamKeyUnavailable(message)) throw new Error(`${sanitizeGenerationApiErrorMessage(message)} 已停止后续抠补，已完成图层已保留。`);
        }
    }
}
