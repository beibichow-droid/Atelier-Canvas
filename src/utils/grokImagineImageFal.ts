/** Grok Imagine / Grok Imagine Pro（Quality）- Fal */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const GROK_IMAGINE_IMAGE_FAL_MODEL_ID = 'grok-imagine-image-fal';
export const GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID = 'grok-imagine-image-quality-fal';

/** Fal 文生：标准 Imagine */
export const GROK_IMAGINE_IMAGE_FAL_API_PATH = 'xai/grok-imagine-image';
/** Fal 图生 / 编辑：标准 Imagine */
export const GROK_IMAGINE_IMAGE_FAL_EDIT_API_PATH = 'xai/grok-imagine-image/edit';
/** Fal 文生：Imagine Pro / Quality */
export const GROK_IMAGINE_IMAGE_QUALITY_FAL_API_PATH = 'xai/grok-imagine-image/quality/text-to-image';
/** Fal 图生 / 编辑：Imagine Pro / Quality */
export const GROK_IMAGINE_IMAGE_QUALITY_FAL_EDIT_API_PATH = 'xai/grok-imagine-image/quality/edit';

/**
 * 与画布 Grok-Imagine / Grok-Quality 同一套比例（含 Auto）。
 * Fal 文生无 auto，默认 1:1；图生 auto 保留首张参考图比例。
 */
export const GROK_IMAGINE_IMAGE_FAL_RATIOS = [
    'Auto',
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '2:1',
    '1:2',
    '19.5:9',
    '9:19.5',
    '20:9',
    '9:20',
] as const;

export type GrokImagineImageFalRatio = (typeof GROK_IMAGINE_IMAGE_FAL_RATIOS)[number];

/** 与官方 Imagine / Quality 底栏一致：Auto / 1K / 2K */
export const GROK_IMAGINE_IMAGE_FAL_RESOLUTIONS = ['Auto', '1K', '2K'] as const;

/** Fal 文档 num_images：1–4 */
export const GROK_IMAGINE_IMAGE_FAL_MAX_BATCH = 4;
/** Fal 文档 image_urls：最多 3 张 */
export const GROK_IMAGINE_IMAGE_FAL_MAX_REFERENCE_IMAGES = 3;

const FAL_ASPECT_RATIOS = [
    '2:1',
    '20:9',
    '19.5:9',
    '16:9',
    '4:3',
    '3:2',
    '1:1',
    '2:3',
    '3:4',
    '9:16',
    '9:19.5',
    '9:20',
    '1:2',
] as const;

export function isGrokImagineImageFalModel(modelId: string | undefined | null): boolean {
    const id = String(modelId || '').trim();
    return id === GROK_IMAGINE_IMAGE_FAL_MODEL_ID || id === GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID;
}

export function isGrokImagineImageQualityFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GROK_IMAGINE_IMAGE_QUALITY_FAL_MODEL_ID;
}

export function resolveGrokImagineImageFalApiPath(
    modelId: string | undefined | null,
    isEdit: boolean,
): string {
    if (isGrokImagineImageQualityFalModel(modelId)) {
        return isEdit
            ? GROK_IMAGINE_IMAGE_QUALITY_FAL_EDIT_API_PATH
            : GROK_IMAGINE_IMAGE_QUALITY_FAL_API_PATH;
    }
    return isEdit ? GROK_IMAGINE_IMAGE_FAL_EDIT_API_PATH : GROK_IMAGINE_IMAGE_FAL_API_PATH;
}

/**
 * UI 比例 → Fal aspect_ratio。
 * 文生 Auto → 1:1（Fal t2i 无 auto）；图生 Auto → auto。
 */
export function resolveGrokImagineImageFalAspectRatio(
    ratio: string | undefined,
    isEdit: boolean,
): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        return isEdit ? 'auto' : '1:1';
    }
    if ((FAL_ASPECT_RATIOS as readonly string[]).includes(r)) return r;
    return isEdit ? 'auto' : '1:1';
}

/** UI 分辨率 → Fal resolution。Auto 回退 1k。 */
export function resolveGrokImagineImageFalResolution(
    resolution: string | undefined,
): '1k' | '2k' {
    const r = String(resolution || '').trim().toLowerCase();
    return r === '2k' ? '2k' : '1k';
}

export function clampGrokImagineImageFalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(GROK_IMAGINE_IMAGE_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

export function normalizeGrokImagineImageFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(GROK_IMAGINE_IMAGE_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || 'Auto').trim();
    const resLower = res.toLowerCase();
    if (resLower === '1k') settings.resolution = '1K';
    else if (resLower === '2k') settings.resolution = '2K';
    else if (res !== 'Auto') settings.resolution = 'Auto';
    const clamped = clampGrokImagineImageFalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export { resolveGptImage2FalImageUrls as resolveGrokImagineImageFalImageUrls };
