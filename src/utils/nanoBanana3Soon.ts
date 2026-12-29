import { sharedEndpointId } from '../config/endpointConnections';
import { resolveOriginalImageBlobForGenApi } from './agentAliyunOssMedia';
import { mimeToImageFileExtension, sniffImageMimeFromUint8 } from './helpers';
import {
    GEMINI_NANO_BANANA_3_SOON_API_MODEL,
    GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
    GEMINI_NANO_BANANA_3_SOON_RATIOS,
    isGeminiNanoBanana3SoonModel,
} from './nanoBanana3SoonIds';
import { resolveSoonVideoApiKey, soonVideoApiOrigin, soonVideoRequestHeaders } from './soonVideoApi';

export {
    GEMINI_NANO_BANANA_3_SOON_API_MODEL,
    GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
    GEMINI_NANO_BANANA_3_SOON_RATIOS,
    GEMINI_NANO_BANANA_3_SOON_RESOLUTIONS,
    isGeminiNanoBanana3SoonModel,
} from './nanoBanana3SoonIds';

/**
 * Soon 网页版 gemini-nano-banana-3（https://soonstudio.ai/model/google/gemini-nano-banana-3）：
 * - 文生图：POST /v1/images/generations/async
 * - 参考图编辑：POST /v1/images/edits，逐张追加 image 文件（最多 14 张，不支持蒙版）
 * - 轮询：GET /v1/images/tasks/{task_id}（必要时 GET /v1/images/tasks/{task_id}/result）
 * - 参数：model / prompt / n=1 / size / aspect_ratio / image_size (1K/2K/4K/8K) / response_format='url'
 *   / output_format (jpeg/png/webp/svg) / thinking_level (minimal/medium/high，默认 medium 可省略)
 */
export const GEMINI_NANO_BANANA_3_SOON_MAX_IMAGES = 14;
export const GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMATS = ['jpeg', 'png', 'webp', 'svg'] as const;
export type NanoBanana3SoonOutputFormat = (typeof GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMATS)[number];
export const GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMAT_LABELS: Record<NanoBanana3SoonOutputFormat, string> = {
    jpeg: 'JPEG',
    png: 'PNG',
    webp: 'WebP',
    svg: 'SVG',
};

export const GEMINI_NANO_BANANA_3_SOON_THINKING_LEVELS = ['minimal', 'medium', 'high'] as const;
export type NanoBanana3SoonThinkingLevel = (typeof GEMINI_NANO_BANANA_3_SOON_THINKING_LEVELS)[number];

const SUPPORTED_ASPECT_RATIOS = GEMINI_NANO_BANANA_3_SOON_RATIOS.filter(
    (ratio): ratio is Exclude<(typeof GEMINI_NANO_BANANA_3_SOON_RATIOS)[number], 'Auto'> => ratio !== 'Auto',
);

const IMAGE_SIZE_BASE_PX: Record<'1K' | '2K' | '4K' | '8K', number> = {
    '1K': 1024,
    '2K': 2048,
    '4K': 4096,
    '8K': 8192,
};

/** 旧节点保留通用 gemini-nano-banana-3 ID，发往 Soon 网关时自动按 Soon 异步协议发送与轮询。 */
export function resolveNanoBanana3GatewayModel(model: string, baseUrl: string | undefined): string {
    return String(model || '').trim() === GEMINI_NANO_BANANA_3_SOON_API_MODEL
        && sharedEndpointId(baseUrl || '') === 'soonstudio'
        ? GEMINI_NANO_BANANA_3_SOON_MODEL_ID
        : model;
}

/** 空值、Auto 或非法比例按 Soon 文档回退为 1:1 */
export function resolveNanoBanana3SoonAspectRatio(ratio: string | undefined | null): string {
    const raw = String(ratio || '').trim().replace(/\s+/g, '');
    if (!raw || raw.toLowerCase() === 'auto') return '1:1';
    return (SUPPORTED_ASPECT_RATIOS as readonly string[]).includes(raw) ? raw : '1:1';
}

/** 分辨率档位：1K / 2K / 4K / 8K，缺省或 Auto 回退 1K */
export function resolveNanoBanana3SoonImageSize(resolution: string | undefined | null): '1K' | '2K' | '4K' | '8K' {
    const raw = String(resolution || '').trim().toUpperCase();
    if (raw === '2K' || raw === '4K' || raw === '8K') return raw;
    return '1K';
}

/** 按 aspect_ratio 与 image_size 计算像素尺寸 WIDTHxHEIGHT（1:1 严格为 1024/2048/4096/8192） */
export function resolveNanoBanana3SoonPixelSize(
    aspectRatio: string,
    imageSize: '1K' | '2K' | '4K' | '8K',
): string {
    const base = IMAGE_SIZE_BASE_PX[imageSize];
    const [rwRaw, rhRaw] = aspectRatio.split(':').map(Number);
    if (!Number.isFinite(rwRaw) || !Number.isFinite(rhRaw) || rwRaw <= 0 || rhRaw <= 0 || rwRaw === rhRaw) {
        return `${base}x${base}`;
    }
    const targetArea = base * base;
    const width = Math.max(64, Math.round(Math.sqrt((targetArea * rwRaw) / rhRaw) / 16) * 16);
    const height = Math.max(64, Math.round(Math.sqrt((targetArea * rhRaw) / rwRaw) / 16) * 16);
    return `${width}x${height}`;
}

export function resolveNanoBanana3SoonOutputFormat(settings: Record<string, unknown> | undefined): NanoBanana3SoonOutputFormat {
    const raw = String(settings?.nb3SoonOutputFormat || 'jpeg').trim().toLowerCase();
    return (GEMINI_NANO_BANANA_3_SOON_OUTPUT_FORMATS as readonly string[]).includes(raw)
        ? (raw as NanoBanana3SoonOutputFormat)
        : 'jpeg';
}

export function resolveNanoBanana3SoonThinkingLevel(settings: Record<string, unknown> | undefined): NanoBanana3SoonThinkingLevel {
    const raw = String(settings?.nb3ThinkingLevel || 'medium').trim().toLowerCase();
    return (GEMINI_NANO_BANANA_3_SOON_THINKING_LEVELS as readonly string[]).includes(raw)
        ? (raw as NanoBanana3SoonThinkingLevel)
        : 'medium';
}

export async function planNanoBanana3SoonRequest(params: {
    currentModel?: string;
    apiKey?: string;
    prompt: string;
    ratio?: string;
    resolution?: string;
    images?: string[];
    settings?: Record<string, unknown>;
    hasMask?: boolean;
}, readImage: (url: string) => Promise<Blob> = resolveOriginalImageBlobForGenApi) {
    if (params.currentModel && !isGeminiNanoBanana3SoonModel(params.currentModel)) {
        throw new Error('不是 Soon gemini-nano-banana-3 模型');
    }
    const apiKey = resolveSoonVideoApiKey(
        params.apiKey,
        'gemini-nano-banana-3 走 Soon，请先在 Soon 端点配置 API Key',
    );
    if (params.hasMask) throw new Error('Soon gemini-nano-banana-3 不支持蒙版编辑');
    const images = params.images || [];
    if (images.length > GEMINI_NANO_BANANA_3_SOON_MAX_IMAGES) {
        throw new Error(`Soon gemini-nano-banana-3 最多支持 ${GEMINI_NANO_BANANA_3_SOON_MAX_IMAGES} 张参考图`);
    }
    const settings = params.settings || {};
    const aspectRatio = resolveNanoBanana3SoonAspectRatio(String(settings.ratio || params.ratio || ''));
    const imageSize = resolveNanoBanana3SoonImageSize(String(settings.resolution || params.resolution || ''));
    const size = resolveNanoBanana3SoonPixelSize(aspectRatio, imageSize);
    const outputFormat = resolveNanoBanana3SoonOutputFormat(settings);
    const thinkingLevel = resolveNanoBanana3SoonThinkingLevel(settings);
    const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        ...soonVideoRequestHeaders(GEMINI_NANO_BANANA_3_SOON_API_MODEL, apiKey, settings.platformGroup),
    };
    const fields = {
        model: GEMINI_NANO_BANANA_3_SOON_API_MODEL,
        prompt: params.prompt.trim(),
        n: 1,
        size,
        aspect_ratio: aspectRatio,
        image_size: imageSize,
        response_format: 'url',
        output_format: outputFormat,
        ...(thinkingLevel !== 'medium' ? { thinking_level: thinkingLevel } : {}),
    };
    const base = `${soonVideoApiOrigin()}/v1/images`;
    if (!images.length) {
        headers['Content-Type'] = 'application/json';
        return { endpoint: `${base}/generations/async`, apiKey, headers, payload: fields, useMultipart: false };
    }

    // 直接提交原图文件，避免网关无法拉取本地地址、受限链接或带签名的 OSS 地址。
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
    for (const [i, url] of images.entries()) {
        const label = `Nano Banana 3 第 ${i + 1} 张参考图`;
        if (!url.trim()) throw new Error(`${label}为空，请重新选择图片。`);
        const blob = await readImage(url).catch((cause) => {
            throw new Error(`${label}读取失败，请检查原图是否可用或重新上传。`, { cause });
        });
        if (blob.size > 35 * 1024 * 1024) throw new Error(`${label}超过 35 MB，请压缩后重试。`);
        const mime = sniffImageMimeFromUint8(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
        if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
            throw new Error(`${label}格式无效，请上传 PNG、JPEG 或 WebP 文件。`);
        }
        const file = blob.type === mime ? blob : blob.slice(0, blob.size, mime);
        form.append('image', file, `input_${i}.${mimeToImageFileExtension(mime)}`);
    }
    return { endpoint: `${base}/edits`, apiKey, headers, payload: form, useMultipart: true };
}

export function nanoBanana3SoonPollUrl(
    taskId: string,
    submitUrl = `${soonVideoApiOrigin()}/v1/images/generations/async`,
): string {
    return `${new URL(submitUrl).origin}/v1/images/tasks/${encodeURIComponent(taskId)}`;
}

export function nanoBanana3SoonResultUrl(
    taskId: string,
    submitUrl = `${soonVideoApiOrigin()}/v1/images/generations/async`,
): string {
    return `${nanoBanana3SoonPollUrl(taskId, submitUrl)}/result`;
}
