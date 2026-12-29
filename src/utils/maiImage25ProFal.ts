/** MAI Image 2.5 Pro - Fal（microsoft/mai-image-2.5-pro + /edit）绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';
import { letterboxImageToAspectRatio } from './grok3VideoFal';

export const MAI_IMAGE_25_PRO_FAL_MODEL_ID = 'mai-image-2.5-pro-fal';

/** Fal 文生图 */
export const MAI_IMAGE_25_PRO_FAL_API_PATH = 'microsoft/mai-image-2.5-pro';
/** Fal 图生图 / 编辑（需 image_url，1 张） */
export const MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH = 'microsoft/mai-image-2.5-pro/edit';

/** Fal 文档 aspect_ratio；画布 Auto 对应 API auto */
export const MAI_IMAGE_25_PRO_FAL_ASPECT_RATIOS = [
    'Auto',
    '1:1',
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
] as const;

export type MaiImage25ProFalAspectRatio = (typeof MAI_IMAGE_25_PRO_FAL_ASPECT_RATIOS)[number];

export const MAI_IMAGE_25_PRO_FAL_FORMAT_LABELS: Record<string, string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WEBP',
};

export const MAI_IMAGE_25_PRO_FAL_FORMAT_OPTIONS = ['png', 'jpeg', 'webp'] as const;

/** Fal 文档 num_images：1–4 */
export const MAI_IMAGE_25_PRO_FAL_MAX_BATCH = 4;
/** Fal 文档 image_url：仅 1 张 */
export const MAI_IMAGE_25_PRO_FAL_MAX_REFERENCE_IMAGES = 1;

export function isMaiImage25ProFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === MAI_IMAGE_25_PRO_FAL_MODEL_ID;
}

export function clampMaiImage25ProFalBatch(
    ...sources: Array<number | string | undefined | null>
): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isFinite(n) && n >= 1) {
            return Math.min(MAI_IMAGE_25_PRO_FAL_MAX_BATCH, Math.max(1, Math.floor(n)));
        }
    }
    return 1;
}

/** 底栏 / 记忆里的 16.9、16：9、16/9 等写成文档枚举。 */
export function canonicalizeMaiImage25ProFalRatio(ratio: string | undefined | null): MaiImage25ProFalAspectRatio {
    const raw = String(ratio ?? '').trim();
    if (!raw || raw === 'Auto' || raw.toLowerCase() === 'auto') return 'Auto';
    if ((MAI_IMAGE_25_PRO_FAL_ASPECT_RATIOS as readonly string[]).includes(raw)) {
        return raw as MaiImage25ProFalAspectRatio;
    }

    const unified = raw.replace(/[：/／xX×\-–—]/g, ':').replace(/\s+/g, '');
    if ((MAI_IMAGE_25_PRO_FAL_ASPECT_RATIOS as readonly string[]).includes(unified)) {
        return unified as MaiImage25ProFalAspectRatio;
    }

    const dotted = raw.match(/^(\d+)\.(\d+)$/);
    if (dotted) {
        const candidate = `${dotted[1]}:${dotted[2]}`;
        if ((MAI_IMAGE_25_PRO_FAL_ASPECT_RATIOS as readonly string[]).includes(candidate)) {
            return candidate as MaiImage25ProFalAspectRatio;
        }
    }

    return 'Auto';
}

/** 规划层：传入 Auto 时仍回读节点 ratio / aspectRatio，避免发成 auto 却出 1:1。 */
export function pickMaiImage25ProFalRatio(
    ...sources: Array<string | undefined | null>
): MaiImage25ProFalAspectRatio {
    for (const source of sources) {
        const canon = canonicalizeMaiImage25ProFalRatio(source);
        if (canon !== 'Auto') return canon;
    }
    return 'Auto';
}

export function normalizeMaiImage25ProFalNodeSettings(settings: Record<string, unknown>): void {
    settings.ratio = canonicalizeMaiImage25ProFalRatio(
        (settings.ratio as string) || (settings.aspectRatio as string) || 'Auto',
    );
    if (!settings.gptImageOutputFormat) settings.gptImageOutputFormat = 'png';
    const clamped = clampMaiImage25ProFalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

/**
 * UI 比例 → Fal aspect_ratio。
 * Auto / 空：发送 auto（文档默认，匹配输入或由模型决定）。
 */
export function resolveMaiImage25ProFalAspectRatio(ratio: string | undefined | null): string {
    const r = canonicalizeMaiImage25ProFalRatio(ratio);
    return r === 'Auto' ? 'auto' : r;
}

/** 图生指定了非 Auto 比例时，先把参考图 letterbox 到目标画幅。edit 会跟输入构图，只传 aspect_ratio 仍常回 1:1。 */
export function shouldFitMaiImage25ProFalReferenceImage(aspectRatio: string | undefined | null): boolean {
    return resolveMaiImage25ProFalAspectRatio(aspectRatio) !== 'auto';
}

export async function resolveMaiImage25ProFalImageUrls(
    refImages: string[],
    options?: { aspectRatio?: string },
): Promise<string[]> {
    const base = await resolveGptImage2FalImageUrls(refImages);
    if (!shouldFitMaiImage25ProFalReferenceImage(options?.aspectRatio)) return base;
    const target = resolveMaiImage25ProFalAspectRatio(options?.aspectRatio);
    const fitted: string[] = [];
    for (const url of base) {
        try {
            fitted.push(await letterboxImageToAspectRatio(url, target));
        } catch (e) {
            console.warn('[MAI Image 2.5 Pro Fal] 参考图画幅适配失败，使用原图:', e);
            fitted.push(url);
        }
    }
    return fitted;
}
