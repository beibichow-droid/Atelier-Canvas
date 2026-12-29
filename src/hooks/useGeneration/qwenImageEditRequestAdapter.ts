export const QWEN_IMAGE_EDIT_DEFAULT_MODEL = 'qwen-image-edit';
export const QWEN_IMAGE_EDIT_DEFAULT_PROMPT = '请根据参考图编辑';
export const QWEN_IMAGE_EDIT_MISSING_IMAGE_ERROR = '需要参考图片';

const QWEN_IMAGE_EDIT_SIZE_MAP: Record<string, string> = {
    '1:1': '1024x1024',
    '16:9': '1792x1024',
    '9:16': '1024x1792',
    '4:3': '1536x1024',
    '3:4': '1024x1536',
    '3:2': '1536x1024',
    '2:3': '1024x1536',
    '21:9': '1792x1024',
    Auto: '1024x1024',
};

export type QwenImageEditRequestPlan = {
    endpoint: string;
    useMultipart: boolean;
    useAsyncMode: boolean;
    model: string;
    size: string;
};

export function isQwenImageEditModel(modelId: string | undefined): boolean {
    return String(modelId || '').includes('qwen-image-edit');
}

export function resolveQwenImageEditSize(ratio: string): string {
    return QWEN_IMAGE_EDIT_SIZE_MAP[ratio] || '1024x1024';
}

export function resolveQwenImageEditPrompt(prompt: string): string {
    return prompt.trim() || QWEN_IMAGE_EDIT_DEFAULT_PROMPT;
}

/**
 * 编辑必须有参考条，取全部连线图。不读节点、不上传。
 * 不与 Flux Kontext / Banana Like 混用。
 */
export function pickQwenImageEditSourceImages(params: {
    hasReferenceImage: boolean;
    refImages: string[];
}): string[] {
    if (!params.hasReferenceImage || params.refImages.length === 0) return [];
    return params.refImages.slice();
}

/** Qwen Image Edit `/v1/images/generations` JSON 或 `/v1/images/edits`。不写节点、不走 generate()。不与 Flux / Muse / 官方 GPT 合并。 */
export function planQwenImageEditRequest(params: {
    currentModel: string;
    baseUrl: string;
    modelName?: string;
    ratio: string;
    useAsyncMode: boolean;
    useOssJson: boolean;
}): QwenImageEditRequestPlan | null {
    if (!isQwenImageEditModel(params.currentModel)) return null;
    const asyncParam = params.useAsyncMode ? '?async=true' : '';
    return {
        endpoint: `${params.baseUrl}/v1/images/${params.useOssJson ? 'generations' : 'edits'}${asyncParam}`,
        useMultipart: !params.useOssJson,
        useAsyncMode: params.useAsyncMode,
        model: params.modelName || QWEN_IMAGE_EDIT_DEFAULT_MODEL,
        size: resolveQwenImageEditSize(params.ratio),
    };
}

/** 全局 OSS 直链 JSON。image 字段仍由装配层从 OSS URL 组出。 */
export function buildQwenImageEditOssPayload(params: {
    model: string;
    prompt: string;
    size: string;
    image: string | string[];
}): Record<string, unknown> {
    return {
        model: params.model,
        prompt: resolveQwenImageEditPrompt(params.prompt),
        response_format: 'url',
        size: params.size,
        n: 1,
        image: params.image,
    };
}

/**
 * 仅组 edits multipart 文本字段。参考图 / 蒙版仍由装配层 append。
 * 不返回 FormData，避免协议层绑浏览器 I/O。
 */
export function buildQwenImageEditFormFields(params: {
    model: string;
    prompt: string;
    size: string;
}): Record<string, string> {
    return {
        model: params.model,
        prompt: resolveQwenImageEditPrompt(params.prompt),
        size: params.size,
        n: '1',
    };
}
