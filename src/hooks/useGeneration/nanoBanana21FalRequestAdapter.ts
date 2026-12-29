import { getFalPrefix } from '../../utils/falComflyApi';
import {
    resolveFalEnableWebSearch,
    resolveFalSafetyTolerance,
    type FalSafetyTolerance,
} from '../../utils/falNanoBananaCommon';
import {
    NANO_BANANA_21_FAL_API_PATH,
    NANO_BANANA_21_FAL_EDIT_API_PATH,
    NANO_BANANA_21_FAL_THINKING_LEVEL,
    isGeminiNanoBanana21FalModel,
    resolveGeminiNanoBanana21FalAspectRatio,
    resolveGeminiNanoBanana21FalResolution,
} from '../../utils/nanoBanana21Fal';

export const GEMINI_NANO_BANANA_21_FAL_MAX_BATCH = 4;
export const GEMINI_NANO_BANANA_21_FAL_UNREADABLE_IMAGE_ERROR =
    '无法读取参考图，请检查连线或重新上传图片';

export type GeminiNanoBanana21FalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    enableWebSearch: boolean;
    safetyTolerance: FalSafetyTolerance;
    resolution: '1K' | '2K' | '4K';
    aspectRatio: string;
    thinkingLevel: typeof NANO_BANANA_21_FAL_THINKING_LEVEL;
};

function clampGeminiNanoBanana21FalBatch(settings?: Record<string, unknown>): number {
    return Math.min(
        GEMINI_NANO_BANANA_21_FAL_MAX_BATCH,
        Math.max(1, Number(settings?.batchSize ?? settings?.batchCount ?? 1)),
    );
}

/**
 * 图生：取整条参考条。文生不选图。不读节点、不解析 URL。
 * 不与 Pro / Flash / Lite / 基础版 Nano Banana Fal 混用。
 */
export function pickGeminiNanoBanana21FalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice();
}

/** Nano Banana 2.1 Fal。无参考图走文生，有参考图走 edit。不写节点、不走 generate()。 */
export function planGeminiNanoBanana21FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution: string;
    settings?: Record<string, unknown>;
}): GeminiNanoBanana21FalRequestPlan | null {
    if (!isGeminiNanoBanana21FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = params.isEdit ? NANO_BANANA_21_FAL_EDIT_API_PATH : NANO_BANANA_21_FAL_API_PATH;
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        outputFormat: String(settings.gptImageOutputFormat || 'png').toLowerCase(),
        numImages: clampGeminiNanoBanana21FalBatch(settings),
        syncMode: Boolean(settings.falSyncMode ?? false),
        enableWebSearch: resolveFalEnableWebSearch(settings.falEnableWebSearch),
        safetyTolerance: resolveFalSafetyTolerance(settings.falSafetyTolerance),
        resolution: resolveGeminiNanoBanana21FalResolution(params.resolution),
        aspectRatio: resolveGeminiNanoBanana21FalAspectRatio(params.ratio),
        thinkingLevel: NANO_BANANA_21_FAL_THINKING_LEVEL,
    };
}

/** 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。固定 limit_generations=true、thinking_level=medium。 */
export function buildGeminiNanoBanana21FalPayload(params: {
    prompt: string;
    numImages: number;
    aspectRatio: string;
    outputFormat: string;
    resolution: string;
    safetyTolerance: string;
    syncMode: boolean;
    enableWebSearch: boolean;
    thinkingLevel: string;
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
        thinking_level: params.thinkingLevel,
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
