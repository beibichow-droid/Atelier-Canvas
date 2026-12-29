import { getFalPrefix } from '../../utils/falComflyApi';
import {
    resolveFalEnableWebSearch,
    resolveFalSafetyTolerance,
    type FalSafetyTolerance,
} from '../../utils/falNanoBananaCommon';
import {
    NANO_BANANA_2_FLASH_FAL_API_PATH,
    NANO_BANANA_2_FLASH_FAL_EDIT_API_PATH,
    isGemini31FlashImageFalModel,
    resolveGemini31FlashImageFalAspectRatio,
    resolveGemini31FlashImageFalResolution,
} from '../../utils/nanoBanana2FlashFal';

export const GEMINI_31_FLASH_IMAGE_FAL_MAX_BATCH = 4;
export const GEMINI_31_FLASH_IMAGE_FAL_UNREADABLE_IMAGE_ERROR =
    '无法读取参考图，请检查连线或重新上传图片';

export type Gemini31FlashImageFalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    enableWebSearch: boolean;
    safetyTolerance: FalSafetyTolerance;
    resolution: '0.5K' | '1K' | '2K' | '4K';
    aspectRatio: string;
};

function clampGemini31FlashImageFalBatch(settings?: Record<string, unknown>): number {
    return Math.min(
        GEMINI_31_FLASH_IMAGE_FAL_MAX_BATCH,
        Math.max(1, Number(settings?.batchSize ?? settings?.batchCount ?? 1)),
    );
}

/**
 * 图生：取整条参考条。文生不选图。不读节点、不解析 URL。
 * 不与 Nano Banana Pro Fal / 基础版 Nano Banana Fal 混用。
 */
export function pickGemini31FlashImageFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice();
}

/** Gemini 3.1 Flash Image Fal `fal-ai/nano-banana-2`。不写节点、不走 generate()。不与 Pro / 基础版合并。 */
export function planGemini31FlashImageFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution: string;
    settings?: Record<string, unknown>;
}): Gemini31FlashImageFalRequestPlan | null {
    if (!isGemini31FlashImageFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = params.isEdit
        ? NANO_BANANA_2_FLASH_FAL_EDIT_API_PATH
        : NANO_BANANA_2_FLASH_FAL_API_PATH;
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        outputFormat: String(settings.gptImageOutputFormat || 'png').toLowerCase(),
        numImages: clampGemini31FlashImageFalBatch(settings),
        syncMode: Boolean(settings.falSyncMode ?? false),
        enableWebSearch: resolveFalEnableWebSearch(settings.falEnableWebSearch),
        safetyTolerance: resolveFalSafetyTolerance(settings.falSafetyTolerance),
        resolution: resolveGemini31FlashImageFalResolution(params.resolution),
        aspectRatio: resolveGemini31FlashImageFalAspectRatio(params.ratio),
    };
}

/** 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。Flash 固定 limit_generations=true。 */
export function buildGemini31FlashImageFalPayload(params: {
    prompt: string;
    numImages: number;
    aspectRatio: string;
    outputFormat: string;
    resolution: string;
    safetyTolerance: string;
    syncMode: boolean;
    enableWebSearch: boolean;
    imageUrls?: string[];
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: params.prompt.trim(),
        num_images: params.numImages,
        aspect_ratio: params.aspectRatio,
        output_format: params.outputFormat,
        resolution: params.resolution,
        safety_tolerance: params.safetyTolerance,
        sync_mode: params.syncMode,
        limit_generations: true,
        enable_web_search: params.enableWebSearch,
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
