/** Nano Banana Pro - Fal（fal-ai/gemini-3-pro-image-preview）绘画模型 */

import { normalizeFalNanoBananaCommonSettings } from './falNanoBananaCommon';
import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const NANO_BANANA_2_FAL_MODEL_ID = 'nano-banana-2-fal';

/** 文生图 */
export const NANO_BANANA_2_FAL_API_PATH = 'fal-ai/gemini-3-pro-image-preview';
/** 图生图 / 编辑 */
export const NANO_BANANA_2_FAL_EDIT_API_PATH = 'fal-ai/gemini-3-pro-image-preview/edit';

/** Fal 文档支持的 aspect_ratio（与 GEMINI_IMAGE_RATIOS_PRO 一致） */
export const NANO_BANANA_2_FAL_ASPECT_RATIOS = [
    'Auto',
    '1:1',
    '2:3',
    '3:2',
    '3:4',
    '4:3',
    '4:5',
    '5:4',
    '9:16',
    '16:9',
    '21:9',
] as const;

export const NANO_BANANA_2_FAL_RESOLUTIONS = ['Auto', '1K', '2K', '4K'] as const;

export const NANO_BANANA_2_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export const NANO_BANANA_2_FAL_FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;

export function isNanoBanana2FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === NANO_BANANA_2_FAL_MODEL_ID;
}

/** 与 Nano Banana 2 节点默认一致 */
export function normalizeNanoBanana2FalNodeSettings(settings: Record<string, unknown>): void {
    if (!settings.ratio || !NANO_BANANA_2_FAL_ASPECT_RATIOS.includes(settings.ratio as (typeof NANO_BANANA_2_FAL_ASPECT_RATIOS)[number])) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || 'Auto').trim();
    if (!NANO_BANANA_2_FAL_RESOLUTIONS.includes(res as (typeof NANO_BANANA_2_FAL_RESOLUTIONS)[number])) {
        settings.resolution = 'Auto';
    }
    if (!settings.gptImageOutputFormat) settings.gptImageOutputFormat = 'png';
    const n = Number(settings.batchSize ?? settings.batchCount ?? 1);
    const clamped = Math.min(4, Math.max(1, Number.isFinite(n) ? n : 1));
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
    normalizeFalNanoBananaCommonSettings(settings);
}

/** UI 比例 → Fal aspect_ratio（文生图 Auto 默认 1:1；图生图 Auto 为 auto） */
export function resolveNanoBanana2FalAspectRatio(
    ratio: string | undefined,
    isEdit: boolean,
): string | undefined {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        return isEdit ? 'auto' : '1:1';
    }
    return r;
}

/** UI 分辨率 → Fal resolution（1K / 2K / 4K；Auto → 1K） */
export function resolveNanoBanana2FalResolution(resolution: string | undefined): '1K' | '2K' | '4K' {
    const res = String(resolution || 'Auto').trim();
    if (res === '4K') return '4K';
    if (res === '2K') return '2K';
    return '1K';
}

export { resolveGptImage2FalImageUrls as resolveNanoBanana2FalImageUrls };
