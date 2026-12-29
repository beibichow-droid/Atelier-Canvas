import { getFalPrefix } from '../../utils/falComflyApi';
import {
    SEEDANCE_20_FAL_MAX_AUDIO_URLS,
    SEEDANCE_20_FAL_MAX_IMAGE_URLS,
    SEEDANCE_20_FAL_MAX_VIDEO_URLS,
    apiPathForSeedance20Fal,
    buildSeedance20FalDefaultReferencePrompt,
    convertSeedance20FalPromptTags,
    isSeedance20FalModel,
    resolveSeedance20FalAspectRatio,
    resolveSeedance20FalBitrateMode,
    resolveSeedance20FalDuration,
    resolveSeedance20FalMode,
    resolveSeedance20FalResolution,
    seedance20FalPromptHasReferenceLabels,
    type Seedance20FalBitrateMode,
    type Seedance20FalDuration,
    type Seedance20FalMode,
    type Seedance20FalRefType,
    type Seedance20FalResolution,
} from '../../utils/seedance20Fal';

export const SEEDANCE_20_FAL_EMPTY_PROMPT = '生成视频';
export const SEEDANCE_20_FAL_R2V_NEED_REF_ERROR =
    '参考生视频需要至少连接一张参考图或一条参考视频';
export const SEEDANCE_20_FAL_AUDIO_ONLY_ERROR =
    '参考生视频至少需要一张参考图或一条参考视频（不能只连音频）';
export const SEEDANCE_20_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Seedance20FalRequestPlan = {
    mode: Seedance20FalMode;
    endpoint: string;
    duration: Seedance20FalDuration;
    resolutionStr: Seedance20FalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    bitrateMode: Seedance20FalBitrateMode;
};

/** Fal 路径与夹取。不写节点、不走 generate()。不与第三方 Seedance 2.0 合并。 */
export function planSeedance20FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    settings?: Record<string, unknown>;
}): Seedance20FalRequestPlan | null {
    if (!isSeedance20FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const mode = resolveSeedance20FalMode({
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
    });
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForSeedance20Fal()}`,
        duration: resolveSeedance20FalDuration(params.durationUi),
        resolutionStr: resolveSeedance20FalResolution(params.resolutionUi),
        aspectRatio: resolveSeedance20FalAspectRatio(params.ratioUi),
        generateAudio: settings.seedanceGenerateAudio !== false,
        bitrateMode: resolveSeedance20FalBitrateMode(settings),
    };
}

export function resolveSeedance20FalSubmitPrompt(params: {
    prompt: string;
    mode: Seedance20FalMode;
    strip: Array<{ type: Seedance20FalRefType }>;
}): string {
    const tagged = convertSeedance20FalPromptTags(params.prompt || '', params.strip);
    if (params.mode === 't2v') return tagged.trim() || SEEDANCE_20_FAL_EMPTY_PROMPT;
    return tagged.trim();
}

/**
 * 仅组 Fal JSON。参考素材读取失败写回仍由装配层处理。
 * 自适应时长发 duration:"auto"。2.0 只有 reference-to-video，不写 task。
 */
export function buildSeedance20FalPayload(params: {
    prompt: string;
    duration: Seedance20FalDuration;
    resolutionStr: Seedance20FalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    bitrateMode: Seedance20FalBitrateMode;
    mode: Seedance20FalMode;
    referenceImageUrls?: string[];
    referenceVideoUrls?: string[];
    referenceAudioUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        resolution: params.resolutionStr,
        aspect_ratio: params.aspectRatio,
        duration: params.duration,
        generate_audio: params.generateAudio,
        bitrate_mode: params.bitrateMode,
    };
    const prompt = String(params.prompt || '').trim();
    if (prompt) falPayload.prompt = prompt;
    else if (params.mode === 't2v') falPayload.prompt = SEEDANCE_20_FAL_EMPTY_PROMPT;
    const images = (params.referenceImageUrls || []).slice(0, SEEDANCE_20_FAL_MAX_IMAGE_URLS);
    const videos = (params.referenceVideoUrls || []).slice(0, SEEDANCE_20_FAL_MAX_VIDEO_URLS);
    const audios = (params.referenceAudioUrls || []).slice(0, SEEDANCE_20_FAL_MAX_AUDIO_URLS);
    if (images.length) falPayload.image_urls = images;
    if (videos.length) falPayload.video_urls = videos;
    if (audios.length) falPayload.audio_urls = audios;
    return falPayload;
}

/** 有参考但无 @Image/@Video/@Audio 标签时补默认引用前缀。 */
export function applySeedance20FalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
    audioCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (seedance20FalPromptHasReferenceLabels(taggedPrompt)) return falPayload;
    const prefix = buildSeedance20FalDefaultReferencePrompt(imageCount, videoCount, audioCount);
    const next = prefix ? `${prefix}${taggedPrompt}`.trim() : taggedPrompt.trim();
    if (next) falPayload.prompt = next;
    else delete falPayload.prompt;
    return falPayload;
}
