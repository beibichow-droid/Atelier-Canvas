/** 可灵 4.0（Soon POST /v1/videos）。画布 id，不跟全局 Comfly/T8 地址走。 */

export const KLING_40_MODEL_ID = 'kling-4.0';
export const KLING_40_API_MODEL = 'kling-4.0';
export const KLING_40_BASE_URL = 'https://api.soonstudio.ai';
export const KLING_40_RATIOS = ['Auto', '16:9', '9:16', '1:1'] as const;
export const KLING_40_RESOLUTIONS = ['720p', '1080p'] as const;
export const KLING_40_DEFAULT_DURATION = '5s';
export const KLING_40_DURATIONS: string[] = Array.from({ length: 27 }, (_, index) => `${index + 4}s`);

export function isKling40VideoModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === KLING_40_MODEL_ID;
}
