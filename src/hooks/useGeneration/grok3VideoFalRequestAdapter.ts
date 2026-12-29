import { getFalPrefix } from '../../utils/falComflyApi';
import {
    apiPathForGrok3VideoFalMode,
    appendGrok3VideoFalAspectPrompt,
    clampGrok3VideoFalDuration,
    convertGrokPromptToFalReference,
    isGrok3VideoFalModel,
    resolveGrok3VideoFalAspectRatio,
    resolveGrok3VideoFalMode,
    resolveGrok3VideoFalResolution,
    type Grok3VideoFalMode,
} from '../../utils/grok3VideoFal';

export const GROK3_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const GROK3_FAL_R2V_MIN_IMAGES_ERROR = '参考生视频至少需要 2 张参考图';

export type Grok3VideoFalRequestPlan = {
    mode: Grok3VideoFalMode;
    endpoint: string;
    grokRefCount: number;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: '480p' | '720p';
};

/** Fal 路径与夹取。不写节点、不走 generate()。 */
export function planGrok3VideoFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    refImageCount: number;
    durationNum: string | number;
    ratio: string;
    resolution?: string;
}): Grok3VideoFalRequestPlan | null {
    if (!isGrok3VideoFalModel(params.currentModel)) return null;
    const grokRefCount = Math.min(params.refImageCount, 7);
    const mode = resolveGrok3VideoFalMode(grokRefCount);
    const durationInt = parseInt(String(params.durationNum), 10);
    return {
        mode,
        grokRefCount,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForGrok3VideoFalMode(mode)}`,
        durationSec: clampGrok3VideoFalDuration(mode, durationInt),
        aspectRatio: resolveGrok3VideoFalAspectRatio(params.ratio, mode),
        resolutionStr: resolveGrok3VideoFalResolution(params.resolution),
    };
}

/** 空提示词按 @imgN 占位；r2v 改 @ImageN；非 auto 比例追加画幅约束。 */
export function resolveGrok3VideoFalPrompt(params: {
    prompt: string;
    grokRefCount: number;
    mode: Grok3VideoFalMode;
    aspectRatio: string;
}): string {
    let finalPrompt = (params.prompt || '').trim();
    if (params.grokRefCount > 0 && !finalPrompt) {
        finalPrompt = `${Array.from({ length: params.grokRefCount }, (_, i) => `@img${i + 1}`).join(' ')} `;
    }
    if (params.mode === 'r2v') {
        finalPrompt = convertGrokPromptToFalReference(finalPrompt || params.prompt || '');
    }
    if (params.aspectRatio !== 'auto') {
        finalPrompt = appendGrok3VideoFalAspectPrompt(finalPrompt || params.prompt || '', params.aspectRatio);
    }
    return finalPrompt || params.prompt || ' ';
}

/**
 * 仅组 Fal JSON。参考图读取失败写回仍由装配层处理。
 */
export function buildGrok3VideoFalPayload(params: {
    prompt: string;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: string;
    mode: Grok3VideoFalMode;
    imageUrl?: string;
    referenceImageUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: params.prompt,
        duration: params.durationSec,
        aspect_ratio: params.aspectRatio,
        resolution: params.resolutionStr,
    };
    if (params.mode === 'i2v' && params.imageUrl) {
        falPayload.image_url = params.imageUrl;
    } else if (params.mode === 'r2v' && params.referenceImageUrls?.length) {
        falPayload.reference_image_urls = params.referenceImageUrls;
    }
    return falPayload;
}

/**
 * i2v 用参考条第一张；r2v 最多 7 张；文生不选图。
 * 不读节点、不上传。不与 Sora / Veo Fal 混用。
 */
export function pickGrok3FalSourceImages(params: {
    mode: Grok3VideoFalMode;
    refImages: string[];
}): string[] {
    if (params.mode === 'i2v') return params.refImages.slice(0, 1);
    if (params.mode === 'r2v') return params.refImages.slice(0, 7);
    return [];
}
