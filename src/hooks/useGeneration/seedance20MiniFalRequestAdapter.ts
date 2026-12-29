import { getFalPrefix } from '../../utils/falComflyApi';
import {
    SEEDANCE_20_MINI_FAL_MAX_AUDIO_URLS,
    SEEDANCE_20_MINI_FAL_MAX_IMAGE_URLS,
    SEEDANCE_20_MINI_FAL_MAX_VIDEO_URLS,
    apiPathForSeedance20MiniFal,
    buildSeedance20MiniFalDefaultReferencePrompt,
    convertSeedance20MiniFalPromptTags,
    isSeedance20MiniFalModel,
    resolveSeedance20MiniFalAspectRatio,
    resolveSeedance20MiniFalDuration,
    resolveSeedance20MiniFalMode,
    resolveSeedance20MiniFalResolution,
    seedance20MiniFalPromptHasReferenceLabels,
    type Seedance20MiniFalDuration,
    type Seedance20MiniFalMode,
    type Seedance20MiniFalRefType,
    type Seedance20MiniFalResolution,
} from '../../utils/seedance20MiniFal';

export const SEEDANCE_20_MINI_FAL_EMPTY_PROMPT = '生成视频';
export const SEEDANCE_20_MINI_FAL_I2V_NEED_IMAGE_ERROR = '首尾帧需要连接首帧图片';
export const SEEDANCE_20_MINI_FAL_R2V_NEED_REF_ERROR =
    '参考生视频需要至少连接一张参考图或一条参考视频';
export const SEEDANCE_20_MINI_FAL_AUDIO_ONLY_ERROR =
    '参考生视频至少需要一张参考图或一条参考视频（不能只连音频）';
export const SEEDANCE_20_MINI_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';

export type Seedance20MiniFalRequestPlan = {
    mode: Seedance20MiniFalMode;
    endpoint: string;
    duration: Seedance20MiniFalDuration;
    resolutionStr: Seedance20MiniFalResolution;
    aspectRatio: string;
    generateAudio: boolean;
};

/** Fal 路径与夹取。不写节点、不走 generate()。不与第三方 Mini / Seedance 2.5 Fal 合并。 */
export function planSeedance20MiniFalRequest(params: {
    currentModel: string;
    baseUrl: string;
    framesMode: boolean;
    hasStart: boolean;
    imageCount: number;
    videoCount: number;
    audioCount: number;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    settings?: Record<string, unknown>;
}): Seedance20MiniFalRequestPlan | null {
    if (!isSeedance20MiniFalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const mode = resolveSeedance20MiniFalMode({
        framesMode: params.framesMode,
        hasStart: params.hasStart,
        imageCount: params.imageCount,
        videoCount: params.videoCount,
        audioCount: params.audioCount,
    });
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForSeedance20MiniFal(mode)}`,
        duration: resolveSeedance20MiniFalDuration(params.durationUi),
        resolutionStr: resolveSeedance20MiniFalResolution(params.resolutionUi),
        aspectRatio: resolveSeedance20MiniFalAspectRatio(params.ratioUi),
        generateAudio: settings.seedanceGenerateAudio !== false,
    };
}

export function resolveSeedance20MiniFalSubmitPrompt(params: {
    prompt: string;
    mode: Seedance20MiniFalMode;
    strip: Array<{ type: Seedance20MiniFalRefType }>;
}): string {
    const tagged = convertSeedance20MiniFalPromptTags(params.prompt || '', params.strip);
    if (params.mode === 'r2v') return tagged.trim();
    return tagged.trim() || SEEDANCE_20_MINI_FAL_EMPTY_PROMPT;
}

/**
 * 仅组 Fal JSON。参考素材读取失败写回仍由装配层处理。
 * 自适应时长发 duration:"auto"。
 */
export function buildSeedance20MiniFalPayload(params: {
    prompt: string;
    duration: Seedance20MiniFalDuration;
    resolutionStr: Seedance20MiniFalResolution;
    aspectRatio: string;
    generateAudio: boolean;
    mode: Seedance20MiniFalMode;
    imageUrl?: string;
    endImageUrl?: string;
    referenceImageUrls?: string[];
    referenceVideoUrls?: string[];
    referenceAudioUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        resolution: params.resolutionStr,
        aspect_ratio: params.aspectRatio,
        duration: params.duration,
        generate_audio: params.generateAudio,
    };
    const prompt = String(params.prompt || '').trim();
    if (prompt) falPayload.prompt = prompt;
    else if (params.mode !== 'r2v') falPayload.prompt = SEEDANCE_20_MINI_FAL_EMPTY_PROMPT;
    if (params.mode === 'i2v') {
        if (params.imageUrl) falPayload.image_url = params.imageUrl;
        if (params.endImageUrl) falPayload.end_image_url = params.endImageUrl;
    } else if (params.mode === 'r2v') {
        const images = (params.referenceImageUrls || []).slice(0, SEEDANCE_20_MINI_FAL_MAX_IMAGE_URLS);
        const videos = (params.referenceVideoUrls || []).slice(0, SEEDANCE_20_MINI_FAL_MAX_VIDEO_URLS);
        const audios = (params.referenceAudioUrls || []).slice(0, SEEDANCE_20_MINI_FAL_MAX_AUDIO_URLS);
        if (images.length) falPayload.image_urls = images;
        if (videos.length) falPayload.video_urls = videos;
        if (audios.length) falPayload.audio_urls = audios;
    }
    return falPayload;
}

/** r2v 无 @Image/@Video/@Audio 标签时补默认引用前缀。 */
export function applySeedance20MiniFalR2vDefaultPrompt(
    falPayload: Record<string, unknown>,
    imageCount: number,
    videoCount: number,
    audioCount: number,
): Record<string, unknown> {
    const taggedPrompt = String(falPayload.prompt || '');
    if (seedance20MiniFalPromptHasReferenceLabels(taggedPrompt)) return falPayload;
    const prefix = buildSeedance20MiniFalDefaultReferencePrompt(imageCount, videoCount, audioCount);
    const next = prefix ? `${prefix}${taggedPrompt}`.trim() : taggedPrompt.trim();
    if (next) falPayload.prompt = next;
    else delete falPayload.prompt;
    return falPayload;
}
