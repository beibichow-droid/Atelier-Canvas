import { getFalPrefix } from '../../utils/falComflyApi';
import {
    WAN30_PRIME_FAL_MAX_AUDIO_URLS,
    WAN30_PRIME_FAL_MAX_IMAGE_URLS,
    WAN30_PRIME_FAL_MAX_VIDEO_URLS,
    apiPathForWan30PrimeFal,
    buildWan30PrimeFalDefaultReferencePrompt,
    convertWan30PrimeFalPromptTags,
    isWan30PrimeFalModel,
    isWan30PrimeFalThinkingEnabled,
    resolveWan30PrimeFalAspectRatio,
    resolveWan30PrimeFalDuration,
    resolveWan30PrimeFalMode,
    resolveWan30PrimeFalResolution,
    wan30PrimeFalPromptHasReferenceLabels,
    type Wan30PrimeFalMode,
    type Wan30PrimeFalRefType,
    type Wan30PrimeFalResolution,
} from '../../utils/wan30PrimeFal';

export const WAN30_PRIME_FAL_EMPTY_PROMPT = '生成视频';
export const WAN30_PRIME_FAL_R2V_NEED_REF_ERROR =
    '参考生视频需要至少连接一张参考图、一条参考视频或一段参考音频';
export const WAN30_PRIME_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Wan30PrimeFalRequestPlan = {
    mode: Wan30PrimeFalMode;
    endpoint: string;
    durationSec: number | null;
    resolutionStr: Wan30PrimeFalResolution;
    aspectRatio: string;
    audio: boolean;
    promptExtend: boolean;
    enableThinking: boolean;
    seed: number | null;
};

/** Fal 路径与夹取。不写节点、不走 generate()。不与第三方 Wan 3.0 合并。 */
export function planWan30PrimeFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    settings?: Record<string, unknown>;
}): Wan30PrimeFalRequestPlan | null {
    if (!isWan30PrimeFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const seedRaw = settings.seed;
    const mode = resolveWan30PrimeFalMode({
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
    });
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForWan30PrimeFal(mode)}`,
        durationSec: resolveWan30PrimeFalDuration(params.durationUi),
        resolutionStr: resolveWan30PrimeFalResolution(params.resolutionUi),
        aspectRatio: resolveWan30PrimeFalAspectRatio(params.ratioUi),
        audio: settings.wanAudio !== false,
        promptExtend: Boolean(settings.promptExtend),
        enableThinking: isWan30PrimeFalThinkingEnabled(settings),
        seed: seedRaw != null && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
    };
}

export function resolveWan30PrimeFalSubmitPrompt(params: {
    prompt: string;
    mode: Wan30PrimeFalMode;
    strip: Array<{ type: Wan30PrimeFalRefType }>;
}): string {
    const tagged = convertWan30PrimeFalPromptTags(params.prompt || '', params.strip);
    if (params.mode === 't2v') return tagged.trim() || WAN30_PRIME_FAL_EMPTY_PROMPT;
    return tagged.trim();
}

/**
 * 仅组 Fal JSON。参考素材读取失败写回仍由装配层处理。
 * 自适应时长发 duration:null（smart duration）。
 */
export function buildWan30PrimeFalPayload(params: {
    prompt: string;
    durationSec: number | null;
    resolutionStr: Wan30PrimeFalResolution;
    aspectRatio: string;
    audio: boolean;
    promptExtend: boolean;
    enableThinking: boolean;
    seed?: number | null;
    mode: Wan30PrimeFalMode;
    referenceImageUrls?: string[];
    referenceVideoUrls?: string[];
    referenceAudioUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        resolution: params.resolutionStr,
        aspect_ratio: params.aspectRatio,
        duration: params.durationSec,
        audio: params.audio,
        enable_prompt_expansion: params.promptExtend,
        enable_thinking: params.enableThinking,
        enable_safety_checker: true,
    };
    const prompt = String(params.prompt || '').trim();
    if (prompt) falPayload.prompt = prompt;
    else if (params.mode === 't2v') falPayload.prompt = WAN30_PRIME_FAL_EMPTY_PROMPT;
    if (params.seed != null && Number.isFinite(Number(params.seed))) {
        falPayload.seed = Number(params.seed);
    }
    if (params.mode === 'r2v') {
        const images = (params.referenceImageUrls || []).slice(0, WAN30_PRIME_FAL_MAX_IMAGE_URLS);
        const videos = (params.referenceVideoUrls || []).slice(0, WAN30_PRIME_FAL_MAX_VIDEO_URLS);
        const audios = (params.referenceAudioUrls || []).slice(0, WAN30_PRIME_FAL_MAX_AUDIO_URLS);
        if (images.length) falPayload.reference_image_urls = images;
        if (videos.length) falPayload.reference_video_urls = videos;
        if (audios.length) falPayload.reference_audio_urls = audios;
    }
    return falPayload;
}

/** r2v 无 Image/Video/Audio 标签时补默认引用前缀。 */
export function applyWan30PrimeFalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
    audioCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (wan30PrimeFalPromptHasReferenceLabels(taggedPrompt)) return falPayload;
    const prefix = buildWan30PrimeFalDefaultReferencePrompt(imageCount, videoCount, audioCount);
    const next = prefix ? `${prefix}${taggedPrompt}`.trim() : taggedPrompt.trim();
    if (next) falPayload.prompt = next;
    else delete falPayload.prompt;
    return falPayload;
}
