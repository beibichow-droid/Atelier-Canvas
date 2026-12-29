import { buildCustomMediaRequest } from '../hooks/useGeneration/customMediaRequest';
import { customMediaHeaders } from '../config/customMediaProtocol';
import { getRunningHubConfig } from '../config/runningHubModels';
import { resolveRunningHubBaseUrl, uploadRunningHubMedia } from './runningHubApi';
import { fetchWithTauriProxy } from './tauriProxy';

export type RunningHubResult = { url: string; outputType?: string };

/** 画布素材（本地 / blob / data URL）转成 RH 可访问的地址；已是 http(s) 的直接使用。 */
async function toRunningHubUrl(ref: string, apiKey: string, baseUrl: string, purpose: 'image' | 'audio' | 'video'): Promise<string> {
    if (/^https?:\/\//i.test(ref)) return ref;
    if (/^(data|blob):/i.test(ref)) {
        return uploadRunningHubMedia({ blob: await (await fetch(ref)).blob(), apiKey, baseUrl, fetcher: fetchWithTauriProxy });
    }
    const { prepareAssetForModel, materializePreparedAssetBlob } = await import('./modelAssetTransport');
    const prepared = await prepareAssetForModel({ assetRef: ref, modelId: 'runninghub', purpose: `${purpose}-reference`, requestedTransportMode: 'direct-file' });
    return uploadRunningHubMedia({ blob: await materializePreparedAssetBlob(prepared), apiKey, baseUrl, fetcher: fetchWithTauriProxy });
}

/**
 * 任务型 RH 模型（3D / 音频等非画布图片视频链路）：选端点 → 提交 → 轮询 /openapi/v2/query。
 * 图片视频仍走 useGeneration 的通用自定义接口链路。
 */
export async function runRunningHubTask(input: {
    modelId: string; apiKey: string; prompt: string; images?: string[]; audios?: string[]; videos?: string[];
    ratio?: string; resolution?: string; duration?: string; settings?: Record<string, unknown>;
    /** 面板已算好的固定参数（如输出宽高），覆盖文档默认值 */
    overrides?: Record<string, unknown>;
    onQueued?: (taskId: string) => void; onProgress?: (percent: number) => void; signal?: AbortSignal;
}): Promise<RunningHubResult[]> {
    const config = getRunningHubConfig(input.modelId);
    if (!config?.customProtocol) throw new Error('未知的 RunningHub 模型');
    if (!input.apiKey) throw new Error('请先配置 RunningHub API Key（企业级-共享）');
    const baseUrl = resolveRunningHubBaseUrl(input.modelId);
    const upload = (purpose: 'image' | 'audio' | 'video') => (ref: string) => toRunningHubUrl(ref, input.apiKey, baseUrl, purpose);
    const built = await buildCustomMediaRequest({
        protocol: config.customProtocol, baseUrl, modelName: config.modelName, prompt: input.prompt,
        ratio: input.ratio || '1:1', resolution: input.resolution || config.resolutions?.[0] || '1K', duration: input.duration,
        refImages: input.images || [], refAudios: input.audios, refVideos: input.videos, settings: input.settings,
    }, {
        getBlob: async () => { throw new Error('RunningHub 不使用 Base64 参考图'); }, toDataUrl: async () => '',
        toRemoteUrl: (url, type = 'image') => upload(type)(url),
    });
    const headers = customMediaHeaders(config.customProtocol, input.apiKey);
    const post = async (url: string, body: unknown) => {
        const response = await fetchWithTauriProxy(url, { method: 'POST', headers, body: JSON.stringify(body), signal: input.signal });
        const text = await response.text();
        let data: Record<string, any> = {};
        try { data = text ? JSON.parse(text) : {}; } catch { /* 下方按 HTTP 状态报错 */ }
        if (!response.ok) throw new Error(`RunningHub 请求失败（HTTP ${response.status}）${data.message || data.msg || data.errorMessage ? `：${data.message || data.msg || data.errorMessage}` : ''}`);
        return data;
    };
    let data = await post(built.endpoint, input.overrides && !(built.payload instanceof FormData) ? { ...built.payload, ...input.overrides } : built.payload);
    const taskId = String(data.taskId || '');
    if (!taskId) throw new Error(data.errorMessage || data.message || data.msg || 'RunningHub 未返回任务 ID');
    input.onQueued?.(taskId);
    const started = Date.now();
    for (let attempt = 0; ; attempt++) {
        const status = String(data.status || '').toUpperCase();
        if (status === 'SUCCESS') {
            const results = (Array.isArray(data.results) ? data.results : []).filter((item: any) => typeof item?.url === 'string' && item.url);
            if (!results.length) throw new Error('RunningHub 任务成功，但没有返回结果文件');
            return results.map((item: any) => ({ url: item.url, outputType: item.outputType }));
        }
        if (['FAILED', 'CANCEL', 'CANCELED', 'CANCELLED'].includes(status)) throw new Error(data.errorMessage || `RunningHub 任务失败：${status}`);
        if (Date.now() - started > 30 * 60_000) throw new Error('RunningHub 任务超时（30 分钟）');
        input.onProgress?.(Math.min(95, 15 + attempt * 3));
        await new Promise(resolve => setTimeout(resolve, attempt < 5 ? 3000 : 6000));
        input.signal?.throwIfAborted();
        data = await post(`${baseUrl}/openapi/v2/query`, { taskId });
    }
}
