import {
    appendSeedream50ProAspectRatioToPrompt,
    getSeedreamArkSizeForPayload,
    isSeedream50ProApiModel,
    isSeedream50ProLineModel,
    isSeedreamApiModel,
    isSeedreamModel,
    mapSeedream55Background,
    type Seedream55Background,
} from '../../config/api.constants';
import { appendGptImage2TransparentPromptHint } from '../../utils/gptImage2OfficialSize';

export const SEEDREAM_DEFAULT_MAX_REFS = 14;
export const SEEDREAM_50_PRO_MAX_REFS = 10;
export const SEEDREAM_DEFAULT_REF_MAX_DIM = 2048;
export const SEEDREAM_50_REF_MAX_DIM = 1536;

export type SeedreamRequestPlan = {
    endpoint: string;
    isApiVersion: boolean;
    model: string;
    prompt: string;
    size: string;
    maxRefs: number;
    refMaxDim: number;
    omitSequentialImageGeneration: boolean;
    imageFieldAsArray: boolean;
    background?: Seedream55Background;
};

export function resolveSeedreamImageField(images: string[], asArray: boolean): string | string[] {
    if (asArray) return images;
    return images.length === 1 ? images[0] : images;
}

/**
 * 图生：按 maxRefs 截参考条。普通 14 张，5.0 Pro 线 10 张。文生不选图。
 * 不读节点、不解析 OSS、不缩放。不与 Grsai 混用。
 */
export function pickSeedreamSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
    maxRefs: number;
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, params.maxRefs);
}

/**
 * Seedream 方舟 `/api/v3/images/generations` 或中转 `/v1/images/generations`。
 * 不写节点、不走 generate()。不与 Grsai 合并。
 */
export function planSeedreamRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    prompt: string;
    ratio: string;
    resolution: string;
    seedreamBackground?: unknown;
    hasReferenceImage: boolean;
}): SeedreamRequestPlan | null {
    if (!isSeedreamModel(params.currentModel)) return null;
    const isApiVersion = isSeedreamApiModel(params.currentModel);
    const is50ProLine = isSeedream50ProLineModel(params.currentModel);
    const size = getSeedreamArkSizeForPayload(params.currentModel, params.ratio, params.resolution, {
        hasReferenceImage: params.hasReferenceImage,
    });
    const root = params.baseUrl.replace(/\/+$/, '').replace(isApiVersion ? /\/v1$/ : /\/api\/v3$/, '');
    return {
        endpoint: `${root}${isApiVersion ? '/v1/images/generations' : '/api/v3/images/generations'}`,
        isApiVersion,
        model: params.modelName || params.currentModel.replace(/-api$/, ''),
        prompt: is50ProLine
            ? appendSeedream50ProAspectRatioToPrompt(params.prompt, params.ratio, size)
            : params.prompt.trim(),
        size,
        maxRefs: is50ProLine ? SEEDREAM_50_PRO_MAX_REFS : SEEDREAM_DEFAULT_MAX_REFS,
        refMaxDim: (params.currentModel === 'seedream-5.0-api' || is50ProLine)
            ? SEEDREAM_50_REF_MAX_DIM
            : SEEDREAM_DEFAULT_REF_MAX_DIM,
        omitSequentialImageGeneration: is50ProLine,
        imageFieldAsArray: isSeedream50ProApiModel(params.currentModel),
        background: params.currentModel === 'seedream-5.5-api' ? mapSeedream55Background(params.seedreamBackground) : undefined,
    };
}

/** JSON body。OSS / base64 参考图仍由装配层解析后传入 image。 */
export function buildSeedreamJsonPayload(params: {
    model: string;
    prompt: string;
    size: string;
    omitSequentialImageGeneration: boolean;
    image?: string | string[];
    background?: Seedream55Background;
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        model: params.model,
        prompt: params.background === 'transparent' ? appendGptImage2TransparentPromptHint(params.prompt) : params.prompt,
        size: params.size,
        response_format: 'b64_json',
        watermark: false,
        ...(params.background ? { background: params.background, output_format: params.background === 'opaque' ? 'jpeg' : 'png' } : {}),
    };
    if (!params.omitSequentialImageGeneration) {
        payload.sequential_image_generation = 'disabled';
    }
    if (params.image !== undefined) payload.image = params.image;
    return payload;
}
