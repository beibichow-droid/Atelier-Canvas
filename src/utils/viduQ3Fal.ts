/** Vidu Q3 Turbo / Pro - Fal（Comfly /fal → fal-ai/vidu/q3/{text,image}-to-video[/turbo]） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const VIDU_Q3_TURBO_FAL_MODEL_ID = 'vidu-q3-turbo-fal';
export const VIDU_Q3_PRO_FAL_MODEL_ID = 'vidu-q3-pro-fal';

export const VIDU_Q3_TURBO_FAL_T2V_PATH = 'fal-ai/vidu/q3/text-to-video/turbo';
export const VIDU_Q3_TURBO_FAL_I2V_PATH = 'fal-ai/vidu/q3/image-to-video/turbo';
export const VIDU_Q3_PRO_FAL_T2V_PATH = 'fal-ai/vidu/q3/text-to-video';
export const VIDU_Q3_PRO_FAL_I2V_PATH = 'fal-ai/vidu/q3/image-to-video';

export const VIDU_Q3_FAL_AUDIO_KEY = 'viduQ3FalAudio';

export const VIDU_Q3_FAL_DURATIONS_1_16 = [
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

/** 官方 Q3 Turbo 文生/图生：3–16s */
export const VIDU_Q3_TURBO_FAL_DURATIONS = VIDU_Q3_FAL_DURATIONS_1_16.slice(2);
export const VIDU_Q3_PRO_FAL_DURATIONS = [...VIDU_Q3_FAL_DURATIONS_1_16];

export const VIDU_Q3_FAL_RATIOS = ['16:9', '9:16', '4:3', '3:4', '1:1'] as const;
export const VIDU_Q3_FAL_RESOLUTIONS = ['360p', '540p', '720p', '1080p'] as const;
export const VIDU_Q3_FAL_START_END_RESOLUTIONS = ['540p', '720p', '1080p'] as const;

export type ViduQ3FalResolution = (typeof VIDU_Q3_FAL_RESOLUTIONS)[number];
export type ViduQ3FalMode = 't2v' | 'i2v';

export function isViduQ3TurboFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === VIDU_Q3_TURBO_FAL_MODEL_ID;
}

export function isViduQ3ProFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === VIDU_Q3_PRO_FAL_MODEL_ID;
}

/** Fal Q3 文生/图生（不含 Mix 参考生） */
export function isViduQ3VideoFalModel(modelId: string | undefined | null): boolean {
    return isViduQ3TurboFalModel(modelId) || isViduQ3ProFalModel(modelId);
}

export function apiPathForViduQ3Fal(modelId: string, mode: ViduQ3FalMode): string {
    const turbo = isViduQ3TurboFalModel(modelId);
    if (mode === 'i2v') return turbo ? VIDU_Q3_TURBO_FAL_I2V_PATH : VIDU_Q3_PRO_FAL_I2V_PATH;
    return turbo ? VIDU_Q3_TURBO_FAL_T2V_PATH : VIDU_Q3_PRO_FAL_T2V_PATH;
}

export function getViduQ3FalDurations(modelId: string | undefined, startEnd = false): string[] {
    if (isViduQ3TurboFalModel(modelId) && !startEnd) return [...VIDU_Q3_TURBO_FAL_DURATIONS];
    return [...VIDU_Q3_FAL_DURATIONS_1_16];
}

export function getViduQ3FalResolutions(startEnd = false): string[] {
    return startEnd ? [...VIDU_Q3_FAL_START_END_RESOLUTIONS] : [...VIDU_Q3_FAL_RESOLUTIONS];
}

export function normalizeViduQ3FalNodeSettings(settings: Record<string, unknown>, modelId?: string): void {
    const ratio = String(settings.ratio || '16:9').trim();
    if (!(VIDU_Q3_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const startEnd = !!settings.veoFramesMode;
    const allowed = getViduQ3FalResolutions(startEnd);
    const res = String(settings.resolution || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if ((allowed as readonly string[]).includes(res)) {
        settings.resolution = res;
    } else {
        settings.resolution = '720p';
    }
    const minSec = isViduQ3TurboFalModel(modelId) && !startEnd ? 3 : 1;
    const sec = parseInt(String(settings.duration || '5s').replace(/\D/g, ''), 10);
    if (!Number.isFinite(sec) || sec < minSec || sec > 16) settings.duration = '5s';
    else settings.duration = `${sec}s`;
    if (settings[VIDU_Q3_FAL_AUDIO_KEY] == null) settings[VIDU_Q3_FAL_AUDIO_KEY] = true;
}

/** UI 时长 → Fal duration（Turbo 文生/图生 3–16，其余 1–16，默认 5） */
export function resolveViduQ3FalDuration(
    durationUi: string | undefined,
    minSec = 1,
): number {
    const m = String(durationUi ?? '5s').trim().match(/^(\d+)\s*s?$/i);
    if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= minSec && n <= 16) return n;
    }
    return 5;
}

/** UI 分辨率 → Fal 360p / 540p / 720p / 1080p；首尾帧无 360p */
export function resolveViduQ3FalResolution(res?: string, startEnd = false): ViduQ3FalResolution {
    const r = String(res || '720p').trim().toLowerCase().replace(/\s+/g, '');
    if (!startEnd && (r === '360p' || r === '360')) return '360p';
    if (r === '540p' || r === '540') return '540p';
    if (r === '1080p' || r === '1080') return '1080p';
    return '720p';
}

/** UI 比例 → Fal aspect_ratio（仅文生；16:9 / 9:16 / 4:3 / 3:4 / 1:1） */
export function resolveViduQ3FalAspectRatio(ratio: string | undefined): string {
    const raw = String(ratio ?? '16:9').trim();
    if ((VIDU_Q3_FAL_RATIOS as readonly string[]).includes(raw as (typeof VIDU_Q3_FAL_RATIOS)[number])) {
        return raw;
    }
    return '16:9';
}

export async function resolveViduQ3FalImageUrls(refImages: string[]): Promise<string[]> {
    return resolveGptImage2FalImageUrls(refImages);
}
