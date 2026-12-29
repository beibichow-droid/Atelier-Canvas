import { getFalPrefix } from '../../utils/falComflyApi';
import {
    apiPathForKlingFal,
    getKlingFalVariant,
    resolveKlingFalAspectRatio,
    resolveKlingFalDuration,
    resolveKlingFalGenerateAudio,
    resolveKlingFalMode,
    resolveKlingFalTierForNode,
    resolveKlingVideoFalModelId,
    supportsKlingFalMotionControl,
    type KlingFalMode,
    type KlingFalVariant,
} from '../../utils/klingVideoFal';

export const KLING_FAL_UNSUPPORTED_MOTION_ERROR =
    'Kling v2.5 Fal 不支持动作迁移，请使用 v2.6 或 v3.0 Fal';
export const KLING_FAL_MISSING_I2V_IMAGE_ERROR = '图生视频需要连接参考图或首帧';
export const KLING_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传';

export type KlingFalRequestPlan = {
    resolvedId: string;
    variant: KlingFalVariant;
    mode: KlingFalMode;
    endpoint: string;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    hasFrameInput: boolean;
};

/** Fal 路径与模式。不写节点、不走 generate()。 */
export function planKlingFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isMotionControlNode: boolean;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    hasReferenceImage: boolean;
    settings?: Record<string, unknown>;
}): KlingFalRequestPlan | null {
    const resolvedId = resolveKlingVideoFalModelId(params.currentModel);
    if (!resolvedId) return null;
    const variant = getKlingFalVariant(resolvedId);
    const hasFrameInput = params.hasStartFrame || params.hasEndFrame;
    const mode = resolveKlingFalMode({
        variant,
        isMotionControlNode: params.isMotionControlNode,
        hasFrameInput,
        hasReferenceImage: params.hasReferenceImage,
    });
    return {
        resolvedId,
        variant,
        mode,
        hasStartFrame: params.hasStartFrame,
        hasEndFrame: params.hasEndFrame,
        hasFrameInput,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForKlingFal(
            variant,
            mode,
            resolveKlingFalTierForNode({
                variant,
                isMotionControlNode: params.isMotionControlNode,
                settings: params.settings,
            }),
        )}`,
    };
}

export function resolveKlingFalMotionOrientation(
    settings?: Record<string, unknown>,
): 'image' | 'video' {
    return (settings?.klingMotionControlCharacterOrientation as 'image' | 'video') || 'image';
}

export function resolveKlingFalMotionKeepSound(settings?: Record<string, unknown>): boolean {
    return (settings?.klingVideoKeepSound as 'yes' | 'no') !== 'no';
}

/**
 * 动作迁移：节点上传图/视频优先，否则参考条第一张与连线视频。
 * 不读节点、不上传。不与官方 motion-control 混用。
 */
export function pickKlingFalMotionSources(params: {
    settingsImageUrl?: string | null;
    refImages: string[];
    settingsVideoUrl?: string | null;
    connectedVideoUrl?: string | null;
}): { imageRaw: string; videoRaw: string } {
    return {
        imageRaw: params.settingsImageUrl || params.refImages[0] || '',
        videoRaw: params.settingsVideoUrl || params.connectedVideoUrl || '',
    };
}

export function buildKlingFalMotionPayload(params: {
    prompt: string;
    imageUrl: string;
    videoUrl: string;
    characterOrientation?: 'image' | 'video';
    keepOriginalSound?: boolean;
}): Record<string, unknown> {
    return {
        prompt: (params.prompt || '').trim(),
        image_url: params.imageUrl,
        video_url: params.videoUrl,
        character_orientation: params.characterOrientation || 'image',
        keep_original_sound: params.keepOriginalSound !== false,
    };
}

/**
 * i2v 选待解析起止图。有首帧口才用首帧，否则参考条第一张。
 * 尾帧只在有尾帧口时选，不把尾帧顶首帧。不读节点、不上传。不与官方 v2.5/v2.6/v3 混用。
 */
export function pickKlingFalI2vSources(params: {
    mode: KlingFalMode;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    startUrl?: string | null;
    endUrl?: string | null;
    refImages: string[];
}): { startSource?: string; endSource?: string } {
    if (params.mode !== 'i2v') return {};
    const startSource = params.hasStartFrame
        ? params.startUrl || undefined
        : params.refImages[0];
    return {
        startSource: startSource || undefined,
        endSource: params.hasEndFrame ? params.endUrl || undefined : undefined,
    };
}

/** v2.5 用 image_url / tail_image_url；v2.6 / v3 用 start_image_url / end_image_url */
export function applyKlingFalI2vImageUrls(
    payload: Record<string, unknown>,
    variant: KlingFalVariant,
    startUrl: string,
    endUrl?: string,
): Record<string, unknown> {
    if (variant === 'v25') {
        payload.image_url = startUrl;
        if (endUrl) payload.tail_image_url = endUrl;
    } else {
        payload.start_image_url = startUrl;
        if (endUrl) payload.end_image_url = endUrl;
    }
    return payload;
}

/**
 * 文生 / 图生 Fal JSON。参考图读取失败写回仍由装配层处理。
 */
export function buildKlingFalVideoPayload(params: {
    variant: KlingFalVariant;
    mode: Exclude<KlingFalMode, 'motion'>;
    prompt: string;
    durationSetting: string;
    ratio: string;
    settings?: Record<string, unknown>;
    startImageUrl?: string;
    endImageUrl?: string;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: (params.prompt || '').trim() || ' ',
        duration: resolveKlingFalDuration(params.variant, params.durationSetting),
        negative_prompt: 'blur, distort, and low quality',
        cfg_scale: 0.5,
    };
    if (params.variant === 'v26' || params.variant === 'v3') {
        falPayload.generate_audio = resolveKlingFalGenerateAudio(params.variant, params.settings);
    }
    if (params.variant === 'v3') {
        falPayload.shot_type = 'customize';
    }
    if (params.mode === 't2v') {
        falPayload.aspect_ratio = resolveKlingFalAspectRatio(params.ratio);
    }
    if (params.mode === 'i2v' && params.startImageUrl) {
        applyKlingFalI2vImageUrls(
            falPayload,
            params.variant,
            params.startImageUrl,
            params.endImageUrl,
        );
    }
    return falPayload;
}
