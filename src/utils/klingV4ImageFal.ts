/** Kling Image V4 - Fal（kling/v4/text-to-image + kling/v4/image-to-image）绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const KLING_V4_IMAGE_FAL_MODEL_ID = 'kling-v4-image-fal';

/** Fal 文生图 */
export const KLING_V4_IMAGE_FAL_API_PATH = 'kling/v4/text-to-image';
/** Fal 图生图（1–10 张 image_urls） */
export const KLING_V4_IMAGE_FAL_EDIT_API_PATH = 'kling/v4/image-to-image';

/** 官方文档 aspect_ratio：auto / 16:9 / 9:16 / 1:1 / 4:3 / 3:4 / 3:2 / 2:3 / 21:9 */
export const KLING_V4_IMAGE_FAL_ASPECT_RATIOS = [
    'Auto',
    '16:9',
    '9:16',
    '1:1',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '21:9',
] as const;

export type KlingV4ImageFalAspectRatio = (typeof KLING_V4_IMAGE_FAL_ASPECT_RATIOS)[number];

/** 官方文档 resolution：2K（默认）/ 4K / 8K */
export const KLING_V4_IMAGE_FAL_RESOLUTIONS = ['2K', '4K', '8K'] as const;
export type KlingV4ImageFalResolution = (typeof KLING_V4_IMAGE_FAL_RESOLUTIONS)[number];

/** 官方文档 result_type：single（单图/独立多图，默认）/ series（组图） */
export const KLING_V4_IMAGE_FAL_RESULT_TYPES = ['single', 'series'] as const;
export type KlingV4ImageFalResultType = (typeof KLING_V4_IMAGE_FAL_RESULT_TYPES)[number];

export const KLING_V4_IMAGE_FAL_RESULT_TYPE_LABELS: Record<KlingV4ImageFalResultType, string> = {
    single: '单图',
    series: '组图',
};

/** 组图张数预设：auto 或 2–10（默认 4） */
export const KLING_V4_IMAGE_FAL_SERIES_AMOUNTS = ['auto', '2', '4', '6', '9'] as const;

/** 官方文档 num_images：1–9；画布 1×/2×/4×/9× 全部原生单请求支持 */
export const KLING_V4_IMAGE_FAL_MAX_BATCH = 9;
/** 官方文档 image_urls：1–10 张 */
export const KLING_V4_IMAGE_FAL_MAX_REFERENCE_IMAGES = 10;

export function isKlingV4ImageFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_V4_IMAGE_FAL_MODEL_ID;
}

export function apiPathForKlingV4ImageFal(isEdit: boolean): string {
    return isEdit ? KLING_V4_IMAGE_FAL_EDIT_API_PATH : KLING_V4_IMAGE_FAL_API_PATH;
}

export function resolveKlingV4ImageFalAspectRatio(ratio: string | undefined | null): string {
    const raw = String(ratio ?? 'Auto').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto') return 'auto';
    if ((KLING_V4_IMAGE_FAL_ASPECT_RATIOS as readonly string[]).includes(raw)) return raw;
    return 'auto';
}

export function resolveKlingV4ImageFalResolution(value: unknown): KlingV4ImageFalResolution {
    const raw = String(value ?? '2K').trim().toUpperCase();
    if (raw === '4K' || raw === '8K') return raw;
    return '2K';
}

export function resolveKlingV4ImageFalResultType(value: unknown): KlingV4ImageFalResultType {
    return String(value ?? '').trim().toLowerCase() === 'series' ? 'series' : 'single';
}

export function resolveKlingV4ImageFalSeriesAmount(value: unknown): 'auto' | number {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'auto') return 'auto';
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 2 && n <= 10) return n;
    return 4;
}

export function clampKlingV4ImageFalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(KLING_V4_IMAGE_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

/** 画布 @1 / @图片1 / 图片1 → Kling V4 @Image1 */
export function convertKlingV4ImageFalPromptTags(prompt: string): string {
    return String(prompt || '')
        .replace(/@(?:图片|img)?(\d+)/gi, (_full, numStr: string) => `@Image${numStr}`)
        .replace(/图片(\d+)/g, (_full, numStr: string) => `@Image${numStr}`);
}

export function normalizeKlingV4ImageFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(KLING_V4_IMAGE_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    settings.resolution = resolveKlingV4ImageFalResolution(settings.resolution);
    settings.klingV4ImageResultType = resolveKlingV4ImageFalResultType(settings.klingV4ImageResultType);
    const seriesAmount = resolveKlingV4ImageFalSeriesAmount(settings.klingV4ImageSeriesAmount);
    settings.klingV4ImageSeriesAmount = String(seriesAmount);
    const clamped = clampKlingV4ImageFalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export { resolveGptImage2FalImageUrls as resolveKlingV4ImageFalImageUrls };
