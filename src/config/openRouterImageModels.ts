import type { ApiConfig } from './api.types';
import { OPENROUTER_BASE_URL } from './openRouterModels';
import { isSoonStudioOpenRouterSend, openRouterSoonChatHeaders, resolveOpenRouterRequestModelName, resolveOpenRouterSoonImagesUrl } from '../utils/openRouterSoon';

/**
 * OpenRouter Image API（2026-10-16）：POST /api/v1/images。
 * 只收录画布 Fal 图像渠道里、OpenRouter 图像目录也有的型号。
 * 目录里没有：Grok-Imagine 基础版、Z-Image Turbo。Muse-Image 无可用端点，不显示。
 * https://openrouter.ai/docs/guides/overview/multimodal/image-generation
 */
export type OpenRouterImageSpec = {
    id: string;
    slug: string;
    label: string;
    falId: string;
    aspectRatios: readonly string[];
    resolutions: readonly string[];
    quality: readonly string[];
    maxReferences: number;
    /** 0 = 请求里不能带 n */
    maxImages: number;
};

const NANO_BANANA_2_RATIOS = ['1:1', '1:4', '1:8', '2:3', '3:2', '3:4', '4:1', '4:3', '4:5', '5:4', '8:1', '9:16', '16:9', '21:9'] as const;
const GPT_IMAGE_RATIOS = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16', '21:9', 'auto'] as const;
const SEEDREAM_RATIOS = ['1:1', '1:2', '2:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '9:19.5', '19.5:9', '9:20', '20:9', '9:21', '21:9', 'auto'] as const;
const GROK_RATIOS = ['1:1', '3:4', '4:3', '9:16', '16:9', '2:3', '3:2', '9:19.5', '19.5:9', '9:20', '20:9', '1:2', '2:1', 'auto'] as const;

export const OPENROUTER_IMAGE_MODELS: OpenRouterImageSpec[] = [
    { id: 'openrouter:google/gemini-2.5-flash-image', slug: 'google/gemini-2.5-flash-image', label: 'Nano Banana', falId: 'nano-banana-fal', aspectRatios: ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'], resolutions: [], quality: [], maxReferences: 3, maxImages: 1 },
    { id: 'openrouter:google/gemini-nano-banana-2.1', slug: 'google/gemini-nano-banana-2.1', label: 'Nano Banana 2.1', falId: 'gemini-nano-banana-2.1-fal', aspectRatios: NANO_BANANA_2_RATIOS, resolutions: ['1K', '2K', '4K'], quality: [], maxReferences: 14, maxImages: 1 },
    { id: 'openrouter:google/gemini-3.1-flash-lite-image', slug: 'google/gemini-3.1-flash-lite-image', label: 'Nano Banana 2 Lite', falId: 'gemini-3.1-flash-lite-image-fal', aspectRatios: NANO_BANANA_2_RATIOS, resolutions: ['1K'], quality: [], maxReferences: 14, maxImages: 1 },
    { id: 'openrouter:google/gemini-3.1-flash-image', slug: 'google/gemini-3.1-flash-image', label: 'Nano Banana 2', falId: 'gemini-3.1-flash-image-preview-fal', aspectRatios: NANO_BANANA_2_RATIOS, resolutions: ['512', '1K', '2K', '4K'], quality: [], maxReferences: 14, maxImages: 1 },
    { id: 'openrouter:google/gemini-3-pro-image', slug: 'google/gemini-3-pro-image', label: 'Nano Banana Pro', falId: 'nano-banana-2-fal', aspectRatios: ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'], resolutions: ['1K', '2K', '4K'], quality: [], maxReferences: 14, maxImages: 1 },
    { id: 'openrouter:openai/gpt-image-2', slug: 'openai/gpt-image-2', label: 'GPT Image 2', falId: 'gpt-image-2-fal', aspectRatios: GPT_IMAGE_RATIOS, resolutions: [], quality: ['auto', 'low', 'medium', 'high'], maxReferences: 16, maxImages: 10 },
    { id: 'openrouter:openai/gpt-image-2.5-sunburst', slug: 'openai/gpt-image-2.5-sunburst', label: 'GPT Image 2.5 Pro', falId: 'gpt-image-2.5-sunburst-fal', aspectRatios: GPT_IMAGE_RATIOS, resolutions: [], quality: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'], maxReferences: 16, maxImages: 10 },
    { id: 'openrouter:openai/gpt-image-2.5-flare', slug: 'openai/gpt-image-2.5-flare', label: 'GPT Image 2.5 Fast', falId: 'gpt-image-2.5-flare-fal', aspectRatios: GPT_IMAGE_RATIOS, resolutions: [], quality: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'], maxReferences: 16, maxImages: 10 },
    { id: 'openrouter:openai/gpt-image-2.6-sunburst', slug: 'openai/gpt-image-2.6-sunburst', label: 'GPT Image 2.6 Pro', falId: 'gpt-image-2.6-sunburst-fal', aspectRatios: GPT_IMAGE_RATIOS, resolutions: [], quality: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'], maxReferences: 16, maxImages: 10 },
    { id: 'openrouter:openai/gpt-image-2.6-flare', slug: 'openai/gpt-image-2.6-flare', label: 'GPT Image 2.6 Fast', falId: 'gpt-image-2.6-flare-fal', aspectRatios: GPT_IMAGE_RATIOS, resolutions: [], quality: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'], maxReferences: 16, maxImages: 10 },
    { id: 'openrouter:minimax/minimax-h3-image', slug: 'minimax/minimax-h3-image', label: 'MiniMax H3 Image', falId: 'minimax-h3-image-fal', aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', 'auto'], resolutions: ['1K', '2K', '4K'], quality: [], maxReferences: 4, maxImages: 1 },
    { id: 'openrouter:qwen/qwen-image-3', slug: 'qwen/qwen-image-3', label: 'Qwen Image 3', falId: 'qwen-image-3-fal', aspectRatios: ['1:1', '1:2', '1:4', '2:1', '2:3', '3:2', '3:4', '4:1', '4:3', '4:5', '5:4', '9:16', '16:9'], resolutions: ['1K', '2K'], quality: [], maxReferences: 4, maxImages: 6 },
    { id: 'openrouter:bytedance-seed/seedream-5-0-lite', slug: 'bytedance-seed/seedream-5-0-lite', label: 'Seedream 5.0 Lite', falId: 'seedream-5.0-lite-fal', aspectRatios: SEEDREAM_RATIOS, resolutions: ['2K', '4K'], quality: [], maxReferences: 14, maxImages: 4 },
    { id: 'openrouter:bytedance-seed/seedream-5-0-pro', slug: 'bytedance-seed/seedream-5-0-pro', label: 'Seedream 5.0 Pro', falId: 'seedream-5.0-pro-fal', aspectRatios: SEEDREAM_RATIOS, resolutions: ['1K', '2K'], quality: [], maxReferences: 14, maxImages: 1 },
    { id: 'openrouter:bytedance-seed/seedream-5-5', slug: 'bytedance-seed/seedream-5-5', label: 'Seedream 5.5', falId: 'seedream-5.5-fal', aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9', '3:2', '2:3', 'auto'], resolutions: ['1K', '2K'], quality: [], maxReferences: 10, maxImages: 4 },
    { id: 'openrouter:x-ai/grok-imagine-image-2.0', slug: 'x-ai/grok-imagine-image-2.0', label: 'Grok-Imagine 2.0', falId: 'grok-imagine-image-2.0-fal', aspectRatios: GROK_RATIOS, resolutions: ['1K', '2K'], quality: ['low', 'medium'], maxReferences: 3, maxImages: 1 },
];

const BY_ID = new Map(OPENROUTER_IMAGE_MODELS.map(model => [model.id, model]));

export const OPENROUTER_IMAGE_QUALITY_LABELS: Record<string, string> = {
    auto: '自动', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最大',
};

export const OPENROUTER_IMAGE_CONFIGS: ApiConfig[] = OPENROUTER_IMAGE_MODELS.map(model => ({
    id: model.id,
    provider: `${model.label} · OpenRouter`,
    modelName: model.slug,
    type: 'Image',
    key: '',
    url: OPENROUTER_BASE_URL,
    followGlobalBaseUrl: false,
}));

export function isOpenRouterImageModel(modelId: string | null | undefined): boolean {
    return BY_ID.has(String(modelId || '').trim());
}

export function getOpenRouterImageModel(modelId: string | null | undefined): OpenRouterImageSpec | undefined {
    return BY_ID.get(String(modelId || '').trim());
}

/** 非 OpenRouter 图像模型保持原样注入 n:1。 */
export function openRouterImageAcceptsCount(modelId: string | null | undefined): boolean {
    const spec = getOpenRouterImageModel(modelId);
    return spec ? spec.maxImages > 0 : true;
}

export function getOpenRouterImageUiRatios(modelId: string | null | undefined): string[] {
    const spec = getOpenRouterImageModel(modelId);
    if (!spec) return [];
    return ['Auto', ...spec.aspectRatios.filter(ratio => ratio !== 'auto')];
}

export function getOpenRouterImageUiResolutions(modelId: string | null | undefined): string[] {
    const spec = getOpenRouterImageModel(modelId);
    if (!spec?.resolutions.length) return [];
    const shown = spec.resolutions.map(value => value === '512' ? '512px' : value);
    return shown.length === 1 ? shown : ['Auto', ...shown];
}

export function openRouterImageEndpoint(baseUrl: string): string {
    if (isSoonStudioOpenRouterSend()) return resolveOpenRouterSoonImagesUrl();
    const root = String(baseUrl || OPENROUTER_BASE_URL).trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
    return `${root}/v1/images`;
}

/** Soon 图像文档：x-studio-channel-group: openrouter（另附 x-studio-request-model 便于日志）。官库不附加。 */
export function openRouterImageRequestHeaders(modelName: string): Record<string, string> {
    if (!isSoonStudioOpenRouterSend()) return {};
    return openRouterSoonChatHeaders(modelName);
}

function pickAllowed(raw: string | undefined, allowed: readonly string[]): string | undefined {
    const value = String(raw || '').trim();
    if (!value || /^auto$/i.test(value)) return allowed.includes('auto') ? 'auto' : undefined;
    const alias = value.toLowerCase() === '512px' ? '512' : value;
    return allowed.find(item => item.toLowerCase() === alias.toLowerCase());
}

export function resolveOpenRouterImageQuality(modelId: string | null | undefined, raw: string | undefined): string | undefined {
    const spec = getOpenRouterImageModel(modelId);
    if (!spec?.quality.length) return undefined;
    if (spec.quality.includes(String(raw || '').trim())) return String(raw).trim();
    return spec.quality.includes('high') ? 'high' : spec.quality[0];
}

export function buildOpenRouterImagePayload(input: {
    modelId: string;
    prompt: string;
    ratio?: string;
    resolution?: string;
    quality?: string;
    referenceUrls?: string[];
}): Record<string, unknown> {
    const spec = getOpenRouterImageModel(input.modelId);
    if (!spec) throw new Error(`未知的 OpenRouter 图像模型: ${input.modelId}`);
    const payload: Record<string, unknown> = { model: resolveOpenRouterRequestModelName(spec.slug), prompt: input.prompt };
    const aspectRatio = pickAllowed(input.ratio, spec.aspectRatios);
    const resolution = pickAllowed(input.resolution, spec.resolutions);
    const quality = resolveOpenRouterImageQuality(spec.id, input.quality);
    if (aspectRatio) payload.aspect_ratio = aspectRatio;
    if (resolution) payload.resolution = resolution;
    if (quality) payload.quality = quality;
    const refs = (input.referenceUrls || []).map(url => String(url || '').trim()).filter(Boolean).slice(0, spec.maxReferences);
    if (refs.length) {
        payload.input_references = refs.map(url => ({ type: 'image_url', image_url: { url } }));
    }
    return payload;
}
