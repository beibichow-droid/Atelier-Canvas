/** Nano Banana 2 - Fal（fal-ai/nano-banana-2，对应画布 gemini-3.1-flash-image-preview） */

import { GEMINI_IMAGE_RATIOS } from '../config/api.constants';
import { normalizeFalNanoBananaCommonSettings } from './falNanoBananaCommon';
import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const GEMINI_31_FLASH_IMAGE_FAL_MODEL_ID = 'gemini-3.1-flash-image-preview-fal';

/** 文生图 */
export const NANO_BANANA_2_FLASH_FAL_API_PATH = 'fal-ai/nano-banana-2';
/** 图生图 / 编辑 */
export const NANO_BANANA_2_FLASH_FAL_EDIT_API_PATH = 'fal-ai/nano-banana-2/edit';

export const NANO_BANANA_2_FLASH_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export function isGemini31FlashImageFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GEMINI_31_FLASH_IMAGE_FAL_MODEL_ID;
}

/** 与画布 Nano Banana 2（gemini-3.1-flash-image-preview）UI 一致 */
export function normalizeGemini31FlashImageFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!GEMINI_IMAGE_RATIOS.includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || 'Auto').trim();
    if (!['Auto', '512px', '1K', '2K', '4K'].includes(res)) {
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

/** UI 比例 → Fal aspect_ratio（Auto → auto，与 Fal 文档默认一致） */
export function resolveGemini31FlashImageFalAspectRatio(ratio: string | undefined): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') return 'auto';
    return r;
}

/** UI 分辨率 → Fal resolution（512px → 0.5K；Auto → 1K） */
export function resolveGemini31FlashImageFalResolution(
    resolution: string | undefined,
): '0.5K' | '1K' | '2K' | '4K' {
    const res = String(resolution || 'Auto').trim();
    if (res === '512px') return '0.5K';
    if (res === '4K') return '4K';
    if (res === '2K') return '2K';
    if (res === '1K') return '1K';
    return '1K';
}

export { resolveGptImage2FalImageUrls as resolveGemini31FlashImageFalImageUrls };
