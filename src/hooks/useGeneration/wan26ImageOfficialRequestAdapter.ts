import { normalizeAliyunImageBaseUrl } from '../../config/officialImageModels';
import { isWan26ImageOfficialModel } from '../../config/api.constants';

export const WAN26_IMAGE_OFFICIAL_API_MODEL = 'wan2.6-image';
export const WAN26_IMAGE_OFFICIAL_DEFAULT_SIZE = '1280*1280';
export const WAN26_IMAGE_OFFICIAL_AUDIO_FALLBACK = '根据上传的音频风格生成';
export const WAN26_IMAGE_EDIT_MAX_REFS = 4;
export const WAN26_IMAGE_INTERLEAVE_MAX_REFS = 1;

const WAN26_IMAGE_OFFICIAL_SIZE_MAP: Record<string, string> = {
    '1:1': '1280*1280',
    '16:9': '1280*720',
    '9:16': '720*1280',
    '4:3': '1280*960',
    '3:4': '960*1280',
    '3:2': '1200*800',
    '2:3': '800*1200',
    '21:9': '1344*576',
};

export type Wan26ImageOfficialRequestPlan = {
    endpoint: string;
    model: string;
    size: string;
    enableInterleave: boolean;
    forcedInterleave: boolean;
    useStream: boolean;
    useAsyncMode: boolean;
    maxRefs: number;
};

export function resolveWan26ImageOfficialSize(ratio: string): string {
    return WAN26_IMAGE_OFFICIAL_SIZE_MAP[ratio] || WAN26_IMAGE_OFFICIAL_DEFAULT_SIZE;
}

/**
 * 图生：按 maxRefs 截参考条。编辑最多 4 张，混排最多 1 张。文生不选图。
 * 不读节点、不缩放、不上传。不与 Wan 2.6 视频 / Wan 3.0 混用。
 */
export function pickWan26ImageOfficialSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
    maxRefs: number;
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, params.maxRefs);
}

export function resolveWan26ImageOfficialInterleave(
    enableInterleave: boolean,
    hasReferenceImage: boolean,
): { enableInterleave: boolean; forcedInterleave: boolean } {
    if (!enableInterleave && !hasReferenceImage) {
        return { enableInterleave: true, forcedInterleave: true };
    }
    return { enableInterleave, forcedInterleave: false };
}

/** 音频描述只改 prompt 文本。audioUrl 读取仍由装配层完成。 */
export function buildWan26ImageOfficialPrompt(
    prompt: string,
    audioUrl?: string,
    audioDescription?: string,
): string {
    if (!audioUrl && !audioDescription) return prompt;
    const audioInfo = audioDescription || WAN26_IMAGE_OFFICIAL_AUDIO_FALLBACK;
    return `${prompt}\n\n【音频参考】${audioInfo}`;
}

function wan26ImageOfficialEndpoint(baseUrl: string, enableInterleave: boolean, useStream: boolean, useAsyncMode: boolean): string {
    const useMultimodal = enableInterleave ? useStream : !useAsyncMode;
    return `${normalizeAliyunImageBaseUrl(baseUrl)}/api/v1/services/aigc/${useMultimodal ? 'multimodal-generation' : 'image-generation'}/generation`;
}

/**
 * Wan 2.6 图片官方：图像编辑 vs 图文混排。
 * 不写节点、不走 generate()。不与 Wan 2.6 视频 / Z-Image 合并。
 */
export function planWan26ImageOfficialRequest(params: {
    currentModel: string;
    baseUrl: string;
    ratio: string;
    enableInterleave: boolean;
    hasReferenceImage: boolean;
    useStream: boolean;
    useAsyncMode: boolean;
}): Wan26ImageOfficialRequestPlan | null {
    if (!isWan26ImageOfficialModel(params.currentModel)) return null;
    const interleave = resolveWan26ImageOfficialInterleave(
        params.enableInterleave,
        params.hasReferenceImage,
    );
    const useStream = interleave.enableInterleave && params.useStream;
    return {
        endpoint: wan26ImageOfficialEndpoint(
            params.baseUrl,
            interleave.enableInterleave,
            useStream,
            params.useAsyncMode,
        ),
        model: WAN26_IMAGE_OFFICIAL_API_MODEL,
        size: resolveWan26ImageOfficialSize(params.ratio),
        enableInterleave: interleave.enableInterleave,
        forcedInterleave: interleave.forcedInterleave,
        useStream,
        useAsyncMode: params.useAsyncMode,
        maxRefs: interleave.enableInterleave
            ? WAN26_IMAGE_INTERLEAVE_MAX_REFS
            : WAN26_IMAGE_EDIT_MAX_REFS,
    };
}

export function buildWan26ImageOfficialParameters(params: {
    size: string;
    enableInterleave: boolean;
    useStream: boolean;
    promptExtend?: boolean;
    imageCount?: number;
    maxImages?: number;
    negativePrompt?: string;
    seed?: number | null;
}): Record<string, unknown> {
    const parameters: Record<string, unknown> = {
        size: params.size,
        enable_interleave: params.enableInterleave,
        watermark: false,
    };
    if (!params.enableInterleave) {
        parameters.prompt_extend = params.promptExtend ?? true;
        parameters.n = params.imageCount ?? 4;
    } else {
        parameters.n = 1;
        parameters.max_images = params.maxImages ?? 5;
        if (params.useStream) parameters.stream = true;
    }
    if (params.negativePrompt) parameters.negative_prompt = params.negativePrompt;
    if (params.seed !== undefined && params.seed !== null) parameters.seed = params.seed;
    return parameters;
}

/** DashScope nested JSON。参考图转 URL / dataURL 仍由装配层解析。 */
export function buildWan26ImageOfficialPayload(params: {
    model: string;
    prompt: string;
    images?: string[];
    parameters: Record<string, unknown>;
}): Record<string, unknown> {
    const content: Array<{ text?: string; image?: string }> = [
        { text: params.prompt },
        ...(params.images || []).map((image) => ({ image })),
    ];
    return {
        model: params.model,
        input: {
            messages: [{ role: 'user', content }],
        },
        parameters: params.parameters,
    };
}
