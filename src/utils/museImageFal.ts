/** Muse-Image - Fal（meta/muse-image/text-to-image + /edit）绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const MUSE_IMAGE_FAL_MODEL_ID = 'muse-image-fal';

/** Fal 文生图 */
export const MUSE_IMAGE_FAL_API_PATH = 'meta/muse-image/text-to-image';
/** Fal 图生图 / 编辑（需 image_urls，1–10 张） */
export const MUSE_IMAGE_FAL_EDIT_API_PATH = 'meta/muse-image/edit';

/** Fal 文档 aspect_ratio + 画布 Auto（省略该字段，由 Muse 自动定尺寸） */
export const MUSE_IMAGE_FAL_ASPECT_RATIOS = [
    'Auto',
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '21:9',
    '9:21',
    '3:2',
    '2:3',
] as const;

export type MuseImageFalAspectRatio = (typeof MUSE_IMAGE_FAL_ASPECT_RATIOS)[number];

export const MUSE_IMAGE_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export const MUSE_IMAGE_FAL_FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;

/** Fal 文档 num_images 上限 10；画布 Fal 绘画与其它渠道一致先夹到 4 */
export const MUSE_IMAGE_FAL_MAX_BATCH = 4;
/** Fal 文档 image_urls：1–10 */
export const MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES = 10;

export function isMuseImageFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === MUSE_IMAGE_FAL_MODEL_ID;
}

export function normalizeMuseImageFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(MUSE_IMAGE_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    if (!settings.gptImageOutputFormat) settings.gptImageOutputFormat = 'png';
    const n = Number(settings.batchSize ?? settings.batchCount ?? 1);
    const clamped = Math.min(
        MUSE_IMAGE_FAL_MAX_BATCH,
        Math.max(1, Number.isFinite(n) ? n : 1),
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

/**
 * UI 比例 → Fal aspect_ratio。
 * Auto / 空：省略字段（文档：If omitted, Muse chooses dimensions automatically）。
 */
export function resolveMuseImageFalAspectRatio(ratio: string | undefined): string | undefined {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') return undefined;
    if ((MUSE_IMAGE_FAL_ASPECT_RATIOS as readonly string[]).includes(r)) return r;
    return undefined;
}

export { resolveGptImage2FalImageUrls as resolveMuseImageFalImageUrls };
