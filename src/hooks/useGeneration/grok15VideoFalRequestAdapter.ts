import { getFalPrefix } from '../../utils/falComflyApi';
import {
    apiPathForGrok15VideoFalMode,
    clampGrok15VideoFalDuration,
    convertGrokPromptToFal15ImageTags,
    isGrok15VideoFalModel,
    resolveGrok15FalAspectRatio,
    resolveGrok15FalResolution,
    resolveGrok15FalSubmitWorkflowMode,
    resolveGrok15FalWorkflowMode,
    type Grok15VideoFalMode,
} from '../../utils/grokImagineVideo15Fal';
import {
    GROK_15_I2V_DEFAULT_PROMPT,
    GROK_15_I2V_NEED_IMAGE_ERROR,
    GROK_15_MAX_REF_IMAGES,
    GROK_15_T2V_DEFAULT_PROMPT,
    collectGrok15VideoRefs,
    sliceGrok15R2vImages,
} from './grok15VideoRequestAdapter';

export const GROK_15_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const GROK_15_FAL_I2V_NEED_IMAGE_ERROR = GROK_15_I2V_NEED_IMAGE_ERROR;
export const GROK_15_FAL_R2V_NEED_IMAGE_ERROR = '参考视频需要至少 1 张参考图';
export { collectGrok15VideoRefs, sliceGrok15R2vImages };

export type Grok15VideoFalRequestPlan = {
    requestedMode: Grok15VideoFalMode;
    mode: Grok15VideoFalMode;
    endpoint: string;
    grokRefCount: number;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: '480p' | '720p' | '1080p';
    promotedFromI2v: boolean;
};

/** Fal 路径与夹取。不写节点、不走 generate()。不并官方 Grok 1.5 / Grok 3 Fal。 */
export function planGrok15VideoFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    imageCount: number;
    resolution?: string;
}): Grok15VideoFalRequestPlan | null {
    if (!isGrok15VideoFalModel(params.currentModel)) return null;
    const grokRefCount = Math.min(params.imageCount, GROK_15_MAX_REF_IMAGES);
    const requestedMode = resolveGrok15FalWorkflowMode(params.settings, grokRefCount);
    const mode = resolveGrok15FalSubmitWorkflowMode(requestedMode, grokRefCount);
    const durationInt = parseInt(String(params.durationNum), 10);
    return {
        requestedMode,
        mode,
        grokRefCount,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForGrok15VideoFalMode(mode)}`,
        durationSec: clampGrok15VideoFalDuration(durationInt),
        aspectRatio: resolveGrok15FalAspectRatio(params.ratio),
        resolutionStr: resolveGrok15FalResolution(
            params.resolution ?? params.settings?.resolution,
            mode,
        ),
        promotedFromI2v: mode !== requestedMode,
    };
}

export function resolveGrok15VideoFalPrompt(params: {
    prompt: string;
    grokRefCount: number;
    mode: Grok15VideoFalMode;
}): string {
    const tagged = convertGrokPromptToFal15ImageTags(params.prompt || '');
    if (String(tagged || '').trim()) return tagged;
    if (params.mode === 'r2v' && params.grokRefCount > 0) {
        return `${Array.from({ length: params.grokRefCount }, (_, i) => `<IMAGE_${i}>`).join(' ')} `;
    }
    if (params.mode === 'i2v') return GROK_15_I2V_DEFAULT_PROMPT;
    return GROK_15_T2V_DEFAULT_PROMPT;
}

/**
 * 仅组 Fal JSON。图读取失败写回仍由装配层处理。
 * i2v 不传 aspect_ratio（Fal 1.5 图生 schema 无此字段）。
 */
export function buildGrok15VideoFalPayload(params: {
    prompt: string;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: string;
    mode: Grok15VideoFalMode;
    grokRefCount?: number;
    imageUrl?: string;
    referenceImageUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: resolveGrok15VideoFalPrompt({
            prompt: params.prompt,
            grokRefCount: params.grokRefCount ?? params.referenceImageUrls?.length ?? 0,
            mode: params.mode,
        }),
        duration: params.durationSec,
        resolution: params.resolutionStr,
    };
    if (params.mode === 't2v' || params.mode === 'r2v') {
        falPayload.aspect_ratio = params.aspectRatio;
    }
    if (params.mode === 'i2v' && params.imageUrl) {
        falPayload.image_url = params.imageUrl;
    } else if (params.mode === 'r2v' && params.referenceImageUrls?.length) {
        falPayload.reference_image_urls = params.referenceImageUrls;
    }
    return falPayload;
}

/**
 * i2v 用参考条第一张；r2v 最多 7 张；文生不选图。
 * 不读节点、不上传。不与官方 Grok 1.5 / Grok 3 Fal 混用。
 */
export function pickGrok15FalSourceImages(params: {
    mode: Grok15VideoFalMode;
    imageRefs: string[];
}): string[] {
    if (params.mode === 'i2v') return params.imageRefs.slice(0, 1);
    if (params.mode === 'r2v') return sliceGrok15R2vImages(params.imageRefs);
    return [];
}
