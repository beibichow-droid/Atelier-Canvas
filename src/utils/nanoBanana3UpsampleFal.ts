/**
 * Nano Banana 3 Upsample（Fal）：google/nano-banana-3/upsample
 * 只做放大，不收提示词；保持原构图与比例。
 * 入参（Fal OpenAPI NanoBanana3UpsampleInput）：
 *   image_urls       必填，1–14 张
 *   resolution       2K / 4K / 8K，默认 2K；8K 要求输入图至少 2K 档
 *   output_format    jpeg / png / webp，默认 png
 *   sync_mode        默认 false（true 时直接回 data URI，不走 CDN）
 *   safety_tolerance '1'–'6'，默认 '4'
 * 出参：images[]，与输入顺序一一对应。
 */

import { resolveFalSafetyTolerance, type FalSafetyTolerance } from './falNanoBananaCommon';

export const NANO_BANANA_3_UPSAMPLE_MODEL_ID = 'nano-banana-3-upsample-fal';
export const NANO_BANANA_3_UPSAMPLE_API_PATH = 'google/nano-banana-3/upsample';
export const NANO_BANANA_3_UPSAMPLE_API_MODEL = 'google/nano-banana-3/upsample';

export const NANO_BANANA_3_UPSAMPLE_RESOLUTIONS = ['2K', '4K', '8K'] as const;
export type NanoBanana3UpsampleResolution = (typeof NANO_BANANA_3_UPSAMPLE_RESOLUTIONS)[number];
export const NANO_BANANA_3_UPSAMPLE_RESOLUTION_DEFAULT: NanoBanana3UpsampleResolution = '2K';

export const NANO_BANANA_3_UPSAMPLE_OUTPUT_FORMATS = ['png', 'jpeg', 'webp'] as const;
export type NanoBanana3UpsampleOutputFormat = (typeof NANO_BANANA_3_UPSAMPLE_OUTPUT_FORMATS)[number];
export const NANO_BANANA_3_UPSAMPLE_OUTPUT_FORMAT_DEFAULT: NanoBanana3UpsampleOutputFormat = 'png';

export const NANO_BANANA_3_UPSAMPLE_MAX_IMAGES = 14;

export function isNanoBanana3UpsampleModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === NANO_BANANA_3_UPSAMPLE_MODEL_ID;
}

export function normalizeNanoBanana3UpsampleResolution(value: unknown): NanoBanana3UpsampleResolution {
    const raw = String(value || '').trim().toUpperCase();
    return (NANO_BANANA_3_UPSAMPLE_RESOLUTIONS as readonly string[]).includes(raw)
        ? (raw as NanoBanana3UpsampleResolution)
        : NANO_BANANA_3_UPSAMPLE_RESOLUTION_DEFAULT;
}

export function normalizeNanoBanana3UpsampleOutputFormat(value: unknown): NanoBanana3UpsampleOutputFormat {
    const raw = String(value || '').trim().toLowerCase();
    if (raw === 'jpg' || raw === 'jpeg') return 'jpeg';
    if (raw === 'webp') return 'webp';
    return NANO_BANANA_3_UPSAMPLE_OUTPUT_FORMAT_DEFAULT;
}

export function buildNanoBanana3UpsampleInput(options: {
    imageUrls: string[];
    resolution?: unknown;
    outputFormat?: unknown;
    safetyTolerance?: unknown;
    syncMode?: boolean;
}): {
    image_urls: string[];
    resolution: NanoBanana3UpsampleResolution;
    output_format: NanoBanana3UpsampleOutputFormat;
    sync_mode: boolean;
    safety_tolerance: FalSafetyTolerance;
} {
    const imageUrls = options.imageUrls
        .map((u) => String(u || '').trim())
        .filter(Boolean)
        .slice(0, NANO_BANANA_3_UPSAMPLE_MAX_IMAGES);
    if (imageUrls.length === 0) throw new Error('Nano Banana 3 Upsample 至少需要 1 张输入图');
    return {
        image_urls: imageUrls,
        resolution: normalizeNanoBanana3UpsampleResolution(options.resolution),
        output_format: normalizeNanoBanana3UpsampleOutputFormat(options.outputFormat),
        sync_mode: Boolean(options.syncMode ?? false),
        safety_tolerance: resolveFalSafetyTolerance(options.safetyTolerance),
    };
}
