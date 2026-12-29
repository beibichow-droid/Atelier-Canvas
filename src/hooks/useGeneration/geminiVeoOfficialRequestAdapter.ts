import { isGeminiVeoOfficialModel } from '../../config/api.constants';

export const GEMINI_VEO_OFFICIAL_DEFAULT_MODEL = 'veo-3.1-generate-preview';

export type GeminiVeoOfficialAspectRatio = '16:9' | '9:16';
export type GeminiVeoOfficialResolution = '720p' | '1080p' | '4k';
export type GeminiVeoOfficialImage = { mimeType: string; bytesBase64Encoded: string };
export type GeminiVeoOfficialReferenceImage = {
    image: GeminiVeoOfficialImage;
    referenceType: 'asset';
};

export type GeminiVeoOfficialRequestPlan = {
    endpoint: string;
    modelName: string;
    aspectRatio?: GeminiVeoOfficialAspectRatio;
    officialResolution?: GeminiVeoOfficialResolution;
    parameterResolution?: '1080p' | '4k';
    durationSeconds: number;
    isFramesMode: boolean;
};

export function resolveGeminiVeoOfficialAspectRatio(
    ratio: string | undefined,
): GeminiVeoOfficialAspectRatio | undefined {
    if (!ratio || ratio === 'Auto') return undefined;
    if (ratio === '16:9' || ratio === '9:16') return ratio;
    const [rw, rh] = ratio.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh !== 0) {
        return rw / rh >= 1 ? '16:9' : '9:16';
    }
    return undefined;
}

export function resolveGeminiVeoOfficialResolution(
    resolution: string | undefined,
): GeminiVeoOfficialResolution | undefined {
    if (!resolution || resolution === 'Auto') return undefined;
    if (resolution === '720P') return '720p';
    if (resolution === '1080P') return '1080p';
    if (resolution === '4K') return '4k';
    return undefined;
}

export function resolveGeminiVeoOfficialDurationSeconds(
    durationNum: number,
    officialResolution: GeminiVeoOfficialResolution | undefined,
): number {
    let durationSeconds = Number.isFinite(durationNum) ? durationNum : 8;
    if (officialResolution === '1080p' || officialResolution === '4k') durationSeconds = 8;
    return durationSeconds;
}

/** Gemini 官方 predictLongRunning。不写节点、不走 generate()。不与 Fal / 网关 Veo 合并。 */
export function planGeminiVeoOfficialRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    ratio: string;
    resolution?: string;
    durationNum: number;
    isFramesMode: boolean;
}): GeminiVeoOfficialRequestPlan | null {
    if (!isGeminiVeoOfficialModel(params.currentModel)) return null;
    const modelName = params.modelName || GEMINI_VEO_OFFICIAL_DEFAULT_MODEL;
    const officialResolution = resolveGeminiVeoOfficialResolution(params.resolution);
    return {
        endpoint: `${params.baseUrl.replace(/\/+$/, '')}/v1beta/models/${modelName}:predictLongRunning`,
        modelName,
        aspectRatio: resolveGeminiVeoOfficialAspectRatio(params.ratio),
        officialResolution,
        parameterResolution:
            officialResolution && officialResolution !== '720p' ? officialResolution : undefined,
        durationSeconds: resolveGeminiVeoOfficialDurationSeconds(params.durationNum, officialResolution),
        isFramesMode: params.isFramesMode,
    };
}

/**
 * 仅组官方 JSON。图片转 { mimeType, bytesBase64Encoded } 仍由装配层完成。
 * 不发 inlineData / fileData / uri。
 */
export function buildGeminiVeoOfficialPayload(params: {
    prompt: string;
    aspectRatio?: GeminiVeoOfficialAspectRatio;
    resolution?: GeminiVeoOfficialResolution;
    durationSeconds?: number;
    image?: GeminiVeoOfficialImage;
    lastFrame?: GeminiVeoOfficialImage;
    referenceImages?: GeminiVeoOfficialReferenceImage[];
}): Record<string, unknown> {
    const instance: Record<string, unknown> = { prompt: params.prompt };
    if (params.image) instance.image = params.image;
    if (params.lastFrame) instance.lastFrame = params.lastFrame;
    if (params.referenceImages && params.referenceImages.length > 0) {
        instance.referenceImages = params.referenceImages;
    }
    const parameters: Record<string, unknown> = {};
    if (params.aspectRatio) parameters.aspectRatio = params.aspectRatio;
    if (params.resolution && params.resolution !== '720p') parameters.resolution = params.resolution;
    if (params.durationSeconds) parameters.durationSeconds = params.durationSeconds;
    return {
        instances: [instance],
        parameters: Object.keys(parameters).length > 0 ? parameters : undefined,
    };
}

export const GEMINI_VEO_OFFICIAL_MAX_REFERENCE_IMAGES = 3;

export type GeminiVeoOfficialRawInputs = {
    startUrl: string | null;
    endUrl: string | null;
    imageUrl: string | null;
    referenceUrls: string[];
};

/**
 * 帧模式只读首尾帧口，允许单帧；两口都空才用参考条第一张做 image、其后最多 3 张做 reference。
 * 不读节点、不上传。不与 Hailuo / Vidu / 网关 Veo 混用。
 */
export function pickGeminiVeoOfficialRawInputs(params: {
    framesMode: boolean;
    startPort?: string | null;
    endPort?: string | null;
    refImages: string[];
}): GeminiVeoOfficialRawInputs {
    const startUrl = params.framesMode ? params.startPort || null : null;
    const endUrl = params.framesMode ? params.endPort || null : null;
    if (startUrl || endUrl) {
        return { startUrl, endUrl, imageUrl: null, referenceUrls: [] };
    }
    if (params.refImages.length > 0) {
        return {
            startUrl: null,
            endUrl: null,
            imageUrl: params.refImages[0],
            referenceUrls: params.refImages.slice(1, 1 + GEMINI_VEO_OFFICIAL_MAX_REFERENCE_IMAGES),
        };
    }
    return { startUrl: null, endUrl: null, imageUrl: null, referenceUrls: [] };
}
