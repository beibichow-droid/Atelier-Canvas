/** Grok Imagine Video 1.5 - Fal（xai/grok-imagine-video/v1.5，对应画布 grok-1.5-video-fal） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';
import { resolveGrok3VideoFalImageUrls } from './grok3VideoFal';
import {
    GROK_15_SETTINGS_WORKFLOW_KEY,
    GROK_15_SETTINGS_VOICES_KEY,
    GROK_15_VIDEO_DURATIONS,
    GROK_15_VIDEO_RATIOS,
    GROK_15_VIDEO_RESOLUTIONS,
    GROK_15_WORKFLOW_MODE_OPTIONS,
    applyGrok15WorkflowModeChange,
    clampGrok15VideoDuration,
    isGrok15VideoModel,
    resolveGrok15SubmitWorkflowMode,
    resolveGrok15VideoAspectRatio,
    resolveGrok15VideoResolution,
    type Grok15VideoMode,
    type Grok15WorkflowMode,
} from './grokImagineVideo15';
import { isGrokImagineVideoFalModel } from './grokImagineVideoFal';

export const GROK_15_VIDEO_FAL_MODEL_ID = 'grok-1.5-video-fal';

export const GROK_15_VIDEO_FAL_T2V_PATH = 'xai/grok-imagine-video/v1.5/text-to-video';
export const GROK_15_VIDEO_FAL_I2V_PATH = 'xai/grok-imagine-video/v1.5/image-to-video';
export const GROK_15_VIDEO_FAL_R2V_PATH = 'xai/grok-imagine-video/v1.5/reference-to-video';

export const GROK_15_VIDEO_FAL_DURATIONS = GROK_15_VIDEO_DURATIONS;
export const GROK_15_VIDEO_FAL_RATIOS = GROK_15_VIDEO_RATIOS;
export const GROK_15_VIDEO_FAL_RESOLUTIONS = GROK_15_VIDEO_RESOLUTIONS;
export const GROK_15_VIDEO_FAL_R2V_RESOLUTIONS = ['480p', '720p'] as const;

/** Fal 仅 t2v / i2v / r2v；剪辑、扩展走官方 Grok 1.5 */
export type Grok15VideoFalMode = Grok15VideoMode;

export const GROK_15_VIDEO_FAL_WORKFLOW_MODE_OPTIONS = GROK_15_WORKFLOW_MODE_OPTIONS.filter(
    (o): o is { value: 't2v' | 'r2v'; label: string; badge?: string } =>
        o.value === 't2v' || o.value === 'r2v',
);

export function isGrok15VideoFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GROK_15_VIDEO_FAL_MODEL_ID;
}

/** 画布 Grok Imagine 五工作流 UI：官方 1.5 + 1.5 Fal + Imagine Fal */
export function isGrok15VideoUiModel(modelId: string | undefined | null): boolean {
    return (
        isGrok15VideoModel(modelId) ||
        isGrok15VideoFalModel(modelId) ||
        isGrokImagineVideoFalModel(modelId)
    );
}

export function isGrok15VideoFalMode(value: unknown): value is Grok15VideoFalMode {
    return value === 't2v' || value === 'i2v' || value === 'r2v';
}

export function resolveGrok15FalWorkflowMode(
    settings: Record<string, unknown> | undefined | null,
    _refImageCount = 0,
): 't2v' | 'r2v' {
    const raw = settings?.[GROK_15_SETTINGS_WORKFLOW_KEY];
    if (raw === 'r2v') return 'r2v';
    // 旧图生、剪辑/扩展（Fal 1.5 不支持）并入常规生产
    return 't2v';
}

export function resolveGrok15FalSubmitWorkflowMode(
    mode: Grok15VideoFalMode,
    imageCount: number,
): Grok15VideoFalMode {
    return resolveGrok15SubmitWorkflowMode(mode, imageCount) as Grok15VideoFalMode;
}

export function apiPathForGrok15VideoFalMode(mode: Grok15VideoFalMode): string {
    switch (mode) {
        case 'i2v':
            return GROK_15_VIDEO_FAL_I2V_PATH;
        case 'r2v':
            return GROK_15_VIDEO_FAL_R2V_PATH;
        default:
            return GROK_15_VIDEO_FAL_T2V_PATH;
    }
}

export function clampGrok15VideoFalDuration(durationSec: number): number {
    return clampGrok15VideoDuration(durationSec);
}

export function resolveGrok15FalAspectRatio(ratio: unknown): string {
    return resolveGrok15VideoAspectRatio(ratio);
}

export function resolveGrok15FalResolution(
    resolution: unknown,
    mode: Grok15VideoFalMode,
): '480p' | '720p' | '1080p' {
    return resolveGrok15VideoResolution(resolution, mode);
}

/**
 * 画布 @img1 / @1 / @图片1 → Fal reference-to-video 的 <IMAGE_0>（0 起）
 */
export function convertGrokPromptToFal15ImageTags(prompt: string): string {
    const toTag = (_: string, n: string) => {
        const idx = Math.max(0, parseInt(n, 10) - 1);
        return `<IMAGE_${idx}>`;
    };
    return String(prompt || '')
        .replace(/@img(\d+)/gi, toTag)
        .replace(/@图片(\d+)/g, toTag)
        .replace(/@(\d+)/g, toTag);
}

export function applyGrok15FalWorkflowModeChange(
    settings: Record<string, unknown>,
    mode: Grok15VideoFalMode,
): Record<string, unknown> {
    return applyGrok15WorkflowModeChange(settings, mode as Grok15WorkflowMode);
}

export function normalizeGrok15VideoFalNodeSettings(settings: Record<string, unknown>): void {
    const rawMode = settings[GROK_15_SETTINGS_WORKFLOW_KEY];
    if (rawMode === 'i2v' || !isGrok15VideoFalMode(rawMode)) {
        settings[GROK_15_SETTINGS_WORKFLOW_KEY] = 't2v';
    }
    const mode = isGrok15VideoFalMode(settings[GROK_15_SETTINGS_WORKFLOW_KEY])
        ? (settings[GROK_15_SETTINGS_WORKFLOW_KEY] as Grok15VideoFalMode)
        : 't2v';
    const ratio = String(settings.ratio || '').trim();
    if (ratio && ratio !== 'Auto' && !(GROK_15_VIDEO_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const allowedRes =
        mode === 'r2v' ? GROK_15_VIDEO_FAL_R2V_RESOLUTIONS : GROK_15_VIDEO_FAL_RESOLUTIONS;
    if (!(allowedRes as readonly string[]).includes(String(settings.resolution || ''))) {
        const res = String(settings.resolution || '').toLowerCase();
        if (mode === 'r2v' && res.includes('1080')) settings.resolution = '720p';
        else if (res.includes('480')) settings.resolution = '480p';
        else if (res.includes('1080') && mode !== 'r2v') settings.resolution = '1080p';
        else settings.resolution = '720p';
    }
    const durRaw = String(settings.duration || '').trim();
    if (!(GROK_15_VIDEO_FAL_DURATIONS as readonly string[]).includes(durRaw)) {
        const sec = parseInt(durRaw, 10);
        settings.duration = Number.isFinite(sec)
            ? `${clampGrok15VideoFalDuration(sec)}s`
            : '10s';
    }
    if (GROK_15_SETTINGS_VOICES_KEY in settings) {
        delete settings[GROK_15_SETTINGS_VOICES_KEY];
    }
}

export async function resolveGrok15VideoFalImageUrls(
    refImages: string[],
    options?: { targetAspectRatio?: string; mode?: Grok15VideoFalMode },
): Promise<string[]> {
    const mode = options?.mode ?? 'i2v';
    if (mode === 't2v') return [];
    const targetRatio = options?.targetAspectRatio;
    const r = String(targetRatio || '').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        return resolveGptImage2FalImageUrls(refImages);
    }
    return resolveGrok3VideoFalImageUrls(refImages, {
        targetAspectRatio: targetRatio,
        mode,
    });
}
