import { getFalPrefix } from '../../utils/falComflyApi';
import {
    SEEDREAM_50_LITE_FAL_API_PATH,
    SEEDREAM_50_LITE_FAL_EDIT_API_PATH,
    SEEDREAM_50_LITE_FAL_MAX_REFERENCE_IMAGES,
    clampSeedream50LiteFalBatch,
    isSeedream50LiteFalModel,
    resolveSeedream50LiteFalImageSize,
    type Seedream50LiteFalImageSize,
} from '../../utils/seedream50LiteFal';

export { SEEDREAM_50_LITE_FAL_MAX_REFERENCE_IMAGES };

export const SEEDREAM_50_LITE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Seedream50LiteFalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    numImages: number;
    syncMode: boolean;
    imageSize: Seedream50LiteFalImageSize;
};

/**
 * 图生：仅参考条，上限 10。文生不选图。不读节点、不解析 URL。
 * 不与方舟 / Comfly Seedream 混用。
 */
export function pickSeedream50LiteFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, SEEDREAM_50_LITE_FAL_MAX_REFERENCE_IMAGES);
}

/** Seedream 5.0 Lite Fal。不写节点、不走 generate()。不与方舟 / 中转 Seedream 适配器合并。 */
export function planSeedream50LiteFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution?: string;
    settings?: Record<string, unknown>;
}): Seedream50LiteFalRequestPlan | null {
    if (!isSeedream50LiteFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = params.isEdit ? SEEDREAM_50_LITE_FAL_EDIT_API_PATH : SEEDREAM_50_LITE_FAL_API_PATH;
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        numImages: clampSeedream50LiteFalBatch(
            settings.batchSize as number | string | undefined,
            settings.batchCount as number | string | undefined,
        ),
        syncMode: Boolean(settings.falSyncMode ?? false),
        imageSize: resolveSeedream50LiteFalImageSize(
            params.ratio,
            (settings.resolution as string | undefined) ?? params.resolution,
            params.isEdit,
        ),
    };
}

/**
 * 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。
 * 不发 Banana / Qwen 专用字段；max_images 固定 1，避免一次请求冒出额外图。
 */
export function buildSeedream50LiteFalPayload(params: {
    prompt: string;
    numImages: number;
    syncMode: boolean;
    imageSize: Seedream50LiteFalImageSize;
    imageUrls?: string[];
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: params.prompt.trim(),
        image_size: params.imageSize,
        num_images: params.numImages,
        max_images: 1,
        sync_mode: params.syncMode,
        enable_safety_checker: true,
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
