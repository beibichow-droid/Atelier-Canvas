import { isKlingV3Model } from '../../config/api.constants';

export const KLING_V3_MODEL_NAME = 'kling-v3';
export const KLING_V3_IMAGE_CONVERT_ERROR = '图片处理失败，请检查图片链接';

export type KlingV3MultiPromptItem = { index: number; prompt: string; duration: string };

export type KlingV3RequestPlan = {
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    hasFrameInput: boolean;
    hasReferenceImage: boolean;
    isImage2Video: boolean;
    endpoint: string;
    prompt: string;
    durationStr: string;
    sound: 'on' | 'off';
    resolution: string;
    mode: string;
    multiShot: boolean;
    shotType?: string;
    multiPrompt?: KlingV3MultiPromptItem[];
    elementList?: Array<{ element_id: string }>;
    aspectRatio: string;
};

export function mapKlingV3MultiPrompt(
    items: Array<{ index: number; prompt: string; duration: string }> | undefined,
): KlingV3MultiPromptItem[] | undefined {
    if (!items || items.length === 0) return undefined;
    return items.map((p) => ({
        index: p.index,
        prompt: p.prompt,
        duration: String(p.duration || '2'),
    }));
}

export function mapKlingV3ElementList(
    subjects: string[] | undefined,
): Array<{ element_id: string }> | undefined {
    if (!subjects || subjects.length === 0) return undefined;
    return subjects.map((elementId) => ({ element_id: String(elementId) }));
}

function resolveKlingV3Resolution(userResolution: string): { resolution: string; mode: string } {
    if (userResolution === '4K') return { resolution: '4k', mode: '4k' };
    if (userResolution === '1080P') return { resolution: '1080p', mode: 'pro' };
    return { resolution: '720p', mode: 'std' };
}

/** 官方 text2video / image2video。不写节点、不走 generate()。不与 v2.6 / Omni / Fal 合并。不传 model。 */
export function planKlingV3Request(params: {
    currentModel: string;
    baseUrl: string;
    prompt: string;
    duration: string;
    ratio: string;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    hasReferenceImage: boolean;
    resolution?: string;
    klingV3Sound?: string;
    klingV3MultiShot?: boolean;
    klingV3ShotType?: string;
    klingV3MultiPrompt?: Array<{ index: number; prompt: string; duration: string }>;
    klingSubjects?: string[];
}): KlingV3RequestPlan | null {
    if (!isKlingV3Model(params.currentModel)) return null;
    const hasFrameInput = params.hasStartFrame || params.hasEndFrame;
    const isImage2Video = hasFrameInput || params.hasReferenceImage;
    const multiShot = !!params.klingV3MultiShot;
    const { resolution, mode } = resolveKlingV3Resolution(params.resolution || '720P');
    return {
        hasStartFrame: params.hasStartFrame,
        hasEndFrame: params.hasEndFrame,
        hasFrameInput,
        hasReferenceImage: params.hasReferenceImage,
        isImage2Video,
        endpoint: `${params.baseUrl}/kling/v1/videos/${isImage2Video ? 'image2video' : 'text2video'}`,
        prompt: multiShot ? '' : params.prompt || '',
        durationStr: params.duration.replace('s', ''),
        sound: (params.klingV3Sound || 'on') === 'on' ? 'on' : 'off',
        resolution,
        mode,
        multiShot,
        shotType: multiShot ? params.klingV3ShotType || 'intelligence' : undefined,
        multiPrompt: multiShot ? mapKlingV3MultiPrompt(params.klingV3MultiPrompt) : undefined,
        elementList: mapKlingV3ElementList(params.klingSubjects),
        aspectRatio: params.ratio && params.ratio !== 'Auto' ? params.ratio : '16:9',
    };
}

/**
 * 帧口优先：有首帧用首帧，否则尾帧顶首帧；尾帧另作 image_tail。
 * 无帧口才用参考条第一张。不读节点、不上传。不与 v2.6 / 官方 Omni 混用。
 */
export function pickKlingV3FrameSources(params: {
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
 * duration 为字符串；sound 默认 on；只发 model_name，不发 model。
 */
export function buildKlingV3VideoPayload(params: {
    prompt: string;
    durationStr: string;
    sound: 'on' | 'off';
    resolution: string;
    mode: string;
    multiShot: boolean;
    shotType?: string;
    multiPrompt?: KlingV3MultiPromptItem[];
    elementList?: Array<{ element_id: string }>;
    aspectRatio: string;
    image?: string;
    imageTail?: string;
}): Record<string, unknown> {
    const klingV3Payload: Record<string, unknown> = {
        model_name: KLING_V3_MODEL_NAME,
        prompt: params.prompt,
        duration: params.durationStr,
        sound: params.sound,
        resolution: params.resolution,
        mode: params.mode,
        multi_shot: params.multiShot,
        aspect_ratio: params.aspectRatio,
    };
    if (params.multiShot && params.shotType) klingV3Payload.shot_type = params.shotType;
    if (params.multiShot && params.multiPrompt) klingV3Payload.multi_prompt = params.multiPrompt;
    if (params.elementList) klingV3Payload.element_list = params.elementList;
    if (params.image) klingV3Payload.image = params.image;
    if (params.imageTail) klingV3Payload.image_tail = params.imageTail;
    return klingV3Payload;
}
