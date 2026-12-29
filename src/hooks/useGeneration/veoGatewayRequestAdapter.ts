import {
    isGeminiVeoOfficialModel,
    isVeo31FastModel,
    isVeo31LiteModel,
    isVeo31ProModel,
    isVeoModel,
    resolveVeoGatewayAspectRatio,
} from '../../config/api.constants';

export const VEO_GATEWAY_DEFAULT_MODEL = 'veo3.1-components';
export const VEO_GATEWAY_MAX_REFERENCE_IMAGES = 3;

export type VeoGatewayRequestPlan = {
    endpoint: string;
    aspectRatio?: string;
    isFastModel: boolean;
    isVeo31FastOnly: boolean;
    isVeo31LiteOnly: boolean;
    isProModel: boolean;
    userSelectedResolution: string;
    enableUpsample: boolean;
    payloadResolution?: '4K';
};

function isVeoGatewayRequestModel(modelId: string | undefined): boolean {
    return isVeoModel(modelId) && !isGeminiVeoOfficialModel(modelId);
}

/** Comfly `/v2/videos/generations`。不写节点、不走 generate()。不与官方 Veo / Fal 合并。 */
export function planVeoGatewayRequest(params: {
    currentModel: string;
    baseUrl: string;
    ratio: string;
    resolution?: string;
}): VeoGatewayRequestPlan | null {
    if (!isVeoGatewayRequestModel(params.currentModel)) return null;
    const isVeo31FastOnly = isVeo31FastModel(params.currentModel);
    const isVeo31LiteOnly = isVeo31LiteModel(params.currentModel);
    const userSelectedResolution =
        params.resolution && params.resolution !== 'Auto' ? params.resolution : '720P';
    return {
        endpoint: `${params.baseUrl}/v2/videos/generations`,
        aspectRatio: resolveVeoGatewayAspectRatio(params.ratio),
        isFastModel: isVeo31FastOnly || isVeo31LiteOnly,
        isVeo31FastOnly,
        isVeo31LiteOnly,
        isProModel: isVeo31ProModel(params.currentModel),
        userSelectedResolution,
        enableUpsample: userSelectedResolution === '1080P',
        payloadResolution: userSelectedResolution === '4K' ? '4K' : undefined,
    };
}

/** Fast/Lite 固定型号；其余按首尾帧 / 图数 / 4K 映射。 */
export function resolveVeoGatewayModelName(params: {
    isVeo31FastOnly: boolean;
    isVeo31LiteOnly: boolean;
    isProModel: boolean;
    hasFrames: boolean;
    imageCount: number;
    is4K: boolean;
}): string {
    if (params.isVeo31FastOnly) return 'veo3.1-fast';
    if (params.isVeo31LiteOnly) return 'veo3.1-lite';
    if (params.hasFrames) {
        if (params.isProModel) return params.is4K ? 'veo3.1-pro-4k' : 'veo3.1-pro';
        return params.is4K ? 'veo3.1-4k' : 'veo3.1';
    }
    if (params.imageCount > 0) {
        if (params.isProModel && params.imageCount === 1) {
            return params.is4K ? 'veo3.1-pro-4k' : 'veo3.1-pro';
        }
        return params.is4K ? 'veo3.1-components-4k' : 'veo3.1-components';
    }
    if (params.is4K) return params.isProModel ? 'veo3.1-pro-4k' : 'veo3.1-components-4k';
    return params.isProModel ? 'veo3.1-pro' : VEO_GATEWAY_DEFAULT_MODEL;
}

/**
 * 仅组网关 JSON。images 已由装配层转成 URL 或 data URL。
 * 720P 不发 resolution；1080P 只发 enable_upsample。
 */
export function buildVeoGatewayVideoPayload(params: {
    prompt: string;
    model: string;
    images?: string[];
    aspectRatio?: string;
    enableUpsample?: boolean;
    resolution?: '4K';
}): Record<string, unknown> {
    const veoPayload: Record<string, unknown> = {
        model: params.model,
        prompt: params.prompt,
        enhance_prompt: false,
    };
    if (params.images && params.images.length > 0) veoPayload.images = params.images;
    if (params.aspectRatio) veoPayload.aspect_ratio = params.aspectRatio;
    if (params.enableUpsample) veoPayload.enable_upsample = true;
    if (params.resolution === '4K') veoPayload.resolution = '4K';
    return veoPayload;
}

/**
 * 帧模式只读首尾帧口，不回落参考条。空口丢掉。不读节点、不上传。
 * 不与官方 Veo / Hailuo / Vidu 混用。
 */
export function pickVeoGatewayFrameImages(params: {
    framesMode: boolean;
    startPort?: string | null;
    endPort?: string | null;
}): string[] {
    const start = params.framesMode ? params.startPort || null : null;
    const end = params.framesMode ? params.endPort || null : null;
    return [start, end].filter(Boolean) as string[];
}

/** 网关 hasFrames：开了帧模式且口上 1–2 张。 */
export function hasVeoGatewayFrames(framesMode: boolean, frameImages: string[]): boolean {
    return !!framesMode && frameImages.length >= 1 && frameImages.length <= 2;
}

/**
 * 无帧口时的图生：仅 hasReferenceImage 时取参考条最多 3 张。
 * 不读节点、不上传。不与官方 Veo / Veo 3.1 Fal 混用。
 */
export function pickVeoGatewaySourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, VEO_GATEWAY_MAX_REFERENCE_IMAGES);
}
