import { getFalPrefix } from '../../utils/falComflyApi';
import {
    Z_IMAGE_TURBO_FAL_API_PATH,
    Z_IMAGE_TURBO_FAL_DEFAULT_STEPS,
    isZImageTurboFalModel,
    resolveZImageTurboFalImageSize,
    resolveZImageTurboFalSeed,
    type ZImageTurboFalImageSize,
} from '../../utils/zImageTurboFal';

export type ZImageTurboFalRequestPlan = {
    endpoint: string;
    imageSize: ZImageTurboFalImageSize;
    numInferenceSteps: number;
    syncMode: boolean;
    seed?: number;
};

/**
 * Z-Image Turbo Fal `fal-ai/z-image/turbo`。仅文生图。
 * 不写节点、不走 generate()。不与官方 z-image-official 合并。
 */
export function planZImageTurboFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    ratio: string;
    settings?: Record<string, unknown>;
}): ZImageTurboFalRequestPlan | null {
    if (!isZImageTurboFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${Z_IMAGE_TURBO_FAL_API_PATH}`,
        imageSize: resolveZImageTurboFalImageSize(params.ratio),
        numInferenceSteps: Z_IMAGE_TURBO_FAL_DEFAULT_STEPS,
        syncMode: Boolean(settings.falSyncMode ?? false),
        seed: resolveZImageTurboFalSeed(settings.seed),
    };
}

/**
 * 仅组 Fal JSON。画布批量窗口仍由装配层拆成多次请求，故 num_images 固定 1。
 * 不发参考图 / Banana 专用字段。
 */
export function buildZImageTurboFalPayload(params: {
    prompt: string;
    imageSize: ZImageTurboFalImageSize;
    numInferenceSteps: number;
    syncMode: boolean;
    seed?: number;
}): Record<string, unknown> {
    return {
        prompt: params.prompt.trim(),
        image_size: params.imageSize,
        num_inference_steps: params.numInferenceSteps,
        num_images: 1,
        enable_safety_checker: true,
        output_format: 'png',
        acceleration: 'regular',
        enable_prompt_expansion: false,
        sync_mode: params.syncMode,
        ...(params.seed != null ? { seed: params.seed } : {}),
    };
}
