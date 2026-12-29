/** 图层拆分运行时：看图规划、红框标注、本地抠图。逐层出图走现有图生图。 */
import { beginModelDownload } from './modelDownloadProgress';
import type { ApiConfig } from '../config/api.types';
import { apiConfigManager } from '../config';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { requestCanvasAccountVision } from '../utils/toolVisionModels';
import { resolveOpenAiCompatChatCompletionsUrl } from '../utils/deepseekOfficial';
import { fetchNativeChatOrCompatible } from '../features/apiAccess/nativeChatTransport';
import { withTimeout } from '../utils/fetchWithTimeout';
import { getBlobFromUrl } from '../hooks/useGeneration/helpers';
import { pickCutoutDevice } from '../features/imageCutout/convertCutout';
import {
    alignSize,
    buildPlannerPrompt,
    cutoutDefaults,
    parseLayerPlan,
    smoothstep,
    type CutoutSettings,
    type OneClickCutoutMode,
    type OneClickLayerPlan,
} from '../utils/oneClickLayerSplit';

export type NormalizedBox = { id: number; left: number; top: number; right: number; bottom: number };

function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png'): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG 编码失败'))), type);
    });
}

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        if (/^https?:/i.test(url)) img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('无法读取图片'));
        img.src = url;
    });
}

function messageText(content: unknown): string {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map((part) => {
                if (typeof part === 'string') return part;
                if (part && typeof part === 'object' && 'text' in part) return String((part as { text?: unknown }).text || '');
                return '';
            })
            .join('');
    }
    return '';
}

async function imageUrlToPlannerDataUrl(url: string): Promise<string> {
    if (url.startsWith('data:image/')) return url;
    const blob = await getBlobFromUrl(url, { compressForApi: false });
    const objectUrl = URL.createObjectURL(blob);
    try {
        const img = await loadImage(objectUrl);
        const maxEdge = 1280;
        const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight, 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建规划图');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.85);
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

export async function planLayersWithChat(input: {
    imageUrl: string;
    count: number;
    config: ApiConfig;
    platformGroup?: string;
}): Promise<OneClickLayerPlan[]> {
    const dataUrl = await imageUrlToPlannerDataUrl(input.imageUrl);
    const accountText = await requestCanvasAccountVision(input.config, buildPlannerPrompt(input.count), [dataUrl]);
    if (accountText !== null) {
        if (!accountText.trim()) throw new Error('视觉模型没有返回图层规划');
        return parseLayerPlan(accountText, input.count);
    }
    const baseUrl = apiConfigManager.getResolvedModelBaseUrl(input.config.id);
    const apiKey = resolveNodeApiKey(input.config.key, apiConfigManager.getGlobalApiKey(), input.config.savedApiKeyId, {
        platformGroup: input.platformGroup,
        modelId: input.config.id,
        modelName: input.config.modelName,
        baseUrl,
        modelSavedApiKeyId: input.config.savedApiKeyId,
    });
    if (!apiKey) throw new Error('请先在 API 设置中填写对话模型的 Key');
    if (!baseUrl) throw new Error('未配置对话模型地址');
    const endpoint = resolveOpenAiCompatChatCompletionsUrl(baseUrl);
    const response = await withTimeout(
        fetchNativeChatOrCompatible(
            endpoint,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${apiKey}`,
                },
                body: JSON.stringify({
                    model: input.config.modelName || input.config.id,
                    temperature: 0.2,
                    max_tokens: 2048,
                    messages: [
                        {
                            role: 'user',
                            content: [
                                { type: 'text', text: buildPlannerPrompt(input.count) },
                                { type: 'image_url', image_url: { url: dataUrl } },
                            ],
                        },
                    ],
                }),
            },
            input.config.nativeChat,
        ),
        180000,
        '图层规划',
    );
    const text = await response.text();
    let json: Record<string, unknown> = {};
    try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
        if (!response.ok) throw new Error(`图层规划失败（HTTP ${response.status}）`);
    }
    if (!response.ok) {
        const err = json.error;
        const message =
            (err && typeof err === 'object' && 'message' in err ? String((err as { message?: unknown }).message || '') : '') ||
            (typeof json.message === 'string' ? json.message : '') ||
            `图层规划失败（HTTP ${response.status}）`;
        throw new Error(message);
    }
    const choices = Array.isArray(json.choices) ? json.choices : [];
    const first = choices[0] as { message?: { content?: unknown } } | undefined;
    const content = messageText(first?.message?.content);
    if (!content.trim()) throw new Error('视觉模型没有返回图层规划');
    return parseLayerPlan(content, input.count);
}

export async function redrawPng(url: string, width: number, height: number): Promise<Blob> {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = width || img.naturalWidth;
    canvas.height = height || img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建图层画布');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvasToBlob(canvas);
}

export async function renderRegionAnnotation(input: {
    imageUrl: string;
    box: NormalizedBox;
    width: number;
    height: number;
}): Promise<Blob> {
    const img = await loadImage(input.imageUrl);
    const canvas = document.createElement('canvas');
    canvas.width = input.width || img.naturalWidth;
    canvas.height = input.height || img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建框选标注图');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const x = input.box.left * canvas.width;
    const y = input.box.top * canvas.height;
    const w = (input.box.right - input.box.left) * canvas.width;
    const h = (input.box.bottom - input.box.top) * canvas.height;
    ctx.strokeStyle = '#ff2424';
    ctx.lineWidth = Math.max(4, Math.round(Math.min(canvas.width, canvas.height) * 0.008));
    ctx.strokeRect(x, y, w, h);
    const fontSize = Math.max(20, Math.round(Math.min(canvas.width, canvas.height) * 0.04));
    ctx.font = `700 ${fontSize}px sans-serif`;
    const label = String(input.box.id);
    const badgeWidth = ctx.measureText(label).width + fontSize * 0.8;
    const badgeY = Math.max(0, y - fontSize * 1.3);
    ctx.fillStyle = '#ff2424';
    ctx.fillRect(x, badgeY, badgeWidth, fontSize * 1.3);
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + fontSize * 0.4, badgeY + fontSize * 0.65);
    return canvasToBlob(canvas);
}

function paintMatte(image: ImageData, settings: CutoutSettings) {
    const data = image.data;
    const lo = Math.min(settings.foreground - 1, settings.background) / 100;
    const hi = Math.max(settings.background + 1, settings.foreground) / 100;
    const blend = (settings.feather / 100) * 0.7;
    const defringe = settings.defringe / 100;
    for (let i = 0; i < data.length; i += 4) {
        const alpha = data[i + 3] / 255;
        let next = smoothstep(lo, hi, Math.max(0, Math.min(1, alpha - settings.edge / 100)));
        next = next * (1 - blend) + alpha * blend;
        if (defringe && alpha > 0.01 && alpha < 0.99) {
            const k = defringe * (1 - alpha);
            for (let channel = 0; channel < 3; channel++) {
                const value = data[i + channel];
                const unmix = Math.max(0, Math.min(255, (value - 255 * (1 - alpha)) / alpha));
                data[i + channel] = Math.round(value * (1 - k) + unmix * k);
            }
        }
        data[i + 3] = Math.round(next * 255);
    }
}

async function composeMatte(blob: Blob, mode: OneClickCutoutMode): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
        bitmap.close();
        throw new Error('无法收边');
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    paintMatte(image, cutoutDefaults(mode));
    ctx.putImageData(image, 0, 0);
    return canvasToBlob(canvas);
}

async function effectCutout(blob: Blob): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
        bitmap.close();
        throw new Error('无法做特效抠图');
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = image.data;
    let translucent = 0;
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 250) translucent += 1;
    }
    if (!(translucent > (data.length / 4) * 0.005)) {
        for (let i = 0; i < data.length; i += 4) {
            const lum = Math.min(data[i], data[i + 1], data[i + 2]);
            data[i + 3] = Math.round((1 - smoothstep(6, 242, lum)) * 255);
        }
        ctx.putImageData(image, 0, 0);
    }
    return canvasToBlob(canvas);
}

async function subjectCutout(blob: Blob): Promise<Blob> {
    if (typeof crossOriginIsolated === 'undefined' || !crossOriginIsolated) {
        try {
            const ort = await import('onnxruntime-web');
            ort.env.wasm.numThreads = 1;
        } catch { /* 环境不支持多线程时保持单线程，避免控制台误报 */ }
    }
    const imgly = await import('@imgly/background-removal');
    const removeBackground = imgly.removeBackground ?? imgly.default;
    if (typeof removeBackground !== 'function') throw new Error('本地抠图引擎加载失败');
    const device = await pickCutoutDevice();
    const download = beginModelDownload('本地抠图模型');
    let cut: Blob;
    try {
        const { withImglyModelFetch } = await import('../features/imageCutout/imglyModelFetch');
        const { ensureCutoutSourceBlob } = await import('../features/imageCutout/cutoutCore');
        const imageBlob = await ensureCutoutSourceBlob(blob);
        cut = await withImglyModelFetch(() => removeBackground(imageBlob, {
            device,
            model: 'isnet_fp16',
            proxyToWorker: false,
            output: { format: 'image/png', quality: 1 },
            progress: (key, current, total) => {
                if (String(key).includes('fetch')) download.update({ phase: 'downloading', message: String(key).replace(/^fetch:/, ''), receivedBytes: current, totalBytes: total });
                else download.close();
            },
        }));
    } finally { download.close(); }
    if (!cut?.size) throw new Error('抠图结果为空');
    return cut;
}

async function opaqueCoverage(blob: Blob): Promise<number> {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
        bitmap.close();
        return 1;
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = 0;
    let seen = 0;
    for (let i = 3; i < data.length; i += 4 * 16) {
        seen += 1;
        if (data[i] > 16) opaque += 1;
    }
    return seen ? opaque / seen : 1;
}

export async function transparentizeLayer(blob: Blob, mode: OneClickCutoutMode): Promise<Blob> {
    const matte = mode === 'effect' ? await effectCutout(blob) : await subjectCutout(blob);
    const composed = await composeMatte(matte, mode);
    // 纯色底板没有可分离主体，抠图会把整层抠空；这时保留生成图本身。
    if ((await opaqueCoverage(composed)) < 0.02) return blob;
    return composed;
}

export async function measureImageSize(url: string): Promise<{ width: number; height: number }> {
    const img = await loadImage(url);
    return {
        width: img.naturalWidth || 1024,
        height: img.naturalHeight || 1024,
    };
}

export function outputSizeOf(width: number, height: number): { width: number; height: number } {
    return alignSize(width || 1024, height || 1024);
}
