/** Google Veo 3.1 系列 - Fal（Comfly /fal → fal-ai/veo3.1*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const VEO31_FAL_DURATIONS = ['4s', '6s', '8s'] as const;
/** Veo 视频仅支持横/竖屏（Comfly / Fal / 官方一致） */
export const VEO31_FAL_RATIOS = ['16:9', '9:16'] as const;

export const GOOGLE_VEO3_FAL_MODEL_ID = 'google-veo3-fal';
export const GOOGLE_VEO31_PRO_FAL_MODEL_ID = 'google-veo3.1-pro-fal';
export const GOOGLE_VEO31_FAST_FAL_MODEL_ID = 'google-veo3.1-fast-fal';
export const GOOGLE_VEO31_LITE_FAL_MODEL_ID = 'google-veo3.1-lite-fal';

const VEO31_FAL_IDS = new Set([
    GOOGLE_VEO3_FAL_MODEL_ID,
    GOOGLE_VEO31_PRO_FAL_MODEL_ID,
    GOOGLE_VEO31_FAST_FAL_MODEL_ID,
    GOOGLE_VEO31_LITE_FAL_MODEL_ID,
]);

export type Veo31FalVariant = 'base' | 'pro' | 'fast' | 'lite';
export type Veo31FalMode = 't2v' | 'i2v' | 'flf' | 'r2v';

export function isVeo31VideoFalModel(modelId: string | undefined | null): boolean {
    return VEO31_FAL_IDS.has(String(modelId || '').trim());
}

export function getVeo31FalVariant(modelId: string): Veo31FalVariant {
    const id = String(modelId || '').trim();
    if (id === GOOGLE_VEO31_LITE_FAL_MODEL_ID || id.includes('lite')) return 'lite';
    if (id === GOOGLE_VEO31_FAST_FAL_MODEL_ID || id.includes('fast')) return 'fast';
    if (id === GOOGLE_VEO31_PRO_FAL_MODEL_ID || id.includes('pro')) return 'pro';
    return 'base';
}

export function supportsVeo31FalReferenceToVideo(variant: Veo31FalVariant): boolean {
    return variant === 'base' || variant === 'pro';
}

export function resolveVeo31FalMode(params: {
    variant: Veo31FalVariant;
    veoFramesMode: boolean;
    hasStartEndFrames: boolean;
    refImageCount: number;
}): Veo31FalMode {
    const { variant, veoFramesMode, hasStartEndFrames, refImageCount } = params;
    if (veoFramesMode && hasStartEndFrames) return 'flf';
    if (refImageCount >= 2 && supportsVeo31FalReferenceToVideo(variant)) return 'r2v';
    if (refImageCount >= 1) return 'i2v';
    return 't2v';
}

function pathPrefixForVariant(variant: Veo31FalVariant): string {
    switch (variant) {
        case 'fast':
            return 'fal-ai/veo3.1/fast';
        case 'lite':
            return 'fal-ai/veo3.1/lite';
        default:
            return 'fal-ai/veo3.1';
    }
}

export function apiPathForVeo31FalMode(variant: Veo31FalVariant, mode: Veo31FalMode): string {
    const prefix = pathPrefixForVariant(variant);
    switch (mode) {
        case 'i2v':
            return `${prefix}/image-to-video`;
        case 'flf':
            return `${prefix}/first-last-frame-to-video`;
        case 'r2v':
            return 'fal-ai/veo3.1/reference-to-video';
        default:
            return prefix;
    }
}

export function normalizeVeo31FalNodeSettings(settings: Record<string, unknown>): void {
    const ratio = String(settings.ratio || '16:9').trim();
    if (!VEO31_FAL_RATIOS.includes(ratio as (typeof VEO31_FAL_RATIOS)[number])) {
        settings.ratio = '16:9';
    }
    const dur = String(settings.duration || '8s').trim();
    settings.duration = (VEO31_FAL_DURATIONS as readonly string[]).includes(dur) ? dur : '8s';
    const res = String(settings.resolution || '720P').trim().toUpperCase();
    const variant = getVeo31FalVariant(String(settings.model || ''));
    const allowed =
        variant === 'lite' || variant === 'fast' ? ['720P', '1080P'] : ['720P', '1080P', '4K'];
    settings.resolution = allowed.includes(res) ? res : '720P';
}

/** UI 比例 → Fal aspect_ratio */
export function resolveVeo31FalAspectRatio(
    ratio: string | undefined,
    mode: Veo31FalMode,
): string {
    const r = String(ratio || 'Auto').trim();
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto') {
        if (mode === 't2v' || mode === 'r2v') return '16:9';
        return 'auto';
    }
    if (r === '16:9' || r === '9:16') return r;
    const [rw, rh] = r.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
        return rw / rh > 1 ? '16:9' : '9:16';
    }
    return mode === 't2v' || mode === 'r2v' ? '16:9' : 'auto';
}

/** UI 720P/1080P/4K → Fal 720p/1080p/4k */
export function resolveVeo31FalResolution(resolution: string | undefined): '720p' | '1080p' | '4k' {
    const res = String(resolution || '720P').trim().toLowerCase();
    if (res.includes('4k') || res === '4k') return '4k';
    if (res.includes('1080')) return '1080p';
    return '720p';
}

/** UI 时长 → Fal duration 枚举字符串 */
export function resolveVeo31FalDuration(duration: string | undefined): '4s' | '6s' | '8s' {
    const dur = String(duration || '8s').trim();
    if (dur === '4s' || dur === '6s' || dur === '8s') return dur;
    const sec = parseInt(dur, 10);
    if (sec <= 4) return '4s';
    if (sec <= 6) return '6s';
    return '8s';
}

export { resolveGptImage2FalImageUrls as resolveVeo31FalImageUrls };
