import { getFalPrefix } from '../../utils/falComflyApi';
import {
    GROK_IMAGINE_IMAGE_20_FAL_MAX_REFERENCE_IMAGES,
    clampGrokImagineImage20FalBatch,
    isGrokImagineImage20FalModel,
    resolveGrokImagineImage20FalApiPath,
    resolveGrokImagineImage20FalAspectRatio,
    resolveGrokImagineImage20FalQuality,
    resolveGrokImagineImage20FalResolution,
} from '../../utils/grokImagineImage20Fal';

export { GROK_IMAGINE_IMAGE_20_FAL_MAX_REFERENCE_IMAGES };

export const GROK_IMAGINE_IMAGE_20_FAL_UNREADABLE_IMAGE_ERROR =
    '无法读取参考图，请检查连线或重新上传图片';

export type GrokImagineImage20FalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    quality: string;
    resolution: '1k' | '2k';
    numImages: number;
    syncMode: boolean;
    aspectRatio: string;
};

/**
 * 图生：仅参考条，上限 3。文生不选图。不读节点、不解析 URL。
 * 不与官方 Grok Imagine 2.0 / Grok 视频混用。
 */
export function pickGrokImagineImage20FalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, GROK_IMAGINE_IMAGE_20_FAL_MAX_REFERENCE_IMAGES);
}

/** Grok Imagine Image 2.0 Fal。不写节点、不走 generate()。不与官方 Grok 绘画合并。 */
export function planGrokImagineImage20FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution?: string;
    settings?: Record<string, unknown>;
}): GrokImagineImage20FalRequestPlan | null {
    if (!isGrokImagineImage20FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${resolveGrokImagineImage20FalApiPath(params.isEdit)}`,
        isEdit: params.isEdit,
        quality: resolveGrokImagineImage20FalQuality(settings.grokImageQuality as string),
        resolution: resolveGrokImagineImage20FalResolution(
            (settings.resolution as string | undefined) ?? params.resolution,
        ),
        numImages: clampGrokImagineImage20FalBatch(
            settings.batchSize as number | string | undefined,
            settings.batchCount as number | string | undefined,
        ),
        syncMode: Boolean(settings.falSyncMode ?? false),
        aspectRatio: resolveGrokImagineImage20FalAspectRatio(params.ratio, params.isEdit),
    };
}

/** 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。 */
export function buildGrokImagineImage20FalPayload(params: {
    prompt: string;
    numImages: number;
    aspectRatio: string;
    resolution: '1k' | '2k';
    quality: string;
    syncMode: boolean;
    imageUrls?: string[];
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: params.prompt.trim(),
        num_images: params.numImages,
        aspect_ratio: params.aspectRatio,
        resolution: params.resolution,
        quality: params.quality,
        sync_mode: params.syncMode,
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}
