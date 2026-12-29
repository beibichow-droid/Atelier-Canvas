import { isKlingOmniVideoModel, isKlingV3OmniModel } from '../../config/api.constants';

export const KLING_OMNI_OSS_UPLOAD_FALLBACK_ERROR = '可灵参考素材图床上传失败';
export const KLING_OMNI_IMAGE_CONVERT_ERROR = '图片处理失败，请检查图片链接';
export const KLING_OMNI_O1_MODEL_NAME = 'kling-video-o1';
export const KLING_OMNI_V3_MODEL_NAME = 'kling-v3-omni';

export type KlingOmniReferType = 'base' | 'feature';
export type KlingOmniKeepSound = 'yes' | 'no';
export type KlingOmniVideoSegment = { startTime: number; endTime: number };

export type KlingOmniRequestPlan = {
    isV3Omni: boolean;
    omniLogTag: string;
    endpoint: string;
    modelName: string;
    referType: KlingOmniReferType;
    keepSound: KlingOmniKeepSound;
    finalDuration: number;
    aspectRatio: string;
    mode: string;
    sound?: 'on' | 'off';
};

/** 官方 omni-video 路径与夹取。不写节点、不走 generate()。不并 Fal / motion / v2.5。 */
export function planKlingOmniRequest(params: {
    currentModel: string;
    baseUrl: string;
    durationNum: string | number;
    ratio: string;
    klingVideoUrl?: string;
    klingVideoReferType?: KlingOmniReferType;
    klingVideoKeepSound?: KlingOmniKeepSound;
    klingVideoSegment?: KlingOmniVideoSegment;
    resolution?: string;
    klingV3Sound?: string;
}): KlingOmniRequestPlan | null {
    if (!isKlingOmniVideoModel(params.currentModel)) return null;
    const isV3Omni = isKlingV3OmniModel(params.currentModel);
    const referType = params.klingVideoReferType || 'base';
    let finalDuration = Number(params.durationNum);
    if (
        params.klingVideoUrl &&
        referType === 'base' &&
        params.klingVideoSegment
    ) {
        finalDuration = Math.round(
            params.klingVideoSegment.endTime - params.klingVideoSegment.startTime,
        );
    }
    const userResolution = params.resolution || '720P';
    const userSound = params.klingV3Sound || 'on';
    return {
        isV3Omni,
        omniLogTag: isV3Omni ? 'Kling 3.0 Omni' : 'Kling O1',
        endpoint: `${params.baseUrl}/kling/v1/videos/omni-video`,
        modelName: isV3Omni ? KLING_OMNI_V3_MODEL_NAME : KLING_OMNI_O1_MODEL_NAME,
        referType,
        keepSound: params.klingVideoKeepSound || 'yes',
        finalDuration: Number.isFinite(finalDuration) ? finalDuration : Number(params.durationNum),
        aspectRatio: params.ratio && params.ratio !== 'Auto' ? params.ratio : '16:9',
        mode: isV3Omni
            ? userResolution === '4K'
                ? '4k'
                : userResolution === '1080P'
                  ? 'pro'
                  : 'std'
            : 'pro',
        sound: isV3Omni
            ? params.klingVideoUrl
                ? 'off'
                : userSound === 'on'
                  ? 'on'
                  : 'off'
            : undefined,
    };
}

export function mapKlingOmniImageList(
    images: Array<{ url: string }>,
): Array<{ image_url: string }> {
    return images.map((img) => ({ image_url: img.url }));
}

export type KlingOmniImageSource =
    | { kind: 'uploaded'; images: Array<{ url: string }> }
    | { kind: 'connected'; urls: string[] }
    | { kind: 'none' };

/**
 * 已上传 klingImages 优先，否则用连线 refImages。
 * 不读节点、不上传。不与 Native 4K Fal 混用。
 */
export function pickKlingOmniImageSources(params: {
    klingImages?: Array<{ url: string }> | null;
    hasReferenceImage: boolean;
    refImages: string[];
}): KlingOmniImageSource {
    if (params.klingImages && params.klingImages.length > 0) {
        return { kind: 'uploaded', images: params.klingImages };
    }
    if (params.hasReferenceImage) return { kind: 'connected', urls: params.refImages };
    return { kind: 'none' };
}

export function mapKlingOmniElementList(subjects: string[]): Array<{ element_id: string }> {
    return subjects.map((elementId) => ({ element_id: String(elementId) }));
}

export function resolveKlingOmniCallbackUrl(params: {
    envUrl?: string;
    windowUrl?: unknown;
    origin?: string;
}): string {
    const callbackServerUrl =
        params.envUrl ||
        (typeof params.windowUrl === 'string' && params.windowUrl) ||
        `${params.origin || ''}/api/kling-callback`;
    return `${callbackServerUrl}/api/kling-callback`;
}

/**
 * 仅组官方 JSON。字段顺序：图 → 主体 → 视频 → mode/比例/时长/callback。
 * 图床 / 连线图转码失败写回仍由装配层处理。
 */
export function buildKlingOmniVideoPayload(params: {
    prompt: string;
    modelName: string;
    imageList?: Array<{ image_url: string }>;
    elementList?: Array<{ element_id: string }>;
    videoUrl?: string;
    referType: KlingOmniReferType;
    keepSound: KlingOmniKeepSound;
    mode: string;
    sound?: 'on' | 'off';
    aspectRatio: string;
    duration: string | number;
    callbackUrl: string;
}): Record<string, unknown> {
    const klingPayload: Record<string, unknown> = {
        model_name: params.modelName,
        prompt: params.prompt,
    };
    if (params.imageList?.length) klingPayload.image_list = params.imageList;
    if (params.elementList?.length) klingPayload.element_list = params.elementList;
    if (params.videoUrl) {
        klingPayload.video_list = [
            {
                video_url: params.videoUrl,
                refer_type: params.referType,
                keep_original_sound: params.keepSound,
            },
        ];
    }
    klingPayload.mode = params.mode;
    if (params.sound) klingPayload.sound = params.sound;
    klingPayload.aspect_ratio = params.aspectRatio;
    klingPayload.duration = String(params.duration);
    klingPayload.callback_url = params.callbackUrl;
    return klingPayload;
}
