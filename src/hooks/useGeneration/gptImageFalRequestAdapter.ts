import { getFalPrefix } from '../../utils/falComflyApi';
import {
    GPT_IMAGE_25_FAL_MAX_BATCH,
    GPT_IMAGE_25_FAL_MAX_REFERENCE_IMAGES,
    isAnyGptImageFalModel,
    isGptImage25FalModel,
    maskBase64ToFalMaskUrl,
    resolveGptImage2FalApiImageSize,
    resolveGptImageFalApiPath,
    resolveGptImageFalBackground,
    resolveGptImageFalQuality,
    type GptImage2FalApiImageSize,
} from '../../utils/gptImage2Fal';

export const GPT_IMAGE_FAL_DEFAULT_MAX_BATCH = 4;
export const GPT_IMAGE_FAL_DEFAULT_MAX_REFERENCE_IMAGES = 16;
export const GPT_IMAGE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type GptImageFalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    quality: string;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    background?: string;
    imageSize: GptImage2FalApiImageSize;
};

export function maxGptImageFalReferenceImages(currentModel: string): number {
    return isGptImage25FalModel(currentModel)
        ? GPT_IMAGE_25_FAL_MAX_REFERENCE_IMAGES
        : GPT_IMAGE_FAL_DEFAULT_MAX_REFERENCE_IMAGES;
}

/**
 * 图生：仅参考条，上限走 maxGptImageFalReferenceImages（2.6 / 2.5 / 2.0）。
 * 文生不选图。不读节点、不解析 URL。不与官方 GPT Image 混用。
 */
export function pickGptImageFalSourceImages(params: {
    currentModel: string;
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, maxGptImageFalReferenceImages(params.currentModel));
}

function clampGptImageFalBatch(currentModel: string, settings?: Record<string, unknown>): number {
    const maxBatch = isGptImage25FalModel(currentModel)
        ? GPT_IMAGE_25_FAL_MAX_BATCH
        : GPT_IMAGE_FAL_DEFAULT_MAX_BATCH;
    return Math.min(
        maxBatch,
        Math.max(1, Number(settings?.batchSize ?? settings?.batchCount ?? 1)),
    );
}

/** GPT Image 2 / 2.5 / 2.6 Fal。不写节点、不走 generate()。不与官方 GPT Image 合并。 */
export function planGptImageFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    settings?: Record<string, unknown>;
}): GptImageFalRequestPlan | null {
    if (!isAnyGptImageFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const isGpt25 = isGptImage25FalModel(params.currentModel);
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${resolveGptImageFalApiPath(params.currentModel, params.isEdit)}`,
        isEdit: params.isEdit,
        quality: resolveGptImageFalQuality(params.currentModel, settings.gptImageQuality as string),
        outputFormat: String(settings.gptImageOutputFormat || 'png'),
        numImages: clampGptImageFalBatch(params.currentModel, settings),
        syncMode: Boolean(settings.falSyncMode ?? false),
        background: resolveGptImageFalBackground(
            params.currentModel,
            settings.gptImageBackground as string,
        ),
        imageSize: resolveGptImage2FalApiImageSize(settings, {
            isEdit: params.isEdit,
            allowAutoT2i: isGpt25,
        }),
    };
}

/** 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。 */
export function buildGptImageFalPayload(params: {
    prompt: string;
    imageSize: GptImage2FalApiImageSize;
    quality: string;
    numImages: number;
    outputFormat: string;
    syncMode: boolean;
    background?: string;
    imageUrls?: string[];
    maskBase64?: string;
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    const payload: Record<string, unknown> = {
        prompt: params.prompt.trim(),
        image_size: params.imageSize,
        quality: params.quality,
        num_images: params.numImages,
        output_format: params.outputFormat,
        sync_mode: params.syncMode,
        ...(params.background ? { background: params.background } : {}),
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
    if (isEdit && params.maskBase64) {
        const maskUrl = maskBase64ToFalMaskUrl(params.maskBase64);
        if (maskUrl) payload.mask_url = maskUrl;
    }
    return payload;
}
