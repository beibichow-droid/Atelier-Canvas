/** 画布商品合图 · Fal：Google Virtual Try-On + Bria FIBO-Edit-1.5（试穿 / 多图编辑 / 手持产品） */

export const VIRTUAL_TRY_ON_FAL_MODEL_ID = 'google-virtual-try-on-fal';
export const VIRTUAL_TRY_ON_FAL_API_PATH = 'google/virtual-try-on';
export const VIRTUAL_TRY_ON_FAL_MODEL_NAME = 'google/virtual-try-on';

export const BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID = 'bria-fibo-edit-1.5-virtual-try-on-fal';
export const BRIA_VIRTUAL_TRY_ON_FAL_API_PATH = 'bria/fibo-edit-1.5/virtual-try-on';
export const BRIA_VIRTUAL_TRY_ON_FAL_MODEL_NAME = 'bria/fibo-edit-1.5/virtual-try-on';

export const BRIA_FIBO_EDIT_FAL_MODEL_ID = 'bria-fibo-edit-1.5-edit-fal';
export const BRIA_FIBO_EDIT_FAL_API_PATH = 'bria/fibo-edit-1.5/edit';
export const BRIA_FIBO_EDIT_FAL_MODEL_NAME = 'bria/fibo-edit-1.5/edit';

export const BRIA_PRODUCT_HOLDING_FAL_MODEL_ID = 'bria-fibo-edit-1.5-product-holding-fal';
export const BRIA_PRODUCT_HOLDING_FAL_API_PATH = 'bria/fibo-edit-1.5/product-holding';
export const BRIA_PRODUCT_HOLDING_FAL_MODEL_NAME = 'bria/fibo-edit-1.5/product-holding';

export const VIRTUAL_TRY_ON_FAL_MIN_IMAGES = 1;
export const VIRTUAL_TRY_ON_FAL_MAX_IMAGES = 4;
export const VIRTUAL_TRY_ON_FAL_NUM_IMAGE_OPTIONS = [1, 2, 3, 4] as const;

export const BRIA_VIRTUAL_TRY_ON_MIN_GARMENTS = 1;
export const BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS = 3;
export const BRIA_FIBO_EDIT_MIN_IMAGES = 1;
export const BRIA_FIBO_EDIT_MAX_IMAGES = 4;
export const BRIA_VIRTUAL_TRY_ON_DEFAULT_SEED = 5555;

export const VIRTUAL_TRY_ON_MODES = ['try-on', 'fibo-edit', 'product-holding'] as const;
export type VirtualTryOnMode = (typeof VIRTUAL_TRY_ON_MODES)[number];

export const VIRTUAL_TRY_ON_MODE_OPTIONS = [
    { id: 'try-on' as const, label: '虚拟试穿', title: 'Google / Bria 虚拟试穿' },
    { id: 'fibo-edit' as const, label: '多图编辑', title: 'Bria FIBO-Edit-1.5 多图组合编辑' },
    { id: 'product-holding' as const, label: '手持产品', title: 'Bria FIBO-Edit-1.5 手持产品' },
] as const;

export const BRIA_VIRTUAL_TRY_ON_ASPECT_RATIOS = [
    'Auto',
    '1:1',
    '2:3',
    '3:2',
    '3:4',
    '4:3',
    '4:5',
    '5:4',
    '9:16',
    '16:9',
] as const;

export type VirtualTryOnFalModelId =
    | typeof VIRTUAL_TRY_ON_FAL_MODEL_ID
    | typeof BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID
    | typeof BRIA_FIBO_EDIT_FAL_MODEL_ID
    | typeof BRIA_PRODUCT_HOLDING_FAL_MODEL_ID;

export const VIRTUAL_TRY_ON_FAL_MODEL_OPTIONS = [
    {
        id: VIRTUAL_TRY_ON_FAL_MODEL_ID,
        label: 'Google',
        title: 'Google Virtual Try-On · Fal',
    },
    {
        id: BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID,
        label: 'Bria',
        title: 'Bria FIBO-Edit-1.5 Virtual Try-On · Fal',
    },
] as const;

export function isGoogleVirtualTryOnFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === VIRTUAL_TRY_ON_FAL_MODEL_ID;
}

export function isBriaVirtualTryOnFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID;
}

export function isBriaFiboEditFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === BRIA_FIBO_EDIT_FAL_MODEL_ID;
}

export function isBriaProductHoldingFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === BRIA_PRODUCT_HOLDING_FAL_MODEL_ID;
}

export function normalizeVirtualTryOnMode(value: unknown): VirtualTryOnMode {
    const mode = String(value || '').trim();
    if (mode === 'fibo-edit') return 'fibo-edit';
    if (mode === 'product-holding') return 'product-holding';
    return 'try-on';
}

export function isFiboEditVirtualTryOnMode(value: unknown): boolean {
    return normalizeVirtualTryOnMode(value) === 'fibo-edit';
}

export function isProductHoldingVirtualTryOnMode(value: unknown): boolean {
    return normalizeVirtualTryOnMode(value) === 'product-holding';
}

export function isVirtualTryOnFalModel(modelId: string | undefined | null): boolean {
    return (
        isGoogleVirtualTryOnFalModel(modelId) ||
        isBriaVirtualTryOnFalModel(modelId) ||
        isBriaFiboEditFalModel(modelId) ||
        isBriaProductHoldingFalModel(modelId)
    );
}

export function resolveVirtualTryOnFalModelId(modelId: string | undefined | null): VirtualTryOnFalModelId {
    if (
        isBriaFiboEditFalModel(modelId) ||
        isBriaProductHoldingFalModel(modelId) ||
        isBriaVirtualTryOnFalModel(modelId)
    ) {
        return BRIA_VIRTUAL_TRY_ON_FAL_MODEL_ID;
    }
    return VIRTUAL_TRY_ON_FAL_MODEL_ID;
}

export function resolveVirtualTryOnFalApiPath(
    modelId: string | undefined | null,
    mode?: unknown,
): string {
    if (isFiboEditVirtualTryOnMode(mode) || isBriaFiboEditFalModel(modelId)) {
        return BRIA_FIBO_EDIT_FAL_API_PATH;
    }
    if (isProductHoldingVirtualTryOnMode(mode) || isBriaProductHoldingFalModel(modelId)) {
        return BRIA_PRODUCT_HOLDING_FAL_API_PATH;
    }
    return isBriaVirtualTryOnFalModel(modelId)
        ? BRIA_VIRTUAL_TRY_ON_FAL_API_PATH
        : VIRTUAL_TRY_ON_FAL_API_PATH;
}

export function resolveVirtualTryOnFalModelName(
    modelId: string | undefined | null,
    mode?: unknown,
): string {
    if (isFiboEditVirtualTryOnMode(mode) || isBriaFiboEditFalModel(modelId)) {
        return BRIA_FIBO_EDIT_FAL_MODEL_NAME;
    }
    if (isProductHoldingVirtualTryOnMode(mode) || isBriaProductHoldingFalModel(modelId)) {
        return BRIA_PRODUCT_HOLDING_FAL_MODEL_NAME;
    }
    return isBriaVirtualTryOnFalModel(modelId)
        ? BRIA_VIRTUAL_TRY_ON_FAL_MODEL_NAME
        : VIRTUAL_TRY_ON_FAL_MODEL_NAME;
}

export function clampVirtualTryOnNumImages(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return VIRTUAL_TRY_ON_FAL_MIN_IMAGES;
    return Math.min(
        VIRTUAL_TRY_ON_FAL_MAX_IMAGES,
        Math.max(VIRTUAL_TRY_ON_FAL_MIN_IMAGES, Math.round(n)),
    );
}

export function clampBriaVirtualTryOnSeed(value: unknown): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return BRIA_VIRTUAL_TRY_ON_DEFAULT_SEED;
    return Math.max(0, Math.round(n));
}

export function resolveBriaVirtualTryOnAspectRatio(value: unknown): string | undefined {
    const ratio = String(value || 'Auto').trim();
    if (!ratio || ratio === 'Auto' || ratio.toLowerCase() === 'auto') return undefined;
    if ((BRIA_VIRTUAL_TRY_ON_ASPECT_RATIOS as readonly string[]).includes(ratio)) return ratio;
    return undefined;
}

export function normalizeVirtualTryOnGarmentUrls(value: unknown, max = BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS): string[] {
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

export function collectVirtualTryOnRefUrls(params: {
    personImageUrl?: unknown;
    garmentImageUrls?: unknown;
    productImageUrl?: unknown;
    max?: number;
}): string[] {
    const person = String(params.personImageUrl || '').trim();
    const garments = normalizeVirtualTryOnGarmentUrls(
        params.garmentImageUrls,
        BRIA_FIBO_EDIT_MAX_IMAGES,
    );
    const legacyProduct = String(params.productImageUrl || '').trim();
    const urls: string[] = [];
    if (person) urls.push(person);
    for (const url of garments) {
        if (!urls.includes(url)) urls.push(url);
    }
    if (legacyProduct && !urls.includes(legacyProduct)) urls.push(legacyProduct);
    return urls.slice(0, params.max ?? BRIA_FIBO_EDIT_MAX_IMAGES);
}

export function normalizeVirtualTryOnNodeSettings(settings: Record<string, unknown>): void {
    const incomingModel = String(settings.model || '');
    if (isBriaFiboEditFalModel(incomingModel)) {
        settings.virtualTryOnMode = 'fibo-edit';
    } else if (isBriaProductHoldingFalModel(incomingModel)) {
        settings.virtualTryOnMode = 'product-holding';
    }
    settings.virtualTryOnMode = normalizeVirtualTryOnMode(settings.virtualTryOnMode);
    settings.model = resolveVirtualTryOnFalModelId(incomingModel);
    settings.virtualTryOnNumImages = clampVirtualTryOnNumImages(settings.virtualTryOnNumImages);
    const garments = normalizeVirtualTryOnGarmentUrls(
        settings.virtualTryOnGarmentImageUrls,
        BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS,
    );
    const legacyProduct = String(settings.virtualTryOnProductImageUrl || '').trim();
    if (legacyProduct && !garments.includes(legacyProduct)) {
        garments.unshift(legacyProduct);
    }
    const garmentImageUrls = garments.slice(0, BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS);
    settings.virtualTryOnGarmentImageUrls = garmentImageUrls;
    if (garmentImageUrls[0]) {
        settings.virtualTryOnProductImageUrl = garmentImageUrls[0];
    }
    const ratio = String(settings.virtualTryOnAspectRatio || 'Auto').trim();
    settings.virtualTryOnAspectRatio = (BRIA_VIRTUAL_TRY_ON_ASPECT_RATIOS as readonly string[]).includes(ratio)
        ? ratio
        : 'Auto';
    settings.virtualTryOnSeed = clampBriaVirtualTryOnSeed(settings.virtualTryOnSeed);
}

export function buildVirtualTryOnFalPayload(params: {
    personImageUrl: string;
    productImageUrl: string;
    numImages?: unknown;
}): Record<string, unknown> {
    const person_image_url = String(params.personImageUrl || '').trim();
    const product_image_url = String(params.productImageUrl || '').trim();
    if (!person_image_url) throw new Error('请提供人物图');
    if (!product_image_url) throw new Error('请提供服装图');
    return {
        person_image_url,
        product_image_url,
        num_images: clampVirtualTryOnNumImages(params.numImages),
    };
}

export function buildBriaVirtualTryOnFalPayload(params: {
    personImageUrl: string;
    garmentImageUrls: string[];
    instruction?: unknown;
    aspectRatio?: unknown;
    seed?: unknown;
}): Record<string, unknown> {
    const person_image_url = String(params.personImageUrl || '').trim();
    const garment_image_urls = normalizeVirtualTryOnGarmentUrls(
        params.garmentImageUrls,
        BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS,
    );
    if (!person_image_url) throw new Error('请提供人物图');
    if (garment_image_urls.length < BRIA_VIRTUAL_TRY_ON_MIN_GARMENTS) {
        throw new Error('请提供至少 1 张服装图');
    }
    const payload: Record<string, unknown> = {
        person_image_url,
        garment_image_urls,
        seed: clampBriaVirtualTryOnSeed(params.seed),
        sync_mode: false,
    };
    const instruction = String(params.instruction || '').trim();
    if (instruction) payload.instruction = instruction;
    const aspectRatio = resolveBriaVirtualTryOnAspectRatio(params.aspectRatio);
    if (aspectRatio) payload.aspect_ratio = aspectRatio;
    return payload;
}

export function buildBriaFiboEditFalPayload(params: {
    imageUrls: string[];
    instruction?: unknown;
    aspectRatio?: unknown;
    seed?: unknown;
}): Record<string, unknown> {
    const image_urls = normalizeVirtualTryOnGarmentUrls(params.imageUrls, BRIA_FIBO_EDIT_MAX_IMAGES);
    if (image_urls.length < BRIA_FIBO_EDIT_MIN_IMAGES) {
        throw new Error('请提供至少 1 张参考图');
    }
    const payload: Record<string, unknown> = {
        image_urls,
        seed: clampBriaVirtualTryOnSeed(params.seed),
        sync_mode: false,
    };
    const instruction = String(params.instruction || '').trim();
    if (instruction) payload.instruction = instruction;
    const aspectRatio = resolveBriaVirtualTryOnAspectRatio(params.aspectRatio);
    if (aspectRatio && image_urls.length >= 2) payload.aspect_ratio = aspectRatio;
    return payload;
}

export function buildBriaProductHoldingFalPayload(params: {
    personImageUrl: string;
    productImageUrls: string[];
    instruction?: unknown;
    aspectRatio?: unknown;
    seed?: unknown;
}): Record<string, unknown> {
    const person_image_url = String(params.personImageUrl || '').trim();
    const product_image_urls = normalizeVirtualTryOnGarmentUrls(
        params.productImageUrls,
        BRIA_VIRTUAL_TRY_ON_MAX_GARMENTS,
    );
    if (!person_image_url) throw new Error('请提供人物图');
    if (product_image_urls.length < BRIA_VIRTUAL_TRY_ON_MIN_GARMENTS) {
        throw new Error('请提供至少 1 张产品图');
    }
    const payload: Record<string, unknown> = {
        person_image_url,
        product_image_urls,
        seed: clampBriaVirtualTryOnSeed(params.seed),
        sync_mode: false,
    };
    const instruction = String(params.instruction || '').trim();
    if (instruction) payload.instruction = instruction;
    const aspectRatio = resolveBriaVirtualTryOnAspectRatio(params.aspectRatio);
    if (aspectRatio) payload.aspect_ratio = aspectRatio;
    return payload;
}
