/** Tripo H3.1 - Fal（Comfly /fal → tripo3d/h3.1/*） */

export const TRIPO_H3_FAL_MODEL_ID = 'tripo-h3';

export const TRIPO_H3_IMAGE_FAL_API_PATH = 'tripo3d/h3.1/image-to-3d';
export const TRIPO_H3_MULTIVIEW_FAL_API_PATH = 'tripo3d/h3.1/multiview-to-3d';
export const TRIPO_H3_TEXT_FAL_API_PATH = 'tripo3d/h3.1/text-to-3d';
export const TRIPO_H3_FAL_API_MODEL = 'tripo3d/h3.1';

export const TRIPO_H3_TEXT_MAX = 1024;
export const TRIPO_H3_MULTIVIEW_MAX = 4;

export type Tripo3dFalMode = 'text' | 'image' | 'multiview';
export type Tripo3dFalMaterial = 'geometry' | 'texture' | 'pbr';

const TRIPO_H3_FAL_ALIASES = new Set([
    TRIPO_H3_FAL_MODEL_ID,
    'tripo_image_to_model_h3',
    'tripo_text_to_model_h3',
]);

export function isTripo3dFalModel(modelId?: string | null): boolean {
    return TRIPO_H3_FAL_ALIASES.has(String(modelId || '').trim());
}

export function formatTripo3dFalLabel(modelId?: string | null): string {
    return isTripo3dFalModel(modelId) ? 'Tripo H3.1 - Fal' : 'Tripo 3D - Fal';
}

export function resolveTripo3dFalMode(params: { imageCount?: number }): Tripo3dFalMode {
    const count = params.imageCount || 0;
    if (count >= 2) return 'multiview';
    if (count === 1) return 'image';
    return 'text';
}

export function resolveTripo3dFalApiPath(params: {
    mode?: Tripo3dFalMode;
    imageCount?: number;
}): string {
    const mode = params.mode || resolveTripo3dFalMode({ imageCount: params.imageCount });
    if (mode === 'multiview') return TRIPO_H3_MULTIVIEW_FAL_API_PATH;
    if (mode === 'image') return TRIPO_H3_IMAGE_FAL_API_PATH;
    return TRIPO_H3_TEXT_FAL_API_PATH;
}

function clampPrompt(prompt: string, max: number): string {
    return String(prompt || '').trim().slice(0, max);
}

export function buildTripo3dFalPayload(params: {
    mode?: Tripo3dFalMode;
    prompt?: string;
    material?: Tripo3dFalMaterial;
    imageUrls?: string[];
}): Record<string, unknown> {
    const images = (params.imageUrls || []).map((url) => String(url || '').trim()).filter(Boolean);
    const mode = params.mode || resolveTripo3dFalMode({ imageCount: images.length });
    const material = params.material || 'texture';
    const texture = material !== 'geometry';
    const pbr = material === 'pbr';
    const shared = {
        texture,
        pbr,
        texture_quality: 'standard',
        geometry_quality: 'standard',
    };

    if (mode === 'multiview') {
        return {
            image_urls: images.slice(0, TRIPO_H3_MULTIVIEW_MAX),
            ...shared,
            texture_alignment: 'original_image',
            orientation: 'default',
        };
    }
    if (mode === 'image') {
        return {
            image_url: images[0] || '',
            ...shared,
            texture_alignment: 'original_image',
            orientation: 'default',
        };
    }
    return {
        prompt: clampPrompt(params.prompt || '', TRIPO_H3_TEXT_MAX),
        ...shared,
    };
}
