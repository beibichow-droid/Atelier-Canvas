import { getFalPrefix } from '../../utils/falComflyApi';
import {
    MUSE_IMAGE_FAL_API_PATH,
    MUSE_IMAGE_FAL_EDIT_API_PATH,
    MUSE_IMAGE_FAL_MAX_BATCH,
    MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES,
    isMuseImageFalModel,
    resolveMuseImageFalAspectRatio,
} from '../../utils/museImageFal';

export { MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES };

export const MUSE_IMAGE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type MuseImageFalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    aspectRatio?: string;
};

function clampMuseImageFalBatch(settings?: Record<string, unknown>): number {
    return Math.min(
        MUSE_IMAGE_FAL_MAX_BATCH,
        Math.max(1, Number(settings?.batchSize ?? settings?.batchCount ?? 1)),
    );
}

/**
 * 图生：仅参考条，上限 MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES。
 * 文生不选图。不读节点、不解析 URL。不与 Banana Fal 混用。
 */
export function pickMuseImageFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES);
}

/** Muse Image Fal `meta/muse-image`。不写节点、不走 generate()。不与 Banana / 官方 GPT Image 合并。 */
export function planMuseImageFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    settings?: Record<string, unknown>;
}): MuseImageFalRequestPlan | null {
    if (!isMuseImageFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = params.isEdit ? MUSE_IMAGE_FAL_EDIT_API_PATH : MUSE_IMAGE_FAL_API_PATH;
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        outputFormat: String(settings.gptImageOutputFormat || 'png').toLowerCase(),
        numImages: clampMuseImageFalBatch(settings),
        syncMode: Boolean(settings.falSyncMode ?? false),
        aspectRatio: resolveMuseImageFalAspectRatio(params.ratio),
    };
}

/**
 * 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。
 * Auto 省略 aspect_ratio；不发 safety / web_search / limit_generations。
 */
export function buildMuseImageFalPayload(params: {
    prompt: string;
    numImages: number;
    outputFormat: string;
    syncMode: boolean;
    aspectRatio?: string;
    imageUrls?: string[];
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: params.prompt.trim(),
        num_images: params.numImages,
        output_format: params.outputFormat,
        sync_mode: params.syncMode,
        ...(params.aspectRatio ? { aspect_ratio: params.aspectRatio } : {}),
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
