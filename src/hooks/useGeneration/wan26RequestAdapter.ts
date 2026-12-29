import { isWan26Model, isWan26OfficialModel, isWan26ImageOfficialModel } from '../../config/api.constants';
import { aliyunVideoSubmitUrl } from '../../utils/aliyunVideoOfficial';

export const WAN26_EMPTY_PROMPT = '生成视频';
export const WAN26_OFFICIAL_DEFAULT_MODEL = 'wan2.6-i2v-flash';
export const WAN26_PROXY_MODEL = 'wan2.6-i2v';
export const WAN26_IMAGE_PROCESS_ERROR = '图片处理失败：无法加载或调整图片';

export type Wan26AudioConfig = 'none' | 'auto' | 'upload';

export type Wan26RequestPlan = {
    isOfficial: boolean;
    enableMultiShot: boolean;
    useNestedFormat: boolean;
    endpoint: string;
    prompt: string;
    model: string;
    resolution: string;
    duration: number;
    audioConfig?: Wan26AudioConfig;
};

/**
 * 图生：仅参考条第一张。无参考或未标记图生则不选图。
 * 不读节点、不缩放、不上传。不与 Wan 3.0 / Wan 2.6 Image 混用。
 */
export function pickWan26SourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] | undefined {
    if (!params.hasReferenceImage || params.refImages.length === 0) return undefined;
    return [params.refImages[0]];
}

/** Wan 2.6 官方 DashScope / 代理 /v2/videos/generations。不写节点、不走 generate()。不与 Wan 3.0 / Wan 2.6 Image 合并。 */
export function planWan26Request(params: {
    currentModel: string;
    baseUrl: string;
    prompt: string;
    modelName?: string;
    durationNum: number;
    wan26MultiShot?: boolean;
    wan26Resolution?: string;
    audioConfig?: Wan26AudioConfig;
}): Wan26RequestPlan | null {
    if (!isWan26Model(params.currentModel) || isWan26ImageOfficialModel(params.currentModel)) return null;
    const isOfficial = isWan26OfficialModel(params.currentModel);
    return {
        isOfficial,
        enableMultiShot: !!params.wan26MultiShot,
        useNestedFormat: isOfficial,
        endpoint: isOfficial
            ? aliyunVideoSubmitUrl(params.baseUrl)
            : `${params.baseUrl}/v2/videos/generations`,
        prompt: params.prompt.trim() || WAN26_EMPTY_PROMPT,
        model: isOfficial ? params.modelName || WAN26_OFFICIAL_DEFAULT_MODEL : WAN26_PROXY_MODEL,
        resolution: params.wan26Resolution || '720P',
        duration: params.durationNum,
        audioConfig: params.audioConfig,
    };
}

/**
 * 仅组官方嵌套或代理扁平 JSON。音频上传 / 参考图缩放仍由装配层处理。
 * 官方：audio_url 在 input，audio 开关在 parameters；代理全在顶层。
 */
export function buildWan26VideoPayload(params: {
    useNestedFormat: boolean;
    isOfficial: boolean;
    prompt: string;
    model: string;
    resolution: string;
    duration: number;
    enableMultiShot: boolean;
    audioConfig?: Wan26AudioConfig;
    audioUrl?: string;
    images?: string[];
    ratio?: string;
}): Record<string, unknown> {
    if (params.useNestedFormat) {
        const inputObj: Record<string, unknown> = { prompt: params.prompt };
        if (params.images && params.images.length > 0) inputObj.img_url = params.images[0];
        if (params.audioUrl) inputObj.audio_url = params.audioUrl;
        const parametersObj: Record<string, unknown> = {
            resolution: params.resolution,
            prompt_extend: true,
            duration: params.duration,
        };
        const textToVideo = params.isOfficial && !params.images?.length && /^wan2\.6-(?:i2v(?:-flash)?|t2v)$/.test(params.model);
        if (textToVideo) {
            delete parametersObj.resolution;
            const sizes: Record<string, string[]> = {
                '16:9': ['1280*720', '1920*1080'], '9:16': ['720*1280', '1080*1920'],
                '1:1': ['960*960', '1440*1440'], '4:3': ['1088*832', '1632*1248'],
                '3:4': ['832*1088', '1248*1632'],
            };
            parametersObj.size = (sizes[params.ratio || '16:9'] || sizes['16:9'])[params.resolution.toUpperCase() === '1080P' ? 1 : 0];
        }
        if (params.enableMultiShot) parametersObj.shot_type = 'multi';
        if (!params.audioUrl) {
            if (params.audioConfig === 'auto' || !params.audioConfig) {
                if (!params.isOfficial) parametersObj.audio = true;
            } else if (params.audioConfig === 'none') {
                parametersObj.audio = false;
            }
        }
        return {
            model: textToVideo ? 'wan2.6-t2v' : params.model,
            input: inputObj,
            parameters: parametersObj,
        };
    }

    const wanPayload: Record<string, unknown> = {
        model: params.model,
        prompt: params.prompt,
        resolution: params.resolution,
        prompt_extend: true,
        duration: params.duration,
    };
    if (params.enableMultiShot) wanPayload.shot_type = 'multi';
    if (params.images && params.images.length > 0) wanPayload.images = params.images;
    if (params.audioUrl) {
        wanPayload.audio_url = params.audioUrl;
    } else if (params.audioConfig === 'auto' || !params.audioConfig) {
        wanPayload.audio = true;
    } else if (params.audioConfig === 'none') {
        wanPayload.audio = false;
    }
    return wanPayload;
}
