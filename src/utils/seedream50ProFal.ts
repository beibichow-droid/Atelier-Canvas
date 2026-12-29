/** Seedream 5.0 Pro - Fal（bytedance/seedream/v5/pro[/us]/text-to-image + /edit）绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const SEEDREAM_50_PRO_FAL_MODEL_ID = 'seedream-5.0-pro-fal';
export const SEEDREAM_50_PRO_US_FAL_MODEL_ID = 'seedream-5.0-pro-us-fal';

/** Fal 文生图 */
export const SEEDREAM_50_PRO_FAL_API_PATH = 'bytedance/seedream/v5/pro/text-to-image';
/** Fal 图生图 / 编辑（需 image_urls，最多 10 张） */
export const SEEDREAM_50_PRO_FAL_EDIT_API_PATH = 'bytedance/seedream/v5/pro/edit';
/** 美区 Fal 文生图 */
export const SEEDREAM_50_PRO_US_FAL_API_PATH = 'bytedance/seedream/v5/pro/us/text-to-image';
/** 美区 Fal 图生图 / 编辑（需 image_urls，最多 10 张） */
export const SEEDREAM_50_PRO_US_FAL_EDIT_API_PATH = 'bytedance/seedream/v5/pro/us/edit';

/** 与画布 Seedream 5.0 Pro（官方 / API）相同的比例交互 */
export const SEEDREAM_50_PRO_FAL_ASPECT_RATIOS = [
    'Auto',
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '21:9',
    '3:2',
    '2:3',
] as const;

export type Seedream50ProFalAspectRatio = (typeof SEEDREAM_50_PRO_FAL_ASPECT_RATIOS)[number];

/** 与画布 Seedream 5.0 Pro 相同：1K / 2K；Auto 比例发 auto_1K / auto_2K */
export const SEEDREAM_50_PRO_FAL_RESOLUTIONS = ['1K', '2K'] as const;

/** Fal 文档 num_images：1–6；画布 Fal 绘画与其它渠道一致先夹到 4 */
export const SEEDREAM_50_PRO_FAL_MAX_BATCH = 4;
/** Fal 文档 image_urls：最多 10 张 */
export const SEEDREAM_50_PRO_FAL_MAX_REFERENCE_IMAGES = 10;

/** Fal：总像素须在 1024×1024～2048×2048，比例 1/16～16 */
const SEEDREAM_50_PRO_FAL_MIN_PIXELS = 1024 * 1024;
const SEEDREAM_50_PRO_FAL_MAX_PIXELS = 2048 * 2048;
/** 美区 Fal：总像素须在 921600～4624220，比例 1/16～16 */
const SEEDREAM_50_PRO_US_FAL_MIN_PIXELS = 921_600;
const SEEDREAM_50_PRO_US_FAL_MAX_PIXELS = 4_624_220;

/** 与 Seedream 5.0 Pro 官方 1K 方式1 表一致 */
const SEEDREAM_50_PRO_FAL_1K_WH: Record<string, [number, number]> = {
    '1:1': [1024, 1024],
    '4:3': [1152, 864],
    '3:4': [864, 1152],
    '16:9': [1424, 800],
    '9:16': [800, 1424],
    '3:2': [1248, 832],
    '2:3': [832, 1248],
    '21:9': [1568, 672],
};

/** 与 Seedream 5.0 Pro 官方 2K 方式1 表一致 */
const SEEDREAM_50_PRO_FAL_2K_WH: Record<string, [number, number]> = {
    '1:1': [2048, 2048],
    '4:3': [2368, 1776],
    '3:4': [1776, 2368],
    '16:9': [2816, 1584],
    '9:16': [1584, 2816],
    '3:2': [2496, 1664],
    '2:3': [1664, 2496],
    '21:9': [3136, 1344],
};

export type Seedream50ProFalImageSize = 'auto_1K' | 'auto_2K' | { width: number; height: number };

export function isSeedream50ProUsFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEEDREAM_50_PRO_US_FAL_MODEL_ID;
}

export function isSeedream50ProFalModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return id === SEEDREAM_50_PRO_FAL_MODEL_ID || id === SEEDREAM_50_PRO_US_FAL_MODEL_ID;
}

export function resolveSeedream50ProFalApiPath(
    modelId: string | undefined | null,
    isEdit: boolean,
): string {
    if (isSeedream50ProUsFalModel(modelId)) {
        return isEdit ? SEEDREAM_50_PRO_US_FAL_EDIT_API_PATH : SEEDREAM_50_PRO_US_FAL_API_PATH;
    }
    return isEdit ? SEEDREAM_50_PRO_FAL_EDIT_API_PATH : SEEDREAM_50_PRO_FAL_API_PATH;
}

export function clampSeedream50ProFalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(SEEDREAM_50_PRO_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

function evenRound(n: number): number {
    const rounded = Math.round(n);
    return rounded % 2 === 0 ? rounded : rounded + 1;
}

/** 把自定义宽高夹到 Fal 允许的像素区间，并保持比例 */
export function clampSeedream50ProFalPixelSize(
    width: number,
    height: number,
    limits?: { minPixels?: number; maxPixels?: number },
): { width: number; height: number } {
    const minPixels = limits?.minPixels ?? SEEDREAM_50_PRO_FAL_MIN_PIXELS;
    const maxPixels = limits?.maxPixels ?? SEEDREAM_50_PRO_FAL_MAX_PIXELS;
    let w = Math.max(2, width);
    let h = Math.max(2, height);
    const area = w * h;
    if (area > maxPixels) {
        const scale = Math.sqrt(maxPixels / area);
        w = evenRound(w * scale);
        h = evenRound(h * scale);
    }
    if (w * h < minPixels) {
        const scale = Math.sqrt(minPixels / (w * h));
        w = evenRound(w * scale);
        h = evenRound(h * scale);
    }
    while (w * h > maxPixels) {
        if (w >= h) w = Math.max(2, w - 2);
        else h = Math.max(2, h - 2);
    }
    while (w * h < minPixels) {
        if (w >= h) w += 2;
        else h += 2;
    }
    return { width: w, height: h };
}

/**
 * UI 比例 × 分辨率 → Fal image_size。
 * Auto / 1:1 → auto_1K / auto_2K；指定比例发 Seedream 5.0 Pro 像素表（再夹到 Fal 面积）。
 */
export function resolveSeedream50ProFalImageSize(
    ratio: string | undefined,
    resolution: string | undefined,
    _isEdit: boolean,
    modelId?: string | null,
): Seedream50ProFalImageSize {
    const r = String(ratio || 'Auto').trim();
    let res = String(resolution || '2K').trim();
    if (res !== '1K' && res !== '2K') res = '2K';
    const isAutoRatio = !r || r === 'Auto' || r.toLowerCase() === 'auto';
    if (isAutoRatio || r === '1:1') {
        return res === '1K' ? 'auto_1K' : 'auto_2K';
    }

    const table = res === '1K' ? SEEDREAM_50_PRO_FAL_1K_WH : SEEDREAM_50_PRO_FAL_2K_WH;
    const pair = table[r];
    if (!pair) return res === '1K' ? 'auto_1K' : 'auto_2K';
    return clampSeedream50ProFalPixelSize(
        pair[0],
        pair[1],
        isSeedream50ProUsFalModel(modelId)
            ? { minPixels: SEEDREAM_50_PRO_US_FAL_MIN_PIXELS, maxPixels: SEEDREAM_50_PRO_US_FAL_MAX_PIXELS }
            : undefined,
    );
}

export function normalizeSeedream50ProFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(SEEDREAM_50_PRO_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || '2K').trim();
    settings.resolution = res === '1K' ? '1K' : '2K';
    const clamped = clampSeedream50ProFalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export { resolveGptImage2FalImageUrls as resolveSeedream50ProFalImageUrls };
