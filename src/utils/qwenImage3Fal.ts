/** Qwen Image 3 - Fal（alibaba/qwen-image-3/text-to-image + /edit）绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const QWEN_IMAGE_3_FAL_MODEL_ID = 'qwen-image-3-fal';

/** Fal 文生图 */
export const QWEN_IMAGE_3_FAL_API_PATH = 'alibaba/qwen-image-3/text-to-image';
/** Fal 图生图 / 编辑（需 image_urls，1–3 张） */
export const QWEN_IMAGE_3_FAL_EDIT_API_PATH = 'alibaba/qwen-image-3/edit';

/** 画布常用比例；Auto 文生默认 square_hd，图生省略 image_size */
export const QWEN_IMAGE_3_FAL_ASPECT_RATIOS = [
    'Auto',
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
] as const;

export type QwenImage3FalAspectRatio = (typeof QWEN_IMAGE_3_FAL_ASPECT_RATIOS)[number];

/** 定价 1K $0.04 / 2K $0.075；Auto 文生按 1K */
export const QWEN_IMAGE_3_FAL_RESOLUTIONS = ['Auto', '1K', '2K'] as const;

export const QWEN_IMAGE_3_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export const QWEN_IMAGE_3_FAL_FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;

/** Fal 文档 num_images：1–6；画布 Fal 绘画与其它渠道一致先夹到 4 */
export const QWEN_IMAGE_3_FAL_MAX_BATCH = 4;
/** Fal 文档 image_urls：1–3 */
export const QWEN_IMAGE_3_FAL_MAX_REFERENCE_IMAGES = 3;

export type QwenImage3FalImageSize =
    | 'square_hd'
    | 'square'
    | { width: number; height: number };

export function isQwenImage3FalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === QWEN_IMAGE_3_FAL_MODEL_ID;
}

export function clampQwenImage3FalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(QWEN_IMAGE_3_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

export function resolveQwenImage3FalOutputFormat(value?: string | null): string {
    const raw = String(value || 'png').trim().toLowerCase();
    if ((QWEN_IMAGE_3_FAL_FORMAT_OPTIONS as readonly string[]).includes(raw)) return raw;
    return 'png';
}

export function resolveQwenImage3FalSeed(...sources: Array<unknown>): number | undefined {
    for (const source of sources) {
        if (source == null || source === '') continue;
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isInteger(n) && n >= 0 && n <= 2147483647) return n;
    }
    return undefined;
}

function evenClamp(n: number): number {
    const rounded = Math.round(n);
    const even = rounded % 2 === 0 ? rounded : rounded + 1;
    return Math.min(2048, Math.max(512, even));
}

/**
 * UI 比例 × 分辨率 → Fal image_size。
 * Auto 文生 → square_hd（1K）或 2048²（2K）；Auto 图生且未指定 1K/2K → 省略，由模型定尺寸。
 */
export function resolveQwenImage3FalImageSize(
    ratio: string | undefined,
    resolution: string | undefined,
    isEdit: boolean,
): QwenImage3FalImageSize | undefined {
    const r = String(ratio || 'Auto').trim();
    const res = String(resolution || 'Auto').trim();
    const isAutoRatio = !r || r === 'Auto' || r.toLowerCase() === 'auto';
    const is2k = res.toLowerCase() === '2k';
    const isAutoRes = !res || res === 'Auto' || res.toLowerCase() === 'auto';

    if (isAutoRatio) {
        if (isEdit && isAutoRes) return undefined;
        if (is2k) return { width: 2048, height: 2048 };
        return 'square_hd';
    }

    if (!(QWEN_IMAGE_3_FAL_ASPECT_RATIOS as readonly string[]).includes(r)) {
        return isEdit && isAutoRes ? undefined : is2k ? { width: 2048, height: 2048 } : 'square_hd';
    }

    const [aw, ah] = r.split(':').map(Number);
    if (!aw || !ah) {
        return isEdit && isAutoRes ? undefined : 'square_hd';
    }
    const longSide = is2k ? 2048 : 1024;
    if (aw >= ah) {
        return { width: longSide, height: evenClamp((longSide * ah) / aw) };
    }
    return { width: evenClamp((longSide * aw) / ah), height: longSide };
}

export function normalizeQwenImage3FalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(QWEN_IMAGE_3_FAL_ASPECT_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const res = String(settings.resolution || 'Auto').trim();
    const resLower = res.toLowerCase();
    if (resLower === '1k') settings.resolution = '1K';
    else if (resLower === '2k') settings.resolution = '2K';
    else settings.resolution = 'Auto';
    settings.gptImageOutputFormat = resolveQwenImage3FalOutputFormat(
        settings.gptImageOutputFormat as string | undefined,
    );
    const clamped = clampQwenImage3FalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
    if (settings.promptExtend == null) settings.promptExtend = true;
}

export { resolveGptImage2FalImageUrls as resolveQwenImage3FalImageUrls };
