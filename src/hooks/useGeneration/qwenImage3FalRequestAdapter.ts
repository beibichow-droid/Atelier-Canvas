import { getFalPrefix } from '../../utils/falComflyApi';
import {
    QWEN_IMAGE_3_FAL_API_PATH,
    QWEN_IMAGE_3_FAL_EDIT_API_PATH,
    QWEN_IMAGE_3_FAL_MAX_REFERENCE_IMAGES,
    clampQwenImage3FalBatch,
    isQwenImage3FalModel,
    resolveQwenImage3FalImageSize,
    resolveQwenImage3FalOutputFormat,
    resolveQwenImage3FalSeed,
    type QwenImage3FalImageSize,
} from '../../utils/qwenImage3Fal';

export { QWEN_IMAGE_3_FAL_MAX_REFERENCE_IMAGES };

export const QWEN_IMAGE_3_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type QwenImage3FalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    promptExtend: boolean;
    imageSize?: QwenImage3FalImageSize;
    seed?: number;
};

/**
 * 图生：仅参考条，上限 3。文生不选图。不读节点、不解析 URL。
 * 不与 Qwen Image Edit / Banana Fal 混用。
 */
export function pickQwenImage3FalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, QWEN_IMAGE_3_FAL_MAX_REFERENCE_IMAGES);
}

/** Qwen Image 3 Fal。不写节点、不走 generate()。不与 qwen-image-edit 合并。 */
export function planQwenImage3FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution?: string;
    settings?: Record<string, unknown>;
}): QwenImage3FalRequestPlan | null {
    if (!isQwenImage3FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = params.isEdit ? QWEN_IMAGE_3_FAL_EDIT_API_PATH : QWEN_IMAGE_3_FAL_API_PATH;
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        outputFormat: resolveQwenImage3FalOutputFormat(settings.gptImageOutputFormat as string | undefined),
        numImages: clampQwenImage3FalBatch(
            settings.batchSize as number | string | undefined,
            settings.batchCount as number | string | undefined,
        ),
        syncMode: Boolean(settings.falSyncMode ?? false),
        promptExtend: settings.promptExtend !== false,
        imageSize: resolveQwenImage3FalImageSize(
            params.ratio,
            (settings.resolution as string | undefined) ?? params.resolution,
            params.isEdit,
        ),
        seed: resolveQwenImage3FalSeed(settings.seed),
    };
}

/**
 * 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。
 * Auto 图生省略 image_size；不发 Banana 专用字段。
 */
export function buildQwenImage3FalPayload(params: {
    prompt: string;
    numImages: number;
    outputFormat: string;
    syncMode: boolean;
    promptExtend: boolean;
    imageSize?: QwenImage3FalImageSize;
    seed?: number;
    imageUrls?: string[];
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: params.prompt.trim(),
        num_images: params.numImages,
        output_format: params.outputFormat,
        sync_mode: params.syncMode,
        enable_prompt_expansion: params.promptExtend,
        ...(params.imageSize != null ? { image_size: params.imageSize } : {}),
        ...(params.seed != null ? { seed: params.seed } : {}),
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
