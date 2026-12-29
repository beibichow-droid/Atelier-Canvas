import { mapSeedream55Background } from '../../config/api.constants';
import { getFalPrefix } from '../../utils/falComflyApi';
import {
    SEEDREAM_55_FAL_MAX_REFERENCE_IMAGES,
    clampSeedream55FalBatch,
    isSeedream55FalModel,
    resolveSeedream55FalApiPath,
    resolveSeedream55FalImageSize,
    type Seedream55FalImageSize,
} from '../../utils/seedream55Fal';

export { SEEDREAM_55_FAL_MAX_REFERENCE_IMAGES };

export const SEEDREAM_55_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Seedream55FalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    numImages: number;
    syncMode: boolean;
    imageSize: Seedream55FalImageSize;
};

/**
 * 图生：仅参考条，上限 10。文生不选图。不读节点、不解析 URL。
 * 不与方舟 / Comfly Seedream / 5.0 Fal 混用。
 */
export function pickSeedream55FalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, SEEDREAM_55_FAL_MAX_REFERENCE_IMAGES);
}

/** Seedream 5.5 Fal。不写节点、不走 generate()。不与方舟 / 中转 Seedream 适配器合并。 */
export function planSeedream55FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution?: string;
    settings?: Record<string, unknown>;
}): Seedream55FalRequestPlan | null {
    if (!isSeedream55FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${resolveSeedream55FalApiPath(params.isEdit)}`,
        isEdit: params.isEdit,
        numImages: clampSeedream55FalBatch(
            settings.batchSize as number | string | undefined,
            settings.batchCount as number | string | undefined,
        ),
        syncMode: Boolean(settings.falSyncMode ?? false),
        imageSize: resolveSeedream55FalImageSize(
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
export function buildSeedream55FalPayload(params: {
    prompt: string;
    numImages: number;
    syncMode: boolean;
    imageSize: Seedream55FalImageSize;
    imageUrls?: string[];
    seedreamBackground?: unknown;
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: params.prompt.trim(),
        image_size: params.imageSize,
        num_images: params.numImages,
        max_images: 1,
        sync_mode: params.syncMode,
        enable_safety_checker: true,
        output_format: 'png',
        background: mapSeedream55Background(params.seedreamBackground),
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
