import type { CanvasNode } from '../../types';
import { MINIMAX_H3_METASO_MODEL_ID, getMetasoFixedDurationModel, METASO_HAPPYWAN_MODEL } from '../../config/api.constants';
import { resolveMiniMaxH3MediaUrl } from '../../utils/agentAliyunOssMedia';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import { apiConfigManager } from '../../config/api.manager';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { collectOmniCanvasMediaRefs, resolveOmniFrameUrls } from './omniCanvasMediaRefs';
import {
    buildMiniMaxH3MetasoPayload, buildMetasoRegenerationPayload, planMiniMaxH3MetasoRequest,
    readMiniMaxH3MetasoCreateError, metasoContextIrEndpoint, flattenMiniMaxH3MetasoPoll,
    type MiniMaxH3MetasoPayload, type MetasoH3Settings,
} from './minimaxH3MetasoRequestAdapter';

export type MetasoH3Input = {
    node: CanvasNode;
    prompt: string;
    refImages: string[];
    refMetaByRawUrl?: Map<string, { assetId?: string; type: 'image' | 'video' | 'audio' }>;
    startPort?: string | null;
    endPort?: string | null;
    videoPort?: string | null;
    audioPort?: string | null;
};
export type MetasoH3Connection = { baseUrl: string; apiKey: string; modelName?: string };

export function resolveMetasoH3Connection(settings: Record<string, unknown> = {}, modelId = MINIMAX_H3_METASO_MODEL_ID): MetasoH3Connection {
    const config = apiConfigManager.getConfigs().find((item) => item.id === modelId);
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(modelId) || config?.url || 'https://metaso.cn/api/minimax';
    const apiKey = resolveNodeApiKey(config?.key, apiConfigManager.getGlobalApiKey(), settings.savedApiKeyId as string | undefined, {
        modelId, modelName: config?.modelName, baseUrl, platformGroup: settings.platformGroup as string | undefined,
        modelSavedApiKeyId: config?.savedApiKeyId,
    });
    if (!apiKey) throw new Error('请先在设置中配置秘塔模型的 API Key');
    return { baseUrl, apiKey, modelName: config?.modelName || getMetasoFixedDurationModel(modelId)?.modelName || 'MiniMax-H3' };
}

export async function readMetasoResponse(response: Response): Promise<Record<string, unknown>> {
    const text = await response.text();
    let body: Record<string, unknown>;
    try {
        const parsed: unknown = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid response');
        body = parsed as Record<string, unknown>;
    } catch {
        const reason = text.trimStart().startsWith('<') ? '返回了网页' : '返回的数据格式异常';
        throw new Error(`秘塔接口${reason}（HTTP ${response.status}），请检查接口地址或稍后重试`);
    }
    const error = readMiniMaxH3MetasoCreateError(body);
    if (!response.ok || error || body.type === 'error') {
        const detail = body.error as { message?: string } | string | undefined;
        const message = error || (typeof detail === 'string' ? detail : detail?.message) || String(body.message || `秘塔请求失败（${response.status}）`);
        if (response.status === 401 || (body.base_resp as { status_code?: number })?.status_code === 1004 || /login fail|valid api key/i.test(message)) {
            throw new Error('秘塔 Key 验证失败，请检查「设置 → 视频 → 秘塔」模型或节点所选的 Key');
        }
        throw new Error(message);
    }
    return body;
}

export async function queryMetasoTask(connection: MetasoH3Connection, taskId: string, signal?: AbortSignal) {
    return readMetasoResponse(await fetchWithTauriProxy(`${connection.baseUrl.replace(/\/+$/, '')}/v2/query/video_generation/${encodeURIComponent(taskId.trim())}`, {
        headers: { Authorization: `Bearer ${connection.apiKey}` }, signal,
    }));
}

export async function getMetasoTailFrameUrl(connection: MetasoH3Connection, taskId: string): Promise<string> {
    const task = flattenMiniMaxH3MetasoPoll(await queryMetasoTask(connection, taskId));
    const url = String(task.url || '');
    if (task.status !== 'SUCCESS' || !/^https?:\/\/[^?]+\/content\?/.test(url)) {
        throw new Error(String(task.error || '秘塔未返回可下载尾帧的视频地址'));
    }
    return url.replace('/content?', '/last-frame?');
}

export async function prepareMetasoH3Request(input: MetasoH3Input, connection: MetasoH3Connection, operation: 'generation' | 'context-ir' = 'generation') {
    const { node, refImages, refMetaByRawUrl } = input;
    const settings = (node.settings || {}) as NonNullable<CanvasNode['settings']> & MetasoH3Settings;
    const base = connection.baseUrl.replace(/\/+$/, '');
    const modelId = String(settings.model || MINIMAX_H3_METASO_MODEL_ID);
    const spec = getMetasoFixedDurationModel(modelId);
    const happyWan = modelId === METASO_HAPPYWAN_MODEL.id;
    const model = connection.modelName || spec?.modelName || 'MiniMax-H3';
    if (spec && (operation === 'context-ir' || settings.metasoRegenerationMode || settings.metasoMixedReferences)) {
        throw new Error(`秘塔 ${happyWan ? 'HappyWan' : 'Seedance'} 不支持 Context IR、2K 再生成或首尾帧混合参考，请切换为全能参考或首尾帧`);
    }
    const seed = happyWan && settings.seed != null && settings.seed !== '' ? Number(settings.seed) : undefined;
    if (seed != null && (!Number.isInteger(seed) || seed < 0 || seed > 2147483647)) {
        throw new Error('HappyWan 随机种子需为 0–2147483647 的整数，留空则随机生成');
    }
    if (operation === 'generation' && settings.metasoRegenerationMode === 'task') {
        const payload = buildMetasoRegenerationPayload({ model, sourceTaskId: settings.metasoSourceTaskId });
        const body = await queryMetasoTask(connection, String(payload.source_task_id));
        const task = body.task as { status?: string; model?: string; resolution?: string; created_at?: number } | undefined;
        if (task?.status !== 'succeeded' || task.model !== 'MiniMax-H3' || task.resolution?.toUpperCase() !== '768P') {
            throw new Error('再生成需要当前账号已成功的 MiniMax H3 768P 任务');
        }
        if (task.created_at && Date.now() / 1000 - task.created_at > 7 * 86400) throw new Error('源任务已超过 7 天，请使用源视频方式');
        return { endpoint: `${base}/v2/video_regeneration`, payload, useMultipart: false };
    }
    const framesMode = Boolean(settings.veoFramesMode);
    const mixed = Boolean(settings.metasoMixedReferences);
    // HappyWan 支持单尾帧。已有明确的帧端口时，不能把参考条中的同一张图再补成首帧。
    const explicitFrames = happyWan && (input.startPort || input.endPort);
    const { startFrameRaw, endFrameRaw } = resolveOmniFrameUrls({
        framesMode, refImages: explicitFrames ? [] : refImages, startPort: input.startPort, endPort: input.endPort,
    });
    const refs = collectOmniCanvasMediaRefs({
        framesMode: framesMode && !mixed && !happyWan, refImages, refMetaByRawUrl,
        videoPortRef: input.videoPort, audioPortRef: input.audioPort,
    });
    // 帧素材在参考集合中只出现一次。
    if (framesMode) refs.imageUrlsRaw = refs.imageUrlsRaw.filter((url) => url !== startFrameRaw && url !== endFrameRaw);
    const frameCount = framesMode ? Number(Boolean(startFrameRaw)) + Number(Boolean(endFrameRaw)) : 0;
    if (happyWan && framesMode && (refs.imageUrlsRaw.length || refs.videoUrlsRaw.length || refs.audioUrlsRaw.length)) {
        throw new Error('HappyWan 首尾帧不能与参考素材混用，请移除多余素材或切换为全能参考');
    }
    const limits = spec || { maxImages: 9, maxVideos: 3, maxAudios: 3 };
    if (refs.imageUrlsRaw.length + frameCount > limits.maxImages || refs.videoUrlsRaw.length > limits.maxVideos || refs.audioUrlsRaw.length > limits.maxAudios) {
        throw new Error(`秘塔最多支持 ${limits.maxImages} 张图片（含首尾帧）、${limits.maxVideos} 个参考视频和 ${limits.maxAudios} 个参考音频，请移除超出素材`);
    }
    if (!input.prompt.trim()) throw new Error(happyWan ? 'HappyWan 需要提示词' : 'MiniMax H3 需要提示词');
    if (framesMode && !startFrameRaw && !(happyWan && endFrameRaw)) {
        throw new Error(happyWan ? 'HappyWan 请提供首帧或尾帧图片' : 'MiniMax H3 首尾帧需要首帧图片');
    }
    if (!happyWan && refs.audioUrlsRaw.length && !frameCount && !refs.imageUrlsRaw.length && !refs.videoUrlsRaw.length) throw new Error('参考音频需要同时提供图片或视频');
    const sourceVideo = operation === 'generation' && settings.metasoRegenerationMode === 'video' ? settings.metasoBaseVideo?.trim() : '';
    if (operation === 'generation' && settings.metasoRegenerationMode === 'video' && !sourceVideo) throw new Error('请填写原始 H3 768P 视频地址');
    const resolve = (raw: string, mediaType: 'image' | 'video' | 'audio') => resolveMiniMaxH3MediaUrl(raw, {
        apiKey: connection.apiKey, baseUrl: base, mediaType, metasoFileUpload: true,
        metasoUploadModel: happyWan ? METASO_HAPPYWAN_MODEL.modelName : undefined,
        perNodeOss: Boolean(settings.genUseAliyunOss), assetId: refMetaByRawUrl?.get(raw)?.assetId,
    });
    const [images, videos, audios, start, end, source] = await Promise.all([
        Promise.all(refs.imageUrlsRaw.map((raw) => resolve(raw, 'image'))),
        Promise.all(refs.videoUrlsRaw.map((raw) => resolve(raw, 'video'))),
        Promise.all(refs.audioUrlsRaw.map((raw) => resolve(raw, 'audio'))),
        framesMode && startFrameRaw ? resolve(startFrameRaw, 'image') : Promise.resolve(''),
        framesMode && endFrameRaw ? resolve(endFrameRaw, 'image') : Promise.resolve(''),
        sourceVideo ? resolve(sourceVideo, 'video') : Promise.resolve(''),
    ]);
    const plan = planMiniMaxH3MetasoRequest({
        currentModel: modelId, baseUrl: base, modelName: model,
        durationNum: parseInt(String(settings.duration || '5'), 10), ratio: String(settings.ratio || 'Auto'),
        resolution: String(settings.resolution || '768P'), framesMode,
        hasMedia: images.length + videos.length + audios.length > 0,
    })!;
    const payload = buildMiniMaxH3MetasoPayload({
        model, prompt: input.prompt, duration: plan.duration, resolution: plan.resolution,
        ratio: mixed ? 'adaptive' : plan.ratio, framesMode, mixedReferences: mixed,
        imageUrls: images, videoUrls: videos, audioUrls: audios, startImage: start, endImage: end,
        happyWan: happyWan ? {
            generateAudio: settings.wanAudio !== false, watermark: settings.wanWatermark === true,
            generateTailFrame: settings.metasoGenerateTailFrame === true, seed,
        } : undefined,
        fastMode: spec ? undefined : settings.metasoFastMode === true, contextIr: spec ? 'off' : settings.metasoContextIr,
    });
    if (operation === 'context-ir') {
        return { endpoint: metasoContextIrEndpoint(base), payload: {
            model, content: payload.content, duration: payload.duration, ratio: payload.ratio || 'adaptive',
        }, useMultipart: false };
    }
    return source ? { endpoint: `${base}/v2/video_regeneration`, payload: buildMetasoRegenerationPayload({ model, baseVideo: source, content: payload.content }), useMultipart: false }
        : { endpoint: plan.endpoint, payload: payload as MiniMaxH3MetasoPayload, useMultipart: false };
}

const balanceRequests = new Map<string, Promise<number>>();
export function queryMetasoBalance(connection: MetasoH3Connection): Promise<number> {
    const key = `${connection.baseUrl}\n${connection.apiKey}`;
    const existing = balanceRequests.get(key);
    if (existing) return existing;
    const request = (async () => {
        if (!connection.apiKey.trim()) throw new Error('请先配置秘塔 H3 的 API Key');
        const body = await readMetasoResponse(await fetchWithTauriProxy(`${connection.baseUrl.replace(/\/+$/, '')}/v2/credits/balance`, {
            headers: { Authorization: `Bearer ${connection.apiKey}` },
        }));
        if (typeof body.balance !== 'number' || !Number.isFinite(body.balance)) throw new Error('秘塔未返回有效的积分余额');
        return body.balance;
    })().finally(() => balanceRequests.delete(key));
    balanceRequests.set(key, request);
    return request;
}
