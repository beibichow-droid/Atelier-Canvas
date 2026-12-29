/** 工具箱指令改图 · Fal：Bria Fibo 2.0 Edit（1–4 张图，按指令改画面） */

export const FIBO2_EDIT_FAL_MODEL_ID = 'bria-fibo-2-edit-fal';
export const FIBO2_EDIT_FAL_API_PATH = 'bria/fibo-2/edit';
export const FIBO2_EDIT_FAL_MODEL_NAME = 'bria/fibo-2/edit';

export const FIBO2_EDIT_MIN_IMAGES = 1;
export const FIBO2_EDIT_MAX_IMAGES = 4;
export const FIBO2_EDIT_DEFAULT_SEED = 5555;
export const FIBO2_EDIT_MAX_SEED = 2147483647;

export const FIBO2_EDIT_ASPECT_RATIOS = [
    '1:1', '1:2', '1:3', '1:4', '1:5',
    '2:1', '2:3',
    '3:1', '3:2', '3:4',
    '4:1', '4:3', '4:5',
    '5:1', '5:4',
    '9:16', '9:21', '10:16',
    '16:9', '16:10', '21:9',
] as const;

export function isFibo2EditFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === FIBO2_EDIT_FAL_MODEL_ID;
}

export function clampFibo2EditSeed(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return FIBO2_EDIT_DEFAULT_SEED;
    return Math.min(FIBO2_EDIT_MAX_SEED, Math.max(0, Math.round(n)));
}

export function resolveFibo2EditAspectRatio(value: unknown): string | undefined {
    const ratio = String(value || '').trim();
    if (!ratio || ratio === 'Auto' || ratio.toLowerCase() === 'auto') return undefined;
    return (FIBO2_EDIT_ASPECT_RATIOS as readonly string[]).includes(ratio) ? ratio : undefined;
}

function uniqueUrls(value: unknown, max: number): string[] {
    const raw = Array.isArray(value) ? value : value ? [value] : [];
    const urls: string[] = [];
    for (const item of raw) {
        const url = String(item || '').trim();
        if (!url || urls.includes(url)) continue;
        urls.push(url);
        if (urls.length >= max) break;
    }
    return urls;
}

/** 自由文本走 instruction。能解析成对象的 JSON 走 vgl，沿用上一次返回的编辑说明。 */
export function splitFibo2Instruction(value: unknown): { instruction?: string; vgl?: Record<string, unknown> } {
    const text = String(value || '').trim();
    if (!text) return {};
    if (text.startsWith('{')) {
        try {
            const parsed = JSON.parse(text) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return { vgl: parsed as Record<string, unknown> };
        } catch { /* 普通说明里也可以出现花括号 */ }
    }
    return { instruction: text };
}

export function buildFibo2EditFalPayload(params: {
    imageUrls: string[];
    instruction?: unknown;
    aspectRatio?: unknown;
    seed?: unknown;
    maskUrl?: unknown;
}): Record<string, unknown> {
    const image_urls = uniqueUrls(params.imageUrls, FIBO2_EDIT_MAX_IMAGES);
    if (image_urls.length < FIBO2_EDIT_MIN_IMAGES) throw new Error('请提供至少 1 张原图');
    const payload: Record<string, unknown> = {
        image_urls,
        seed: clampFibo2EditSeed(params.seed),
        sync_mode: false,
    };
    const text = splitFibo2Instruction(params.instruction);
    if (text.instruction) payload.instruction = text.instruction;
    if (text.vgl) payload.vgl = text.vgl;
    if (image_urls.length >= 2) {
        const aspectRatio = resolveFibo2EditAspectRatio(params.aspectRatio);
        if (aspectRatio) payload.aspect_ratio = aspectRatio;
    }
    const maskUrl = String(params.maskUrl || '').trim();
    if (maskUrl && image_urls.length === 1) payload.mask_url = maskUrl;
    return payload;
}

export function imagePixelSize(url: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error('无法读取图片尺寸'));
        img.src = url;
    });
}

export async function assertFibo2MaskSize(sourceUrl: string, maskUrl: string): Promise<void> {
    const [source, mask] = await Promise.all([imagePixelSize(sourceUrl), imagePixelSize(maskUrl)]);
    if (!source.width || !source.height || source.width !== mask.width || source.height !== mask.height) {
        throw new Error('蒙版尺寸需与原图一致');
    }
}
