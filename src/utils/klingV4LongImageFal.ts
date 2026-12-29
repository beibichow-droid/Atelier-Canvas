/** Kling Image V4 Long Image - Fal（kling/v4/long-image）长图设计绘画模型 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const KLING_V4_LONG_IMAGE_FAL_MODEL_ID = 'kling-v4-long-image-fal';

/** Fal 端点：网页设计 & 电商详情页长图 */
export const KLING_V4_LONG_IMAGE_FAL_API_PATH = 'kling/v4/long-image';

/** 场景 skill：webpage（网页设计，默认） / ecommerce（电商详情页，需 1–3 张商品图） */
export const KLING_V4_LONG_IMAGE_FAL_SKILLS = ['webpage', 'ecommerce'] as const;
export type KlingV4LongImageFalSkill = (typeof KLING_V4_LONG_IMAGE_FAL_SKILLS)[number];

export const KLING_V4_LONG_IMAGE_FAL_SKILL_LABELS: Record<KlingV4LongImageFalSkill, string> = {
    webpage: '网页',
    ecommerce: '电商',
};

/** 电商详情页长度 length：short（~2-5屏）/ medium（~6-10屏，默认）/ long（~11-18屏）；网页模式忽略 */
export const KLING_V4_LONG_IMAGE_FAL_LENGTHS = ['short', 'medium', 'long'] as const;
export type KlingV4LongImageFalLength = (typeof KLING_V4_LONG_IMAGE_FAL_LENGTHS)[number];

export const KLING_V4_LONG_IMAGE_FAL_LENGTH_LABELS: Record<KlingV4LongImageFalLength, string> = {
    short: '短',
    medium: '中',
    long: '长',
};

/** 输出分辨率：1K（默认）/ 2K */
export const KLING_V4_LONG_IMAGE_FAL_RESOLUTIONS = ['1K', '2K'] as const;
export type KlingV4LongImageFalResolution = (typeof KLING_V4_LONG_IMAGE_FAL_RESOLUTIONS)[number];

/** 网页模式下参考图映射顺序：style-subject（图1风格、图2主体，默认）/ subject-style（图1主体、图2风格） */
export const KLING_V4_LONG_IMAGE_FAL_WEBPAGE_REF_ORDERS = ['style-subject', 'subject-style'] as const;
export type KlingV4LongImageFalWebpageRefOrder = (typeof KLING_V4_LONG_IMAGE_FAL_WEBPAGE_REF_ORDERS)[number];

export const KLING_V4_LONG_IMAGE_FAL_WEBPAGE_REF_ORDER_LABELS: Record<KlingV4LongImageFalWebpageRefOrder, string> = {
    'style-subject': '风格 / 主体',
    'subject-style': '主体 / 风格',
};

/** 单次只出 1 张；画布 2×/4× 拆成多次并行请求 */
export const KLING_V4_LONG_IMAGE_FAL_BATCH_OPTIONS = [1, 2, 4] as const;

/** Fal 文档：ecommerce 需 1–3 张 image_urls；webpage 可选 style_image_url + subject_image_url（最多 2 张） */
export const KLING_V4_LONG_IMAGE_FAL_MAX_ECOMMERCE_IMAGES = 3;
export const KLING_V4_LONG_IMAGE_FAL_MAX_WEBPAGE_IMAGES = 2;

export function isKlingV4LongImageFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_V4_LONG_IMAGE_FAL_MODEL_ID;
}

export function resolveKlingV4LongImageFalSkill(value: unknown): KlingV4LongImageFalSkill {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'ecommerce') return 'ecommerce';
    return 'webpage';
}

export function resolveKlingV4LongImageFalLength(value: unknown): KlingV4LongImageFalLength {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'short' || raw === 'medium' || raw === 'long') return raw;
    return 'medium';
}

export function resolveKlingV4LongImageFalResolution(value: unknown): KlingV4LongImageFalResolution {
    const raw = String(value ?? '').trim().toUpperCase();
    if (raw === '2K') return '2K';
    return '1K';
}

export function resolveKlingV4LongImageFalWebpageRefOrder(value: unknown): KlingV4LongImageFalWebpageRefOrder {
    const raw = String(value ?? '').trim().toLowerCase();
    if (raw === 'subject-style') return 'subject-style';
    return 'style-subject';
}

export function getKlingV4LongImageFalMaxReferenceImages(skill: unknown): number {
    return resolveKlingV4LongImageFalSkill(skill) === 'ecommerce'
        ? KLING_V4_LONG_IMAGE_FAL_MAX_ECOMMERCE_IMAGES
        : KLING_V4_LONG_IMAGE_FAL_MAX_WEBPAGE_IMAGES;
}

export function clampKlingV4LongImageFalBatch(...sources: Array<number | string | undefined | null>): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if ((KLING_V4_LONG_IMAGE_FAL_BATCH_OPTIONS as readonly number[]).includes(n)) return n;
    }
    return 1;
}

/**
 * 画布 @1 / @图片1 / 图片1 → Kling Long Image 标签。
 * - ecommerce：映射为 @Image1、@Image2、@Image3
 * - webpage：按 refOrder 将图1/图2 映射为 @StyleImage / @SubjectImage；保留已手写的 @StyleImage / @SubjectImage
 */
export function convertKlingV4LongImageFalPromptTags(
    prompt: string,
    skill: KlingV4LongImageFalSkill,
    refOrder: KlingV4LongImageFalWebpageRefOrder = 'style-subject',
): string {
    const text = String(prompt || '');
    if (skill === 'ecommerce') {
        return text
            .replace(/@(?:图片|img)?(\d+)/gi, (_full, numStr: string) => `@Image${numStr}`)
            .replace(/图片(\d+)/g, (_full, numStr: string) => `@Image${numStr}`);
    }
    const firstTag = refOrder === 'subject-style' ? '@SubjectImage' : '@StyleImage';
    const secondTag = refOrder === 'subject-style' ? '@StyleImage' : '@SubjectImage';
    const mapWebpageIndex = (numStr: string): string => {
        if (numStr === '1') return firstTag;
        if (numStr === '2') return secondTag;
        return `@Image${numStr}`;
    };
    return text
        .replace(/@(?:图片|img)?(\d+)/gi, (_full, numStr: string) => mapWebpageIndex(numStr))
        .replace(/图片(\d+)/g, (_full, numStr: string) => mapWebpageIndex(numStr));
}

export function formatKlingV4LongImageFalSummary(settings?: Record<string, unknown> | null): string {
    const skill = resolveKlingV4LongImageFalSkill(settings?.klingLongImageSkill);
    const skillLabel = KLING_V4_LONG_IMAGE_FAL_SKILL_LABELS[skill];
    if (skill === 'ecommerce') {
        const length = resolveKlingV4LongImageFalLength(settings?.klingLongImageLength);
        return `${skillLabel} · ${KLING_V4_LONG_IMAGE_FAL_LENGTH_LABELS[length]}`;
    }
    return skillLabel;
}

export function normalizeKlingV4LongImageFalNodeSettings(settings: Record<string, unknown>): void {
    settings.klingLongImageSkill = resolveKlingV4LongImageFalSkill(settings.klingLongImageSkill);
    settings.klingLongImageLength = resolveKlingV4LongImageFalLength(settings.klingLongImageLength);
    settings.klingLongImageRefOrder = resolveKlingV4LongImageFalWebpageRefOrder(settings.klingLongImageRefOrder);
    settings.resolution = resolveKlingV4LongImageFalResolution(settings.resolution);
    const clamped = clampKlingV4LongImageFalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export { resolveGptImage2FalImageUrls as resolveKlingV4LongImageFalImageUrls };
