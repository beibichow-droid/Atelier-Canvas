import { resolveSoonVideoApiKey, soonVideoApiOrigin, soonVideoRequestHeaders } from './soonVideoApi';
import { resolveGptImage2Background } from './gptImage2OfficialSize';

/**
 * Soon 网页版 gpt-image-2.6（https://soonstudio.ai/model/openai/gpt-image-2-6）：
 * JSON POST /v1/images/generations；size 为比例或 WIDTHxHEIGHT（无 1K/2K/4K）；不提供 quality；不支持蒙版；
 * 最多 9 张参考图放 images；output_format png/jpeg/webp/gif，frame_count / frame_duration_ms 仅 gif 发送。
 * 返回 task_id 时 GET /v1/images/tasks/{task_id}，沿用提交时的 API Key 与渠道分组。
 */
import {
    GPT_IMAGE_26_SOON_MODEL_ID,
    GPT_IMAGE_26_SOON_API_MODEL,
    GPT_IMAGE_26_1K_SOON_MODEL_ID,
    GPT_IMAGE_26_1K_SOON_API_MODEL,
    GPT_IMAGE_26_1K_SOON_RATIOS,
    GPT_IMAGE_25_1K_SOON_MODEL_ID,
    GPT_IMAGE_25_1K_SOON_API_MODEL,
} from './gptImage26SoonIds';
export { GPT_IMAGE_25_1K_SOON_MODEL_ID, GPT_IMAGE_25_1K_SOON_API_MODEL } from './gptImage26SoonIds';
export { GPT_IMAGE_26_1K_SOON_MODEL_ID, GPT_IMAGE_26_1K_SOON_API_MODEL, GPT_IMAGE_26_1K_SOON_RATIOS } from './gptImage26SoonIds';
export { GPT_IMAGE_26_SOON_MODEL_ID, GPT_IMAGE_26_SOON_API_MODEL, GPT_IMAGE_26_SOON_RATIOS } from './gptImage26SoonIds';
export const GPT_IMAGE_26_SOON_MAX_IMAGES = 9;
export const GPT_IMAGE_26_1K_SOON_MAX_IMAGES = 16;
export const GPT_IMAGE_26_SOON_OUTPUT_FORMATS = ['png', 'jpeg', 'webp', 'gif'] as const;
export const GPT_IMAGE_26_1K_SOON_OUTPUT_FORMATS = ['png', 'webp'] as const;
export const GPT_IMAGE_26_1K_SOON_QUALITIES = ['auto', 'low'] as const;
export const GPT_IMAGE_26_SOON_OUTPUT_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG', jpeg: 'JPEG', webp: 'WebP', gif: 'GIF 动图',
};
export const GPT_IMAGE_26_SOON_BACKGROUNDS = ['auto', 'opaque', 'transparent'] as const;
export const GPT_IMAGE_26_SOON_BACKGROUND_LABELS: Record<string, string> = {
    auto: '背景自动', opaque: '不透明', transparent: '透明底',
};

export function isGptImage26SoonModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GPT_IMAGE_26_SOON_MODEL_ID;
}

export function isGptImage26_1kSoonModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GPT_IMAGE_26_1K_SOON_MODEL_ID;
}

export function isGptImage25_1kSoonModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GPT_IMAGE_25_1K_SOON_MODEL_ID;
}

/** 走 Soon images/generations（或 2.6-1k 参考图 edits）协议的 GPT 图像模型（2.6、2.6-1k 与 2.5-1k） */
export function isSoonGptImageModel(modelId: string | undefined | null): boolean {
    return isGptImage26SoonModel(modelId) || isGptImage26_1kSoonModel(modelId) || isGptImage25_1kSoonModel(modelId);
}

const SOON_GPT_IMAGE_25_QUALITIES = ['auto', 'low', 'medium', 'high'];

export function resolveGptImage26SoonOutputFormat(settings: Record<string, unknown> | undefined): string {
    const raw = String(settings?.gptImage26OutputFormat || 'png').toLowerCase();
    return (GPT_IMAGE_26_SOON_OUTPUT_FORMATS as readonly string[]).includes(raw) ? raw : 'png';
}

export function resolveGptImage26_1kSoonOutputFormat(settings: Record<string, unknown> | undefined): string {
    const raw = String(settings?.gptImage26OutputFormat || 'png').toLowerCase();
    return (GPT_IMAGE_26_1K_SOON_OUTPUT_FORMATS as readonly string[]).includes(raw) ? raw : 'png';
}

/** Soon gpt-image-2.6-1k 比例：支持文档 11 档比例，缺省/Auto 回退 1:1 */
export function resolveGptImage26_1kSoonRatio(ratio: string | undefined | null): string {
    const raw = String(ratio || '').trim().replace(/\s+/g, '');
    return GPT_IMAGE_26_1K_SOON_RATIOS.includes(raw) ? raw : '1:1';
}

/** 比例 / WIDTHxHEIGHT 原样发送；Auto 及无法识别的值发 auto */
export function resolveGptImage26SoonSize(ratio: string | undefined | null): string {
    const raw = String(ratio || '').trim().toLowerCase().replace(/\s+/g, '');
    if (/^\d+:\d+$/.test(raw) || /^\d+x\d+$/.test(raw)) return raw;
    return 'auto';
}

export function planGptImage26SoonRequest(params: {
    apiKey?: string;
    prompt: string;
    ratio?: string;
    images?: string[];
    settings?: Record<string, unknown>;
    hasMask?: boolean;
    currentModel?: string;
}) {
    if (isGptImage26_1kSoonModel(params.currentModel)) {
        const apiModel = GPT_IMAGE_26_1K_SOON_API_MODEL;
        const apiKey = resolveSoonVideoApiKey(params.apiKey, 'gpt-image-2.6-1k 走 Soon，请先在 Soon 端点配置 API Key');
        if (params.hasMask) throw new Error('Soon gpt-image-2.6-1k 不支持蒙版编辑');
        const settings = params.settings || {};
        const images = (params.images || []).filter(Boolean);
        if (images.length > GPT_IMAGE_26_1K_SOON_MAX_IMAGES) {
            throw new Error(`Soon gpt-image-2.6-1k 最多支持 ${GPT_IMAGE_26_1K_SOON_MAX_IMAGES} 张参考图`);
        }
        const background = resolveGptImage2Background(settings.gptImageBackground as string);
        let outputFormat = resolveGptImage26_1kSoonOutputFormat(settings);
        // 文档：透明背景请使用 PNG
        if (background === 'transparent') outputFormat = 'png';
        const rawQuality = String(settings.gptImageQuality || 'auto').toLowerCase();
        const quality = (GPT_IMAGE_26_1K_SOON_QUALITIES as readonly string[]).includes(rawQuality) ? rawQuality : 'auto';
        const resolvedRatio = resolveGptImage26_1kSoonRatio(String(settings.ratio || params.ratio || ''));
        const group = String(settings.platformGroup || '').trim();
        const headers = {
            Authorization: `Bearer ${apiKey}`,
            ...soonVideoRequestHeaders(apiModel, apiKey),
            ...(group === 'default' || group === 'vip' ? { 'x-studio-channel-group': group } : {}),
        };
        return {
            endpoint: `${soonVideoApiOrigin()}/v1/images/${images.length ? 'edits' : 'generations'}`,
            apiKey,
            headers,
            payload: {
                model: apiModel,
                prompt: params.prompt.trim(),
                n: 1,
                resolution: '1K',
                ratio: resolvedRatio,
                quality,
                background,
                output_format: outputFormat,
                response_format: 'url',
                ...(images.length ? { images } : {}),
            },
        };
    }
    const is25 = isGptImage25_1kSoonModel(params.currentModel);
    const apiModel = is25 ? GPT_IMAGE_25_1K_SOON_API_MODEL : GPT_IMAGE_26_SOON_API_MODEL;
    const apiKey = resolveSoonVideoApiKey(params.apiKey, 'gpt-image-2.6 走 Soon，请先在 Soon 端点配置 API Key');
    if (params.hasMask) throw new Error('Soon gpt-image-2.6 不支持蒙版编辑');
    const settings = params.settings || {};
    const images = (params.images || []).filter(Boolean);
    if (images.length > GPT_IMAGE_26_SOON_MAX_IMAGES) {
        throw new Error(`Soon gpt-image-2.6 最多支持 ${GPT_IMAGE_26_SOON_MAX_IMAGES} 张参考图`);
    }
    const background = resolveGptImage2Background(settings.gptImageBackground as string);
    let outputFormat = resolveGptImage26SoonOutputFormat(settings);
    if (is25 && outputFormat === 'gif') outputFormat = 'png';
    const quality = String(settings.gptImageQuality || 'auto').toLowerCase();
    // 文档：透明背景请使用 PNG
    if (background === 'transparent' && outputFormat !== 'gif') outputFormat = 'png';
    const gif = outputFormat === 'gif';
    const frameCount = Math.round(Number(settings.gptImageFrameCount));
    const frameMs = Math.round(Number(settings.gptImageFrameDurationMs) / 10) * 10;
    const size = resolveGptImage26SoonSize(String(settings.ratio || params.ratio || ''));
    const group = String(settings.platformGroup || '').trim();
    const headers = {
        Authorization: `Bearer ${apiKey}`,
        ...soonVideoRequestHeaders(apiModel, apiKey),
        ...(group === 'default' || group === 'vip' ? { 'x-studio-channel-group': group } : {}),
    };
    return {
        endpoint: `${soonVideoApiOrigin()}/v1/images/generations`,
        apiKey,
        headers,
        payload: {
            model: apiModel,
            prompt: params.prompt.trim(),
            n: 1,
            size,
            background,
            output_format: outputFormat,
            ...(is25 ? { quality: SOON_GPT_IMAGE_25_QUALITIES.includes(quality) ? quality : 'auto' } : {}),
            ...(gif
                ? {
                      frame_count: Number.isFinite(frameCount) && frameCount > 0 ? Math.min(64, Math.max(2, frameCount)) : 9,
                      frame_duration_ms: Number.isFinite(frameMs) && frameMs > 0 ? Math.min(2000, Math.max(20, frameMs)) : 200,
                  }
                : {}),
            ...(images.length ? { images } : {}),
        },
    };
}

export function gptImage26SoonPollUrl(taskId: string, submitUrl = `${soonVideoApiOrigin()}/v1/images/generations`): string {
    return `${new URL(submitUrl).origin}/v1/images/tasks/${encodeURIComponent(taskId)}`;
}
