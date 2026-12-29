/** Fibo 2.0 Generate - Fal（bria/fibo-2/generate）绘画模型。约 1MP，无分辨率档。VGL 结构化稿不进画布。 */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const FIBO_2_GENERATE_FAL_MODEL_ID = 'fibo-2-generate-fal';

/** 文生与参考图共用这一条；改已有图走 Fibo Edit，不走本模型 */
export const FIBO_2_GENERATE_FAL_API_PATH = 'bria/fibo-2/generate';

/** Fal 文档 aspect_ratio。无 Auto，缺省 1:1 */
export const FIBO_2_GENERATE_FAL_ASPECT_RATIOS = [
    '1:1',
    '1:2',
    '1:3',
    '1:4',
    '1:5',
    '2:1',
    '2:3',
    '3:1',
    '3:2',
    '3:4',
    '4:1',
    '4:3',
    '4:5',
    '5:1',
    '5:4',
    '9:16',
    '9:21',
    '10:16',
    '16:9',
    '16:10',
    '21:9',
] as const;

export type Fibo2GenerateFalAspectRatio = (typeof FIBO_2_GENERATE_FAL_ASPECT_RATIOS)[number];

/** 需要 prompt；不能与 image_url 同时发 */
export const FIBO_2_GENERATE_FAL_STYLES = [
    'Kodak Film',
    'Hard Flash',
    'Hazy Dreamy',
    'Rough Realism',
] as const;

export type Fibo2GenerateFalStyle = (typeof FIBO_2_GENERATE_FAL_STYLES)[number];

export const FIBO_2_GENERATE_FAL_STYLE_LABELS: Record<string, string> = {
    '': '默认',
    'Kodak Film': 'Kodak',
    'Hard Flash': '闪光',
    'Hazy Dreamy': '朦胧',
    'Rough Realism': '粗砺',
};

/** 单次只出 1 张；画布 2×/4× 拆成多次请求 */
export const FIBO_2_GENERATE_FAL_BATCH_OPTIONS = [1, 2, 4] as const;
/** Fal 文档 image_url：仅 1 张 */
export const FIBO_2_GENERATE_FAL_MAX_REFERENCE_IMAGES = 1;

export function isFibo2GenerateFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === FIBO_2_GENERATE_FAL_MODEL_ID;
}

export function resolveFibo2GenerateFalAspectRatio(ratio: string | undefined | null): Fibo2GenerateFalAspectRatio {
    const raw = String(ratio ?? '').trim();
    if ((FIBO_2_GENERATE_FAL_ASPECT_RATIOS as readonly string[]).includes(raw)) {
        return raw as Fibo2GenerateFalAspectRatio;
    }
    return '1:1';
}

export function resolveFibo2GenerateFalStyle(style: unknown): Fibo2GenerateFalStyle | undefined {
    const raw = String(style ?? '').trim();
    if ((FIBO_2_GENERATE_FAL_STYLES as readonly string[]).includes(raw)) {
        return raw as Fibo2GenerateFalStyle;
    }
    return undefined;
}

/** 未设种子时随机。省略 seed 时上游固定 5555，每张都会一样。 */
export function resolveFibo2GenerateFalSeed(source: unknown): number {
    if (source != null && source !== '') {
        const n = typeof source === 'number' ? source : Number(source);
        if (Number.isInteger(n) && n >= 0 && n <= 2147483647) return n;
    }
    return Math.floor(Math.random() * 2147483648);
}

export function clampFibo2GenerateFalBatch(...sources: Array<number | string | undefined | null>): number {
    for (const source of sources) {
        const n = typeof source === 'number' ? source : Number(source);
        if ((FIBO_2_GENERATE_FAL_BATCH_OPTIONS as readonly number[]).includes(n)) return n;
    }
    return 1;
}

export function normalizeFibo2GenerateFalNodeSettings(settings: Record<string, unknown>): void {
    settings.ratio = resolveFibo2GenerateFalAspectRatio(
        (settings.ratio as string) || (settings.aspectRatio as string),
    );
    const style = resolveFibo2GenerateFalStyle(settings.fiboStyle);
    settings.fiboStyle = style || '';
    const clamped = clampFibo2GenerateFalBatch(
        settings.batchSize as number | string | undefined,
        settings.batchCount as number | string | undefined,
    );
    settings.batchSize = clamped;
    settings.batchCount = clamped;
    delete settings.resolution;
    if (settings.falSyncMode == null) settings.falSyncMode = false;
}

export { resolveGptImage2FalImageUrls as resolveFibo2GenerateFalImageUrls };
