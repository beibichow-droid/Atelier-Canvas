import {
    isViduModel,
    isViduQ3Model,
    isViduQ3TurboModel,
    supportsStartEndFrames,
} from '../../config/api.constants';

export const VIDU_DEFAULT_MODEL = 'viduq2';
export const VIDU_EMPTY_PROMPT = '生成视频';
export const VIDU_MAX_REFERENCE_IMAGES = 7;

const VIDU_NO_STYLE_MODELS = [
    'viduq2',
    'vidu2.0',
    'viduq2-pro',
    'viduq2-turbo',
    'viduq2-pro-fast',
    'viduq3-pro',
    'viduq3-turbo',
    'viduq3',
    'viduq3-mix',
];

export type ViduRequestMode = 'start-end' | 'reference' | 'img2video' | 'text2video';

export type ViduRequestPlan = {
    mode: ViduRequestMode;
    endpoint: string;
    modelName: string;
    viduQ3: boolean;
    isViduFramesMode: boolean;
    durationSetting: string;
    minDuration: number;
    maxDuration: number;
    durationNum: number;
    resolution: string;
    aspectRatio: string;
    includeStyle: boolean;
};

export function resolveViduDurationBounds(params: {
    currentModel: string;
    modelName: string;
    isViduFramesMode: boolean;
}): { minDuration: number; maxDuration: number } {
    const viduQ3 = isViduQ3Model(params.currentModel) || isViduQ3Model(params.modelName);
    const isVidu20 = params.modelName === 'vidu2.0' || params.currentModel === 'vidu-2.0';
    let minDuration = 1;
    let maxDuration = 10;
    if (params.isViduFramesMode) {
        if (viduQ3) {
            maxDuration = 16;
            minDuration = 1;
        } else if (isVidu20) {
            minDuration = 4;
            maxDuration = 8;
        } else {
            maxDuration = 8;
            minDuration = 1;
        }
    } else if (viduQ3) {
        maxDuration = 16;
        if (isViduQ3TurboModel(params.currentModel) || isViduQ3TurboModel(params.modelName)) {
            minDuration = 3;
        }
    } else if (isVidu20) {
        minDuration = 4;
        maxDuration = 8;
    }
    return { minDuration, maxDuration };
}

function resolveViduMode(params: {
    isViduFramesMode: boolean;
    frameImageCount: number;
    refImageCount: number;
    viduQ3: boolean;
}): ViduRequestMode {
    if (params.isViduFramesMode && params.frameImageCount === 2) return 'start-end';
    if (params.refImageCount > 0) {
        return params.refImageCount > 1 || params.viduQ3 ? 'reference' : 'img2video';
    }
    return 'text2video';
}

/** Vidu /vidu/ent/v2/*。不写节点、不走 generate()。不与 Wan / MJ Video 合并。 */
export function planViduRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    durationSetting: string;
    ratio: string;
    resolution?: string;
    veoFramesMode: boolean;
    frameImageCount: number;
    refImageCount: number;
}): ViduRequestPlan | null {
    if (!isViduModel(params.currentModel)) return null;
    const modelName = params.modelName || VIDU_DEFAULT_MODEL;
    const viduQ3 = isViduQ3Model(params.currentModel) || isViduQ3Model(modelName);
    const isViduFramesMode = !!params.veoFramesMode && supportsStartEndFrames(params.currentModel);
    const { minDuration, maxDuration } = resolveViduDurationBounds({
        currentModel: params.currentModel,
        modelName,
        isViduFramesMode,
    });
    const durationNum = Math.min(
        maxDuration,
        Math.max(minDuration, parseInt(params.durationSetting.replace('s', ''), 10) || 5),
    );
    const mode = resolveViduMode({
        isViduFramesMode,
        frameImageCount: params.frameImageCount,
        refImageCount: params.refImageCount,
        viduQ3,
    });
    const path =
        mode === 'start-end'
            ? 'start-end2video'
            : mode === 'reference'
              ? 'reference2video'
              : mode === 'img2video'
                ? 'img2video'
                : 'text2video';
    return {
        mode,
        endpoint: `${params.baseUrl}/vidu/ent/v2/${path}`,
        modelName,
        viduQ3,
        isViduFramesMode,
        durationSetting: params.durationSetting,
        minDuration,
        maxDuration,
        durationNum,
        resolution: params.resolution || '720p',
        aspectRatio: params.ratio && params.ratio !== 'Auto' ? params.ratio : '16:9',
        includeStyle: mode === 'text2video' && !VIDU_NO_STYLE_MODELS.includes(modelName),
    };
}

/**
 * 仅组 Vidu JSON。图片 processImageForVidu 仍由装配层处理。
 * Q3 发 audio: true；其它发 movement_amplitude: auto。
 */
export function buildViduVideoPayload(params: {
    mode: ViduRequestMode;
    modelName: string;
    durationNum: number;
    resolution: string;
    viduQ3: boolean;
    prompt: string;
    aspectRatio: string;
    includeStyle: boolean;
    images?: string[];
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        model: params.modelName,
        duration: params.durationNum,
        seed: 0,
        resolution: params.resolution,
        off_peak: false,
        ...(params.viduQ3 ? { audio: true } : { movement_amplitude: 'auto' }),
    };
    const trimmed = params.prompt?.trim() || '';
    if (params.mode === 'start-end' || params.mode === 'img2video') {
        if (params.images && params.images.length > 0) payload.images = params.images;
        if (trimmed) payload.prompt = trimmed;
        return payload;
    }
    payload.prompt = trimmed || VIDU_EMPTY_PROMPT;
    payload.aspect_ratio = params.aspectRatio;
    if (params.mode === 'reference' && params.images && params.images.length > 0) {
        payload.images = params.images;
    }
    if (params.includeStyle) payload.style = 'general';
    return payload;
}

/**
 * 帧模式只读首尾帧口，不回落参考条。空口丢掉。不读节点、不上传。
 */
export function pickViduFrameImages(params: {
    currentModel: string;
    veoFramesMode: boolean;
    startPort?: string | null;
    endPort?: string | null;
}): string[] {
    const framesMode = !!params.veoFramesMode && supportsStartEndFrames(params.currentModel);
    const start = framesMode ? params.startPort || null : null;
    const end = framesMode ? params.endPort || null : null;
    return [start, end].filter(Boolean) as string[];
}

/**
 * 按已规划 mode 选待解析 URL。start-end 用帧口；参考/图生夹取参考条。不上传。
 */
export function pickViduSourceImages(params: {
    mode: ViduRequestMode;
    frameImages: string[];
    refImages: string[];
}): string[] | undefined {
    if (params.mode === 'start-end') return params.frameImages;
    if (params.mode === 'reference' || params.mode === 'img2video') {
        return params.refImages.slice(0, VIDU_MAX_REFERENCE_IMAGES);
    }
    return undefined;
}
