/** Nano Banana 2.1 - Fal（google/nano-banana-2.1，有参考图时走 /edit） */

import { GEMINI_IMAGE_RATIOS } from '../config/api.constants';
import { normalizeFalNanoBananaCommonSettings } from './falNanoBananaCommon';
import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const GEMINI_NANO_BANANA_21_FAL_MODEL_ID = 'gemini-nano-banana-2.1-fal';

/** 文生图 */
export const NANO_BANANA_21_FAL_API_PATH = 'google/nano-banana-2.1';
/** 图生图 / 编辑：有参考图时自动使用，不在界面里手动切换 */
export const NANO_BANANA_21_FAL_EDIT_API_PATH = 'google/nano-banana-2.1/edit';

export const NANO_BANANA_21_FAL_RESOLUTIONS = ['Auto', '1K', '2K', '4K'] as const;

export const NANO_BANANA_21_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

/** Fal 文档默认；不单独做切换控件 */
export const NANO_BANANA_21_FAL_THINKING_LEVEL = 'medium';

export function isGeminiNanoBanana21FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GEMINI_NANO_BANANA_21_FAL_MODEL_ID;
}

/** 与画布 Nano Banana 2.1 一致：Gemini 比例、Auto / 1K / 2K / 4K */
export function normalizeGeminiNanoBanana21FalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!GEMINI_IMAGE_RATIOS.includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || 'Auto').trim();
    if (!NANO_BANANA_21_FAL_RESOLUTIONS.includes(res as (typeof NANO_BANANA_21_FAL_RESOLUTIONS)[number])) {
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

/** UI 比例 → Fal aspect_ratio（Auto → auto） */
export function resolveGeminiNanoBanana21FalAspectRatio(ratio: string | undefined): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') return 'auto';
    return r;
}

/** UI 分辨率 → Fal resolution（仅 1K / 2K / 4K；Auto → 1K） */
export function resolveGeminiNanoBanana21FalResolution(
    resolution: string | undefined,
): '1K' | '2K' | '4K' {
    const res = String(resolution || 'Auto').trim();
    if (res === '4K') return '4K';
    if (res === '2K') return '2K';
    return '1K';
}

export { resolveGptImage2FalImageUrls as resolveGeminiNanoBanana21FalImageUrls };
