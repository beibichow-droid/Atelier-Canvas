/** Grok Imagine Image 2.0 - Fal（xai/grok-imagine-image/v2.0） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID = 'grok-imagine-image-2.0-fal';

/** Fal 文生图 */
export const GROK_IMAGINE_IMAGE_20_FAL_API_PATH = 'xai/grok-imagine-image/v2.0/text-to-image';
/** Fal 图生图 / 编辑（image_urls，最多 3 张） */
export const GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH = 'xai/grok-imagine-image/v2.0/edit';

/**
 * 与画布 Grok Imagine 2.0 同一套比例（含 Auto）。
 * Fal 文生无 auto，默认 1:1；图生 auto 保留首张参考图比例。
 */
export const GROK_IMAGINE_IMAGE_20_FAL_RATIOS = [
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

export type GrokImagineImage20FalRatio = (typeof GROK_IMAGINE_IMAGE_20_FAL_RATIOS)[number];

/** 与官方 2.0 底栏一致：Auto / 1K / 2K */
export const GROK_IMAGINE_IMAGE_20_FAL_RESOLUTIONS = ['Auto', '1K', '2K'] as const;

export const GROK_IMAGINE_IMAGE_20_FAL_QUALITY_OPTIONS = ['medium', 'low'] as const;
export type GrokImagineImage20FalQuality = (typeof GROK_IMAGINE_IMAGE_20_FAL_QUALITY_OPTIONS)[number];

/** Fal 文档 num_images：1–4 */
export const GROK_IMAGINE_IMAGE_20_FAL_MAX_BATCH = 4;
/** Fal 文档 image_urls：最多 3 张 */
export const GROK_IMAGINE_IMAGE_20_FAL_MAX_REFERENCE_IMAGES = 3;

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

export function isGrokImagineImage20FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GROK_IMAGINE_IMAGE_20_FAL_MODEL_ID;
}

export function resolveGrokImagineImage20FalQuality(
    ...sources: Array<string | undefined | null>
): GrokImagineImage20FalQuality {
    for (const source of sources) {
        const v = String(source || '').trim().toLowerCase();
        if (v === 'low' || v === 'medium') return v;
    }
    return 'medium';
}

export function resolveGrokImagineImage20FalApiPath(isEdit: boolean): string {
    return isEdit ? GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH : GROK_IMAGINE_IMAGE_20_FAL_API_PATH;
}

/**
 * UI 比例 → Fal aspect_ratio。
 * 文生 Auto → 1:1（Fal t2i 无 auto）；图生 Auto → auto。
 */
export function resolveGrokImagineImage20FalAspectRatio(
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
export function resolveGrokImagineImage20FalResolution(
    resolution: string | undefined,
): '1k' | '2k' {
    const r = String(resolution || '').trim().toLowerCase();
    return r === '2k' ? '2k' : '1k';
}

export function clampGrokImagineImage20FalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(GROK_IMAGINE_IMAGE_20_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

export function normalizeGrokImagineImage20FalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(GROK_IMAGINE_IMAGE_20_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || 'Auto').trim();
    const resLower = res.toLowerCase();
    if (resLower === '1k') settings.resolution = '1K';
    else if (resLower === '2k') settings.resolution = '2K';
    else if (res !== 'Auto') settings.resolution = 'Auto';
    settings.grokImageQuality = resolveGrokImagineImage20FalQuality(
        settings.grokImageQuality as string | undefined,
    );
    const clamped = clampGrokImagineImage20FalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export { resolveGptImage2FalImageUrls as resolveGrokImagineImage20FalImageUrls };
