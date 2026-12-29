/** Seedream 5.5 - Fal（bytedance/seedream/v5.5/text-to-image + /edit）绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const SEEDREAM_55_FAL_MODEL_ID = 'seedream-5.5-fal';

/** Fal 文生图 */
export const SEEDREAM_55_FAL_API_PATH = 'bytedance/seedream/v5.5/text-to-image';
/** Fal 图生图 / 编辑（需 image_urls，最多 10 张） */
export const SEEDREAM_55_FAL_EDIT_API_PATH = 'bytedance/seedream/v5.5/edit';

/** 与画布 Seedream 5.0 Pro / Soon 5.5 相同的比例交互 */
export const SEEDREAM_55_FAL_ASPECT_RATIOS = [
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

export type Seedream55FalAspectRatio = (typeof SEEDREAM_55_FAL_ASPECT_RATIOS)[number];

/** Fal 文档计价档：1K / 1.5K / 2K；Auto 比例发 auto_1K / auto_1.5K / auto_2K */
export const SEEDREAM_55_FAL_RESOLUTIONS = ['1K', '1.5K', '2K'] as const;

/** Fal 文档 num_images：1–6；画布 Fal 绘画与其它渠道一致先夹到 4 */
export const SEEDREAM_55_FAL_MAX_BATCH = 4;
/** Fal 文档 image_urls：最多 10 张 */
export const SEEDREAM_55_FAL_MAX_REFERENCE_IMAGES = 10;

/** Fal：总像素须在 921600～4624220，比例 1/16～16 */
const SEEDREAM_55_FAL_MIN_PIXELS = 921_600;
const SEEDREAM_55_FAL_MAX_PIXELS = 4_624_220;

/** 与 Seedream 5.0 Pro 官方 1K 方式1 表一致 */
const SEEDREAM_55_FAL_1K_WH: Record<string, [number, number]> = {
    '1:1': [1024, 1024],
    '4:3': [1152, 864],
    '3:4': [864, 1152],
    '16:9': [1424, 800],
    '9:16': [800, 1424],
    '3:2': [1248, 832],
    '2:3': [832, 1248],
    '21:9': [1568, 672],
};

/** 1.5K：1K 表 × 1.5 */
const SEEDREAM_55_FAL_15K_WH: Record<string, [number, number]> = {
    '1:1': [1536, 1536],
    '4:3': [1728, 1296],
    '3:4': [1296, 1728],
    '16:9': [2136, 1200],
    '9:16': [1200, 2136],
    '3:2': [1872, 1248],
    '2:3': [1248, 1872],
    '21:9': [2352, 1008],
};

/** 与 Seedream 5.0 Pro 官方 2K 方式1 表一致 */
const SEEDREAM_55_FAL_2K_WH: Record<string, [number, number]> = {
    '1:1': [2048, 2048],
    '4:3': [2368, 1776],
    '3:4': [1776, 2368],
    '16:9': [2816, 1584],
    '9:16': [1584, 2816],
    '3:2': [2496, 1664],
    '2:3': [1664, 2496],
    '21:9': [3136, 1344],
};

export type Seedream55FalImageSize = 'auto_1K' | 'auto_1.5K' | 'auto_2K' | { width: number; height: number };

export function isSeedream55FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEEDREAM_55_FAL_MODEL_ID;
}

export function resolveSeedream55FalApiPath(isEdit: boolean): string {
    return isEdit ? SEEDREAM_55_FAL_EDIT_API_PATH : SEEDREAM_55_FAL_API_PATH;
}

export function clampSeedream55FalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(SEEDREAM_55_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

function evenRound(n: number): number {
    const rounded = Math.round(n);
    return rounded % 2 === 0 ? rounded : rounded + 1;
}

/** 把自定义宽高夹到 Fal 允许的像素区间，并保持比例 */
export function clampSeedream55FalPixelSize(width: number, height: number): { width: number; height: number } {
    let w = Math.max(2, width);
    let h = Math.max(2, height);
    const area = w * h;
    if (area > SEEDREAM_55_FAL_MAX_PIXELS) {
        const scale = Math.sqrt(SEEDREAM_55_FAL_MAX_PIXELS / area);
        w = evenRound(w * scale);
        h = evenRound(h * scale);
    }
    if (w * h < SEEDREAM_55_FAL_MIN_PIXELS) {
        const scale = Math.sqrt(SEEDREAM_55_FAL_MIN_PIXELS / (w * h));
        w = evenRound(w * scale);
        h = evenRound(h * scale);
    }
    while (w * h > SEEDREAM_55_FAL_MAX_PIXELS) {
        if (w >= h) w = Math.max(2, w - 2);
        else h = Math.max(2, h - 2);
    }
    while (w * h < SEEDREAM_55_FAL_MIN_PIXELS) {
        if (w >= h) w += 2;
        else h += 2;
    }
    return { width: w, height: h };
}

function normalizeSeedream55FalResolution(resolution: string | undefined): '1K' | '1.5K' | '2K' {
    const res = String(resolution || '2K').trim();
    if (res === '1K' || res === '1.5K' || res === '2K') return res;
    return '2K';
}

/**
 * UI 比例 × 分辨率 → Fal image_size。
 * Auto / 1:1 → auto_1K / auto_1.5K / auto_2K；指定比例发像素表（再夹到 Fal 面积）。
 */
export function resolveSeedream55FalImageSize(
    ratio: string | undefined,
    resolution: string | undefined,
    _isEdit: boolean,
): Seedream55FalImageSize {
    const r = String(ratio || 'Auto').trim();
    const res = normalizeSeedream55FalResolution(resolution);
    const pixels = r === '1:1' ? undefined : getSeedream55PixelSize(r, res);
    return pixels ?? `auto_${res}`;
}

export function getSeedream55PixelSize(ratio: string | undefined, resolution: string) {
    const table = resolution === '1K'
        ? SEEDREAM_55_FAL_1K_WH
        : resolution === '1.5K'
            ? SEEDREAM_55_FAL_15K_WH
            : SEEDREAM_55_FAL_2K_WH;
    const pair = ratio && Object.hasOwn(table, ratio) ? table[ratio] : undefined;
    return pair ? clampSeedream55FalPixelSize(pair[0], pair[1]) : undefined;
}

export function normalizeSeedream55FalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(SEEDREAM_55_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    settings.resolution = normalizeSeedream55FalResolution(settings.resolution as string | undefined);
    const clamped = clampSeedream55FalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export { resolveGptImage2FalImageUrls as resolveSeedream55FalImageUrls };
