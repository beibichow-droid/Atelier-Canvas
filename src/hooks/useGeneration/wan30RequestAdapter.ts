import { isWan30ApiPrimeEnabled, isWan30ApiVideoModel } from '../../config/api.constants';
import { aliyunVideoSubmitUrl, isWan30OfficialModel } from '../../utils/aliyunVideoOfficial';

export { buildWan30ApiPayload } from '../../utils/wan30Api';

export const WAN30_API_MAX_IMAGE_URLS = 10;
export const WAN30_API_MAX_VIDEO_URLS = 5;
export const WAN30_API_MAX_AUDIO_URLS = 5;
export const WAN30_API_EMPTY_PROMPT = '生成视频';
export const WAN30_API_REF_PROMPT = '请参考输入素材生成视频';

export type Wan30RequestPlan = {
    endpoint: string;
    framesMode: boolean;
    ratioUi: string;
    resolutionUi: string;
    durationUi: string;
    prime: boolean;
    audio: boolean;
    promptExtend: boolean;
    watermark: boolean;
    seed: number | null;
};

export function resolveWan30ApiPrompt(prompt: string, hasRefs: boolean): string {
    return prompt.trim() || (hasRefs ? WAN30_API_REF_PROMPT : WAN30_API_EMPTY_PROMPT);
}

/** Wan 3.0：官渠走百炼 video-synthesis，第三方走 /v1/videos。 */
export function planWan30Request(params: {
    currentModel: string;
    baseUrl: string;
    ratio: string;
    resolution: string;
    duration: string;
    settings?: Record<string, unknown>;
}): Wan30RequestPlan | null {
    if (!isWan30ApiVideoModel(params.currentModel) && !isWan30OfficialModel(params.currentModel)) return null;
    const settings = params.settings || {};
    const seedRaw = settings.seed;
    return {
        endpoint: isWan30OfficialModel(params.currentModel) ? aliyunVideoSubmitUrl(params.baseUrl) : `${params.baseUrl}/v1/videos`,
        framesMode: !!settings.veoFramesMode,
        ratioUi: String(settings.ratio || params.ratio || '16:9'),
        resolutionUi: String(settings.resolution || params.resolution || '1080P'),
        durationUi: String(settings.duration || params.duration || '5s'),
        prime: isWan30ApiPrimeEnabled(params.currentModel, settings),
        audio: settings.wanAudio !== false,
        promptExtend: Boolean(settings.promptExtend ?? isWan30OfficialModel(params.currentModel)),
        watermark: Boolean(settings.wanWatermark ?? settings.watermark),
        seed: seedRaw != null && Number.isFinite(Number(seedRaw)) ? Number(seedRaw) : null,
    };
}
