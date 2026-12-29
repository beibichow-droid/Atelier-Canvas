/** Seedream 5.0 Lite - Fal（bytedance/seedream/v5/lite/text-to-image + /edit）绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const SEEDREAM_50_LITE_FAL_MODEL_ID = 'seedream-5.0-lite-fal';

/** Fal 文生图 */
export const SEEDREAM_50_LITE_FAL_API_PATH = 'bytedance/seedream/v5/lite/text-to-image';
/** Fal 图生图 / 编辑（需 image_urls，最多 10 张） */
export const SEEDREAM_50_LITE_FAL_EDIT_API_PATH = 'bytedance/seedream/v5/lite/edit';

/** 与画布 Seedream 5.0 Lite（API）相同的比例交互 */
export const SEEDREAM_50_LITE_FAL_ASPECT_RATIOS = [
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

export type Seedream50LiteFalAspectRatio = (typeof SEEDREAM_50_LITE_FAL_ASPECT_RATIOS)[number];

/** 与画布 Seedream 5.0 Lite 相同：2K / 3K；Auto 比例发 auto_2K / auto_3K */
export const SEEDREAM_50_LITE_FAL_RESOLUTIONS = ['2K', '3K'] as const;

/** Fal 文档 num_images：1–6；画布 Fal 绘画与其它渠道一致先夹到 4 */
export const SEEDREAM_50_LITE_FAL_MAX_BATCH = 4;
/** Fal 文档 image_urls：最多 10 张 */
export const SEEDREAM_50_LITE_FAL_MAX_REFERENCE_IMAGES = 10;

/** Fal：总像素须在 2560×1440～4096×4096 */
const SEEDREAM_50_LITE_FAL_MIN_PIXELS = 2560 * 1440;
const SEEDREAM_50_LITE_FAL_MAX_SIDE = 4096;

/** 与 Seedream 5.0 Lite 官方 2K 方式2 表一致 */
const SEEDREAM_50_LITE_FAL_2K_WH: Record<string, [number, number]> = {
    '1:1': [2048, 2048],
    '4:3': [2304, 1728],
    '3:4': [1728, 2304],
    '16:9': [2848, 1600],
    '9:16': [1600, 2848],
    '3:2': [2496, 1664],
    '2:3': [1664, 2496],
    '21:9': [3136, 1344],
};

/** 5.0 Lite 图生图 2K：仍满足 3686400 下限 */
const SEEDREAM_50_LITE_FAL_2K_IMG2IMG_WH: Record<string, [number, number]> = {
    '1:1': [1920, 1920],
    '4:3': [2220, 1665],
    '3:4': [1665, 2220],
    '16:9': [2560, 1440],
    '9:16': [1440, 2560],
    '3:2': [2352, 1568],
    '2:3': [1568, 2352],
    '21:9': [2940, 1260],
};

/** 与 Seedream 5.0 Lite 官方 3K 方式2 表一致 */
const SEEDREAM_50_LITE_FAL_3K_WH: Record<string, [number, number]> = {
    '1:1': [3072, 3072],
    '4:3': [3456, 2592],
    '3:4': [2592, 3456],
    '16:9': [4096, 2304],
    '9:16': [2304, 4096],
    '3:2': [3744, 2496],
    '2:3': [2496, 3744],
    '21:9': [4704, 2016],
};

/** 5.0 Lite 图生图 3K：约为满档 0.875 线 */
const SEEDREAM_50_LITE_FAL_3K_IMG2IMG_WH: Record<string, [number, number]> = {
    '1:1': [2688, 2688],
    '4:3': [3024, 2268],
    '3:4': [2268, 3024],
    '16:9': [3584, 2016],
    '9:16': [2016, 3584],
    '3:2': [3276, 2184],
    '2:3': [2184, 3276],
    '21:9': [4116, 1764],
};

export type Seedream50LiteFalImageSize = 'auto_2K' | 'auto_3K' | { width: number; height: number };

export function isSeedream50LiteFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === SEEDREAM_50_LITE_FAL_MODEL_ID;
}

export function clampSeedream50LiteFalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(SEEDREAM_50_LITE_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

function evenRound(n: number): number {
    const rounded = Math.round(n);
    return rounded % 2 === 0 ? rounded : rounded + 1;
}

/** 把自定义宽高夹到 Fal 允许的像素区间，并保持比例 */
export function clampSeedream50LiteFalPixelSize(width: number, height: number): { width: number; height: number } {
    let w = Math.max(2, width);
    let h = Math.max(2, height);
    const maxSide = Math.max(w, h);
    if (maxSide > SEEDREAM_50_LITE_FAL_MAX_SIDE) {
        const scale = SEEDREAM_50_LITE_FAL_MAX_SIDE / maxSide;
        w = evenRound(w * scale);
        h = evenRound(h * scale);
    }
    if (w * h < SEEDREAM_50_LITE_FAL_MIN_PIXELS) {
        const scale = Math.sqrt(SEEDREAM_50_LITE_FAL_MIN_PIXELS / (w * h));
        w = evenRound(w * scale);
        h = evenRound(h * scale);
        const nextMax = Math.max(w, h);
        if (nextMax > SEEDREAM_50_LITE_FAL_MAX_SIDE) {
            const down = SEEDREAM_50_LITE_FAL_MAX_SIDE / nextMax;
            w = evenRound(w * down);
            h = evenRound(h * down);
        }
    }
    return {
        width: Math.min(SEEDREAM_50_LITE_FAL_MAX_SIDE, Math.max(2, w)),
        height: Math.min(SEEDREAM_50_LITE_FAL_MAX_SIDE, Math.max(2, h)),
    };
}

/**
 * UI 比例 × 分辨率 → Fal image_size。
 * Auto → auto_2K / auto_3K；指定比例发 Seedream 5.0 Lite 像素表。
 */
export function resolveSeedream50LiteFalImageSize(
    ratio: string | undefined,
    resolution: string | undefined,
    isEdit: boolean,
): Seedream50LiteFalImageSize {
    const r = String(ratio || 'Auto').trim();
    let res = String(resolution || '2K').trim();
    if (res !== '2K' && res !== '3K') res = '2K';
    const isAutoRatio = !r || r === 'Auto' || r.toLowerCase() === 'auto';
    if (isAutoRatio || r === '1:1') {
        return res === '3K' ? 'auto_3K' : 'auto_2K';
    }

    const table = res === '3K'
        ? (isEdit ? SEEDREAM_50_LITE_FAL_3K_IMG2IMG_WH : SEEDREAM_50_LITE_FAL_3K_WH)
        : (isEdit ? SEEDREAM_50_LITE_FAL_2K_IMG2IMG_WH : SEEDREAM_50_LITE_FAL_2K_WH);
    const pair = table[r];
    if (!pair) return res === '3K' ? 'auto_3K' : 'auto_2K';
    return clampSeedream50LiteFalPixelSize(pair[0], pair[1]);
}

export function normalizeSeedream50LiteFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(SEEDREAM_50_LITE_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || '2K').trim();
    settings.resolution = res === '3K' ? '3K' : '2K';
    const clamped = clampSeedream50LiteFalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export { resolveGptImage2FalImageUrls as resolveSeedream50LiteFalImageUrls };
