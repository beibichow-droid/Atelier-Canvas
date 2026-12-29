import { getFalPrefix } from '../../utils/falComflyApi';
import {
    resolveFalEnableWebSearch,
    resolveFalSafetyTolerance,
    type FalSafetyTolerance,
} from '../../utils/falNanoBananaCommon';
import {
    NANO_BANANA_2_FAL_API_PATH,
    NANO_BANANA_2_FAL_EDIT_API_PATH,
    isNanoBanana2FalModel,
    resolveNanoBanana2FalAspectRatio,
    resolveNanoBanana2FalResolution,
} from '../../utils/nanoBanana2Fal';

export const NANO_BANANA_2_FAL_MAX_BATCH = 4;
export const NANO_BANANA_2_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type NanoBanana2FalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    enableWebSearch: boolean;
    safetyTolerance: FalSafetyTolerance;
    resolution: '1K' | '2K' | '4K';
    aspectRatio: string | undefined;
};

function clampNanoBanana2FalBatch(settings?: Record<string, unknown>): number {
    return Math.min(
        NANO_BANANA_2_FAL_MAX_BATCH,
        Math.max(1, Number(settings?.batchSize ?? settings?.batchCount ?? 1)),
    );
}

/**
 * 图生：取整条参考条。文生不选图。不读节点、不解析 URL。
 * 不与基础版 Nano Banana Fal / Gemini 3.1 Flash Fal 混用。
 */
export function pickNanoBanana2FalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice();
}

/** Nano Banana Pro Fal `gemini-3-pro-image-preview`。不写节点、不走 generate()。不与 Flash / 基础版合并。 */
export function planNanoBanana2FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution: string;
    settings?: Record<string, unknown>;
}): NanoBanana2FalRequestPlan | null {
    if (!isNanoBanana2FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = params.isEdit ? NANO_BANANA_2_FAL_EDIT_API_PATH : NANO_BANANA_2_FAL_API_PATH;
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        outputFormat: String(settings.gptImageOutputFormat || 'png').toLowerCase(),
        numImages: clampNanoBanana2FalBatch(settings),
        syncMode: Boolean(settings.falSyncMode ?? false),
        enableWebSearch: resolveFalEnableWebSearch(settings.falEnableWebSearch),
        safetyTolerance: resolveFalSafetyTolerance(settings.falSafetyTolerance),
        resolution: resolveNanoBanana2FalResolution(params.resolution),
        aspectRatio: resolveNanoBanana2FalAspectRatio(params.ratio, params.isEdit),
    };
}

/** 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。Pro 固定 limit_generations=false。 */
export function buildNanoBanana2FalPayload(params: {
    prompt: string;
    numImages: number;
    aspectRatio: string | undefined;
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
        limit_generations: false,
        enable_web_search: params.enableWebSearch,
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
