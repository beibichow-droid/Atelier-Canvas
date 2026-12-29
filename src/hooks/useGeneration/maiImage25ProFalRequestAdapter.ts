import { getFalPrefix } from '../../utils/falComflyApi';
import {
    MAI_IMAGE_25_PRO_FAL_API_PATH,
    MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH,
    MAI_IMAGE_25_PRO_FAL_MAX_REFERENCE_IMAGES,
    clampMaiImage25ProFalBatch,
    isMaiImage25ProFalModel,
    pickMaiImage25ProFalRatio,
    resolveMaiImage25ProFalAspectRatio,
} from '../../utils/maiImage25ProFal';

export { MAI_IMAGE_25_PRO_FAL_MAX_REFERENCE_IMAGES };

export const MAI_IMAGE_25_PRO_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type MaiImage25ProFalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    aspectRatio: string;
};

/**
 * 图生：仅参考条，上限 1。文生不选图。不读节点、不解析 URL。
 * 不与 Muse / Banana / GPT Image Fal 混用。
 */
export function pickMaiImage25ProFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, MAI_IMAGE_25_PRO_FAL_MAX_REFERENCE_IMAGES);
}

/** MAI Image 2.5 Pro Fal。不写节点、不走 generate()。不与 Muse / Banana Fal 合并。 */
export function planMaiImage25ProFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    settings?: Record<string, unknown>;
}): MaiImage25ProFalRequestPlan | null {
    if (!isMaiImage25ProFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const falApiPath = params.isEdit ? MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH : MAI_IMAGE_25_PRO_FAL_API_PATH;
    const ratioUi = pickMaiImage25ProFalRatio(
        params.ratio,
        settings.ratio as string | undefined,
        settings.aspectRatio as string | undefined,
    );
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        outputFormat: String(settings.gptImageOutputFormat || 'png').toLowerCase(),
        numImages: clampMaiImage25ProFalBatch(
            settings.batchSize as number | string | undefined,
            settings.batchCount as number | string | undefined,
        ),
        syncMode: Boolean(settings.falSyncMode ?? false),
        aspectRatio: resolveMaiImage25ProFalAspectRatio(ratioUi),
    };
}

/**
 * 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。
 * Auto 发送 aspect_ratio=auto；编辑发单张 image_url，不发 image_urls。
 */
export function buildMaiImage25ProFalPayload(params: {
    prompt: string;
    numImages: number;
    outputFormat: string;
    syncMode: boolean;
    aspectRatio: string;
    imageUrls?: string[];
}): Record<string, unknown> {
    const imageUrl = String(params.imageUrls?.[0] || '').trim();
    const isEdit = Boolean(imageUrl);
    return {
        prompt: params.prompt.trim(),
        num_images: params.numImages,
        aspect_ratio: params.aspectRatio,
        output_format: params.outputFormat,
        sync_mode: params.syncMode,
        ...(isEdit ? { image_url: imageUrl } : {}),
    };
}
