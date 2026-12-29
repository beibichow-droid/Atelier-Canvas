import { getFalPrefix } from '../../utils/falComflyApi';
import {
    resolveFalEnableWebSearch,
    resolveFalSafetyTolerance,
    type FalSafetyTolerance,
} from '../../utils/falNanoBananaCommon';
import {
    NANO_BANANA_3_FAL_API_PATH,
    NANO_BANANA_3_FAL_EDIT_API_PATH,
    NANO_BANANA_3_FAL_VIDEO_TO_IMAGE_API_PATH,
    NANO_BANANA_3_FAL_SVG_LAYERING_API_PATH,
    NANO_BANANA_3_FAL_MAX_BATCH,
    NANO_BANANA_3_FAL_MAX_REFERENCES,
    isNanoBanana3FalModel,
    resolveNanoBanana3FalAspectRatio,
    resolveNanoBanana3FalBackground,
    resolveNanoBanana3FalResolution,
    resolveNanoBanana3FalThinkingLevel,
    type NanoBanana3FalBackground,
    type NanoBanana3FalThinkingLevel,
} from '../../utils/nanoBanana3Fal';

export const NANO_BANANA_3_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const NANO_BANANA_3_FAL_VIDEO_UNREADABLE_ERROR = '无法读取输入视频，请检查连线或重新上传视频';

export type NanoBanana3FalRequestPlan = {
    endpoint: string;
    isEdit: boolean;
    outputFormat: string;
    numImages: number;
    syncMode: boolean;
    enableWebSearch: boolean;
    enableImageSearch: boolean;
    safetyTolerance: FalSafetyTolerance;
    resolution: '1K' | '2K' | '4K' | '8K';
    aspectRatio: string;
    thinkingLevel: NanoBanana3FalThinkingLevel;
    background: NanoBanana3FalBackground;
};

/** 图生：取整条参考条（最多 14 张）。文生不选图。 */
export function pickNanoBanana3FalSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, NANO_BANANA_3_FAL_MAX_REFERENCES);
}

/** Nano Banana 3 Fal。无参考图走文生，有参考图走 edit。 */
export function planNanoBanana3FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    isEdit: boolean;
    ratio: string;
    resolution: string;
    settings?: Record<string, unknown>;
}): NanoBanana3FalRequestPlan | null {
    if (!isNanoBanana3FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const outputFormat = String(settings.gptImageOutputFormat || 'png').toLowerCase();
    let background = resolveNanoBanana3FalBackground(settings.nb3Background);
    // Fal：transparent 仅在 png 下有效
    if (background === 'transparent' && outputFormat !== 'png') background = 'auto';
    const batch = Number(settings.batchSize ?? settings.batchCount ?? 1);
    return {
        endpoint: `${getFalPrefix(params.baseUrl)}/${params.isEdit ? NANO_BANANA_3_FAL_EDIT_API_PATH : NANO_BANANA_3_FAL_API_PATH}`,
        isEdit: params.isEdit,
        outputFormat,
        numImages: Math.min(NANO_BANANA_3_FAL_MAX_BATCH, Math.max(1, Number.isFinite(batch) ? batch : 1)),
        syncMode: Boolean(settings.falSyncMode ?? false),
        enableWebSearch: resolveFalEnableWebSearch(settings.falEnableWebSearch),
        enableImageSearch: Boolean(settings.nb3EnableImageSearch ?? false),
        safetyTolerance: resolveFalSafetyTolerance(settings.falSafetyTolerance),
        resolution: resolveNanoBanana3FalResolution(params.resolution),
        aspectRatio: resolveNanoBanana3FalAspectRatio(params.ratio),
        thinkingLevel: resolveNanoBanana3FalThinkingLevel(settings.nb3ThinkingLevel),
        background,
    };
}

/** 组 Fal JSON。limit_generations 固定 true。 */
export function buildNanoBanana3FalPayload(params: {
    prompt: string;
    plan: NanoBanana3FalRequestPlan;
    imageUrls?: string[];
}): Record<string, unknown> {
    const { plan } = params;
    const isEdit = Boolean(params.imageUrls && params.imageUrls.length > 0);
    return {
        prompt: params.prompt.trim(),
        num_images: plan.numImages,
        aspect_ratio: plan.aspectRatio,
        output_format: plan.outputFormat,
        resolution: plan.resolution,
        background: plan.background,
        safety_tolerance: plan.safetyTolerance,
        sync_mode: plan.syncMode,
        limit_generations: true,
        enable_web_search: plan.enableWebSearch,
        enable_image_search: plan.enableImageSearch,
        thinking_level: plan.thinkingLevel,
        ...(isEdit ? { image_urls: params.imageUrls } : {}),
    };
}

/** video-to-image：把一段视频抽成图像。video_url 必填，image_urls 可选参考。 */
export function buildNanoBanana3FalVideoToImagePayload(params: {
    prompt: string;
    plan: NanoBanana3FalRequestPlan;
    videoUrl: string;
    imageUrls?: string[];
}): Record<string, unknown> {
    const { plan } = params;
    const body: Record<string, unknown> = {
        prompt: params.prompt.trim(),
        video_url: params.videoUrl,
        num_images: plan.numImages,
        aspect_ratio: plan.aspectRatio,
        output_format: plan.outputFormat,
        resolution: plan.resolution,
        safety_tolerance: plan.safetyTolerance,
        sync_mode: plan.syncMode,
        limit_generations: true,
        enable_web_search: plan.enableWebSearch,
        thinking_level: plan.thinkingLevel,
    };
    if (params.imageUrls && params.imageUrls.length > 0) body.image_urls = params.imageUrls;
    return body;
}

export type NanoBanana3FalMode = 'generate' | 'edit' | 'video-to-image' | 'svg-layering';

/** 画布设置「输出分层 SVG」是否开启 */
export function isNanoBanana3FalSvgLayeringEnabled(settings?: Record<string, unknown>): boolean {
    return Boolean(settings?.nb3SvgLayering);
}

/** 按输入选择接口：分层 SVG 开关优先，其次连了视频走 video-to-image，有图走 edit，否则文生 */
export function resolveNanoBanana3FalMode(params: {
    settings?: Record<string, unknown>;
    hasVideo: boolean;
    hasImages: boolean;
}): NanoBanana3FalMode {
    if (isNanoBanana3FalSvgLayeringEnabled(params.settings)) return 'svg-layering';
    if (params.hasVideo) return 'video-to-image';
    return params.hasImages ? 'edit' : 'generate';
}

export function nanoBanana3FalPathForMode(mode: NanoBanana3FalMode): string {
    if (mode === 'svg-layering') return NANO_BANANA_3_FAL_SVG_LAYERING_API_PATH;
    if (mode === 'video-to-image') return NANO_BANANA_3_FAL_VIDEO_TO_IMAGE_API_PATH;
    return mode === 'edit' ? NANO_BANANA_3_FAL_EDIT_API_PATH : NANO_BANANA_3_FAL_API_PATH;
}

/** svg-layering：输出 svg 文件 + PNG 预览。无 num_images / output_format。 */
export function buildNanoBanana3FalSvgLayeringPayload(params: {
    prompt: string;
    plan: NanoBanana3FalRequestPlan;
    imageUrls?: string[];
}): Record<string, unknown> {
    const { plan } = params;
    const body: Record<string, unknown> = {
        prompt: params.prompt.trim(),
        aspect_ratio: plan.aspectRatio,
        resolution: plan.resolution,
        thinking_level: plan.thinkingLevel,
        safety_tolerance: plan.safetyTolerance,
        sync_mode: plan.syncMode,
    };
    if (params.imageUrls && params.imageUrls.length > 0) body.image_urls = params.imageUrls;
    return body;
}
