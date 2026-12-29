import models from '../config/jimengCanvasModels.json';
import threeDModels from '../config/jimengCanvas3DModels.json';
import recreateModels from '../config/jimengCanvasRecreateModels.json';

/** Official dreamina-canvas 1.6.1 model ls --refresh snapshot, 2026-12-24. Existing supported IDs are retained. */
export const JIMENG_CANVAS_MODELS = models;
export const JIMENG_CANVAS_3D_MODELS = threeDModels;
export const JIMENG_CANVAS_RECREATE_MODELS = recreateModels;
export function getJimeng3DModel(id: string | null | undefined) {
    return threeDModels.find(model => model.id === id);
}
export function getJimengCanvasRecreateModel(id: string | null | undefined) {
    return recreateModels.find(model => model.model === id || model.id === id);
}
export const RETIRED_JIMENG_CANVAS_VIDEO_MODEL_IDS = [
    'jimeng-cli-canvas-minimax-h3',
];
const LEGACY_IDS: Record<string, string> = {
    'jimeng-cli-seedance2.0-mini': 'jimeng-cli-seedance2.0mini',
    'jimeng-cli-video-3.0fast': 'jimeng-cli-seedance1.0-fast',
};
export function getJimengCanvasModel(id: string | null | undefined) {
    const canonical = LEGACY_IDS[id || ''] || id;
    return models.find(model => model.id === canonical);
}

/** Omitting the optional flag uses the official model default. */
export function getJimengCanvasQuality(id: string | null | undefined, value: unknown) {
    return typeof value === 'string' && getJimengCanvasModel(id)?.qualities?.includes(value) ? value : undefined;
}

/** Omitting the optional flag follows the model spec (auto). */
export function getJimengCanvasBackground(id: string | null | undefined, value: unknown): string | undefined {
    const backgrounds = getJimengCanvasModel(id)?.backgrounds;
    return typeof value === 'string' && backgrounds?.includes(value) ? value : undefined;
}

/** Display count per submission; the native request still validates the live mode's --count. */
export function getJimengCanvasFixedImageCount(id: string | null | undefined): number | undefined {
    return getJimengCanvasModel(id)?.model === 'jm_image_model_yc_mj82' ? 4 : undefined;
}
