import { getFalPrefix } from '../../utils/falComflyApi';
import {
    VIDU_Q4_FAL_AUDIO_KEY,
    apiPathForViduQ4Fal,
    convertViduQ4FalPromptTags,
    isViduQ4FalModel,
    resolveViduQ4FalAspectRatio,
    resolveViduQ4FalDuration,
    resolveViduQ4FalMode,
    resolveViduQ4FalResolution,
    type ViduQ4FalMode,
    type ViduQ4FalResolution,
} from '../../utils/viduQ4Fal';

export const VIDU_Q4_FAL_EMPTY_PROMPT = '生成视频';
export const VIDU_Q4_FAL_NEED_START_ERROR = 'Vidu Q4 图生需要连接首帧';
export const VIDU_Q4_FAL_UNREADABLE_IMAGE_ERROR = '无法读取参考图，请检查连线或重新上传图片';
export const VIDU_Q4_FAL_UNREADABLE_AUDIO_ERROR = '无法读取参考音频，请检查连线或重新上传';

export type ViduQ4FalRequestPlan = {
    mode: ViduQ4FalMode;
    endpoint: string;
    durationSec: number;
    resolutionStr: ViduQ4FalResolution;
    aspectRatio: string;
    audio: boolean;
    seed: number | null;
};

/** Fal 路径与夹取。首尾帧走图生，否则参考生。不写节点、不走 generate()。 */
export function planViduQ4FalRequest(params: {
    currentModel: string;
    baseUrl: string;
    durationUi: string;
    resolutionUi: string;
    ratioUi: string;
    framesMode: boolean;
    settings?: Record<string, unknown>;
}): ViduQ4FalRequestPlan | null {
    if (!isViduQ4FalModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const seedRaw = settings.seed;
    const mode = resolveViduQ4FalMode(params.framesMode);
    return {
        mode,
        endpoint: `${getFalPrefix(params.baseUrl)}/${apiPathForViduQ4Fal(mode)}`,
        durationSec: resolveViduQ4FalDuration(params.durationUi),
        resolutionStr: resolveViduQ4FalResolution(params.resolutionUi),
        aspectRatio: resolveViduQ4FalAspectRatio(params.ratioUi),
        audio: settings[VIDU_Q4_FAL_AUDIO_KEY] === true,
        seed: seedRaw != null && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
    };
}

/** 参考生把画布 @ 槽位写成官方标签；图生保持原文，空提示词不补。 */
export function resolveViduQ4FalSubmitPrompt(params: {
    prompt: string;
    mode: ViduQ4FalMode;
    strip: Array<{ type: 'image' | 'audio' }>;
}): string {
    if (params.mode === 'i2v') return String(params.prompt || '').trim();
    return convertViduQ4FalPromptTags(params.prompt || '', params.strip).trim() || VIDU_Q4_FAL_EMPTY_PROMPT;
}

/**
 * 仅组 Fal JSON。
 * 参考生发 reference_image_urls / reference_audio_urls / aspect_ratio / audio。
 * 图生只发 image_url，不发尾帧、比例和音频开关。
 */
export function buildViduQ4FalPayload(params: {
    mode: ViduQ4FalMode;
    prompt: string;
    durationSec: number;
    resolutionStr: ViduQ4FalResolution;
    aspectRatio: string;
    audio: boolean;
    seed?: number | null;
    imageUrl?: string;
    referenceImageUrls?: string[];
    referenceAudioUrls?: string[];
}): Record<string, unknown> {
    const falPayload: Record<string, unknown> = {
        duration: params.durationSec,
        resolution: params.resolutionStr,
    };
    const trimmed = String(params.prompt || '').trim();
    if (params.mode === 'i2v') {
        if (trimmed) falPayload.prompt = trimmed;
        if (params.imageUrl) falPayload.image_url = params.imageUrl;
    } else {
        falPayload.prompt = trimmed || VIDU_Q4_FAL_EMPTY_PROMPT;
        falPayload.aspect_ratio = params.aspectRatio;
        falPayload.audio = params.audio;
        const images = params.referenceImageUrls || [];
        const audios = params.referenceAudioUrls || [];
        if (images.length) falPayload.reference_image_urls = images;
        if (audios.length) falPayload.reference_audio_urls = audios;
    }
    if (params.seed != null && Number.isFinite(Number(params.seed))) {
        falPayload.seed = Number(params.seed);
    }
    return falPayload;
}
