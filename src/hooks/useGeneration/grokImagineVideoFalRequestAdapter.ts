import { getFalPrefix } from '../../utils/falComflyApi';
import {
    apiPathForGrokImagineVideoFalMode,
    clampGrokImagineVideoFalDuration,
    convertGrokPromptToFalImagineImageTags,
    grokImagineVideoFalWorkflowNeedsSourceVideo,
    isGrokImagineVideoFalModel,
    resolveGrokImagineVideoFalAspectRatio,
    resolveGrokImagineVideoFalResolution,
    resolveGrokImagineVideoFalSubmitWorkflowMode,
    resolveGrokImagineVideoFalWorkflowMode,
    type GrokImagineVideoFalMode,
} from '../../utils/grokImagineVideoFal';
import {
    GROK_15_EDIT_DEFAULT_PROMPT,
    GROK_15_EDIT_NEED_VIDEO_ERROR,
    GROK_15_EXTEND_DEFAULT_PROMPT,
    GROK_15_EXTEND_NEED_VIDEO_ERROR,
    GROK_15_I2V_DEFAULT_PROMPT,
    GROK_15_I2V_NEED_IMAGE_ERROR,
    GROK_15_MAX_REF_IMAGES,
    GROK_15_T2V_DEFAULT_PROMPT,
    collectGrok15VideoRefs,
    sliceGrok15R2vImages,
} from './grok15VideoRequestAdapter';

export const GROK_IMAGINE_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const GROK_IMAGINE_FAL_UNREADABLE_VIDEO_ERROR = '无法读取源视频，请检查连线或重新上传';
export const GROK_IMAGINE_FAL_I2V_NEED_IMAGE_ERROR = GROK_15_I2V_NEED_IMAGE_ERROR;
export const GROK_IMAGINE_FAL_R2V_NEED_IMAGE_ERROR = '参考视频需要至少 1 张参考图';
export const GROK_IMAGINE_FAL_EDIT_NEED_VIDEO_ERROR = GROK_15_EDIT_NEED_VIDEO_ERROR;
export const GROK_IMAGINE_FAL_EXTEND_NEED_VIDEO_ERROR = GROK_15_EXTEND_NEED_VIDEO_ERROR;
export { collectGrok15VideoRefs, sliceGrok15R2vImages };

export type GrokImagineVideoFalRequestPlan = {
    requestedMode: GrokImagineVideoFalMode;
    mode: GrokImagineVideoFalMode;
    endpoint: string;
    grokRefCount: number;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: 'auto' | '480p' | '720p';
    needsSourceVideo: boolean;
    promotedFromI2v: boolean;
};

/** Fal 路径与夹取。不写节点、不走 generate()。不并官方 Grok 1.5 / Grok 3 Fal。 */
export function planGrokImagineVideoFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    settings?: Record<string, unknown> | null;
    durationNum: string | number;
    ratio: string;
    imageCount: number;
    hasSourceVideo?: boolean;
    resolution?: string;
}): GrokImagineVideoFalRequestPlan | null {
    if (!isGrokImagineVideoFalModel(params.currentModel)) return null;
    const grokRefCount = Math.min(params.imageCount, GROK_15_MAX_REF_IMAGES);
    const requestedMode = resolveGrokImagineVideoFalWorkflowMode(
        params.settings,
        grokRefCount,
        params.hasSourceVideo,
    );
    const mode = resolveGrokImagineVideoFalSubmitWorkflowMode(requestedMode, grokRefCount);
    const durationInt = parseInt(String(params.durationNum), 10);
    return {
        requestedMode,
        mode,
        grokRefCount,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForGrokImagineVideoFalMode(mode)}`,
        durationSec: clampGrokImagineVideoFalDuration(mode, durationInt),
        aspectRatio: resolveGrokImagineVideoFalAspectRatio(params.ratio, mode),
        resolutionStr: resolveGrokImagineVideoFalResolution(
            params.resolution ?? params.settings?.resolution,
            mode,
        ),
        needsSourceVideo: grokImagineVideoFalWorkflowNeedsSourceVideo(mode),
        promotedFromI2v: mode !== requestedMode,
    };
}

export function resolveGrokImagineVideoFalPrompt(params: {
    prompt: string;
    grokRefCount: number;
    mode: GrokImagineVideoFalMode;
}): string {
    const tagged = convertGrokPromptToFalImagineImageTags(params.prompt || '');
    if (String(tagged || '').trim()) return tagged;
    if (params.mode === 'r2v' && params.grokRefCount > 0) {
        return `${Array.from({ length: params.grokRefCount }, (_, i) => `@Image${i + 1}`).join(' ')} `;
    }
    if (params.mode === 'edit') return GROK_15_EDIT_DEFAULT_PROMPT;
    if (params.mode === 'extend') return GROK_15_EXTEND_DEFAULT_PROMPT;
    if (params.mode === 'i2v') return GROK_15_I2V_DEFAULT_PROMPT;
    return GROK_15_T2V_DEFAULT_PROMPT;
}

export function resolveGrokImagineVideoFalSourceVideoError(mode: GrokImagineVideoFalMode): string {
    return mode === 'edit'
        ? GROK_IMAGINE_FAL_EDIT_NEED_VIDEO_ERROR
        : GROK_IMAGINE_FAL_EXTEND_NEED_VIDEO_ERROR;
}

/**
 * 仅组 Fal JSON。图/源视频读取失败写回仍由装配层处理。
 * edit 只发 prompt + video_url + resolution；extend 只发 prompt + video_url + duration。
 */
export function buildGrokImagineVideoFalPayload(params: {
    prompt: string;
    durationSec: number;
    aspectRatio: string;
    resolutionStr: string;
    mode: GrokImagineVideoFalMode;
    grokRefCount?: number;
    imageUrl?: string;
    referenceImageUrls?: string[];
    videoUrl?: string;
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        prompt: resolveGrokImagineVideoFalPrompt({
            prompt: params.prompt,
            grokRefCount: params.grokRefCount ?? params.referenceImageUrls?.length ?? 0,
            mode: params.mode,
        }),
    };
    if (params.mode === 't2v' || params.mode === 'i2v' || params.mode === 'r2v') {
        falPayload.duration = params.durationSec;
        falPayload.resolution = params.resolutionStr;
        falPayload.aspect_ratio = params.aspectRatio;
    } else if (params.mode === 'edit') {
        falPayload.resolution = params.resolutionStr;
    } else if (params.mode === 'extend') {
        falPayload.duration = params.durationSec;
    }
    if (params.mode === 'i2v' && params.imageUrl) {
        falPayload.image_url = params.imageUrl;
    } else if (params.mode === 'r2v' && params.referenceImageUrls?.length) {
        falPayload.reference_image_urls = params.referenceImageUrls;
    }
    if ((params.mode === 'edit' || params.mode === 'extend') && params.videoUrl) {
        falPayload.video_url = params.videoUrl;
    }
    return falPayload;
}

/**
 * i2v 用参考条第一张；r2v 最多 7 张；文生/剪辑/扩展不选图。
 * 不读节点、不上传。不与官方 Grok 1.5 / Grok 3 Fal 混用。
 */
export function pickGrokImagineFalSourceImages(params: {
    mode: GrokImagineVideoFalMode;
    imageRefs: string[];
}): string[] {
    if (params.mode === 'i2v') return params.imageRefs.slice(0, 1);
    if (params.mode === 'r2v') return sliceGrok15R2vImages(params.imageRefs);
    return [];
}
