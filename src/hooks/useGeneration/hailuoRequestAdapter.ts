import { isHailuoModel, supportsStartEndFrames } from '../../config/api.constants';
import { sharedEndpointId } from '../../config/endpointConnections';
import { soonAccountApiOrigin } from '../../utils/platformApi';

export const HAILUO_DEFAULT_MODEL = 'MiniMax-Hailuo-2.3';
export const HAILUO_FALLBACK_BASE_URL = 'https://ai.comfly.chat';

export type HailuoRequestPlan = {
    endpoint: string;
    model: string;
    aspectRatio?: string;
    duration?: number;
    resolution: string;
    isHailuoFramesMode: boolean;
};

export function resolveHailuoBaseUrl(baseUrl: string): string {
    if (sharedEndpointId(baseUrl) === 'soonstudio') {
        return soonAccountApiOrigin(baseUrl);
    }
    return baseUrl.replace(/\/+$/, '');
}

function resolveHailuoResolution(params: {
    resolution?: string;
    isHailuoFramesMode: boolean;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
}): string {
    let finalResolution = params.resolution;
    if (params.isHailuoFramesMode && params.hasStartFrame && params.hasEndFrame) {
        if (finalResolution !== '768P' && finalResolution !== '1080P') {
            finalResolution = '768P';
        }
    }
    return finalResolution && finalResolution !== 'Auto' ? finalResolution : '768P';
}

/** MiniMax Hailuo `/minimax/v1/video_generation`。不写节点、不走 generate()。不与 H3 / Fal 合并。 */
export function planHailuoRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    ratio: string;
    resolution?: string;
    durationNum: number;
    veoFramesMode: boolean;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
}): HailuoRequestPlan | null {
    if (!isHailuoModel(params.currentModel)) return null;
    const isHailuoFramesMode = !!params.veoFramesMode && supportsStartEndFrames(params.currentModel);
    return {
        endpoint: `${resolveHailuoBaseUrl(params.baseUrl)}/minimax/v1/video_generation`,
        model: params.modelName || HAILUO_DEFAULT_MODEL,
        aspectRatio: params.ratio && params.ratio !== 'Auto' ? params.ratio : undefined,
        duration: params.durationNum || undefined,
        resolution: resolveHailuoResolution({
            resolution: params.resolution,
            isHailuoFramesMode,
            hasStartFrame: params.hasStartFrame,
            hasEndFrame: params.hasEndFrame,
        }),
        isHailuoFramesMode,
    };
}

export type HailuoFramePorts = {
    startRaw: string | null;
    endRaw: string | null;
};

export type HailuoInputStrategy =
    | { mode: 'frames'; first: string; last: string }
    | { mode: 'i2v'; raw: string }
    | { mode: 't2v' };

/**
 * 帧模式只读首尾帧口，不回落到参考条。不读节点、不上传。
 */
export function pickHailuoFramePorts(params: {
    currentModel: string;
    veoFramesMode: boolean;
    startPort?: string | null;
    endPort?: string | null;
}): HailuoFramePorts {
    const framesMode = !!params.veoFramesMode && supportsStartEndFrames(params.currentModel);
    return {
        startRaw: framesMode ? params.startPort || null : null,
        endRaw: framesMode ? params.endPort || null : null,
    };
}

/**
 * 解析后双帧都在才走首尾帧，否则参考条第一张图生，再否则文生。
 * 不上传、不走 generate 入口。
 */
export function pickHailuoInputStrategy(params: {
    startResolved: string | null;
    endResolved: string | null;
    refImages: string[];
}): HailuoInputStrategy {
    if (params.startResolved && params.endResolved) {
        return { mode: 'frames', first: params.startResolved, last: params.endResolved };
    }
    if (params.refImages.length > 0) return { mode: 'i2v', raw: params.refImages[0] };
    return { mode: 't2v' };
}

/**
 * 仅组 Hailuo JSON。首尾帧 / 参考图转 URL 或 data URL 仍由装配层处理。
 */
export function buildHailuoVideoPayload(params: {
    prompt: string;
    model: string;
    aspectRatio?: string;
    duration?: number;
    resolution: string;
    firstFrameImage?: string;
    lastFrameImage?: string;
}): Record<string, unknown> {
    const hailuoPayload: Record<string, unknown> = {
        model: params.model,
        prompt: params.prompt,
        resolution: params.resolution,
    };
    if (params.aspectRatio) hailuoPayload.aspect_ratio = params.aspectRatio;
    if (params.duration) hailuoPayload.duration = params.duration;
    if (params.firstFrameImage) hailuoPayload.first_frame_image = params.firstFrameImage;
    if (params.lastFrameImage) hailuoPayload.last_frame_image = params.lastFrameImage;
    return hailuoPayload;
}
