import { getFalPrefix } from '../../utils/falComflyApi';
import {
    HAPPY_WAN_PRIME_FAL_MAX_AUDIO_URLS,
    HAPPY_WAN_PRIME_FAL_MAX_IMAGE_URLS,
    HAPPY_WAN_PRIME_FAL_MAX_VIDEO_URLS,
    apiPathForHappyWanPrimeFal,
    isHappyWanPrimeFalModel,
    resolveHappyWanPrimeFalAspectRatio,
    resolveHappyWanPrimeFalMode,
    type HappyWanPrimeFalMode,
} from '../../utils/happyWanPrimeFal';
import {
    resolveHappyWanExtendFalDuration,
    resolveHappyWanExtendFalResolution,
    type HappyWanExtendFalResolution,
} from '../../utils/happyWanExtendFal';
import {
    buildWan30PrimeFalDefaultReferencePrompt,
    convertWan30PrimeFalPromptTags,
    wan30PrimeFalPromptHasReferenceLabels,
    type Wan30PrimeFalRefType,
} from '../../utils/wan30PrimeFal';

export const HAPPY_WAN_PRIME_FAL_EMPTY_PROMPT = '生成视频';
export const HAPPY_WAN_PRIME_FAL_I2V_DEFAULT_PROMPT = 'Bring the scene in the image to life.';
export const HAPPY_WAN_PRIME_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const HAPPY_WAN_PRIME_FAL_UNREADABLE_MEDIA_ERROR = '无法读取参考视频或音频，请检查连线或重新上传';

export type HappyWanPrimeFalRequestPlan = {
    mode: HappyWanPrimeFalMode;
    endpoint: string;
    durationSec: number | null;
    resolutionStr: HappyWanExtendFalResolution;
    aspectRatio: string;
    audio: boolean;
};

/** Fal 路径与夹取。不写节点、不走 generate()。 */
export function planHappyWanPrimeFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    framesMode: boolean;
    hasStartFrame: boolean;
    hasEndFrame: boolean;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    durationUi: string | number | undefined;
    resolutionUi: string | undefined;
    ratioUi: string | undefined;
    settings?: Record<string, unknown> | null;
}): HappyWanPrimeFalRequestPlan | null {
    if (!isHappyWanPrimeFalModel(params.currentModel)) return null;
    const mode = resolveHappyWanPrimeFalMode({
        framesMode: params.framesMode,
        hasStartFrame: params.hasStartFrame,
        hasEndFrame: params.hasEndFrame,
        refCount: params.imageCount + params.videoCount + params.audioCount,
    });
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForHappyWanPrimeFal(mode)}`,
        durationSec: resolveHappyWanExtendFalDuration(params.durationUi),
        resolutionStr: resolveHappyWanExtendFalResolution(params.resolutionUi),
        aspectRatio: resolveHappyWanPrimeFalAspectRatio(params.ratioUi),
        audio: (params.settings || {}).wanAudio !== false,
    };
}

/** 参考生：@1 / 图片1 / 视频2 → Image N / Video N / Audio N，无标签时补默认前缀。 */
export function resolveHappyWanPrimeFalSubmitPrompt(params: {
    prompt: string;
    mode: HappyWanPrimeFalMode;
    strip: Array<{ type: Wan30PrimeFalRefType }>;
    imageCount: number;
    videoCount: number;
    audioCount: number;
}): string {
    const raw = String(params.prompt || '').trim();
    if (params.mode === 't2v') return raw || HAPPY_WAN_PRIME_FAL_EMPTY_PROMPT;
    if (params.mode === 'i2v') return raw || HAPPY_WAN_PRIME_FAL_I2V_DEFAULT_PROMPT;
    const tagged = convertWan30PrimeFalPromptTags(raw, params.strip).trim();
    if (wan30PrimeFalPromptHasReferenceLabels(tagged)) return tagged;
    const prefix = buildWan30PrimeFalDefaultReferencePrompt(params.imageCount, params.videoCount, params.audioCount);
    return `${prefix}${tagged}`.trim() || HAPPY_WAN_PRIME_FAL_EMPTY_PROMPT;
}

/** 仅组 Fal JSON。自适应时长发 duration:null。 */
export function buildHappyWanPrimeFalPayload(params: {
    mode: HappyWanPrimeFalMode;
    prompt: string;
    durationSec: number | null;
    resolutionStr: HappyWanExtendFalResolution;
    aspectRatio: string;
    audio: boolean;
    startImageUrl?: string;
    endImageUrl?: string;
    referenceImageUrls?: string[];
    referenceVideoUrls?: string[];
    referenceAudioUrls?: string[];
}): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        prompt: String(params.prompt || '').trim() || HAPPY_WAN_PRIME_FAL_EMPTY_PROMPT,
        resolution: params.resolutionStr,
        aspect_ratio: params.aspectRatio,
        duration: params.durationSec,
        audio: params.audio,
        enable_safety_checker: true,
    };
    if (params.mode === 'i2v') {
        if (params.startImageUrl) payload.start_image_url = params.startImageUrl;
        if (params.endImageUrl) payload.end_image_url = params.endImageUrl;
    } else if (params.mode === 'r2v') {
        const images = (params.referenceImageUrls || []).slice(0, HAPPY_WAN_PRIME_FAL_MAX_IMAGE_URLS);
        const videos = (params.referenceVideoUrls || []).slice(0, HAPPY_WAN_PRIME_FAL_MAX_VIDEO_URLS);
        const audios = (params.referenceAudioUrls || []).slice(0, HAPPY_WAN_PRIME_FAL_MAX_AUDIO_URLS);
        if (images.length) payload.reference_image_urls = images;
        if (videos.length) payload.reference_video_urls = videos;
        if (audios.length) payload.reference_audio_urls = audios;
    }
    return payload;
}
