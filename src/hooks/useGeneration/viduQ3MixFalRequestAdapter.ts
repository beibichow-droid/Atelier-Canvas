import { getFalPrefix } from '../../utils/falComflyApi';
import {
    VIDU_Q3_MIX_FAL_AUDIO_KEY,
    VIDU_Q3_MIX_FAL_MAX_REFERENCE_IMAGES,
    VIDU_Q3_MIX_FAL_R2V_PATH,
    isViduQ3MixFalModel,
    resolveViduQ3MixFalAspectRatio,
    resolveViduQ3MixFalDuration,
    resolveViduQ3MixFalResolution,
    type ViduQ3MixFalResolution,
} from '../../utils/viduQ3MixFal';

export const VIDU_Q3_MIX_FAL_EMPTY_PROMPT = '生成视频';
export const VIDU_Q3_MIX_FAL_NEED_REF_ERROR = 'Vidu Q3 Mix 需要连接 1–4 张参考图';
export const VIDU_Q3_MIX_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type ViduQ3MixFalRequestPlan = {
    endpoint: string;
    durationSec: number;
    resolutionStr: ViduQ3MixFalResolution;
    aspectRatio: string;
    audio: boolean;
    seed: number | null;
};

/** Fal 路径与夹取。不写节点、不走 generate()。不与官方 Vidu Q3 合并。 */
export function planViduQ3MixFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    settings?: Record<string, unknown>;
}): ViduQ3MixFalRequestPlan | null {
    if (!isViduQ3MixFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const seedRaw = settings.seed;
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${VIDU_Q3_MIX_FAL_R2V_PATH}`,
        durationSec: resolveViduQ3MixFalDuration(params.durationUi),
        resolutionStr: resolveViduQ3MixFalResolution(params.resolutionUi),
        aspectRatio: resolveViduQ3MixFalAspectRatio(params.ratioUi),
        audio: settings[VIDU_Q3_MIX_FAL_AUDIO_KEY] !== false,
        seed: seedRaw != null && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
    };
}

export function sliceViduQ3MixFalImages(refImages: string[]): string[] {
    return refImages.slice(0, VIDU_Q3_MIX_FAL_MAX_REFERENCE_IMAGES);
}

/**
 * 仅组 Fal JSON。参考图读取失败写回仍由装配层处理。
 * Q3 Mix 固定 reference-to-video，发 audio 默认 true。
 */
export function buildViduQ3MixFalPayload(params: {
    prompt: string;
    durationSec: number;
    resolutionStr: ViduQ3MixFalResolution;
    aspectRatio: string;
    audio: boolean;
    seed?: number | null;
    referenceImageUrls: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: String(params.prompt || '').trim() || VIDU_Q3_MIX_FAL_EMPTY_PROMPT,
        reference_image_urls: params.referenceImageUrls.slice(0, VIDU_Q3_MIX_FAL_MAX_REFERENCE_IMAGES),
        duration: params.durationSec,
        aspect_ratio: params.aspectRatio,
        resolution: params.resolutionStr,
        audio: params.audio,
    };
    if (params.seed != null && Number.isFinite(Number(params.seed))) {
        falPayload.seed = Number(params.seed);
    }
    return falPayload;
}
