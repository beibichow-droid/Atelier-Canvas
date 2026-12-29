import { isKlingV26Model } from '../../config/api.constants';

export const KLING_V26_MODEL_NAME = 'kling-v2-6';
export const KLING_V26_IMAGE_CONVERT_ERROR = '图片处理失败，请检查图片链接';

export type KlingV26RequestPlan = {
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    hasFrameInput: boolean;
    hasReferenceImage: boolean;
    isImage2Video: boolean;
    endpoint: string;
    durationStr: string;
    mode: string;
    sound: 'on' | 'off';
    aspectRatio: string;
};

function resolveKlingV26Sound(mode: string, userSound: string): 'on' | 'off' {
    if (mode === 'pro') return userSound === 'on' ? 'on' : 'off';
    return 'off';
}

/** 官方 text2video / image2video。不写节点、不走 generate()。首尾帧强制 pro。不传 model。 */
export function planKlingV26Request(params: {
    currentModel: string;
    baseUrl: string;
    duration: string;
    ratio: string;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    hasReferenceImage: boolean;
    klingV26Resolution?: string;
    klingV26Sound?: string;
}): KlingV26RequestPlan | null {
    if (!isKlingV26Model(params.currentModel)) return null;
    const hasFrameInput = params.hasStartFrame || params.hasEndFrame;
    const isImage2Video = hasFrameInput || params.hasReferenceImage;
    const userSelectedMode = params.klingV26Resolution || 'std';
    const userSelectedSound = params.klingV26Sound || 'off';
    const mode = hasFrameInput
        ? 'pro'
        : isImage2Video
          ? userSelectedMode
          : userSelectedMode === 'std' || userSelectedMode === 'pro'
            ? userSelectedMode
            : 'std';
    return {
        hasStartFrame: params.hasStartFrame,
        hasEndFrame: params.hasEndFrame,
        hasFrameInput,
        hasReferenceImage: params.hasReferenceImage,
        isImage2Video,
        endpoint: `${params.baseUrl}/kling/v1/videos/${isImage2Video ? 'image2video' : 'text2video'}`,
        durationStr: params.duration.replace('s', ''),
        mode,
        sound: resolveKlingV26Sound(mode, userSelectedSound),
        aspectRatio: params.ratio && params.ratio !== 'Auto' ? params.ratio : '16:9',
    };
}

/**
 * 帧口优先：有首帧用首帧，否则尾帧顶首帧；尾帧另作 image_tail。
 * 无帧口才用参考条第一张。不读节点、不上传。不与 v2.5 Turbo / 官方 Omni 混用。
 */
export function pickKlingV26FrameSources(params: {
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
 * duration 为字符串；只发 model_name，不发 model。
 */
export function buildKlingV26VideoPayload(params: {
    prompt: string;
    durationStr: string;
    mode: string;
    sound: 'on' | 'off';
    aspectRatio: string;
    image?: string;
    imageTail?: string;
}): Record<string, unknown> {
    const klingV26Payload: Record<string, unknown> = {
        model_name: KLING_V26_MODEL_NAME,
        prompt: params.prompt,
        duration: params.durationStr,
        mode: params.mode,
        sound: params.sound,
        aspect_ratio: params.aspectRatio,
    };
    if (params.image) klingV26Payload.image = params.image;
    if (params.imageTail) klingV26Payload.image_tail = params.imageTail;
    return klingV26Payload;
}
