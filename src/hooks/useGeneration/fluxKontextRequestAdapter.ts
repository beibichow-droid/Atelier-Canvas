export const FLUX_KONTEXT_DEFAULT_MODEL = 'flux-kontext-pro';

export type FluxKontextRequestPlan = {
    endpoint: string;
    useMultipart: boolean;
    useAsyncMode: boolean;
    model: string;
    aspectRatio?: string;
};

export function isFluxKontextModel(modelId: string | undefined): boolean {
    return String(modelId || '').includes('flux-kontext');
}

/**
 * 图生：取整条参考条。文生不选图。不读节点、不上传。
 * 不与 Qwen Image Edit / Banana Like 混用。
 */
export function pickFluxKontextSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice();
}

/** Flux Kontext `/v1/images/generations` JSON 或 `/v1/images/edits`。不写节点、不走 generate()。不与 Qwen / Muse / 官方 GPT 合并。 */
export function planFluxKontextRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    ratio: string;
    useAsyncMode: boolean;
    useOssJson: boolean;
}): FluxKontextRequestPlan | null {
    if (!isFluxKontextModel(params.currentModel)) return null;
    const asyncParam = params.useAsyncMode ? '?async=true' : '';
    return {
        endpoint: `${params.baseUrl}/v1/images/${params.useOssJson ? 'generations' : 'edits'}${asyncParam}`,
        useMultipart: !params.useOssJson,
        useAsyncMode: params.useAsyncMode,
        model: params.modelName || FLUX_KONTEXT_DEFAULT_MODEL,
        aspectRatio: params.ratio !== 'Auto' ? params.ratio : undefined,
    };
}

/** 全局 OSS 直链 JSON。image 字段仍由装配层从 OSS URL 组出。 */
export function buildFluxKontextOssPayload(params: {
    model: string;
    prompt: string;
    aspectRatio?: string;
    image: string | string[];
}): Record<string, unknown> {
    return {
        model: params.model,
        prompt: params.prompt,
        response_format: 'url',
        ...(params.aspectRatio ? { aspect_ratio: params.aspectRatio } : {}),
        image: params.image,
    };
}

/**
 * 仅组 edits multipart 文本字段。参考图 / 蒙版仍由装配层 append。
 * 不返回 FormData，避免协议层绑浏览器 I/O。
 */
export function buildFluxKontextFormFields(params: {
    model: string;
    prompt: string;
    aspectRatio?: string;
}): Record<string, string> {
    const fields: Record<string, string> = {
        model: params.model,
        prompt: params.prompt,
    };
    if (params.aspectRatio) fields.aspect_ratio = params.aspectRatio;
    return fields;
}
