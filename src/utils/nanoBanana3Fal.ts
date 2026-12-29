/**
 * Nano Banana 3 - Fal（google/nano-banana-3，有参考图时走 /edit）
 * 入参取自 Fal OpenAPI NanoBanana3Input / NanoBanana3EditInput：
 *   prompt            必填
 *   num_images        1–4，默认 1
 *   aspect_ratio      auto / 21:9 / 16:9 / 3:2 / 4:3 / 5:4 / 1:1 / 4:5 / 3:4 / 2:3 / 9:16 / 4:1 / 1:4 / 8:1 / 1:8
 *   resolution        1K / 2K / 4K / 8K，默认 1K（按像素面积分档，16:9 的 8K 为 10880x6120）
 *   output_format     jpeg / png / webp，默认 png
 *   background        auto / transparent / opaque；transparent 需要 png
 *   thinking_level    minimal / medium / high，默认 medium
 *   safety_tolerance  '1'–'6'，默认 '4'
 *   enable_web_search / enable_image_search  默认 false
 *   limit_generations 默认 true
 *   sync_mode         默认 false
 *   image_urls        仅 /edit
 */

import { normalizeFalNanoBananaCommonSettings } from './falNanoBananaCommon';
import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const NANO_BANANA_3_FAL_MODEL_ID = 'nano-banana-3-fal';

/** 文生图 */
export const NANO_BANANA_3_FAL_API_PATH = 'google/nano-banana-3';
/** 图生图 / 编辑：有参考图时自动使用 */
export const NANO_BANANA_3_FAL_EDIT_API_PATH = 'google/nano-banana-3/edit';
export const NANO_BANANA_3_FAL_VIDEO_TO_IMAGE_API_PATH = 'google/nano-banana-3/video-to-image';
export const NANO_BANANA_3_FAL_SVG_LAYERING_API_PATH = 'google/nano-banana-3/svg-layering';

/** 与 Fal aspect_ratio 枚举一致（auto 在界面上显示为 Auto） */
export const NANO_BANANA_3_FAL_RATIOS = ['Auto', '1:1', '1:4', '1:8', '2:3', '3:2', '3:4', '4:1', '4:3', '4:5', '5:4', '8:1', '9:16', '16:9', '21:9'];

export const NANO_BANANA_3_FAL_RESOLUTIONS = ['Auto', '1K', '2K', '4K', '8K'] as const;
export const NANO_BANANA_3_FAL_MAX_BATCH = 4;
/** edit 端最多 14 张参考图 */
export const NANO_BANANA_3_FAL_MAX_REFERENCES = 14;

export const NANO_BANANA_3_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export const NANO_BANANA_3_FAL_THINKING_LEVELS = ['minimal', 'medium', 'high'] as const;
export type NanoBanana3FalThinkingLevel = (typeof NANO_BANANA_3_FAL_THINKING_LEVELS)[number];
export const NANO_BANANA_3_FAL_THINKING_LABELS: Record<NanoBanana3FalThinkingLevel, string> = {
    minimal: '思考·快',
    medium: '思考·中',
    high: '思考·深',
};

export const NANO_BANANA_3_FAL_BACKGROUNDS = ['auto', 'transparent', 'opaque'] as const;
export type NanoBanana3FalBackground = (typeof NANO_BANANA_3_FAL_BACKGROUNDS)[number];
export const NANO_BANANA_3_FAL_BACKGROUND_LABELS: Record<NanoBanana3FalBackground, string> = {
    auto: '背景·自动',
    transparent: '背景·透明',
    opaque: '背景·不透明',
};

export function isNanoBanana3FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === NANO_BANANA_3_FAL_MODEL_ID;
}

export function resolveNanoBanana3FalThinkingLevel(value: unknown): NanoBanana3FalThinkingLevel {
    const v = String(value ?? '').trim().toLowerCase();
    return (NANO_BANANA_3_FAL_THINKING_LEVELS as readonly string[]).includes(v)
        ? (v as NanoBanana3FalThinkingLevel)
        : 'medium';
}

export function resolveNanoBanana3FalBackground(value: unknown): NanoBanana3FalBackground {
    const v = String(value ?? '').trim().toLowerCase();
    return (NANO_BANANA_3_FAL_BACKGROUNDS as readonly string[]).includes(v)
        ? (v as NanoBanana3FalBackground)
        : 'auto';
}

/** Fal 比例、Auto / 1K / 2K / 4K / 8K、1–4 张 */
export function normalizeNanoBanana3FalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!NANO_BANANA_3_FAL_RATIOS.includes(ratio)) settings.ratio = 'Auto';
    const res = String(settings.resolution || 'Auto').trim();
    if (!NANO_BANANA_3_FAL_RESOLUTIONS.includes(res as (typeof NANO_BANANA_3_FAL_RESOLUTIONS)[number])) {
        settings.resolution = 'Auto';
    }
    if (!settings.gptImageOutputFormat) settings.gptImageOutputFormat = 'png';
    const n = Number(settings.batchSize ?? settings.batchCount ?? 1);
    const clamped = Math.min(NANO_BANANA_3_FAL_MAX_BATCH, Math.max(1, Number.isFinite(n) ? n : 1));
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
    settings.nb3ThinkingLevel = resolveNanoBanana3FalThinkingLevel(settings.nb3ThinkingLevel);
    settings.nb3Background = resolveNanoBanana3FalBackground(settings.nb3Background);
    if (settings.nb3EnableImageSearch == null) settings.nb3EnableImageSearch = false;
    normalizeFalNanoBananaCommonSettings(settings);
}

/** UI 比例 → Fal aspect_ratio（Auto → auto） */
export function resolveNanoBanana3FalAspectRatio(ratio: string | undefined): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r.toLowerCase() === 'auto') return 'auto';
    return NANO_BANANA_3_FAL_RATIOS.includes(r) ? r : 'auto';
}

/** UI 分辨率 → Fal resolution（Auto → 1K，与 Fal 默认一致） */
export function resolveNanoBanana3FalResolution(resolution: string | undefined): '1K' | '2K' | '4K' | '8K' {
    const res = String(resolution || 'Auto').trim().toUpperCase();
    if (res === '8K' || res === '4K' || res === '2K') return res;
    return '1K';
}

export { resolveGptImage2FalImageUrls as resolveNanoBanana3FalImageUrls };
