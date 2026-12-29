import { getFalPrefix } from '../../utils/falComflyApi';
import {
    apiPathForSora2Fal,
    isSora2ProFalModel,
    isSora2VideoFalModel,
    resolveSora2FalAspectRatio,
    resolveSora2FalDuration,
    resolveSora2FalResolution,
    type Sora2FalMode,
} from '../../utils/sora2VideoFal';

export const SORA2_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Sora2FalRequestPlan = {
    isPro: boolean;
    mode: Sora2FalMode;
    endpoint: string;
};

/** Fal 路径与 Pro 分流。不写节点、不走 generate()。 */
export function planSora2FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    hasReferenceImage: boolean;
    refImageCount: number;
}): Sora2FalRequestPlan | null {
    if (!isSora2VideoFalModel(params.currentModel)) return null;
    const isPro = isSora2ProFalModel(params.currentModel);
    const mode: Sora2FalMode =
        params.hasReferenceImage && params.refImageCount > 0 ? 'i2v' : 't2v';
    return {
        isPro,
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForSora2Fal(mode, isPro)}`,
    };
}

/**
 * 仅组 Fal JSON。角色库读取、参考图上传失败写回仍由装配层处理。
 * 标准版文生带 model=`sora-2`；Pro 不带。
 */
export function buildSora2FalVideoPayload(params: {
    prompt: string;
    ratio: string;
    durationSetting: string;
    resolution: string;
    isPro: boolean;
    isHd: boolean;
    mode: Sora2FalMode;
    characterIds: string[];
    imageUrl?: string;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: (params.prompt || '').trim() || ' ',
        aspect_ratio: resolveSora2FalAspectRatio(params.ratio, params.mode),
        duration: resolveSora2FalDuration(params.durationSetting),
        resolution: resolveSora2FalResolution(params.resolution, params.isPro, params.isHd),
        delete_video: false,
        detect_and_block_ip: false,
    };
    if (!params.isPro && params.mode === 't2v') {
        falPayload.model = 'sora-2';
    }
    if (params.characterIds.length > 0) {
        falPayload.character_ids = params.characterIds;
    }
    if (params.mode === 'i2v' && params.imageUrl) {
        falPayload.image_url = params.imageUrl;
    }
    return falPayload;
}

/**
 * i2v 用参考条第一张。文生不选图。不读节点、不上传。不与 Veo Fal / MJ Video 混用。
 */
export function pickSora2FalSourceImages(params: {
    mode: Sora2FalMode;
    refImages: string[];
}): string[] {
    if (params.mode !== 'i2v') return [];
    return params.refImages.slice(0, 1);
}
