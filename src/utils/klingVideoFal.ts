/** Kling v2.5 Turbo / v2.6 / v3.0 - Fal（Comfly /fal → fal-ai/kling-video/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const KLING_V25_TURBO_FAL_MODEL_ID = 'kling-v2-5-turbo-fal';
export const KLING_V26_FAL_MODEL_ID = 'kling-video-v2-6-fal';
export const KLING_V3_FAL_MODEL_ID = 'kling-v3-fal';

export const KLING_FAL_DURATIONS_5_10 = ['5s', '10s'] as const;
export const KLING_V3_FAL_DURATIONS = [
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
] as const;
export const KLING_FAL_RATIOS = ['Auto', '16:9', '9:16', '1:1'] as const;

const KLING_FAL_IDS = new Set([
    KLING_V25_TURBO_FAL_MODEL_ID,
    KLING_V26_FAL_MODEL_ID,
    KLING_V3_FAL_MODEL_ID,
]);

/** Comfly 配置里的 modelName → 画布 settings.model 用的 id */
const KLING_FAL_MODEL_NAME_TO_ID: Record<string, string> = {
    'kling-video/v2.5-turbo/pro': KLING_V25_TURBO_FAL_MODEL_ID,
    'kling-video/v2.6/pro': KLING_V26_FAL_MODEL_ID,
    'kling-video/v3/pro': KLING_V3_FAL_MODEL_ID,
};

export type KlingFalVariant = 'v25' | 'v26' | 'v3';
export type KlingFalMode = 't2v' | 'i2v' | 'motion';

/** Kling v3 Fal 档位：standard=720P / pro=1080P / 4k=4K */
export type KlingFalV3Tier = 'standard' | 'pro' | '4k';

export const KLING_V3_FAL_RESOLUTIONS = ['720P', '1080P', '4K'] as const;

/** 将 settings.model / modelName 等统一解析为 Fal 模型 id */
export function resolveKlingVideoFalModelId(modelKey: string | undefined | null): string | null {
    const key = String(modelKey || '').trim();
    if (!key) return null;
    // Kling O3 Standard / Omni Pro / Native 4K 是独立模型，不能被 v2.5/v2.6/v3 Fal 解析器吞掉
    if (
        key === 'kling-native-4k-fal' ||
        key === 'kling-4.0-fal' ||
        key.includes('kling/v4') ||
        key === 'kling-o3-fal' ||
        key === 'kling-o3-standard-fal' ||
        key === 'kling-o1-fal' ||
        key === 'kling-o1-standard-fal' ||
        key.includes('o3/4k') ||
        key.includes('o3/pro') ||
        key.includes('o3/standard') ||
        key.includes('kling-video/o1') ||
        key.includes('kling-native-4k') ||
        key.includes('kling-o3') ||
        key.includes('kling-o1')
    ) {
        return null;
    }
    if (KLING_FAL_IDS.has(key)) return key;
    const byModelName = KLING_FAL_MODEL_NAME_TO_ID[key];
    if (byModelName) return byModelName;
    // 只认带 kling 的 -fal id。z-image-turbo-fal 等其它 *turbo*-fal 不能被吞成可灵 v2.5
    if (key.endsWith('-fal') && key.includes('kling')) {
        if (key.includes('v3') || key.includes('/v3/')) return KLING_V3_FAL_MODEL_ID;
        if (key.includes('v2-6') || key.includes('v2.6') || key.includes('/v2.6/')) {
            return KLING_V26_FAL_MODEL_ID;
        }
        if (key.includes('v2-5') || key.includes('v2.5') || key.includes('turbo')) {
            return KLING_V25_TURBO_FAL_MODEL_ID;
        }
    }
    if (key.includes('kling-video/v2.5-turbo') || key.includes('v2.5-turbo/pro')) {
        return KLING_V25_TURBO_FAL_MODEL_ID;
    }
    if (key.includes('kling-video/v2.6') || key.includes('v2.6/pro')) {
        return KLING_V26_FAL_MODEL_ID;
    }
    if (key.includes('kling-video/v3') || key.includes('v3/pro')) {
        return KLING_V3_FAL_MODEL_ID;
    }
    return null;
}

export function isKlingVideoFalModel(modelKey: string | undefined | null): boolean {
    return resolveKlingVideoFalModelId(modelKey) !== null;
}

export function getKlingFalVariant(modelKey: string): KlingFalVariant {
    const id = resolveKlingVideoFalModelId(modelKey) || String(modelKey || '').trim();
    if (id === KLING_V3_FAL_MODEL_ID || id.includes('kling-v3') || id.includes('/v3/')) return 'v3';
    if (id === KLING_V26_FAL_MODEL_ID || id.includes('v2-6') || id.includes('v2.6')) return 'v26';
    return 'v25';
}

export function supportsKlingFalMotionControl(variant: KlingFalVariant): boolean {
    return variant === 'v26' || variant === 'v3';
}

export const KLING_MOTION_OFFICIAL_MODEL_IDS = ['kling-video-v2-6', 'kling-v3'] as const;
export const KLING_MOTION_FAL_MODEL_IDS = [KLING_V26_FAL_MODEL_ID, KLING_V3_FAL_MODEL_ID] as const;

export function isKlingFalMotionControlModel(modelKey: string | undefined | null): boolean {
    const id = resolveKlingVideoFalModelId(modelKey);
    return id === KLING_V26_FAL_MODEL_ID || id === KLING_V3_FAL_MODEL_ID;
}

export function resolveKlingMotionControlChannel(
    modelKey: string | undefined | null,
): 'platform' | 'fal' {
    return isKlingFalMotionControlModel(modelKey) ? 'fal' : 'platform';
}

export function counterpartKlingMotionControlModel(
    modelKey: string | undefined | null,
    channel: 'platform' | 'fal',
): string {
    const raw = String(modelKey || '');
    const isV3 = raw.includes('kling-v3') || raw.includes('/v3/');
    if (channel === 'fal') return isV3 ? KLING_V3_FAL_MODEL_ID : KLING_V26_FAL_MODEL_ID;
    return isV3 ? 'kling-v3' : 'kling-video-v2-6';
}

export function resolveKlingFalMode(params: {
    variant: KlingFalVariant;
    isMotionControlNode: boolean;
    hasFrameInput: boolean;
    hasReferenceImage: boolean;
}): KlingFalMode {
    const { variant, isMotionControlNode, hasFrameInput, hasReferenceImage } = params;
    if (isMotionControlNode && supportsKlingFalMotionControl(variant)) return 'motion';
    if (hasFrameInput || hasReferenceImage) return 'i2v';
    return 't2v';
}

export function resolveKlingFalV3Tier(resolution: string | undefined): KlingFalV3Tier {
    const res = String(resolution || '720P').trim().toLowerCase();
    if (res.includes('4k') || res === '4k') return '4k';
    if (res.includes('1080')) return 'pro';
    return 'standard';
}

export function resolveKlingMotionControlModeToFalTier(mode: string | undefined): KlingFalV3Tier {
    const m = String(mode || 'std').trim().toLowerCase();
    // Fal motion-control 文档只有 standard / pro；4K 落到 pro，避免打到不存在的 /4k/motion-control
    if (m === 'pro' || m === '4k') return 'pro';
    return 'standard';
}

export function resolveKlingFalTierForNode(params: {
    variant: KlingFalVariant;
    isMotionControlNode: boolean;
    settings: Record<string, unknown> | undefined;
}): KlingFalV3Tier | undefined {
    const { variant, isMotionControlNode, settings } = params;
    if (variant === 'v3') {
        return isMotionControlNode
            ? resolveKlingMotionControlModeToFalTier(settings?.klingMotionControlMode as string)
            : resolveKlingFalV3Tier(String(settings?.resolution || '720P'));
    }
    if (variant === 'v26' && isMotionControlNode) {
        return resolveKlingMotionControlModeToFalTier(settings?.klingMotionControlMode as string);
    }
    return undefined;
}

export function apiPathForKlingFal(
    variant: KlingFalVariant,
    mode: KlingFalMode,
    v3Tier: KlingFalV3Tier = 'pro',
): string {
    const prefix = 'fal-ai/kling-video';
    switch (variant) {
        case 'v25':
            return mode === 'i2v'
                ? `${prefix}/v2.5-turbo/pro/image-to-video`
                : `${prefix}/v2.5-turbo/pro/text-to-video`;
        case 'v26':
            if (mode === 'motion') return `${prefix}/v2.6/${v3Tier}/motion-control`;
            return mode === 'i2v'
                ? `${prefix}/v2.6/pro/image-to-video`
                : `${prefix}/v2.6/pro/text-to-video`;
        default: {
            if (mode === 'motion') return `${prefix}/v3/${v3Tier}/motion-control`;
            const tier = v3Tier;
            return mode === 'i2v'
                ? `${prefix}/v3/${tier}/image-to-video`
                : `${prefix}/v3/${tier}/text-to-video`;
        }
    }
}

export function normalizeKlingFalNodeSettings(
    settings: Record<string, unknown>,
    modelId: string,
): void {
    const variant = getKlingFalVariant(modelId);
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!KLING_FAL_RATIOS.includes(ratio as (typeof KLING_FAL_RATIOS)[number])) {
        settings.ratio = '16:9';
    }
    if (variant === 'v3') {
        const dur = String(settings.duration || '5s').trim();
        settings.duration = (KLING_V3_FAL_DURATIONS as readonly string[]).includes(dur) ? dur : '5s';
        if (settings.klingV3Sound == null) settings.klingV3Sound = 'on';
        const res = String(settings.resolution || '720P').trim().toUpperCase();
        settings.resolution = (KLING_V3_FAL_RESOLUTIONS as readonly string[]).includes(res)
            ? res
            : '720P';
    } else {
        const dur = String(settings.duration || '5s').trim();
        settings.duration = (KLING_FAL_DURATIONS_5_10 as readonly string[]).includes(dur) ? dur : '5s';
        if (variant === 'v26' && settings.klingV26Sound == null) {
            settings.klingV26Sound = 'off';
        }
    }
}

/** UI 时长 → Fal duration 字符串 */
export function resolveKlingFalDuration(
    variant: KlingFalVariant,
    duration: string | undefined,
): string {
    const n = parseInt(String(duration || '5s').replace(/\D/g, ''), 10);
    if (variant === 'v3') {
        if (n >= 3 && n <= 15) return String(n);
        if (n < 3) return '3';
        return '15';
    }
    if (n <= 5) return '5';
    return '10';
}

/** UI 比例 → Fal aspect_ratio（文生视频） */
export function resolveKlingFalAspectRatio(ratio: string | undefined): '16:9' | '9:16' | '1:1' {
    const r = String(ratio || 'Auto').trim();
    if (r === '9:16') return '9:16';
    if (r === '1:1') return '1:1';
    if (r === '16:9') return '16:9';
    const [rw, rh] = r.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
        if (Math.abs(rw - rh) < 0.01) return '1:1';
        return rw / rh > 1 ? '16:9' : '9:16';
    }
    return '16:9';
}

export function resolveKlingFalGenerateAudio(
    variant: KlingFalVariant,
    settings: Record<string, unknown> | undefined,
): boolean {
    if (variant === 'v25') return false;
    if (variant === 'v3') {
        return ((settings?.klingV3Sound as string) ?? 'on') === 'on';
    }
    return (settings?.klingV26Sound as string) === 'on';
}

export { resolveGptImage2FalImageUrls as resolveKlingFalImageUrls };
