import { getOfficialImageConfig } from '../../config/officialImageModels';
import { isGeminiImageOfficialModel } from '../../config/api.constants';

export const GEMINI_IMAGE_OFFICIAL_DEFAULT_MODEL = 'gemini-3.1-flash-image';
export const GEMINI_IMAGE_OFFICIAL_MAX_REFERENCE_IMAGES = 14;
export const GEMINI_25_FLASH_IMAGE_OFFICIAL_MODEL_ID = 'gemini-2.5-flash-image-official';

export type GeminiImageOfficialInlineDataPart = {
    inline_data: { mime_type: string; data: string };
};

export type GeminiImageOfficialRequestPlan = {
    endpoint: string;
    model: string;
    aspectRatio?: string;
    imageSize: string;
    includeImageSize: boolean;
    maxRefs: number;
};

export function resolveGeminiImageOfficialAspectRatio(ratio: string): string | undefined {
    return ratio === 'Auto' ? undefined : ratio;
}

/** 官方 imageSize：512 | 1K | 2K | 4K。Auto / 未选默认 2K。 */
export function resolveGeminiImageOfficialImageSize(resolution: string): string {
    if (resolution === '4K') return '4K';
    if (resolution === '2K') return '2K';
    if (resolution === '1K') return '1K';
    if (resolution === '512px') return '512';
    return '2K';
}

export function shouldOmitGeminiImageOfficialImageSize(currentModel: string): boolean {
    return currentModel === GEMINI_25_FLASH_IMAGE_OFFICIAL_MODEL_ID;
}

/**
 * 图生：按 maxRefs 截参考条。文生不选图。不读节点、不上传。
 * 不与官方 Veo / Fal 图片混用。
 */
export function pickGeminiImageOfficialSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
    maxRefs: number;
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, params.maxRefs);
}

/** 把 data URL 拆成官方 inline_data。blob 读取仍由装配层完成。 */
export function toGeminiImageOfficialInlineData(dataUrl: string): GeminiImageOfficialInlineDataPart {
    const commaIdx = dataUrl.indexOf(',');
    const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1).trim() : dataUrl;
    let mimeType = 'image/png';
    if (dataUrl.startsWith('data:')) {
        const match = dataUrl.match(/data:([^;]+)/);
        if (match) mimeType = match[1];
    }
    return { inline_data: { mime_type: mimeType, data: b64 } };
}

/**
 * 谷歌 Gemini 官方 generateContent 出图。
 * 不写节点、不走 generate()。不与 Fal Banana / 官方 Veo 合并。
 */
export function planGeminiImageOfficialRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    ratio: string;
    resolution: string;
}): GeminiImageOfficialRequestPlan | null {
    if (!isGeminiImageOfficialModel(params.currentModel)) return null;
    const config = getOfficialImageConfig(params.currentModel);
    const model = params.modelName || config?.modelName || GEMINI_IMAGE_OFFICIAL_DEFAULT_MODEL;
    return {
        endpoint: `${params.baseUrl.replace(/\/+$/, '').replace(/\/v1(?:beta)?$/, '')}/v1beta/models/${model}:generateContent`,
        model,
        aspectRatio: resolveGeminiImageOfficialAspectRatio(config?.ratios?.includes(params.ratio) ? params.ratio : 'Auto'),
        imageSize: params.currentModel === 'gemini-3.1-flash-lite-image-official' ? '1K' : resolveGeminiImageOfficialImageSize(config?.resolutions?.includes(params.resolution) ? params.resolution : 'Auto'),
        includeImageSize: !shouldOmitGeminiImageOfficialImageSize(params.currentModel),
        maxRefs: params.currentModel === GEMINI_25_FLASH_IMAGE_OFFICIAL_MODEL_ID ? 3 : GEMINI_IMAGE_OFFICIAL_MAX_REFERENCE_IMAGES,
    };
}

/** 仅 camelCase imageConfig，避免与 aspect_ratio 混发触发 oneof。 */
export function buildGeminiImageOfficialPayload(params: {
    prompt: string;
    aspectRatio?: string;
    imageSize: string;
    includeImageSize: boolean;
    inlineDataParts?: GeminiImageOfficialInlineDataPart[];
}): Record<string, unknown> {
    const parts: Array<{ text: string } | GeminiImageOfficialInlineDataPart> = [
        { text: params.prompt },
        ...(params.inlineDataParts || []),
    ];
    const imageConfig = params.includeImageSize
        ? { aspectRatio: params.aspectRatio, imageSize: params.imageSize }
        : { aspectRatio: params.aspectRatio };
    return {
        contents: [{ role: 'user', parts }],
        generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
            imageConfig,
        },
    };
}
