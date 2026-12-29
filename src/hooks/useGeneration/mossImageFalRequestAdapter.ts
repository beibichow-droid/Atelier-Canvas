import { getFalPrefix } from '../../utils/falComflyApi';
import {
    MOSS_IMAGE_FAL_API_PATH,
    MOSS_IMAGE_FAL_DEFAULT_GUIDANCE,
    MOSS_IMAGE_FAL_DEFAULT_STEPS,
    isMossImageFalModel,
    resolveMossImageFalImageSize,
    resolveMossImageFalSeed,
    type MossImageFalImageSize,
} from '../../utils/mossImageFal';

export type MossImageFalRequestPlan = {
    endpoint: string;
    imageSize: MossImageFalImageSize;
    numInferenceSteps: number;
    guidanceScale: number;
    syncMode: boolean;
    seed?: number;
};

/**
 * MOSS Image Fal `fal-ai/moss-image`。仅文生图。
 * 不写节点、不走 generate()。
 */
export function planMossImageFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    ratio: string;
    settings?: Record<string, unknown>;
}): MossImageFalRequestPlan | null {
    if (!isMossImageFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${MOSS_IMAGE_FAL_API_PATH}`,
        imageSize: resolveMossImageFalImageSize(params.ratio),
        numInferenceSteps: MOSS_IMAGE_FAL_DEFAULT_STEPS,
        guidanceScale: MOSS_IMAGE_FAL_DEFAULT_GUIDANCE,
        syncMode: Boolean(settings.falSyncMode ?? false),
        seed: resolveMossImageFalSeed(settings.seed),
    };
}

/**
 * 仅组 Fal JSON。画布批量窗口仍由装配层拆成多次请求，故 num_images 固定 1。
 * 不发参考图。扩写、安全检查、jpeg 用文档默认。
 */
export function buildMossImageFalPayload(params: {
    prompt: string;
    imageSize: MossImageFalImageSize;
    numInferenceSteps: number;
    guidanceScale: number;
    syncMode: boolean;
    seed?: number;
}): Record<string, unknown> {
    return {
        prompt: params.prompt.trim(),
        image_size: params.imageSize,
        num_inference_steps: params.numInferenceSteps,
        guidance_scale: params.guidanceScale,
        num_images: 1,
        enable_prompt_expansion: true,
        enable_safety_checker: true,
        output_format: 'jpeg',
        sync_mode: params.syncMode,
        ...(params.seed != null ? { seed: params.seed } : {}),
    };
}
