/** GPT Image 2 / 2.5 - Fal（openai/gpt-image-2*）绘画模型 */

import { contentStore } from './contentStore';
import { isRemoteHttpUrl, isTauriAssetProtocolUrl } from './canvasStorageMode';
import {
    getGptImage2FalImageSizeDimensions,
    getGptImage2OfficialSizeFromParams,
    getGptImage2ParamsFromOfficialSize,
    officialWxHToFalImageDimensions,
    normalizeGptImage2AspectRatio,
    normalizeGptImage2Resolution,
    normalizeGptImage2CustomSizeString,
    isGptImage2CustomWxHSize,
    resolveGptImage25ApiQuality,
    resolveGptImage2Background,
    type GptImage2AspectRatio,
    type GptImage2Resolution,
} from './gptImage2OfficialSize';

export const GPT_IMAGE_2_FAL_MODEL_ID = 'gpt-image-2-fal';
export const GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID = 'gpt-image-2.5-sunburst-fal';
export const GPT_IMAGE_25_FLARE_FAL_MODEL_ID = 'gpt-image-2.5-flare-fal';
export const GPT_IMAGE_26_FLARE_FAL_MODEL_ID = 'gpt-image-2.6-flare-fal';
export const GPT_IMAGE_26_FLARE_FAL_API_PATH = 'openai/gpt-image-2.6/flare/text-to-image';
/** 图生图 / 编辑（需 image_urls，最多 16 张） */
export const GPT_IMAGE_26_FLARE_FAL_EDIT_API_PATH = 'openai/gpt-image-2.6/flare/edit';
export const GPT_IMAGE_26_SUNBURST_FAL_MODEL_ID = 'gpt-image-2.6-sunburst-fal';
export const GPT_IMAGE_26_SUNBURST_FAL_API_PATH = 'openai/gpt-image-2.6/sunburst/text-to-image';
export const GPT_IMAGE_26_SUNBURST_FAL_EDIT_API_PATH = 'openai/gpt-image-2.6/sunburst/edit';

/** Fal 文生图不支持 image_size=auto，对齐 Playground fallback */
export const GPT_IMAGE_2_FAL_DEFAULT_T2I_SIZE = '1360x1024';
/** 文生图 */
export const GPT_IMAGE_2_FAL_API_PATH = 'openai/gpt-image-2';
/** 图生图 / 编辑（需 image_urls） */
export const GPT_IMAGE_2_FAL_EDIT_API_PATH = 'openai/gpt-image-2/edit';

export const GPT_IMAGE_25_SUNBURST_FAL_API_PATH = 'openai/gpt-image-2.5/sunburst/text-to-image';
export const GPT_IMAGE_25_SUNBURST_FAL_EDIT_API_PATH = 'openai/gpt-image-2.5/sunburst/edit';
export const GPT_IMAGE_25_FLARE_FAL_API_PATH = 'openai/gpt-image-2.5/flare/text-to-image';
export const GPT_IMAGE_25_FLARE_FAL_EDIT_API_PATH = 'openai/gpt-image-2.5/flare/edit';

export const GPT_IMAGE_25_FAL_MAX_REFERENCE_IMAGES = 16;
export const GPT_IMAGE_25_FAL_MAX_BATCH = 10;

/** Fal image_size 预设枚举 */
export type GptImage2FalImageSizePreset =
    | 'auto'
    | 'landscape_4_3'
    | 'landscape_16_9'
    | 'portrait_4_3'
    | 'portrait_16_9'
    | 'square_hd'
    | 'square';

/** Fal API：预设名或 { width, height }（勿用 "3840x2160" 字符串，Comfly 会拒） */
export type GptImage2FalApiImageSize =
    | GptImage2FalImageSizePreset
    | { width: number; height: number };

export const GPT_IMAGE_2_FAL_QUALITY_LABELS: Record<string, string> = {
    auto: '自动',
    high: '高',
    medium: '中',
    low: '低',
};

export const GPT_IMAGE_2_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export const GPT_IMAGE_2_FAL_QUALITY_OPTIONS = ['auto', 'high', 'medium', 'low'] as const;
export const GPT_IMAGE_2_FAL_FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;

export function isGptImage2FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GPT_IMAGE_2_FAL_MODEL_ID;
}

/** 2.5 / 2.6 Fal 共用画质、背景、尺寸及批量参数。 */
export function isGptImage25FalModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return id === GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID
        || id === GPT_IMAGE_25_FLARE_FAL_MODEL_ID
        || id === GPT_IMAGE_26_FLARE_FAL_MODEL_ID
        || id === GPT_IMAGE_26_SUNBURST_FAL_MODEL_ID;
}

export function isGptImage26FalModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return id === GPT_IMAGE_26_FLARE_FAL_MODEL_ID || id === GPT_IMAGE_26_SUNBURST_FAL_MODEL_ID;
}

/** GPT Image Fal 共用画布交互。无参考图走文生，有参考图走对应 edit。 */
export function isAnyGptImageFalModel(modelId: string | undefined | null): boolean {
    return isGptImage2FalModel(modelId) || isGptImage25FalModel(modelId);
}

export function resolveGptImageFalApiPath(
    modelId: string | undefined | null,
    isEdit: boolean,
): string {
    const id = String(modelId || '').trim();
    if (id === GPT_IMAGE_26_FLARE_FAL_MODEL_ID) {
        return isEdit ? GPT_IMAGE_26_FLARE_FAL_EDIT_API_PATH : GPT_IMAGE_26_FLARE_FAL_API_PATH;
    }
    if (id === GPT_IMAGE_26_SUNBURST_FAL_MODEL_ID) {
        return isEdit ? GPT_IMAGE_26_SUNBURST_FAL_EDIT_API_PATH : GPT_IMAGE_26_SUNBURST_FAL_API_PATH;
    }
    if (id === GPT_IMAGE_25_SUNBURST_FAL_MODEL_ID) {
        return isEdit ? GPT_IMAGE_25_SUNBURST_FAL_EDIT_API_PATH : GPT_IMAGE_25_SUNBURST_FAL_API_PATH;
    }
    if (id === GPT_IMAGE_25_FLARE_FAL_MODEL_ID) {
        return isEdit ? GPT_IMAGE_25_FLARE_FAL_EDIT_API_PATH : GPT_IMAGE_25_FLARE_FAL_API_PATH;
    }
    return isEdit ? GPT_IMAGE_2_FAL_EDIT_API_PATH : GPT_IMAGE_2_FAL_API_PATH;
}

export function resolveGptImageFalQuality(
    modelId: string | undefined | null,
    value?: string | null,
    fallback?: string | null,
): string {
    if (isGptImage25FalModel(modelId)) {
        return resolveGptImage25ApiQuality(value, fallback || (isGptImage26FalModel(modelId) ? 'high' : 'auto'));
    }
    const raw = String(value || fallback || 'high').trim().toLowerCase();
    if ((GPT_IMAGE_2_FAL_QUALITY_OPTIONS as readonly string[]).includes(raw)) return raw;
    return 'high';
}

export function resolveGptImageFalBackground(
    modelId: string | undefined | null,
    value?: string | null,
): string | undefined {
    if (!isGptImage25FalModel(modelId)) return undefined;
    return resolveGptImage2Background(value, 'auto');
}

export type GptImageFalNormalizeOptions = {
    defaultQuality?: string;
    maxBatch?: number;
};

/** 与 GPT Image 2 一致：比例 × 分辨率 → 节点 settings（ratio 存官方 WxH 便于记忆） */
export function normalizeGptImage2FalNodeSettings(
    settings: Record<string, unknown>,
    options?: GptImageFalNormalizeOptions,
): void {
    const ratioStr = String(settings.ratio || '').trim();
    const g2ar = String(settings.gptImage2AspectRatio || '').trim();
    let aspect: GptImage2AspectRatio = '1:1';
    let resFromSize: GptImage2Resolution | null = null;

    if (g2ar) {
        aspect = normalizeGptImage2AspectRatio(g2ar);
    } else if (/^\d+\s*[xX]\s*\d+$/i.test(ratioStr)) {
        const p = getGptImage2ParamsFromOfficialSize(ratioStr.toLowerCase().replace(/\s/g, ''));
        if (p) {
            aspect = normalizeGptImage2AspectRatio(p.aspectRatio);
            resFromSize = p.resolution;
        }
    } else if (/^\d+:\d+$/.test(ratioStr.replace(/\s/g, ''))) {
        aspect = normalizeGptImage2AspectRatio(ratioStr.replace(/\s/g, ''));
    } else if (ratioStr && ratioStr !== 'Auto' && ratioStr.toLowerCase() !== 'auto') {
        aspect = normalizeGptImage2AspectRatio(ratioStr);
    }

    let res = normalizeGptImage2Resolution(
        String(settings.gptImage2Resolution || resFromSize || 'auto'),
    );
    const customStored = normalizeGptImage2CustomSizeString(
        String(settings.gptImage2CustomSize || ratioStr),
    );
    if (res !== 'custom' && !resFromSize && customStored && isGptImage2CustomWxHSize(ratioStr)) {
        res = 'custom';
    }
    settings.gptImage2AspectRatio = aspect;
    settings.gptImage2Resolution = res;

    if (res === 'auto') {
        settings.ratio = 'auto';
    } else if (res === 'custom') {
        const custom = customStored || normalizeGptImage2CustomSizeString(ratioStr);
        if (custom) {
            settings.gptImage2CustomSize = custom;
            settings.ratio = custom;
        }
    } else {
        const size = getGptImage2OfficialSizeFromParams(aspect, res);
        if (size) settings.ratio = size;
    }
    if (!settings.gptImageQuality) settings.gptImageQuality = options?.defaultQuality || 'high';
    // 输出格式 UI 已隐藏，固定 png
    settings.gptImageOutputFormat = 'png';
    const n = Number(settings.batchSize ?? settings.batchCount ?? 1);
    const maxBatch = options?.maxBatch ?? 4;
    const clamped = Math.min(maxBatch, Math.max(1, Number.isFinite(n) ? n : 1));
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export function normalizeGptImage25FalNodeSettings(settings: Record<string, unknown>): void {
    normalizeGptImage2FalNodeSettings(settings, {
        defaultQuality: 'auto',
        maxBatch: GPT_IMAGE_25_FAL_MAX_BATCH,
    });
    settings.gptImageQuality = resolveGptImage25ApiQuality(String(settings.gptImageQuality || 'auto'));
    if (!settings.gptImageBackground) settings.gptImageBackground = 'auto';
}

export function normalizeAnyGptImageFalNodeSettings(
    modelId: string | undefined | null,
    settings: Record<string, unknown>,
): void {
    if (isGptImage25FalModel(modelId)) {
        if (isGptImage26FalModel(modelId) && !settings.gptImageQuality) settings.gptImageQuality = 'high';
        normalizeGptImage25FalNodeSettings(settings);
        return;
    }
    normalizeGptImage2FalNodeSettings(settings);
}

/** GPT Image 2 比例 → Fal image_size 预设（仅作兜底） */
function gptImage2AspectToFalPreset(ar: GptImage2AspectRatio): GptImage2FalImageSizePreset {
    switch (ar) {
        case '1:1':
            return 'square';
        case '16:9':
        case '21:9':
            return 'landscape_16_9';
        case '9:16':
        case '9:21':
            return 'portrait_16_9';
        case '4:3':
        case '3:2':
            return 'landscape_4_3';
        case '3:4':
        case '2:3':
        case '4:5':
            return 'portrait_4_3';
        case '5:4':
            return 'square_hd';
        default:
            return 'landscape_4_3';
    }
}

/**
 * 从节点 settings（gptImage2AspectRatio + gptImage2Resolution）解析 Fal API 的 image_size。
 * 1K/2K/4K → 官方 WxH 的 { width, height }；AUTO 或图生图未指定比例 → auto。
 */
export function resolveGptImage2FalApiImageSize(
    settings: Record<string, unknown>,
    options?: { isEdit?: boolean; allowAutoT2i?: boolean },
): GptImage2FalApiImageSize {
    const isEdit = options?.isEdit === true;
    const allowAutoT2i = options?.allowAutoT2i === true;
    const ar = normalizeGptImage2AspectRatio(String(settings.gptImage2AspectRatio || '1:1'));
    const res = normalizeGptImage2Resolution(String(settings.gptImage2Resolution || 'auto'));

    if (res === 'auto') {
        if (isEdit || allowAutoT2i) return 'auto';
        return (
            officialWxHToFalImageDimensions(GPT_IMAGE_2_FAL_DEFAULT_T2I_SIZE) ?? {
                width: 1360,
                height: 1024,
            }
        );
    }
    if (isEdit && !String(settings.gptImage2AspectRatio || '').trim()) return 'auto';

    if (res === 'custom') {
        const custom = normalizeGptImage2CustomSizeString(
            String(settings.gptImage2CustomSize || settings.ratio || ''),
        );
        if (custom) {
            const dims = officialWxHToFalImageDimensions(custom);
            if (dims) return dims;
        }
        return 'auto';
    }

    // 以 UI 比例 × 1K/2K/4K 为准（SIZE_MAP 全比例），避免 ratio 字段仍是旧档 1K
    if (res === '1k' || res === '2k' || res === '4k') {
        const dims = getGptImage2FalImageSizeDimensions(ar, res);
        if (dims) return dims;
    }

    const ratioStr = String(settings.ratio || '').trim().toLowerCase();
    const parsedRatio = getGptImage2ParamsFromOfficialSize(ratioStr);
    if (parsedRatio && parsedRatio.aspectRatio === ar && parsedRatio.resolution === res) {
        const fromRatio = officialWxHToFalImageDimensions(ratioStr);
        if (fromRatio) return fromRatio;
    }

    const official = getGptImage2OfficialSizeFromParams(ar, res);
    if (official && official !== 'auto') {
        const dims = officialWxHToFalImageDimensions(official);
        if (dims) return dims;
    }

    return gptImage2AspectToFalPreset(ar);
}

async function blobUrlToDataUrl(blobUrl: string): Promise<string> {
    const blob = await fetch(blobUrl).then((r) => {
        if (!r.ok) throw new Error('无法读取本地参考图');
        return r.blob();
    });
    return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('参考图转 Base64 失败'));
        reader.readAsDataURL(blob);
    });
}

/** 将连线/本地上传的参考图转为 Fal edit 接口可接受的 URL（公网 https 或 data URI） */
export async function resolveGptImage2FalImageUrls(refImages: string[]): Promise<string[]> {
    const urls: string[] = [];
    for (const raw of refImages) {
        let url = String(raw || '').trim();
        if (!url) continue;

        if (contentStore.isContentRef(url)) {
            await contentStore.init();
            const resolved = await contentStore.get(contentStore.extractId(url));
            if (!resolved) continue;
            url = resolved;
        }

        // Fal 云端无法拉取 convertFileSrc 的 http://asset.localhost/...，本地缓存必须物化为 data URI
        if (url.startsWith('data:image/') || isRemoteHttpUrl(url)) {
            // 已是 Fal 可下载的公网 URL，或 data URI
        } else if (url.startsWith('blob:') || isTauriAssetProtocolUrl(url)) {
            // WebView 可直读 blob / asset.localhost，勿走远程下载器
            try {
                url = await blobUrlToDataUrl(url);
            } catch {
                continue;
            }
        } else {
            // Phase3-D：local-asset 等走 prepare 原图
            try {
                const { prepareAssetForModel, toBase64String } = await import('./modelAssetTransport');
                const prepared = await prepareAssetForModel({
                    assetRef: url,
                    modelId: 'gpt-image',
                    purpose: 'image-reference',
                    requestedTransportMode: 'base64',
                });
                url = await toBase64String({ prepared, pureBase64: false });
            } catch {
                const { getBlobFromUrl, blobToDataURL } = await import('../hooks/useGeneration/helpers');
                try {
                    const blob = await getBlobFromUrl(url);
                    url = await blobToDataURL(blob);
                } catch {
                    continue;
                }
            }
        }

        if (url) urls.push(url);
    }
    return urls;
}

export function maskBase64ToFalMaskUrl(maskBase64: string): string {
    const m = String(maskBase64 || '').trim();
    if (!m) return '';
    if (m.startsWith('data:')) return m;
    return `data:image/png;base64,${m}`;
}

/** Fal uses opaque white=edit / black=keep; editing tools also supply OpenAI alpha masks. */
export async function prepareGptImageFalMask(maskBase64: string): Promise<string> {
    const bitmap = await createImageBitmap(await (await fetch(maskBase64ToFalMaskUrl(maskBase64))).blob());
    try {
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('无法转换 Fal 修复蒙版');
        ctx.drawImage(bitmap, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        // Existing opaque black/white marker masks already follow Fal's convention.
        if (!pixels.data.some((value, i) => i % 4 === 3 && value < 255)) return maskBase64;
        for (let i = 0; i < pixels.data.length; i += 4) {
            const edit = 255 - pixels.data[i + 3];
            pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = edit;
            pixels.data[i + 3] = 255;
        }
        ctx.putImageData(pixels, 0, 0);
        return canvas.toDataURL('image/png').split(',')[1];
    } finally { bitmap.close(); }
}
