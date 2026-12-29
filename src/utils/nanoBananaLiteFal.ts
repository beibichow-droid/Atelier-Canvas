/** Nano Banana 2 Lite - Fal（google/nano-banana-2-lite，对应画布 gemini-3.1-flash-lite-image） */

import { GEMINI_IMAGE_RATIOS } from '../config/api.constants';
import { normalizeFalNanoBananaCommonSettings } from './falNanoBananaCommon';
import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID = 'gemini-3.1-flash-lite-image-fal';

/** 文生图 */
export const NANO_BANANA_LITE_FAL_API_PATH = 'google/nano-banana-2-lite';
/** 图生图 / 编辑 */
export const NANO_BANANA_LITE_FAL_EDIT_API_PATH = 'google/nano-banana-2-lite/edit';

export const NANO_BANANA_LITE_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export function isGemini31FlashLiteImageFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID;
}

/** 与画布 Nano Banana 2 Lite（gemini-3.1-flash-lite-image）UI 一致：Gemini 比例、仅 1K */
export function normalizeGemini31FlashLiteImageFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!GEMINI_IMAGE_RATIOS.includes(ratio)) {
        settings.ratio = 'Auto';
    }
    settings.resolution = '1K';
    if (!settings.gptImageOutputFormat) settings.gptImageOutputFormat = 'png';
    const n = Number(settings.batchSize ?? settings.batchCount ?? 1);
    const clamped = Math.min(4, Math.max(1, Number.isFinite(n) ? n : 1));
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
    normalizeFalNanoBananaCommonSettings(settings);
}

/** UI 比例 → Fal aspect_ratio（Auto → auto，与 Fal Lite 文档默认一致） */
export function resolveGemini31FlashLiteImageFalAspectRatio(ratio: string | undefined): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') return 'auto';
    return r;
}

export { resolveGptImage2FalImageUrls as resolveGemini31FlashLiteImageFalImageUrls };
