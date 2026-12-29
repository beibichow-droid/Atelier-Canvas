/** Grok Imagine Video - Fal（xai/grok-imagine-video，对应画布 grok-imagine-video-fal） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';
import {
    GROK_15_SETTINGS_VOICES_KEY,
    GROK_15_SETTINGS_WORKFLOW_KEY,
    GROK_15_WORKFLOW_MODE_OPTIONS,
    applyGrok15WorkflowModeChange,
    grok15WorkflowAcceptsConnectedVideo,
    grok15WorkflowNeedsSourceVideo,
    grok15WorkflowUsesReferenceImages,
    isGrok15WorkflowMode,
    resolveGrok15SubmitWorkflowMode,
    resolveGrok15WorkflowMode,
    type Grok15WorkflowMode,
} from './grokImagineVideo15';
import { resolveGrok3VideoFalImageUrls } from './grok3VideoFal';

export const GROK_IMAGINE_VIDEO_FAL_MODEL_ID = 'grok-imagine-video-fal';

export const GROK_IMAGINE_VIDEO_FAL_T2V_PATH = 'xai/grok-imagine-video/text-to-video';
export const GROK_IMAGINE_VIDEO_FAL_I2V_PATH = 'xai/grok-imagine-video/image-to-video';
export const GROK_IMAGINE_VIDEO_FAL_R2V_PATH = 'xai/grok-imagine-video/reference-to-video';
export const GROK_IMAGINE_VIDEO_FAL_EDIT_PATH = 'xai/grok-imagine-video/edit-video';
export const GROK_IMAGINE_VIDEO_FAL_EXTEND_PATH = 'xai/grok-imagine-video/extend-video';

/** 与画布 Grok Imagine（1.5）同一套比例；Fal i2v 另支持 auto */
export const GROK_IMAGINE_VIDEO_FAL_RATIOS = [
    '16:9',
    '9:16',
    '4:3',
    '3:4',
    '3:2',
    '2:3',
    '1:1',
] as const;

/** t2v / i2v：1–15s；r2v / extend 由 clamp 再收窄 */
export const GROK_IMAGINE_VIDEO_FAL_DURATIONS: string[] = Array.from(
    { length: 15 },
    (_, i) => `${i + 1}s`,
);

export const GROK_IMAGINE_VIDEO_FAL_R2V_DURATIONS: string[] = Array.from(
    { length: 10 },
    (_, i) => `${i + 1}s`,
);

/** 延长段官方 Fal 2–10s */
export const GROK_IMAGINE_VIDEO_FAL_EXTEND_DURATIONS: string[] = Array.from(
    { length: 9 },
    (_, i) => `${i + 2}s`,
);

export const GROK_IMAGINE_VIDEO_FAL_RESOLUTIONS = ['480p', '720p'] as const;
export const GROK_IMAGINE_VIDEO_FAL_EDIT_RESOLUTIONS = ['auto', '480p', '720p'] as const;

export type GrokImagineVideoFalMode = Grok15WorkflowMode;

export const GROK_IMAGINE_VIDEO_FAL_WORKFLOW_MODE_OPTIONS = GROK_15_WORKFLOW_MODE_OPTIONS;

export function isGrokImagineVideoFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === GROK_IMAGINE_VIDEO_FAL_MODEL_ID;
}

export function isGrokImagineVideoFalMode(value: unknown): value is GrokImagineVideoFalMode {
    return isGrok15WorkflowMode(value);
}

export function resolveGrokImagineVideoFalWorkflowMode(
    settings: Record<string, unknown> | undefined | null,
    refImageCount = 0,
    hasSourceVideo = false,
): GrokImagineVideoFalMode {
    return resolveGrok15WorkflowMode(settings, refImageCount, hasSourceVideo);
}

export function resolveGrokImagineVideoFalSubmitWorkflowMode(
    mode: GrokImagineVideoFalMode,
    imageCount: number,
): GrokImagineVideoFalMode {
    return resolveGrok15SubmitWorkflowMode(mode, imageCount);
}

export function grokImagineVideoFalWorkflowNeedsSourceVideo(mode: GrokImagineVideoFalMode): boolean {
    return grok15WorkflowNeedsSourceVideo(mode);
}

export function grokImagineVideoFalWorkflowUsesReferenceImages(
    mode: GrokImagineVideoFalMode,
): boolean {
    return grok15WorkflowUsesReferenceImages(mode);
}

export function grokImagineVideoFalWorkflowAcceptsConnectedVideo(
    mode: GrokImagineVideoFalMode,
): boolean {
    return grok15WorkflowAcceptsConnectedVideo(mode);
}

export function grokImagineVideoFalWorkflowShowsRatio(mode: GrokImagineVideoFalMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v';
}

/** 剪辑可选手动分辨率；扩展继承原片 */
export function grokImagineVideoFalWorkflowShowsResolution(mode: GrokImagineVideoFalMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v' || mode === 'edit';
}

export function grokImagineVideoFalWorkflowShowsDuration(mode: GrokImagineVideoFalMode): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'r2v' || mode === 'extend';
}

export function apiPathForGrokImagineVideoFalMode(mode: GrokImagineVideoFalMode): string {
    switch (mode) {
        case 'i2v':
            return GROK_IMAGINE_VIDEO_FAL_I2V_PATH;
        case 'r2v':
            return GROK_IMAGINE_VIDEO_FAL_R2V_PATH;
        case 'edit':
            return GROK_IMAGINE_VIDEO_FAL_EDIT_PATH;
        case 'extend':
            return GROK_IMAGINE_VIDEO_FAL_EXTEND_PATH;
        default:
            return GROK_IMAGINE_VIDEO_FAL_T2V_PATH;
    }
}

export function clampGrokImagineVideoFalDuration(
    mode: GrokImagineVideoFalMode,
    durationSec: number,
): number {
    const n = Math.floor(durationSec);
    if (mode === 'extend') {
        if (!Number.isFinite(n) || n < 2) return 6;
        return Math.min(10, Math.max(2, n));
    }
    if (mode === 'r2v') {
        if (!Number.isFinite(n) || n < 1) return 8;
        return Math.min(10, Math.max(1, n));
    }
    if (mode === 'edit') return 0;
    if (!Number.isFinite(n) || n < 1) return 6;
    return Math.min(15, Math.max(1, n));
}

export function resolveGrokImagineVideoFalAspectRatio(
    ratio: unknown,
    mode: GrokImagineVideoFalMode,
): string {
    const r = String(ratio ?? '').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        return mode === 'i2v' ? 'auto' : '16:9';
    }
    if ((GROK_IMAGINE_VIDEO_FAL_RATIOS as readonly string[]).includes(r)) return r;
    return mode === 'i2v' ? 'auto' : '16:9';
}

export function resolveGrokImagineVideoFalResolution(
    resolution: unknown,
    mode: GrokImagineVideoFalMode,
): 'auto' | '480p' | '720p' {
    const raw = String(resolution ?? '').trim().toLowerCase();
    if (mode === 'edit') {
        if (raw === 'auto' || raw.includes('480')) return raw.includes('480') ? '480p' : 'auto';
        if (raw.includes('720')) return '720p';
        return 'auto';
    }
    return raw.includes('480') ? '480p' : '720p';
}

/** 画布 @img1 / @1 / @图片1 → Fal reference-to-video 的 @Image1 */
export function convertGrokPromptToFalImagineImageTags(prompt: string): string {
    return String(prompt || '')
        .replace(/@img(\d+)/gi, '@Image$1')
        .replace(/@图片(\d+)/g, '@Image$1')
        .replace(/@(\d+)/g, '@Image$1');
}

export function applyGrokImagineVideoFalWorkflowModeChange(
    settings: Record<string, unknown>,
    mode: GrokImagineVideoFalMode,
): Record<string, unknown> {
    const next = applyGrok15WorkflowModeChange(settings, mode);
    if (GROK_15_SETTINGS_VOICES_KEY in next) {
        delete next[GROK_15_SETTINGS_VOICES_KEY];
    }
    const durSec = parseInt(String(next.duration || ''), 10);
    if (mode === 'extend') {
        next.duration = `${clampGrokImagineVideoFalDuration('extend', durSec)}s`;
    } else if (mode === 'r2v') {
        next.duration = `${clampGrokImagineVideoFalDuration('r2v', durSec)}s`;
        const res = String(next.resolution || '').toLowerCase();
        if (res === 'auto' || res.includes('1080')) next.resolution = '720p';
    } else if (mode === 'edit') {
        const res = String(next.resolution || '').toLowerCase();
        if (res.includes('480')) next.resolution = '480p';
        else if (res.includes('720')) next.resolution = '720p';
        else next.resolution = 'auto';
    } else {
        next.duration = `${clampGrokImagineVideoFalDuration(mode, durSec)}s`;
        const res = String(next.resolution || '').toLowerCase();
        if (res === 'auto' || res.includes('1080') || !res) next.resolution = '720p';
        else if (res.includes('480')) next.resolution = '480p';
        else next.resolution = '720p';
    }
    return next;
}

export function normalizeGrokImagineVideoFalNodeSettings(settings: Record<string, unknown>): void {
    const rawMode = settings[GROK_15_SETTINGS_WORKFLOW_KEY];
    if (rawMode === 'i2v' || !isGrokImagineVideoFalMode(rawMode)) {
        settings[GROK_15_SETTINGS_WORKFLOW_KEY] = 't2v';
    }
    const mode = isGrokImagineVideoFalMode(settings[GROK_15_SETTINGS_WORKFLOW_KEY])
        ? (settings[GROK_15_SETTINGS_WORKFLOW_KEY] as GrokImagineVideoFalMode)
        : 't2v';
    const ratio = String(settings.ratio || '').trim();
    if (ratio && ratio !== 'Auto' && !(GROK_IMAGINE_VIDEO_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    } else if (!ratio) {
        settings.ratio = '16:9';
    }
    if (mode === 'edit') {
        const res = String(settings.resolution || '').toLowerCase();
        if (res.includes('480')) settings.resolution = '480p';
        else if (res.includes('720')) settings.resolution = '720p';
        else settings.resolution = 'auto';
    } else {
        const res = String(settings.resolution || '').toLowerCase();
        settings.resolution = res.includes('480') ? '480p' : '720p';
    }
    if (mode !== 'edit') {
        const durRaw = String(settings.duration || '').trim();
        const sec = parseInt(durRaw, 10);
        settings.duration = `${clampGrokImagineVideoFalDuration(mode, sec)}s`;
    }
    if (GROK_15_SETTINGS_VOICES_KEY in settings) {
        delete settings[GROK_15_SETTINGS_VOICES_KEY];
    }
}

export async function resolveGrokImagineVideoFalImageUrls(
    refImages: string[],
    options?: { targetAspectRatio?: string; mode?: GrokImagineVideoFalMode },
): Promise<string[]> {
    const mode = options?.mode ?? 'i2v';
    if (mode === 't2v' || mode === 'edit' || mode === 'extend') return [];
    const targetRatio = options?.targetAspectRatio;
    const r = String(targetRatio || '').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        return resolveGptImage2FalImageUrls(refImages);
    }
    return resolveGrok3VideoFalImageUrls(refImages, {
        targetAspectRatio: targetRatio,
        mode: mode === 'r2v' ? 'r2v' : 'i2v',
    });
}

export async function resolveGrokImagineVideoFalVideoUrls(
    videoUrls: string[],
    opts: {
        apiKey: string;
        baseUrl: string;
        assetIdByUrl?: Map<string, string | undefined>;
    },
): Promise<string[]> {
    if (videoUrls.length === 0) return [];
    const { resolveFalMediaUrl } = await import('./agentAliyunOssMedia');
    const out: string[] = [];
    for (const raw of videoUrls) {
        const url = String(raw || '').trim();
        if (!url) continue;
        const hosted = await resolveFalMediaUrl(url, {
            apiKey: opts.apiKey,
            baseUrl: opts.baseUrl,
            assetId: opts.assetIdByUrl?.get(url),
            mediaType: 'video',
        });
        if (hosted) out.push(hosted);
    }
    return out;
}
