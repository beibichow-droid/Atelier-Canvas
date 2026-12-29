/** Flux 3 - Fal（blackforestlabs/flux-3/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';

export const FLUX_3_FAL_MODEL_ID = 'flux-3-fal';

export const FLUX_3_FAL_T2V_PATH = 'blackforestlabs/flux-3/text-to-video';
export const FLUX_3_FAL_I2V_PATH = 'blackforestlabs/flux-3/image-to-video';
export const FLUX_3_FAL_FLF_PATH = 'blackforestlabs/flux-3/first-last-frame-to-video';
export const FLUX_3_FAL_KEYFRAMES_PATH = 'blackforestlabs/flux-3/keyframes-to-video';
export const FLUX_3_FAL_EDIT_PATH = 'blackforestlabs/flux-3/edit-video';
export const FLUX_3_FAL_EXTEND_PATH = 'blackforestlabs/flux-3/extend-video';

/** 文生 / 图生 / 延长：自适应或 5–20 秒连档；首尾帧 / 关键帧必须给明确秒数 */
export const FLUX_3_FAL_DURATIONS = [
    '自适应',
    ...Array.from({ length: 16 }, (_, i) => `${i + 5}s`),
] as const;

export const FLUX_3_FAL_FIXED_DURATIONS = Array.from(
    { length: 16 },
    (_, i) => `${i + 5}s`,
) as readonly string[];

export const FLUX_3_FAL_RATIOS = [
    'Auto',
    '21:9',
    '2:1',
    '16:9',
    '4:3',
    '1:1',
    '3:4',
    '9:16',
] as const;

export const FLUX_3_FAL_RESOLUTIONS = ['720p', '1080p'] as const;

export type Flux3FalMode = 't2v' | 'i2v' | 'flf' | 'keyframes' | 'edit' | 'extend';
/** 底栏工作流：常规生产（文/图/首尾帧/关键帧自动）/ 编辑视频 / 延长视频 */
export type Flux3FalUiMode = 't2v' | 'edit' | 'extend';

export const FLUX_3_SETTINGS_WORKFLOW_KEY = 'flux3WorkflowMode';
export const FLUX_3_SETTINGS_AUDIO_KEY = 'flux3GenerateAudio';

export const FLUX_3_WORKFLOW_MODE_OPTIONS: Array<{
    value: Flux3FalUiMode;
    label: string;
}> = [
    { value: 't2v', label: '常规生产' },
    { value: 'edit', label: '编辑视频' },
    { value: 'extend', label: '延长视频' },
];

export const FLUX_3_FAL_MAX_KEYFRAMES = 10;
export const FLUX_3_FAL_FPS = 24;
export const FLUX_3_FAL_DEFAULT_SAFETY_TOLERANCE = 2;

export function isFlux3VideoFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === FLUX_3_FAL_MODEL_ID;
}

export function isFlux3FalUiMode(value: unknown): value is Flux3FalUiMode {
    return value === 't2v' || value === 'edit' || value === 'extend';
}

export function isFlux3FalMode(value: unknown): value is Flux3FalMode {
    return (
        isFlux3FalUiMode(value) ||
        value === 'i2v' ||
        value === 'flf' ||
        value === 'keyframes'
    );
}

export function resolveFlux3FalWorkflowMode(
    settings: Record<string, unknown> | undefined | null,
): Flux3FalUiMode {
    const raw = settings?.[FLUX_3_SETTINGS_WORKFLOW_KEY];
    if (raw === 'edit' || raw === 'extend') return raw;
    return 't2v';
}

/**
 * 常规生产：无图 → 文生；单图 / 仅首帧 → 图生；首尾帧 → first-last-frame；
 * 两张及以上参考图 → keyframes。编辑 / 延长原样提交。
 */
export function resolveFlux3FalSubmitMode(
    workflow: Flux3FalMode | Flux3FalUiMode,
    opts: {
        imageCount: number;
        framesMode?: boolean;
        hasStart?: boolean;
        hasEnd?: boolean;
    },
): Flux3FalMode {
    if (workflow === 'edit' || workflow === 'extend') return workflow;
    if (opts.framesMode && opts.hasStart && opts.hasEnd) return 'flf';
    if (opts.framesMode && (opts.hasStart || opts.hasEnd)) return 'i2v';
    if (opts.imageCount >= 2) return 'keyframes';
    if (opts.imageCount > 0) return 'i2v';
    return 't2v';
}

export function applyFlux3FalWorkflowModeChange(
    settings: Record<string, unknown>,
    mode: Flux3FalMode,
): Record<string, unknown> {
    const uiMode: Flux3FalUiMode =
        mode === 'edit' || mode === 'extend' ? mode : 't2v';
    const next: Record<string, unknown> = {
        ...settings,
        [FLUX_3_SETTINGS_WORKFLOW_KEY]: uiMode,
    };
    if (uiMode !== 't2v') {
        next.veoFramesMode = false;
    }
    return next;
}

export function flux3FalWorkflowNeedsSourceVideo(mode: Flux3FalMode): boolean {
    return mode === 'edit' || mode === 'extend';
}

export function flux3FalWorkflowUsesReferenceImages(
    mode: Flux3FalMode | Flux3FalUiMode,
): boolean {
    return mode === 't2v' || mode === 'i2v' || mode === 'flf' || mode === 'keyframes';
}

export function flux3FalWorkflowAcceptsConnectedVideo(
    mode: Flux3FalMode | Flux3FalUiMode,
): boolean {
    return mode === 'edit' || mode === 'extend';
}

export function flux3FalWorkflowShowsRatio(mode: Flux3FalMode | Flux3FalUiMode): boolean {
    return mode !== 'edit';
}

export function flux3FalWorkflowShowsDuration(mode: Flux3FalMode | Flux3FalUiMode): boolean {
    return mode !== 'edit';
}

export function flux3FalWorkflowShowsResolution(mode: Flux3FalMode | Flux3FalUiMode): boolean {
    return mode !== 'edit';
}

export function flux3FalWorkflowShowsAudio(mode: Flux3FalMode | Flux3FalUiMode): boolean {
    return mode !== 'edit';
}

export function apiPathForFlux3FalMode(mode: Flux3FalMode): string {
    switch (mode) {
        case 'i2v':
            return FLUX_3_FAL_I2V_PATH;
        case 'flf':
            return FLUX_3_FAL_FLF_PATH;
        case 'keyframes':
            return FLUX_3_FAL_KEYFRAMES_PATH;
        case 'edit':
            return FLUX_3_FAL_EDIT_PATH;
        case 'extend':
            return FLUX_3_FAL_EXTEND_PATH;
        default:
            return FLUX_3_FAL_T2V_PATH;
    }
}

export function normalizeFlux3FalNodeSettings(settings: Record<string, unknown>): void {
    const raw = settings[FLUX_3_SETTINGS_WORKFLOW_KEY];
    settings[FLUX_3_SETTINGS_WORKFLOW_KEY] =
        raw === 'edit' || raw === 'extend' ? raw : 't2v';
    const ratio = String(settings.ratio || 'Auto').trim();
    if (!(FLUX_3_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = 'Auto';
    }
    const dur = String(settings.duration || '5s').trim();
    settings.duration = (FLUX_3_FAL_DURATIONS as readonly string[]).includes(dur) ? dur : '5s';
    const res = resolveFlux3FalResolution(String(settings.resolution || '720p'));
    settings.resolution = res;
    if (settings[FLUX_3_SETTINGS_AUDIO_KEY] == null) {
        settings[FLUX_3_SETTINGS_AUDIO_KEY] = true;
    }
}

export function resolveFlux3FalAspectRatio(
    ratio: string | undefined,
): (typeof FLUX_3_FAL_RATIOS)[number] {
    const r = String(ratio || 'Auto').trim();
    if (r === '自适应' || r.toLowerCase() === 'auto' || r === '') return 'Auto';
    if ((FLUX_3_FAL_RATIOS as readonly string[]).includes(r)) {
        return r as (typeof FLUX_3_FAL_RATIOS)[number];
    }
    const [rw, rh] = r.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
        const v = rw / rh;
        if (Math.abs(v - 21 / 9) < 0.08) return '21:9';
        if (Math.abs(v - 2) < 0.08) return '2:1';
        if (Math.abs(v - 16 / 9) < 0.08) return '16:9';
        if (Math.abs(v - 4 / 3) < 0.08) return '4:3';
        if (Math.abs(v - 1) < 0.08) return '1:1';
        if (Math.abs(v - 3 / 4) < 0.08) return '3:4';
        if (Math.abs(v - 9 / 16) < 0.08) return '9:16';
        return v > 1 ? '16:9' : '9:16';
    }
    return 'Auto';
}

export function resolveFlux3FalApiAspectRatio(ratio: string | undefined): string {
    const mapped = resolveFlux3FalAspectRatio(ratio);
    return mapped === 'Auto' ? 'auto' : mapped;
}

export function resolveFlux3FalResolution(resolution: string | undefined): '720p' | '1080p' {
    const res = String(resolution || '720p').trim().toLowerCase();
    if (res.includes('1080')) return '1080p';
    return '720p';
}

export function clampFlux3FalDurationSec(durationSec: number, fallback = 5): number {
    const n = Math.floor(durationSec);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(20, Math.max(5, n));
}

export function resolveFlux3FalDuration(
    duration: string | number | undefined,
    mode: Flux3FalMode,
): number | 'auto' {
    const raw = String(duration ?? '').trim();
    const isAuto =
        !raw ||
        raw === '自适应' ||
        raw.toLowerCase() === 'auto';
    if (mode === 'flf' || mode === 'keyframes') {
        if (isAuto) return 5;
        const n = parseInt(raw.replace(/s$/i, ''), 10);
        return clampFlux3FalDurationSec(n, 5);
    }
    if (isAuto) return 'auto';
    const n = parseInt(raw.replace(/s$/i, ''), 10);
    return clampFlux3FalDurationSec(n, 5);
}

export function resolveFlux3FalGenerateAudio(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return settings?.[FLUX_3_SETTINGS_AUDIO_KEY] !== false;
}

export function buildFlux3FalKeyframes(
    imageUrls: string[],
    durationSec: number,
): Array<{ image_url: string; frame_index: number }> {
    const urls = imageUrls.map((u) => String(u || '').trim()).filter(Boolean).slice(0, FLUX_3_FAL_MAX_KEYFRAMES);
    if (urls.length === 0) return [];
    const last = Math.max(1, clampFlux3FalDurationSec(durationSec, 5) * FLUX_3_FAL_FPS);
    if (urls.length === 1) {
        return [{ image_url: urls[0], frame_index: 0 }];
    }
    const used = new Set<number>();
    return urls.map((image_url, i) => {
        let frame_index = Math.round((i * last) / (urls.length - 1));
        while (used.has(frame_index) && frame_index < last) frame_index += 1;
        while (used.has(frame_index) && frame_index > 0) frame_index -= 1;
        used.add(frame_index);
        return { image_url, frame_index };
    });
}

export { resolveGptImage2FalImageUrls as resolveFlux3FalImageUrls };

export async function resolveFlux3FalVideoUrls(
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
