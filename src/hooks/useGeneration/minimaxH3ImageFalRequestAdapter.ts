import { getFalPrefix } from '../../utils/falComflyApi';
import {
    MINIMAX_H3_IMAGE_FAL_MAX_REFERENCE_IMAGES,
    apiPathForMiniMaxH3ImageFal,
    clampMiniMaxH3ImageFalBatch,
    convertMiniMaxH3ImageFalPromptTags,
    isMiniMaxH3ImageFalModel,
    resolveMiniMaxH3ImageFalHighspeed,
    resolveMiniMaxH3ImageFalImageSize,
    resolveMiniMaxH3ImageFalOutputFormat,
    type MiniMaxH3ImageFalImageSize,
} from '../../utils/minimaxH3ImageFal';

export { MINIMAX_H3_IMAGE_FAL_MAX_REFERENCE_IMAGES };

export const MINIMAX_H3_IMAGE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type MiniMaxH3ImageFalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    highspeed: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    promptExtend: boolean;
    imageSize: MiniMaxH3ImageFalImageSize;
};

/**
 * 图生：仅参考条，上限 16。文生不选图。不读节点、不解析 URL。
 * 不与 MiniMax H3 Max 视频 / Banana Fal 混用。
 */
export function pickMiniMaxH3ImageFalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, MINIMAX_H3_IMAGE_FAL_MAX_REFERENCE_IMAGES);
}

/** MiniMax H3 Image Fal。不写节点、不走 generate()。不与 H3 Max 视频合并。 */
export function planMiniMaxH3ImageFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution?: string;
    settings?: Record<string, unknown>;
}): MiniMaxH3ImageFalRequestPlan | null {
    if (!isMiniMaxH3ImageFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const highspeed = resolveMiniMaxH3ImageFalHighspeed(settings);
    const falApiPath = apiPathForMiniMaxH3ImageFal(params.isEdit, highspeed);
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${falApiPath}`,
        isEdit: params.isEdit,
        highspeed,
        outputFormat: resolveMiniMaxH3ImageFalOutputFormat(settings.gptImageOutputFormat as string | undefined),
        numImages: clampMiniMaxH3ImageFalBatch(
            settings.batchSize as number | string | undefined,
            settings.batchCount as number | string | undefined,
        ),
        syncMode: Boolean(settings.falSyncMode ?? false),
        promptExtend: settings.promptExtend !== false,
        imageSize: resolveMiniMaxH3ImageFalImageSize(
            params.ratio,
            (settings.resolution as string | undefined) ?? params.resolution,
            params.isEdit,
        ),
    };
}

/**
 * 仅组 Fal JSON。参考图 URL / 失败写回仍由装配层处理。
 * 文生发 enable_prompt_expansion；图生不发该字段。Auto 图生 image_size=auto。
 */
export function buildMiniMaxH3ImageFalPayload(params: {
    prompt: string;
    numImages: number;
    outputFormat: string;
    syncMode: boolean;
    promptExtend: boolean;
    imageSize: MiniMaxH3ImageFalImageSize;
    imageUrls?: string[];
}): Record<string, unknown> {
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: convertMiniMaxH3ImageFalPromptTags(params.prompt.trim()),
        num_images: params.numImages,
        output_format: params.outputFormat,
        sync_mode: params.syncMode,
        image_size: params.imageSize,
        ...(isEdit ? { image_urls: params.imageUrls } : { enable_prompt_expansion: params.promptExtend }),
    };
}
