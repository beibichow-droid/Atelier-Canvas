/** Z-Image Turbo - Fal（fal-ai/z-image/turbo）绘画模型，仅文生图 */

export const Z_IMAGE_TURBO_FAL_MODEL_ID = 'z-image-turbo-fal';

/** Fal 文生图 */
export const Z_IMAGE_TURBO_FAL_API_PATH = 'fal-ai/z-image/turbo';

/** 与官方 Z-Image Turbo 画布比例一致（api.constants RATIOS） */
export const Z_IMAGE_TURBO_FAL_ASPECT_RATIOS = [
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

export type ZImageTurboFalAspectRatio = (typeof Z_IMAGE_TURBO_FAL_ASPECT_RATIOS)[number];

/** Fal 文档 num_images：1–4；画布张数仍走官方 1/2/4/9 批量窗口 */
export const Z_IMAGE_TURBO_FAL_MAX_IMAGES = 4;

export const Z_IMAGE_TURBO_FAL_DEFAULT_STEPS = 8;

export type ZImageTurboFalImageSize = { width: number; height: number };

/** 与官方 Z-Image Turbo 1K 像素表一致；Fal 渠道不显示分辨率档位 */
const Z_IMAGE_TURBO_FAL_SIZE_1K: Record<string, ZImageTurboFalImageSize> = {
    '1:1': { width: 1024, height: 1024 },
    '16:9': { width: 1280, height: 720 },
    '9:16': { width: 720, height: 1280 },
    '4:3': { width: 1152, height: 864 },
    '3:4': { width: 864, height: 1152 },
    '3:2': { width: 1248, height: 832 },
    '2:3': { width: 832, height: 1248 },
    '21:9': { width: 1344, height: 576 },
};

export function isZImageTurboFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === Z_IMAGE_TURBO_FAL_MODEL_ID;
}

export function resolveZImageTurboFalSeed(...sources: Array<unknown>): number | undefined {
    for (const source of sources) {
        if (source == null || source === '') continue;
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isInteger(n) && n >= 0 && n <= 2147483647) return n;
    }
    return undefined;
}

/** UI 比例 → 官方 Z-Image 1K 像素。不显示分辨率档位。 */
export function resolveZImageTurboFalImageSize(ratio: string | undefined): ZImageTurboFalImageSize {
    const key = String(ratio || 'Auto').trim();
    return Z_IMAGE_TURBO_FAL_SIZE_1K[key] || { width: 1024, height: 1024 };
}

export function normalizeZImageTurboFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(Z_IMAGE_TURBO_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    delete settings.resolution;
    const n = Number(settings.batchSize ?? settings.batchCount ?? 1);
    const clamped = [1, 2, 4, 9].includes(n) ? n : 1;
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}
