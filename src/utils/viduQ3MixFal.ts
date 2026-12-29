/** Vidu Q3 Mix - Fal（Comfly /fal → fal-ai/vidu/q3/reference-to-video/mix） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const VIDU_Q3_MIX_FAL_MODEL_ID = 'vidu-q3-mix-fal';
export const VIDU_Q3_MIX_FAL_R2V_PATH = 'fal-ai/vidu/q3/reference-to-video/mix';

export const VIDU_Q3_MIX_FAL_MAX_REFERENCE_IMAGES = 4;
export const VIDU_Q3_MIX_FAL_MIN_REFERENCE_IMAGES = 1;
export const VIDU_Q3_MIX_FAL_AUDIO_KEY = 'viduQ3MixAudio';

export const VIDU_Q3_MIX_FAL_DURATIONS = [
    '1s',
    '2s',
    '3s',
    '4s',
    '5s',
    '6s',
    '7s',
    '8s',
    '9s',
    '10s',
    '11s',
    '12s',
    '13s',
    '14s',
    '15s',
    '16s',
] as const;

export const VIDU_Q3_MIX_FAL_RATIOS = ['16:9', '9:16', '4:3', '3:4', '1:1'] as const;
export const VIDU_Q3_MIX_FAL_RESOLUTIONS = ['360p', '540p', '720p', '1080p'] as const;

export type ViduQ3MixFalResolution = (typeof VIDU_Q3_MIX_FAL_RESOLUTIONS)[number];

export function isViduQ3MixFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === VIDU_Q3_MIX_FAL_MODEL_ID;
}

export function normalizeViduQ3MixFalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || '16:9').trim();
    if (!(VIDU_Q3_MIX_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const res = String(settings.resolution || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if ((VIDU_Q3_MIX_FAL_RESOLUTIONS as readonly string[]).includes(res as ViduQ3MixFalResolution)) {
        settings.resolution = res;
    } else {
        settings.resolution = '720p';
    }
    const sec = parseInt(String(settings.duration || '5s').replace(/\D/g, ''), 10);
    if (!Number.isFinite(sec) || sec < 1 || sec > 16) settings.duration = '5s';
    else settings.duration = `${sec}s`;
    if (settings[VIDU_Q3_MIX_FAL_AUDIO_KEY] == null) settings[VIDU_Q3_MIX_FAL_AUDIO_KEY] = true;
}

/** UI 时长 → Fal duration（1–16，默认 5） */
export function resolveViduQ3MixFalDuration(durationUi: string | undefined): number {
    const m = String(durationUi ?? '5s').trim().match(/^(\d+)\s*s?$/i);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 1 && n <= 16) return n;
    }
    return 5;
}

/** UI 分辨率 → Fal 360p / 540p / 720p / 1080p */
export function resolveViduQ3MixFalResolution(res?: string): ViduQ3MixFalResolution {
    const r = String(res || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if (r === '360p' || r === '360') return '360p';
    if (r === '540p' || r === '540') return '540p';
    if (r === '1080p' || r === '1080') return '1080p';
    return '720p';
}

/** UI 比例 → Fal aspect_ratio（仅 16:9 / 9:16 / 4:3 / 3:4 / 1:1） */
export function resolveViduQ3MixFalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio ?? '16:9').trim();
    if ((VIDU_Q3_MIX_FAL_RATIOS as readonly string[]).includes(raw as (typeof VIDU_Q3_MIX_FAL_RATIOS)[number])) {
        return raw;
    }
    return '16:9';
}

export async function resolveViduQ3MixFalImageUrls(refImages: string[]): Promise<string[]> {
    return resolveGptImage2FalImageUrls(refImages);
}
