/** Nano Banana - Fal（fal-ai/nano-banana，对应画布 nano-banana） */

import { RATIOS } from '../config/api.constants';
import { normalizeFalNanoBananaCommonSettings } from './falNanoBananaCommon';
import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const NANO_BANANA_FAL_MODEL_ID = 'nano-banana-fal';

/** 文生图 */
export const NANO_BANANA_FAL_API_PATH = 'fal-ai/nano-banana';
/** 图生图 / 编辑 */
export const NANO_BANANA_FAL_EDIT_API_PATH = 'fal-ai/nano-banana/edit';

export const NANO_BANANA_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export function isNanoBananaFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === NANO_BANANA_FAL_MODEL_ID;
}

/** 与画布 Nano Banana 比例选项（RATIOS）一致 */
export function normalizeNanoBananaFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!RATIOS.includes(ratio)) {
        settings.ratio = 'Auto';
    }
    if (!settings.gptImageOutputFormat) settings.gptImageOutputFormat = 'png';
    const n = Number(settings.batchSize ?? settings.batchCount ?? 1);
    const clamped = Math.min(4, Math.max(1, Number.isFinite(n) ? n : 1));
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
    normalizeFalNanoBananaCommonSettings(settings);
}

/** UI 比例 → Fal aspect_ratio（文生图 Auto → 1:1；图生图 Auto → auto） */
export function resolveNanoBananaFalAspectRatio(ratio: string | undefined, isEdit: boolean): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        return isEdit ? 'auto' : '1:1';
    }
    return r;
}

export { resolveGptImage2FalImageUrls as resolveNanoBananaFalImageUrls };
