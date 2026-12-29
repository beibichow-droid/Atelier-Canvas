import type { ApiConfig } from './api.types';

const modes = { auto: '自动', hydrogen: '4 Hydrogen', neon: '4 Neon', carbon: '4 Carbon' };
export type GeminiWebMode = keyof typeof modes;
export const GEMINI_WEB_MODELS: ApiConfig[] = Object.entries(modes).map(([mode, label]) => ({
    id: 'gemini-web:' + mode, modelName: mode, provider: label, type: 'Chat', key: '', url: '',
}));

export const GEMINI_WEB_IMAGE_RATIOS = ['1:1', '9:16', '3:4', '4:3', '16:9'];
export const GEMINI_WEB_IMAGE_MODELS: ApiConfig[] = GEMINI_WEB_MODELS.map(model => ({
    ...model, id: 'gemini-web-image:' + model.modelName, type: 'Image', ratios: GEMINI_WEB_IMAGE_RATIOS,
}));

export type GeminiVideoReceipt = { url: string; prompt: string; taskId: string };

export const GEMINI_WEB_VIDEO_RATIOS = ['16:9', '9:16'];
export const GEMINI_WEB_VIDEO_MODELS: ApiConfig[] = GEMINI_WEB_MODELS.map(model => ({
    ...model, id: 'gemini-web-video:' + model.modelName, type: 'Video', ratios: GEMINI_WEB_VIDEO_RATIOS,
}));

export function geminiVideoMode(id?: string | null): GeminiWebMode | undefined {
    return GEMINI_WEB_VIDEO_MODELS.find(model => model.id === id)?.modelName as GeminiWebMode | undefined;
}

export function geminiMediaMode(id?: string | null) {
    return geminiVideoMode(id) || geminiImageMode(id);
}

export function geminiVideoSettings(settings: Record<string, unknown> = {}) {
    return { format: 'video' as const, ratios: GEMINI_WEB_VIDEO_RATIOS,
        ratio: GEMINI_WEB_VIDEO_RATIOS.find(value => value === settings.ratio) || '16:9',
        effort: GEMINI_WEB_EFFORTS.find(option => option.value === settings.reasoningEffort)?.value || 'medium' };
}

export function geminiImageMode(id?: string | null): GeminiWebMode | undefined {
    return GEMINI_WEB_IMAGE_MODELS.find(model => model.id === id)?.modelName as GeminiWebMode | undefined;
}

export function geminiImageSettings(settings: Record<string, unknown> = {}) {
    const format = settings.geminiImageFormat === 'gif' ? 'gif' : 'image';
    const ratios = format === 'gif' ? ['16:9', '9:16'] : GEMINI_WEB_IMAGE_RATIOS;
    return {
        ratios, ratio: ratios.find(value => value === settings.ratio) || ratios[0],
        format,
        effort: GEMINI_WEB_EFFORTS.find(option => option.value === settings.reasoningEffort)?.value || 'low',
    };
}

export function geminiWebMode(id?: string | null): GeminiWebMode | undefined {
    return GEMINI_WEB_MODELS.find(model => model.id === id)?.modelName as GeminiWebMode | undefined;
}

export const GEMINI_WEB_EFFORTS = [
    { value: 'low' as const, label: '低', description: '快速、高效' },
    { value: 'medium' as const, label: '中', description: '深度适中' },
    { value: 'high' as const, label: '高', description: '超级详尽' },
];
