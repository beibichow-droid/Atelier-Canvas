import { resolveVeoGatewayAspectRatio } from '../../config/api.constants';
import { isOpenRouterVideoModel } from '../../config/openRouterVideoModels';
import { isSora2VideoFalModel } from '../../utils/sora2VideoFal';

export const SORA_GATEWAY_DEFAULT_MODEL = 'sora-2';
export const SORA_GATEWAY_PRO_MODEL_ID = 'sora-2-pro';

export type SoraGatewayRequestPlan = {
    isOfficial: boolean;
    endpoint: string;
    model: string;
    aspectRatio: string;
    duration: string;
    enableHd: boolean;
    size: string;
};

export function resolveSoraGatewayHd(currentModel: string, isHd?: boolean): boolean {
    return currentModel === SORA_GATEWAY_PRO_MODEL_ID && !!isHd;
}

/**
 * 图生：仅取参考条第一张。文生不选图。不读节点、不上传。
 * 不与 Sora 2 Fal 混用。
 */
export function pickSoraGatewaySourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, 1);
}

export function resolveSoraOfficialSize(aspectRatio: string, enableHd: boolean): string {
    const isPortrait = aspectRatio === '9:16';
    if (enableHd) return isPortrait ? '1080x1920' : '1920x1080';
    return isPortrait ? '720x1280' : '1280x720';
}

/**
 * Comfly `/v2/videos/generations` 或官方 OpenAI `/videos`。
 * 不写节点、不走 generate()。不与 Sora 2 Fal 合并。
 * 谁进入这条兜底路由仍由装配层排除列表决定。
 */
export function planSoraGatewayRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    ratio: string;
    durationNum: number;
    isHd?: boolean;
}): SoraGatewayRequestPlan | null {
    if (isSora2VideoFalModel(params.currentModel) || isOpenRouterVideoModel(params.currentModel)) return null;
    const isOfficial = params.baseUrl.includes('api.openai.com');
    const aspectRatio = resolveVeoGatewayAspectRatio(params.ratio) || '16:9';
    const enableHd = resolveSoraGatewayHd(params.currentModel, params.isHd);
    return {
        isOfficial,
        endpoint: isOfficial
            ? `${params.baseUrl}/videos`
            : `${params.baseUrl}/v2/videos/generations`,
        model: params.modelName || SORA_GATEWAY_DEFAULT_MODEL,
        aspectRatio,
        duration: String(params.durationNum),
        enableHd,
        size: resolveSoraOfficialSize(aspectRatio, enableHd),
    };
}

/** 仅组 Comfly JSON。参考图转 URL / data URL 仍由装配层处理。 */
export function buildSoraGatewayVideoPayload(params: {
    model: string;
    prompt: string;
    aspectRatio: string;
    duration: string;
    enableHd?: boolean;
    characterId?: string;
    images?: string[];
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        model: params.model,
        prompt: params.prompt,
        aspect_ratio: params.aspectRatio,
        duration: params.duration,
    };
    if (params.enableHd) payload.hd = true;
    if (params.characterId) payload.character = params.characterId;
    if (params.images && params.images.length > 0) payload.images = params.images;
    return payload;
}

/**
 * 仅组官方 multipart 文本字段。input_reference / image blob 仍由装配层处理。
 * 不返回 FormData，避免协议层绑浏览器 I/O。
 */
export function buildSoraOfficialFormFields(params: {
    model: string;
    prompt: string;
    size: string;
    seconds: string;
    enableHd?: boolean;
}): Record<string, string> {
    const fields: Record<string, string> = {
        model: params.model,
        prompt: params.prompt,
        size: params.size,
        seconds: params.seconds,
    };
    if (params.enableHd) fields.quality = 'hd';
    return fields;
}
