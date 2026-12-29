/** MiniMax H3 Image - Fal（minimax/h3-image/text-to-image + /edit，含 highspeed）绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const MINIMAX_H3_IMAGE_FAL_MODEL_ID = 'minimax-h3-image-fal';

/** Fal 文生图 */
export const MINIMAX_H3_IMAGE_FAL_API_PATH = 'minimax/h3-image/text-to-image';
/** Fal 图生图 / 编辑（需 image_urls，最多 16 张） */
export const MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH = 'minimax/h3-image/edit';
/** Fal Highspeed 文生图 */
export const MINIMAX_H3_IMAGE_FAL_HIGHSPEED_API_PATH = 'minimax/h3-image/highspeed/text-to-image';
/** Fal Highspeed 图生图 / 编辑 */
export const MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH = 'minimax/h3-image/highspeed/edit';

export const MINIMAX_H3_IMAGE_FAL_HIGHSPEED_SETTING_KEY = 'h3ImageFalHighspeed';

/** 画布常用比例；均在 Fal 1:3～3:1 内。Auto 文生默认 2048²，图生发 auto */
export const MINIMAX_H3_IMAGE_FAL_ASPECT_RATIOS = [
    'Auto',
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '21:9',
] as const;

export type MiniMaxH3ImageFalAspectRatio = (typeof MINIMAX_H3_IMAGE_FAL_ASPECT_RATIOS)[number];

/** Auto 文生按 2K；最高 4K（约 16.8MP，低于 20MP 上限） */
export const MINIMAX_H3_IMAGE_FAL_RESOLUTIONS = ['Auto', '1K', '2K', '4K'] as const;

export const MINIMAX_H3_IMAGE_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export const MINIMAX_H3_IMAGE_FAL_FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;

/** Fal 文档 num_images：1–10；画布 Fal 绘画与其它渠道一致先夹到 4 */
export const MINIMAX_H3_IMAGE_FAL_MAX_BATCH = 4;
/** Fal 文档 image_urls：最多 16 张 */
export const MINIMAX_H3_IMAGE_FAL_MAX_REFERENCE_IMAGES = 16;

/** 输出面积 655360～20000000，比例 1:3～3:1 */
const MINIMAX_H3_IMAGE_FAL_MIN_PIXELS = 655360;
const MINIMAX_H3_IMAGE_FAL_MAX_PIXELS = 20_000_000;
const MINIMAX_H3_IMAGE_FAL_MIN_AR = 1 / 3;
const MINIMAX_H3_IMAGE_FAL_MAX_AR = 3;

export type MiniMaxH3ImageFalImageSize = 'auto' | { width: number; height: number };

export function isMiniMaxH3ImageFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === MINIMAX_H3_IMAGE_FAL_MODEL_ID;
}

export function clampMiniMaxH3ImageFalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(MINIMAX_H3_IMAGE_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

export function resolveMiniMaxH3ImageFalOutputFormat(value?: string | null): string {
    const raw = String(value || 'png').trim().toLowerCase();
    if (raw === 'jpg') return 'jpeg';
    if ((MINIMAX_H3_IMAGE_FAL_FORMAT_OPTIONS as readonly string[]).includes(raw)) return raw;
    return 'png';
}

export function resolveMiniMaxH3ImageFalHighspeed(settings?: Record<string, unknown> | null): boolean {
    return Boolean(settings?.[MINIMAX_H3_IMAGE_FAL_HIGHSPEED_SETTING_KEY]);
}

export function apiPathForMiniMaxH3ImageFal(isEdit: boolean, highspeed: boolean): string {
    if (highspeed) {
        return isEdit
            ? MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH
            : MINIMAX_H3_IMAGE_FAL_HIGHSPEED_API_PATH;
    }
    return isEdit ? MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH : MINIMAX_H3_IMAGE_FAL_API_PATH;
}

function evenRound(n: number): number {
    const rounded = Math.round(n);
    return rounded % 2 === 0 ? rounded : rounded + 1;
}

/** 把宽高夹到 Fal 允许的像素区间与 1:3～3:1 */
export function clampMiniMaxH3ImageFalPixelSize(
    width: number,
    height: number,
): { width: number; height: number } {
    let w = Math.max(2, evenRound(width));
    let h = Math.max(2, evenRound(height));
    const ar = w / h;
    if (ar > MINIMAX_H3_IMAGE_FAL_MAX_AR) h = Math.max(2, evenRound(w / MINIMAX_H3_IMAGE_FAL_MAX_AR));
    else if (ar < MINIMAX_H3_IMAGE_FAL_MIN_AR) w = Math.max(2, evenRound(h * MINIMAX_H3_IMAGE_FAL_MIN_AR));

    const area = w * h;
    if (area > MINIMAX_H3_IMAGE_FAL_MAX_PIXELS) {
        const scale = Math.sqrt(MINIMAX_H3_IMAGE_FAL_MAX_PIXELS / area);
        w = evenRound(w * scale);
        h = evenRound(h * scale);
    }
    if (w * h < MINIMAX_H3_IMAGE_FAL_MIN_PIXELS) {
        const scale = Math.sqrt(MINIMAX_H3_IMAGE_FAL_MIN_PIXELS / (w * h));
        w = evenRound(w * scale);
        h = evenRound(h * scale);
    }
    while (w * h > MINIMAX_H3_IMAGE_FAL_MAX_PIXELS) {
        if (w >= h) w = Math.max(2, w - 2);
        else h = Math.max(2, h - 2);
    }
    while (w * h < MINIMAX_H3_IMAGE_FAL_MIN_PIXELS) {
        if (w >= h) w += 2;
        else h += 2;
    }
    return { width: w, height: h };
}

function longSideForResolution(resolution: string | undefined, isEdit: boolean): number {
    const res = String(resolution || 'Auto').trim();
    const lower = res.toLowerCase();
    if (lower === '1k') return 1024;
    if (lower === '4k') return 4096;
    if (lower === '2k') return 2048;
    return isEdit ? 2048 : 2048;
}

/**
 * UI 比例 × 分辨率 → Fal image_size。
 * Auto 图生且未指定 1K/2K/4K → auto；Auto 文生 → 2048²（文档默认），指定分辨率则用该档正方形。
 */
export function resolveMiniMaxH3ImageFalImageSize(
    ratio: string | undefined,
    resolution: string | undefined,
    isEdit: boolean,
): MiniMaxH3ImageFalImageSize {
    const r = String(ratio || 'Auto').trim();
    const res = String(resolution || 'Auto').trim();
    const isAutoRatio = !r || r === 'Auto' || r.toLowerCase() === 'auto';
    const isAutoRes = !res || res === 'Auto' || res.toLowerCase() === 'auto';

    if (isAutoRatio) {
        if (isEdit && isAutoRes) return 'auto';
        const side = longSideForResolution(res, isEdit);
        return clampMiniMaxH3ImageFalPixelSize(side, side);
    }

    if (!(MINIMAX_H3_IMAGE_FAL_ASPECT_RATIOS as readonly string[]).includes(r)) {
        if (isEdit && isAutoRes) return 'auto';
        const side = longSideForResolution(res, isEdit);
        return clampMiniMaxH3ImageFalPixelSize(side, side);
    }

    const [aw, ah] = r.split(':').map(Number);
    if (!aw || !ah) {
        if (isEdit && isAutoRes) return 'auto';
        return clampMiniMaxH3ImageFalPixelSize(2048, 2048);
    }
    const longSide = longSideForResolution(res, isEdit);
    if (aw >= ah) {
        return clampMiniMaxH3ImageFalPixelSize(longSide, (longSide * ah) / aw);
    }
    return clampMiniMaxH3ImageFalPixelSize((longSide * aw) / ah, longSide);
}

/**
 * 画布 @1 / @图片1 / 图片1 → Fal「Image 1」。
 * 编辑接口要求按 image_urls 顺序用 Image 1、Image 2 指代参考图。
 */
export function convertMiniMaxH3ImageFalPromptTags(prompt: string): string {
    return String(prompt || '')
        .replace(/@(?:图片|img)?(\d+)/gi, (_full, numStr: string) => `Image ${numStr}`)
        .replace(/图片(\d+)/g, (_full, numStr: string) => `Image ${numStr}`);
}

export function normalizeMiniMaxH3ImageFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(MINIMAX_H3_IMAGE_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || 'Auto').trim();
    const resLower = res.toLowerCase();
    if (resLower === '1k') settings.resolution = '1K';
    else if (resLower === '2k') settings.resolution = '2K';
    else if (resLower === '4k') settings.resolution = '4K';
    else settings.resolution = 'Auto';
    settings.gptImageOutputFormat = resolveMiniMaxH3ImageFalOutputFormat(
        settings.gptImageOutputFormat as string | undefined,
    );
    const clamped = clampMiniMaxH3ImageFalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
    if (settings.promptExtend == null) settings.promptExtend = true;
    if (settings[MINIMAX_H3_IMAGE_FAL_HIGHSPEED_SETTING_KEY] == null) {
        settings[MINIMAX_H3_IMAGE_FAL_HIGHSPEED_SETTING_KEY] = false;
    }
}

export { resolveGptImage2FalImageUrls as resolveMiniMaxH3ImageFalImageUrls };
