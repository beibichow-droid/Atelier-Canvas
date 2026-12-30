/** Soon 目录模型：POST /v1/videos，公开名 gemini-omni-1.2-flash */

import { isGoogleOmniOfficialModel } from '../config/googleOfficialModels';
import {
    GEMINI_OMNI_FLASH_FAL_RATIOS,
    GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY,
    isGeminiOmniFlashFalModel,
    resolveGeminiOmniFlashFalResolution,
} from './geminiOmniFlashFal';

export const GEMINI_OMNI_FLASH_SOON_MODEL_ID = 'gemini-omni-flash';
export const GEMINI_OMNI_FLASH_SOON_API_MODEL = 'gemini-omni-1.2-flash';
export const GEMINI_OMNI_FLASH_SOON_REQUEST_MODEL = GEMINI_OMNI_FLASH_SOON_API_MODEL;

/** 文生 / 图生 / 参考：3–15 秒，推荐 5 秒 */
export const GEMINI_OMNI_FLASH_SOON_DURATIONS: string[] = Array.from(
    { length: 13 },
    (_, i) => `${i + 3}s`,
);

export const GEMINI_OMNI_FLASH_SOON_RATIOS = ['16:9', '9:16', 'auto'] as const;
export const GEMINI_OMNI_FLASH_SOON_MAX_IMAGES = 10;
export const GEMINI_OMNI_FLASH_SOON_MAX_VIDEOS = 3;

export function isGeminiOmniFlashSoonModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GEMINI_OMNI_FLASH_SOON_MODEL_ID;
}

/** 画布视频节点与 Fal / Google 官方版共用同一套模式、比例和参考条。 */
export function isGeminiOmniFlashCanvasModel(modelId: string | undefined | null): boolean {
    return (
        isGeminiOmniFlashFalModel(modelId) ||
        isGeminiOmniFlashSoonModel(modelId) ||
        isGoogleOmniOfficialModel(modelId)
    );
}

export function clampGeminiOmniFlashSoonDuration(durationSec: number): number {
    const n = Math.floor(durationSec);
    if (!Number.isFinite(n) || n < 3) return 5;
    return Math.min(15, Math.max(3, n));
}

export { isGeminiOmniFlashSoonQueueUrl, withGeminiOmniFlashSoonChannel } from './geminiOmniFlashSoonQueue';

export function normalizeGeminiOmniFlashSoonNodeSettings(settings: Record<string, unknown>): void {
    const raw = settings[GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v' || raw === 'edit' || raw === 'extend' || raw === 'upscale') {
        settings[GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY] = raw === 'upscale' || raw === 'extend' ? 'edit' : raw;
    } else {
        settings[GEMINI_OMNI_FLASH_SETTINGS_WORKFLOW_KEY] = 't2v';
    }
    const ratio = String(settings.ratio || '16:9').trim();
    if (!(GEMINI_OMNI_FLASH_SOON_RATIOS as readonly string[]).includes(ratio)
        && !(GEMINI_OMNI_FLASH_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const dur = String(settings.duration || '5s').trim();
    settings.duration = GEMINI_OMNI_FLASH_SOON_DURATIONS.includes(dur) ? dur : '5s';
    const res = String(settings.resolution || '720p').trim();
    const mapped = resolveGeminiOmniFlashFalResolution(res);
    settings.resolution = mapped === '4k' ? '4K' : mapped;
}
