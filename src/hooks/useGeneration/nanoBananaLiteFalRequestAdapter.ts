import { getFalPrefix } from '../../utils/falComflyApi';
import { resolveFalSafetyTolerance, type FalSafetyTolerance } from '../../utils/falNanoBananaCommon';
import {
    NANO_BANANA_LITE_FAL_API_PATH,
    NANO_BANANA_LITE_FAL_EDIT_API_PATH,
    isGemini31FlashLiteImageFalModel,
    resolveGemini31FlashLiteImageFalAspectRatio,
} from '../../utils/nanoBananaLiteFal';

export const GEMINI_31_FLASH_LITE_IMAGE_FAL_MAX_BATCH = 4;
export const GEMINI_31_FLASH_LITE_IMAGE_FAL_UNREADABLE_IMAGE_ERROR =
    '无法读取参考图，请检查连线或重新上传图片';

export type Gemini31FlashLiteImageFalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    safetyTolerance: FalSafetyTolerance;
    aspectRatio: string;
};

function clampGemini31FlashLiteImageFalBatch(settings?: Record<string, unknown>): number {
    return Math.min(
        GEMINI_31_FLASH_LITE_IMAGE_FAL_MAX_BATCH,
        Math.max(1, Number(settings?.batchSize ?? settings?.batchCount ?? 1)),
    );
}

/**
 * 图生：取整条参考条。文生不选图。不读节点、不解析 URL。
 * 不与 Pro / Flash / 基础版 Nano Banana Fal 混用。
 */
export function pickGemini31FlashLiteImageFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice();
}

/** Nano Banana 2 Lite Fal `google/nano-banana-2-lite`。不写节点、不走 generate()。不与 Pro / Flash / 基础版合并。 */
export function planGemini31FlashLiteImageFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    settings?: Record<string, unknown>;
}): Gemini31FlashLiteImageFalRequestPlan | null {
    if (!isGemini31FlashLiteImageFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = params.isEdit ? NANO_BANANA_LITE_FAL_EDIT_API_PATH : NANO_BANANA_LITE_FAL_API_PATH;
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        outputFormat: String(settings.gptImageOutputFormat || 'png').toLowerCase(),
        numImages: clampGemini31FlashLiteImageFalBatch(settings),
        syncMode: Boolean(settings.falSyncMode ?? false),
        safetyTolerance: resolveFalSafetyTolerance(settings.falSafetyTolerance),
        aspectRatio: resolveGemini31FlashLiteImageFalAspectRatio(params.ratio),
    };
}

/**
 * 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。
 * Lite 输出固定 1K，不发清晰度或联网字段；limit_generations=true。
 */
export function buildGemini31FlashLiteImageFalPayload(params: {
    prompt: string;
    numImages: number;
    aspectRatio: string;
    outputFormat: string;
    safetyTolerance: string;
    syncMode: boolean;
    imageUrls?: string[];
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: params.prompt.trim(),
        num_images: params.numImages,
        aspect_ratio: params.aspectRatio,
        output_format: params.outputFormat,
        safety_tolerance: params.safetyTolerance,
        sync_mode: params.syncMode,
        limit_generations: true,
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
