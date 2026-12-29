/** MOSS Image - Fal（fal-ai/moss-image）绘画模型，仅文生图 */

export const MOSS_IMAGE_FAL_MODEL_ID = 'moss-image-fal';

/** Fal 文生图 */
export const MOSS_IMAGE_FAL_API_PATH = 'fal-ai/moss-image';

/** 与 Z-Image Turbo Fal 画布比例一致；Fal 渠道不显示分辨率档位 */
export const MOSS_IMAGE_FAL_ASPECT_RATIOS = [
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

export type MossImageFalAspectRatio = (typeof MOSS_IMAGE_FAL_ASPECT_RATIOS)[number];

/** Fal 文档 num_images：1–4；画布张数仍走 1/2/4/9 批量窗口，单次请求固定 1 */
export const MOSS_IMAGE_FAL_MAX_IMAGES = 4;

export const MOSS_IMAGE_FAL_DEFAULT_STEPS = 50;
export const MOSS_IMAGE_FAL_DEFAULT_GUIDANCE = 3;

export type MossImageFalImageSize = 'square_hd' | { width: number; height: number };

/**
 * 宽高为 16 的倍数且落在 512–2048。
 * Auto / 1:1 用文档默认 square_hd。
 */
const MOSS_IMAGE_FAL_SIZES: Record<string, MossImageFalImageSize> = {
    '1:1': 'square_hd',
    '16:9': { width: 1280, height: 720 },
    '9:16': { width: 720, height: 1280 },
    '4:3': { width: 1152, height: 864 },
    '3:4': { width: 864, height: 1152 },
    '3:2': { width: 1248, height: 832 },
    '2:3': { width: 832, height: 1248 },
    '21:9': { width: 1344, height: 576 },
};

export function isMossImageFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === MOSS_IMAGE_FAL_MODEL_ID;
}

export function resolveMossImageFalSeed(...sources: Array<unknown>): number | undefined {
    for (const source of sources) {
        if (source == null || source === '') continue;
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isInteger(n) && n >= 0 && n <= 2147483647) return n;
    }
    return undefined;
}

/** UI 比例 → Fal image_size。不显示分辨率档位。 */
export function resolveMossImageFalImageSize(ratio: string | undefined): MossImageFalImageSize {
    const key = String(ratio || 'Auto').trim();
    if (!key || key === 'Auto') return 'square_hd';
    return MOSS_IMAGE_FAL_SIZES[key] || 'square_hd';
}

export function normalizeMossImageFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(MOSS_IMAGE_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    delete settings.resolution;
    const n = Number(settings.batchSize ?? settings.batchCount ?? 1);
    const clamped = [1, 2, 4, 9].includes(n) ? n : 1;
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}
