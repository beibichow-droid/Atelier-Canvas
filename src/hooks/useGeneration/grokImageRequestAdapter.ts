import {
    getGrokImageMaxReferenceImages,
    isGrokImageModel,
    isGrokImagineImage20Model,
} from '../../config/api.constants';

export type GrokImageRequestMode = 'async-generations' | 'async-edits' | 'sync-chat';

export type GrokImageRequestPlan = {
    endpoint: string;
    useMultipart: boolean;
    useAsyncMode: boolean;
    mode: GrokImageRequestMode;
    model: string;
    prompt: string;
    maxRefs: number;
    aspectRatio?: string;
    resolution?: string;
    quality?: string;
    outputN: number;
    useGrok20ImagesField: boolean;
};

export type GrokImageChatContentPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } };

export function resolveGrokImageApiResolution(resolution: string | undefined): string | undefined {
    return resolution && resolution !== 'Auto' ? resolution.toLowerCase() : undefined;
}

/** 比例 / 分辨率写进 prompt，不改节点。 */
export function buildGrokImagePrompt(params: {
    prompt: string;
    ratio: string;
    resolution: string;
    hasReferenceImage: boolean;
}): string {
    const baseText = params.prompt.trim() || (params.hasReferenceImage ? '参考上图修改' : '');
    const ratioSuffix = (params.ratio && params.ratio !== 'Auto')
        ? (params.hasReferenceImage
            ? `\n\n请忽略参考图原始比例，按 ${params.ratio} 比例输出图片。`
            : `\n\n请生成比例为 ${params.ratio} 的图片。`)
        : '';
    const resolutionSuffix = (params.resolution && params.resolution !== 'Auto')
        ? `\n\n请生成 ${params.resolution} 分辨率的图片。`
        : '';
    return baseText.concat(ratioSuffix).concat(resolutionSuffix);
}

/**
 * 图生：按 maxRefs 截参考条。文生不选图。不读节点、不上传。
 * 不与 Grok 视频 / Flux / Qwen 混用。
 */
export function pickGrokImageSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
    maxRefs: number;
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice(0, params.maxRefs);
}

/**
 * Grok 绘画：异步 `/v1/images/generations|edits` 或同步 Chat Completions。
 * 不写节点、不走 generate()。不与 Grok 视频 / Flux / Qwen 合并。
 */
export function planGrokImageRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    prompt: string;
    ratio: string;
    resolution: string;
    hasReferenceImage: boolean;
    hasRefImages: boolean;
    useAsyncMode: boolean;
    canComflyOssUrlJsonGenerations: boolean;
    quality?: string;
    outputN: number;
}): GrokImageRequestPlan | null {
    if (!isGrokImageModel(params.currentModel)) return null;
    const hasRefs = params.hasReferenceImage && params.hasRefImages;
    const isGrok20 = isGrokImagineImage20Model(params.currentModel);
    const asyncParam = params.useAsyncMode ? '?async=true' : '';
    const useJsonGenerations = hasRefs && (isGrok20 || params.canComflyOssUrlJsonGenerations);

    let mode: GrokImageRequestMode;
    let endpoint: string;
    let useMultipart = false;
    if (!params.useAsyncMode) {
        mode = 'sync-chat';
        endpoint = `${params.baseUrl}/v1/chat/completions`;
    } else if (hasRefs && !useJsonGenerations) {
        mode = 'async-edits';
        endpoint = `${params.baseUrl}/v1/images/edits${asyncParam}`;
        useMultipart = true;
    } else {
        mode = 'async-generations';
        endpoint = `${params.baseUrl}/v1/images/generations${asyncParam}`;
    }

    return {
        endpoint,
        useMultipart,
        useAsyncMode: params.useAsyncMode,
        mode,
        model: params.modelName || params.currentModel,
        prompt: buildGrokImagePrompt({
            prompt: params.prompt,
            ratio: params.ratio,
            resolution: params.resolution,
            hasReferenceImage: params.hasReferenceImage,
        }),
        maxRefs: getGrokImageMaxReferenceImages(params.currentModel),
        aspectRatio: params.ratio !== 'Auto' ? params.ratio : undefined,
        resolution: resolveGrokImageApiResolution(params.resolution),
        quality: params.quality,
        outputN: params.outputN,
        useGrok20ImagesField: Boolean(hasRefs && isGrok20),
    };
}

function withGrokImageVisualFields(base: Record<string, unknown>, params: {
    aspectRatio?: string;
    resolution?: string;
    quality?: string;
}): Record<string, unknown> {
    return {
        ...base,
        ...(params.aspectRatio ? { aspect_ratio: params.aspectRatio } : {}),
        ...(params.resolution ? { resolution: params.resolution } : {}),
        ...(params.quality ? { quality: params.quality } : {}),
    };
}

/** 异步 generations JSON。参考图 URL / dataURL 仍由装配层解析。 */
export function buildGrokImageJsonPayload(params: {
    model: string;
    prompt: string;
    aspectRatio?: string;
    resolution?: string;
    quality?: string;
    n?: number;
    image?: string | string[];
    images?: Array<{ type: 'image_url'; url: string }>;
}): Record<string, unknown> {
    return withGrokImageVisualFields({
        model: params.model,
        prompt: params.prompt,
        response_format: 'url',
        ...(params.n && params.n > 1 ? { n: params.n } : {}),
        ...(params.images ? { images: params.images } : {}),
        ...(params.image !== undefined ? { image: params.image } : {}),
    }, params);
}

/**
 * 仅组 edits multipart 文本字段。参考图仍由装配层 append。
 * 不返回 FormData，也不附加蒙版。
 */
export function buildGrokImageFormFields(params: {
    model: string;
    prompt: string;
    aspectRatio?: string;
    resolution?: string;
    quality?: string;
}): Record<string, string> {
    const fields: Record<string, string> = {
        model: params.model,
        prompt: params.prompt,
        response_format: 'url',
    };
    if (params.aspectRatio) fields.aspect_ratio = params.aspectRatio;
    if (params.resolution) fields.resolution = params.resolution;
    if (params.quality) fields.quality = params.quality;
    return fields;
}

/** 同步 Chat Completions。本地图转 dataURL 仍由装配层处理。 */
export function buildGrokImageChatPayload(params: {
    model: string;
    prompt: string;
    aspectRatio?: string;
    resolution?: string;
    quality?: string;
    imageUrls?: string[];
}): Record<string, unknown> {
    const content: string | GrokImageChatContentPart[] = params.imageUrls && params.imageUrls.length > 0
        ? [
            { type: 'text', text: params.prompt },
            ...params.imageUrls.map((url) => ({
                type: 'image_url' as const,
                image_url: { url },
            })),
        ]
        : params.prompt;
    return withGrokImageVisualFields({
        model: params.model,
        messages: [{ role: 'user', content }],
        stream: false,
    }, params);
}
