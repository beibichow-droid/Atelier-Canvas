import { getFalPrefix } from '../../utils/falComflyApi';
import {
    KLING_V4_IMAGE_FAL_MAX_REFERENCE_IMAGES,
    apiPathForKlingV4ImageFal,
    clampKlingV4ImageFalBatch,
    convertKlingV4ImageFalPromptTags,
    isKlingV4ImageFalModel,
    resolveKlingV4ImageFalAspectRatio,
    resolveKlingV4ImageFalResolution,
    resolveKlingV4ImageFalResultType,
    resolveKlingV4ImageFalSeriesAmount,
    type KlingV4ImageFalResolution,
    type KlingV4ImageFalResultType,
} from '../../utils/klingV4ImageFal';

export { KLING_V4_IMAGE_FAL_MAX_REFERENCE_IMAGES };

export const KLING_V4_IMAGE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type KlingV4ImageFalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    resultType: KlingV4ImageFalResultType;
    numImages: number;
    seriesAmount: 'auto' | number;
    resolution: KlingV4ImageFalResolution;
    aspectRatio: string;
    syncMode: boolean;
};

/** 图生：仅参考条，上限 10。文生不选图。不读节点、不解析 URL。 */
export function pickKlingV4ImageFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, KLING_V4_IMAGE_FAL_MAX_REFERENCE_IMAGES);
}

/** Kling Image V4 Fal（text-to-image / image-to-image）。不写节点、不走 generate()。 */
export function planKlingV4ImageFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution?: string;
    settings?: Record<string, unknown>;
}): KlingV4ImageFalRequestPlan | null {
    if (!isKlingV4ImageFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = apiPathForKlingV4ImageFal(params.isEdit);
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        resultType: resolveKlingV4ImageFalResultType(settings.klingV4ImageResultType),
        numImages: clampKlingV4ImageFalBatch(
            settings.batchSize as number | string | undefined,
            settings.batchCount as number | string | undefined,
        ),
        seriesAmount: resolveKlingV4ImageFalSeriesAmount(settings.klingV4ImageSeriesAmount),
        resolution: resolveKlingV4ImageFalResolution(
            (settings.resolution as string | undefined) ?? params.resolution,
        ),
        aspectRatio: resolveKlingV4ImageFalAspectRatio(params.ratio),
        syncMode: Boolean(settings.falSyncMode ?? false),
    };
}

/**
 * 仅组 Fal JSON（严格遵循 kling/v4/text-to-image 与 kling/v4/image-to-image schema）：
 * - single：发 num_images（1-9）
 * - series：发 series_amount（2-10 或 'auto'）
 * - 图生：附带 image_urls（1-10）
 */
export function buildKlingV4ImageFalPayload(params: {
    prompt: string;
    resultType: KlingV4ImageFalResultType;
    numImages: number;
    seriesAmount: 'auto' | number;
    resolution: KlingV4ImageFalResolution;
    aspectRatio: string;
    syncMode: boolean;
    imageUrls?: string[];
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: convertKlingV4ImageFalPromptTags(params.prompt.trim()),
        result_type: params.resultType,
        ...(params.resultType === 'series'
            ? { series_amount: params.seriesAmount }
            : { num_images: params.numImages }),
        resolution: params.resolution,
        aspect_ratio: params.aspectRatio,
        sync_mode: params.syncMode,
        ...(isEdit ? { image_urls: params.imageUrls!.slice(0, KLING_V4_IMAGE_FAL_MAX_REFERENCE_IMAGES) } : {}),
    };
}
