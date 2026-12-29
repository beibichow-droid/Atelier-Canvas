import { isGrsaiModel } from '../../config/api.constants';

export const GRSAI_DEFAULT_MODEL = 'nano-banana-fast';
export const GRSAI_MAX_REFERENCE_IMAGES = 14;
export const GRSAI_ENDPOINT_PATH = '/v1/draw/nano-banana';
export const GRSAI_WEBHOOK_POLL = '-1';

export type GrsaiRequestPlan = {
    endpoint: string;
    model: string;
    prompt: string;
    aspectRatio: string;
    imageSize: string;
    maxRefs: number;
};

export function resolveGrsaiAspectRatio(ratio: string): string {
    return ratio === 'Auto' ? 'auto' : ratio;
}

/**
 * 图生：按 maxRefs 截参考条。文生不选图。不读节点、不上传。
 * 不与 Fal Banana / 官方 Gemini 混用。
 */
export function pickGrsaiSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
    maxRefs: number;
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, params.maxRefs);
}

/** 仅透传 1K / 4K，其余（含 Auto、2K）默认 2K。 */
export function resolveGrsaiImageSize(resolution: string): string {
    if (resolution === '1K') return '1K';
    if (resolution === '4K') return '4K';
    return '2K';
}

/**
 * Grsai 第三方 Nano Banana：POST `/v1/draw/nano-banana`，webHook="-1" 轮询。
 * 不写节点、不走 generate()。不与 Fal Banana / 官方 Gemini 合并。
 */
export function planGrsaiRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    prompt: string;
    ratio: string;
    resolution: string;
}): GrsaiRequestPlan | null {
    if (!isGrsaiModel(params.currentModel)) return null;
    return {
        endpoint: `${params.baseUrl.replace(/\/+$/, '')}${GRSAI_ENDPOINT_PATH}`,
        model: params.modelName || GRSAI_DEFAULT_MODEL,
        prompt: params.prompt.trim(),
        aspectRatio: resolveGrsaiAspectRatio(params.ratio),
        imageSize: resolveGrsaiImageSize(params.resolution),
        maxRefs: GRSAI_MAX_REFERENCE_IMAGES,
    };
}

/** JSON body。参考图 URL / dataURL 仍由装配层解析后传入 urls。 */
export function buildGrsaiJsonPayload(params: {
    model: string;
    prompt: string;
    aspectRatio: string;
    imageSize: string;
    urls?: string[];
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        model: params.model,
        prompt: params.prompt,
        aspectRatio: params.aspectRatio,
        imageSize: params.imageSize,
        webHook: GRSAI_WEBHOOK_POLL,
        shutProgress: true,
    };
    if (params.urls && params.urls.length > 0) payload.urls = params.urls;
    return payload;
}
