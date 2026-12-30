import { isGeminiVeoOfficialModel } from '../../config/api.constants';
import {
    getGoogleOfficialVideoConfig,
    GOOGLE_VEO_31_LITE_OFFICIAL_ID,
    googleVeoOfficialSupportsReferenceAndExtend,
    normalizeGoogleOfficialBaseUrl,
} from '../../config/googleOfficialModels';

export const GEMINI_VEO_OFFICIAL_DEFAULT_MODEL = 'veo-3.1-generate-preview';
export const GEMINI_VEO_OFFICIAL_SETTINGS_WORKFLOW_KEY = 'veoOfficialWorkflowMode';

export type GeminiVeoOfficialWorkflowMode = 't2v' | 'r2v' | 'extend';
export type GeminiVeoOfficialAspectRatio = '16:9' | '9:16';
export type GeminiVeoOfficialResolution = '720p' | '1080p' | '4k';
export type GeminiVeoOfficialImage = { mimeType: string; bytesBase64Encoded: string };
export type GeminiVeoOfficialVideo =
    | { mimeType: string; bytesBase64Encoded: string }
    | { uri: string };
export type GeminiVeoOfficialReferenceImage = {
    image: GeminiVeoOfficialImage;
    referenceType: 'asset';
};

export const GEMINI_VEO_OFFICIAL_WORKFLOW_MODE_OPTIONS: Array<{
    value: GeminiVeoOfficialWorkflowMode;
    label: string;
}> = [
    { value: 't2v', label: '常规生产' },
    { value: 'r2v', label: '参考生视频' },
    { value: 'extend', label: '延长视频' },
];

export function isGeminiVeoOfficialWorkflowMode(
    value: unknown,
): value is GeminiVeoOfficialWorkflowMode {
    return value === 't2v' || value === 'r2v' || value === 'extend';
}

export function resolveGeminiVeoOfficialWorkflowMode(
    settings: Record<string, unknown> | null | undefined,
    currentModel?: string | null,
): GeminiVeoOfficialWorkflowMode {
    if (currentModel && !googleVeoOfficialSupportsReferenceAndExtend(currentModel)) {
        return 't2v';
    }
    const raw = settings?.[GEMINI_VEO_OFFICIAL_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'extend') return raw;
    return 't2v';
}

export function applyGeminiVeoOfficialWorkflowModeChange(
    settings: Record<string, unknown>,
    mode: GeminiVeoOfficialWorkflowMode,
    currentModel?: string | null,
): Record<string, unknown> {
    const resolved =
        currentModel && !googleVeoOfficialSupportsReferenceAndExtend(currentModel) ? 't2v' : mode;
    const next: Record<string, unknown> = {
        ...settings,
        [GEMINI_VEO_OFFICIAL_SETTINGS_WORKFLOW_KEY]: resolved,
    };
    if (resolved !== 't2v') {
        next.veoFramesMode = false;
        next.duration = '8s';
    }
    if (resolved === 'extend') {
        next.resolution = '720P';
    }
    return next;
}

export type GeminiVeoOfficialRequestPlan = {
    endpoint: string;
    modelName: string;
    workflowMode: GeminiVeoOfficialWorkflowMode;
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
    currentModel?: string,
): GeminiVeoOfficialResolution | undefined {
    if (!resolution || resolution === 'Auto') return undefined;
    const upper = resolution.toUpperCase();
    if (upper === '720P') return '720p';
    if (upper === '1080P') return '1080p';
    if (upper === '4K') {
        return currentModel === GOOGLE_VEO_31_LITE_OFFICIAL_ID ? '1080p' : '4k';
    }
    return undefined;
}

export function resolveGeminiVeoOfficialDurationSeconds(
    durationNum: number,
    officialResolution: GeminiVeoOfficialResolution | undefined,
    opts?: { workflowMode?: GeminiVeoOfficialWorkflowMode; hasReferenceImages?: boolean },
): number {
    let durationSeconds = Number.isFinite(durationNum) ? durationNum : 8;
    if (
        officialResolution === '1080p' ||
        officialResolution === '4k' ||
        opts?.workflowMode === 'r2v' ||
        opts?.workflowMode === 'extend' ||
        opts?.hasReferenceImages
    ) {
        durationSeconds = 8;
    }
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
    workflowMode?: GeminiVeoOfficialWorkflowMode;
}): GeminiVeoOfficialRequestPlan | null {
    if (!isGeminiVeoOfficialModel(params.currentModel)) return null;
    const config = getGoogleOfficialVideoConfig(params.currentModel);
    const modelName = params.modelName || config?.modelName || GEMINI_VEO_OFFICIAL_DEFAULT_MODEL;
    const workflowMode: GeminiVeoOfficialWorkflowMode =
        params.workflowMode && googleVeoOfficialSupportsReferenceAndExtend(params.currentModel)
            ? params.workflowMode
            : 't2v';
    const officialResolution =
        workflowMode === 'extend'
            ? '720p'
            : resolveGeminiVeoOfficialResolution(params.resolution, params.currentModel);
    return {
        endpoint: `${normalizeGoogleOfficialBaseUrl(params.baseUrl)}/v1beta/models/${modelName}:predictLongRunning`,
        modelName,
        workflowMode,
        aspectRatio: resolveGeminiVeoOfficialAspectRatio(params.ratio),
        officialResolution,
        parameterResolution:
            officialResolution && officialResolution !== '720p' ? officialResolution : undefined,
        durationSeconds: resolveGeminiVeoOfficialDurationSeconds(
            params.durationNum,
            officialResolution,
            { workflowMode },
        ),
        isFramesMode: workflowMode === 't2v' ? params.isFramesMode : false,
    };
}

/**
 * 仅组官方 JSON。图片与视频转 { mimeType, bytesBase64Encoded } 仍由装配层完成。
 * 不发 inlineData / fileData。
 */
export function buildGeminiVeoOfficialPayload(params: {
    prompt: string;
    aspectRatio?: GeminiVeoOfficialAspectRatio;
    resolution?: GeminiVeoOfficialResolution;
    durationSeconds?: number;
    image?: GeminiVeoOfficialImage;
    lastFrame?: GeminiVeoOfficialImage;
    referenceImages?: GeminiVeoOfficialReferenceImage[];
    video?: GeminiVeoOfficialVideo;
}): Record<string, unknown> {
    const instance: Record<string, unknown> = { prompt: params.prompt };
    if (params.image) instance.image = params.image;
    if (params.lastFrame) instance.lastFrame = params.lastFrame;
    if (params.video) instance.video = params.video;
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
    videoUrl?: string | null;
};

/**
 * 帧模式只读首尾帧口，允许单帧；参考生视频（r2v）只取最多 3 张资产参考图而不锁首帧；
 * 延长模式（extend）读取连接视频；默认模式保持第一张为起始帧、其后最多 3 张为 reference。
 * 不读节点、不上传。不与 Hailuo / Vidu / 网关 Veo 混用。
 */
export function pickGeminiVeoOfficialRawInputs(params: {
    framesMode: boolean;
    startPort?: string | null;
    endPort?: string | null;
    refImages: string[];
    workflowMode?: GeminiVeoOfficialWorkflowMode;
    refVideos?: string[];
}): GeminiVeoOfficialRawInputs {
    if (params.workflowMode === 'extend') {
        return {
            startUrl: null,
            endUrl: null,
            imageUrl: null,
            referenceUrls: [],
            videoUrl: params.refVideos?.[0] || null,
        };
    }
    if (params.workflowMode === 'r2v') {
        return {
            startUrl: null,
            endUrl: null,
            imageUrl: null,
            referenceUrls: params.refImages.slice(0, GEMINI_VEO_OFFICIAL_MAX_REFERENCE_IMAGES),
        };
    }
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
