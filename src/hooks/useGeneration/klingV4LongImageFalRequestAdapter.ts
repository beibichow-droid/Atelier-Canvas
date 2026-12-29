import { getFalPrefix } from '../../utils/falComflyApi';
import {
    KLING_V4_LONG_IMAGE_FAL_API_PATH,
    KLING_V4_LONG_IMAGE_FAL_MAX_ECOMMERCE_IMAGES,
    KLING_V4_LONG_IMAGE_FAL_MAX_WEBPAGE_IMAGES,
    convertKlingV4LongImageFalPromptTags,
    getKlingV4LongImageFalMaxReferenceImages,
    isKlingV4LongImageFalModel,
    resolveKlingV4LongImageFalLength,
    resolveKlingV4LongImageFalResolution,
    resolveKlingV4LongImageFalSkill,
    resolveKlingV4LongImageFalWebpageRefOrder,
    type KlingV4LongImageFalLength,
    type KlingV4LongImageFalResolution,
    type KlingV4LongImageFalSkill,
    type KlingV4LongImageFalWebpageRefOrder,
} from '../../utils/klingV4LongImageFal';

export {
    KLING_V4_LONG_IMAGE_FAL_MAX_ECOMMERCE_IMAGES,
    KLING_V4_LONG_IMAGE_FAL_MAX_WEBPAGE_IMAGES,
};

export const KLING_V4_LONG_IMAGE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const KLING_V4_LONG_IMAGE_FAL_ECOMMERCE_REQUIRES_IMAGES_ERROR = '电商长图模式需要连接 1–3 张商品参考图';

export type KlingV4LongImageFalRequestPlan = {
    endpoint: string;
    skill: KlingV4LongImageFalSkill;
    length: KlingV4LongImageFalLength;
    resolution: KlingV4LongImageFalResolution;
    refOrder: KlingV4LongImageFalWebpageRefOrder;
    syncMode: boolean;
};

/**
 * 选取参考图：ecommerce 最多 3 张，webpage 最多 2 张。不读节点、不解析 URL。
 */
export function pickKlingV4LongImageFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
    skill?: unknown;
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    const maxCount = getKlingV4LongImageFalMaxReferenceImages(params.skill);
    return params.refImages.slice(0, maxCount);
}

/** Kling V4 Long Image Fal。不写节点、不走 generate()。 */
export function planKlingV4LongImageFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    resolution?: string;
    settings?: Record<string, unknown>;
}): KlingV4LongImageFalRequestPlan | null {
    if (!isKlingV4LongImageFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${KLING_V4_LONG_IMAGE_FAL_API_PATH}`,
        skill: resolveKlingV4LongImageFalSkill(settings.klingLongImageSkill),
        length: resolveKlingV4LongImageFalLength(settings.klingLongImageLength),
        resolution: resolveKlingV4LongImageFalResolution(
            (settings.resolution as string | undefined) ?? params.resolution,
        ),
        refOrder: resolveKlingV4LongImageFalWebpageRefOrder(settings.klingLongImageRefOrder),
        syncMode: Boolean(settings.falSyncMode ?? false),
    };
}

/**
 * 仅组 Fal JSON（严格遵循 kling/v4/long-image schema）：
 * - ecommerce：发 prompt / skill / image_urls / length / resolution / sync_mode；不发 style_image_url / subject_image_url
 * - webpage：发 prompt / skill / resolution / sync_mode，以及可选 style_image_url / subject_image_url；不发 image_urls / length
 */
export function buildKlingV4LongImageFalPayload(params: {
    prompt: string;
    skill: KlingV4LongImageFalSkill;
    length: KlingV4LongImageFalLength;
    resolution: KlingV4LongImageFalResolution;
    syncMode: boolean;
    refOrder?: KlingV4LongImageFalWebpageRefOrder;
    imageUrls?: string[];
}): Record<string, unknown> {
    const refOrder = params.refOrder ?? 'style-subject';
    const prompt = convertKlingV4LongImageFalPromptTags(params.prompt.trim(), params.skill, refOrder);
    const urls = (params.imageUrls || []).map((u) => String(u || '').trim()).filter(Boolean);

    if (params.skill === 'ecommerce') {
        return {
            prompt,
            skill: 'ecommerce',
            image_urls: urls.slice(0, KLING_V4_LONG_IMAGE_FAL_MAX_ECOMMERCE_IMAGES),
            length: params.length,
            resolution: params.resolution,
            sync_mode: params.syncMode,
        };
    }

    const firstUrl = urls[0] || '';
    const secondUrl = urls[1] || '';
    const styleImageUrl = refOrder === 'subject-style' ? secondUrl : firstUrl;
    const subjectImageUrl = refOrder === 'subject-style' ? firstUrl : secondUrl;

    return {
        prompt,
        skill: 'webpage',
        ...(styleImageUrl ? { style_image_url: styleImageUrl } : {}),
        ...(subjectImageUrl ? { subject_image_url: subjectImageUrl } : {}),
        resolution: params.resolution,
        sync_mode: params.syncMode,
    };
}
