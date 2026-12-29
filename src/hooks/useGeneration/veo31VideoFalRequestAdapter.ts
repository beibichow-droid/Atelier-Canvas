import { getFalPrefix } from '../../utils/falComflyApi';
import {
    apiPathForVeo31FalMode,
    getVeo31FalVariant,
    isVeo31VideoFalModel,
    resolveVeo31FalAspectRatio,
    resolveVeo31FalDuration,
    resolveVeo31FalMode,
    resolveVeo31FalResolution,
    type Veo31FalMode,
    type Veo31FalVariant,
} from '../../utils/veo31VideoFal';

export const VEO31_FAL_UNREADABLE_FLF_ERROR = '无法读取首尾帧图片，请检查连线或重新上传';
export const VEO31_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const VEO31_FAL_R2V_MIN_IMAGES_ERROR = '多图参考生视频至少需要 2 张参考图';

export type Veo31FalRequestPlan = {
    variant: Veo31FalVariant;
    mode: Veo31FalMode;
    endpoint: string;
};

/** Fal 路径与模式。不写节点、不走 generate()。 */
export function planVeo31FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    veoFramesMode: boolean;
    hasStartEndFrames: boolean;
    refImageCount: number;
}): Veo31FalRequestPlan | null {
    if (!isVeo31VideoFalModel(params.currentModel)) return null;
    const variant = getVeo31FalVariant(params.currentModel);
    const mode = resolveVeo31FalMode({
        variant,
        veoFramesMode: params.veoFramesMode,
        hasStartEndFrames: params.hasStartEndFrames,
        refImageCount: params.refImageCount,
    });
    return {
        variant,
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForVeo31FalMode(variant, mode)}`,
    };
}

/**
 * 仅组 Fal JSON。首尾帧 / 参考图读取失败写回仍由装配层处理。
 * t2v 才开 auto_fix；图生 / 首尾帧 / 多图参考一律关掉。
 */
export function buildVeo31FalVideoPayload(params: {
    prompt: string;
    ratio: string;
    durationSetting: string;
    resolution: string;
    generateAudio?: boolean;
    mode: Veo31FalMode;
    firstFrameUrl?: string;
    lastFrameUrl?: string;
    imageUrl?: string;
    imageUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: (params.prompt || '').trim() || ' ',
        aspect_ratio: resolveVeo31FalAspectRatio(params.ratio, params.mode),
        duration: resolveVeo31FalDuration(params.durationSetting),
        resolution: resolveVeo31FalResolution(params.resolution),
        generate_audio: params.generateAudio !== false,
        auto_fix: params.mode === 't2v',
        safety_tolerance: '4',
    };
    if (params.mode === 'flf' && params.firstFrameUrl && params.lastFrameUrl) {
        falPayload.first_frame_url = params.firstFrameUrl;
        falPayload.last_frame_url = params.lastFrameUrl;
        falPayload.auto_fix = false;
    } else if (params.mode === 'i2v' && params.imageUrl) {
        falPayload.image_url = params.imageUrl;
        falPayload.auto_fix = false;
    } else if (params.mode === 'r2v' && params.imageUrls?.length) {
        falPayload.image_urls = params.imageUrls;
        falPayload.auto_fix = false;
    }
    return falPayload;
}

export type Veo31FalFramePorts = {
    framesMode: boolean;
    startUrl: string | null;
    endUrl: string | null;
    hasStartEndFrames: boolean;
};

/**
 * 帧模式只读首尾帧口，不回落参考条。两口都有才 hasStartEndFrames。
 * 不读节点、不上传。不与网关 Veo / 官方 Veo 混用。
 */
export function pickVeo31FalFramePorts(params: {
    framesMode: boolean;
    startPort?: string | null;
    endPort?: string | null;
}): Veo31FalFramePorts {
    const framesMode = !!params.framesMode;
    const startUrl = framesMode ? params.startPort || null : null;
    const endUrl = framesMode ? params.endPort || null : null;
    return {
        framesMode,
        startUrl,
        endUrl,
        hasStartEndFrames: !!(startUrl && endUrl),
    };
}

/**
 * 按已规划 mode 选待解析 URL。flf 用双帧口；i2v 第一张；r2v 最多 3 张。不上传。
 */
export function pickVeo31FalSourceImages(params: {
    mode: Veo31FalMode;
    startUrl: string | null;
    endUrl: string | null;
    refImages: string[];
}): {
    startUrl?: string;
    endUrl?: string;
    imageUrl?: string;
    imageUrls?: string[];
} {
    if (params.mode === 'flf') {
        return {
            startUrl: params.startUrl || undefined,
            endUrl: params.endUrl || undefined,
        };
    }
    if (params.mode === 'i2v') return { imageUrl: params.refImages[0] };
    if (params.mode === 'r2v') return { imageUrls: params.refImages.slice(0, 3) };
    return {};
}
