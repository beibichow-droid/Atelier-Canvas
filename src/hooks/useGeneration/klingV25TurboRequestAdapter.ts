import { isKlingV25TurboModel } from '../../config/api.constants';

export const KLING_V25_TURBO_MODEL_NAME = 'kling-v2-5-turbo';
export const KLING_V25_IMAGE_CONVERT_ERROR = '图片处理失败，请检查图片链接';

export type KlingV25TurboRequestPlan = {
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    hasFrameInput: boolean;
    hasReferenceImage: boolean;
    isImage2Video: boolean;
    endpoint: string;
    durationInt: number;
    mode: string;
    aspectRatio: string;
};

/** 官方 text2video / image2video。不写节点、不走 generate()。不传 model，避免覆盖成 kling-v1。 */
export function planKlingV25TurboRequest(params: {
    currentModel: string;
    baseUrl: string;
    duration: string;
    ratio: string;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    hasReferenceImage: boolean;
    klingV25Resolution?: string;
}): KlingV25TurboRequestPlan | null {
    if (!isKlingV25TurboModel(params.currentModel)) return null;
    const hasFrameInput = params.hasStartFrame || params.hasEndFrame;
    const isImage2Video = hasFrameInput || params.hasReferenceImage;
    const klingV25Resolution = params.klingV25Resolution || 'std';
    const mode = isImage2Video
        ? klingV25Resolution
        : klingV25Resolution === 'std' || klingV25Resolution === 'pro'
          ? klingV25Resolution
          : 'std';
    return {
        hasStartFrame: params.hasStartFrame,
        hasEndFrame: params.hasEndFrame,
        hasFrameInput,
        hasReferenceImage: params.hasReferenceImage,
        isImage2Video,
        endpoint: `${params.baseUrl}/kling/v1/videos/${isImage2Video ? 'image2video' : 'text2video'}`,
        durationInt: parseInt(params.duration.replace('s', ''), 10),
        mode,
        aspectRatio: params.ratio && params.ratio !== 'Auto' ? params.ratio : '16:9',
    };
}

/**
 * 帧口优先：有首帧用首帧，否则尾帧顶首帧；尾帧另作 image_tail。
 * 无帧口才用参考条第一张。不读节点、不上传。不与官方 Omni / Native 4K Fal 混用。
 */
export function pickKlingV25TurboFrameSources(params: {
    hasFrameInput: boolean;
    startUrl?: string | null;
    endUrl?: string | null;
    hasReferenceImage: boolean;
    refImages: string[];
}): { imageUrl?: string; imageTailUrl?: string } {
    if (params.hasFrameInput) {
        return {
            imageUrl: params.startUrl || params.endUrl || undefined,
            imageTailUrl: params.endUrl || undefined,
        };
    }
    if (params.hasReferenceImage) {
        return { imageUrl: params.refImages[0] || undefined };
    }
    return {};
}

/**
 * 仅组官方 JSON。首尾帧 / 参考图上传失败写回仍由装配层处理。
 * 只发 model_name，不发 model。
 */
export function buildKlingV25TurboVideoPayload(params: {
    prompt: string;
    durationInt: number;
    mode: string;
    aspectRatio: string;
    image?: string;
    imageTail?: string;
}): Record<string, unknown> {
    const klingV25Payload: Record<string, unknown> = {
        model_name: KLING_V25_TURBO_MODEL_NAME,
        prompt: params.prompt,
        duration: params.durationInt,
        mode: params.mode,
        aspect_ratio: params.aspectRatio,
    };
    if (params.image) klingV25Payload.image = params.image;
    if (params.imageTail) klingV25Payload.image_tail = params.imageTail;
    return klingV25Payload;
}
