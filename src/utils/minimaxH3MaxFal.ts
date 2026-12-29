/** MiniMax H3 Max - Fal（Comfly /fal → minimax/h3-max/*） */

import { resolveGptImage2FalImageUrls } from './gptImage2Fal';
import { letterboxImageToAspectRatio } from './grok3VideoFal';
import {
    CAMERA_PRESETS,
    applyPreset,
    defaultPath,
    distanceRangeOf,
    distanceToRadius,
    holdEndTime,
    matchPreset,
    maxSeenDistance,
    orbitPosition,
    resampleTrajectory,
    rescaleToDuration,
    resolveCameraRanges,
    sampleAt,
    upsertKeyframe,
    type CameraRanges,
} from './falCameraMotionLib';

export const MINIMAX_H3_MAX_FAL_MODEL_ID = 'minimax-h3-max-fal';

export const MINIMAX_H3_MAX_FAL_T2V_PATH = 'minimax/h3-max/text-to-video';
export const MINIMAX_H3_MAX_FAL_I2V_PATH = 'minimax/h3-max/image-to-video';
export const MINIMAX_H3_MAX_FAL_R2V_PATH = 'minimax/h3-max/reference-to-video';
/** Fal H3 Max Turbo：无图文生 minimax/h3-max-turbo/text-to-video；有参考图走图生 */
export const MINIMAX_H3_MAX_FAL_TURBO_T2V_PATH = 'minimax/h3-max-turbo/text-to-video';
export const MINIMAX_H3_MAX_FAL_TURBO_I2V_PATH = 'minimax/h3-max-turbo/image-to-video';
export const MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY = 'h3MaxFalTurbo';
/** Fal H3 Max Director：WMA WebRTC 实时导演 minimax/h3-max/director */
export const MINIMAX_H3_MAX_FAL_DIRECTOR_PATH = 'minimax/h3-max/director';
export const MINIMAX_H3_MAX_FAL_DIRECTOR_SETTING_KEY = 'h3MaxFalDirector';
export const MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS = ['16:9', '9:16', '1:1'] as const;
/** Fal H3 Max Reference Director：带参考图的 WMA 实时导演 */
export const MINIMAX_H3_MAX_FAL_REF_DIRECTOR_PATH = 'minimax/h3-max/reference-director';
export const MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY = 'h3MaxFalReferenceDirector';
export const MINIMAX_H3_MAX_FAL_REF_DIRECTOR_RESOLUTIONS = [
    '768P',
    '480P',
    '544P',
    '640P',
    '704P',
    '1080P',
    '1440P',
] as const;
export const MINIMAX_H3_MAX_FAL_REF_DIRECTOR_MAX_IMAGES = 9;
export const MINIMAX_H3_MAX_FAL_REF_DIRECTOR_MAX_AUDIO = 3;
/** Fal H3 Max Camera Controls：单图 + 关键帧机位 minimax/h3-max/camera-controls */
export const MINIMAX_H3_MAX_FAL_CAMERA_PATH = 'minimax/h3-max/camera-controls';
export const MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY = 'h3MaxFalCameraControls';
export const MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY = 'h3MaxFalCameraTrajectory';
export const MINIMAX_H3_MAX_FAL_CAMERA_RESOLUTIONS = ['768P', '480P', '1080P'] as const;
/** Fal H3 Max Lip Sync：单图 + 音频对口型 minimax/h3-max/lip-sync/image-to-video */
export const MINIMAX_H3_MAX_FAL_LIPSYNC_PATH = 'minimax/h3-max/lip-sync/image-to-video';
export const MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY = 'h3MaxFalLipSync';
export const MINIMAX_H3_MAX_FAL_LIPSYNC_TRANSCRIPTION_KEY = 'h3MaxFalLipSyncTranscription';
export const MINIMAX_H3_MAX_FAL_LIPSYNC_RESOLUTIONS = ['768P', '480P', '1080P', '2K'] as const;
/** Fal H3 Max Reframe：源视频扩画 minimax/h3-max/reframe-video */
export const MINIMAX_H3_MAX_FAL_REFRAME_PATH = 'minimax/h3-max/reframe-video';
export const MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY = 'h3MaxFalReframe';
/** 目标画布比例。源视频 contain 进画布，其余区域扩画。无 Auto。 */
export const MINIMAX_H3_MAX_FAL_REFRAME_RATIOS = [
    '21:9',
    '16:9',
    '4:3',
    '1:1',
    '3:4',
    '9:16',
    '9:21',
] as const;
export const MINIMAX_H3_MAX_FAL_REFRAME_RESOLUTIONS = ['768P', '480P', '1080P'] as const;
export const MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_PROMPT =
    'The same elements in the reference are rigid. Preserve every element exactly. The entire scene is frozen. Only the camera moves. no scene motion only camera motion';
export const MINIMAX_H3_MAX_FAL_CAMERA_MAX_KEYFRAMES = 12;
export const MINIMAX_H3_MAX_FAL_CAMERA_MIN_KEYFRAMES = 2;
export const MINIMAX_H3_MAX_FAL_CAMERA_MAX_AZIMUTH_TURNS = 32;

/** Fal H3 Max：duration 5–15s */
export const MINIMAX_H3_MAX_FAL_DURATIONS = [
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

/**
 * Fal H3 Max aspect_ratio：
 * - 文生 / Turbo Auto → 16:9
 * - 全能参考 Auto → adaptive
 * - 首尾帧不传该字段，指定比例时 letterbox 首/尾帧
 */
export const MINIMAX_H3_MAX_FAL_RATIOS = [
    'Auto',
    '21:9',
    '16:9',
    '4:3',
    '1:1',
    '3:4',
    '9:16',
] as const;

export const MINIMAX_H3_MAX_FAL_RESOLUTIONS = ['768P', '480P'] as const;

export const MINIMAX_H3_MAX_FAL_PROMPT_EXPANSION_MODES = ['balanced', 'quality'] as const;

/** 参考图 + 参考视频 + 参考音频合计上限 */
export const MINIMAX_H3_MAX_FAL_MAX_REF_FILES = 12;

export type MiniMaxH3MaxFalMode =
    | 't2v'
    | 'i2v'
    | 'r2v'
    | 'turbo'
    | 'turbo-i2v'
    | 'director'
    | 'ref-director'
    | 'camera'
    | 'lipsync'
    | 'reframe';
export type MiniMaxH3MaxFalGenUiMode =
    | 'frames'
    | 'reference'
    | 'turbo'
    | 'director'
    | 'ref-director'
    | 'camera'
    | 'lipsync'
    | 'reframe';
export type MiniMaxH3MaxFalRefType = 'image' | 'video' | 'audio';
export type MiniMaxH3MaxFalPromptExpansion = (typeof MINIMAX_H3_MAX_FAL_PROMPT_EXPANSION_MODES)[number];
export type MiniMaxH3MaxFalResolution = '480P' | '768P' | '1080P' | '2K';
export type MiniMaxH3MaxFalCameraKeyframe = {
    time: number;
    azimuth: number;
    elevation: number;
    distance: number;
};
export type MiniMaxH3MaxFalCameraPreset = {
    id: string;
    label: string;
    frames: MiniMaxH3MaxFalCameraKeyframe[];
};

const H3_MAX_CAMERA_PRESET_LABELS: Record<string, string> = {
    dolly_in: '推近',
    dolly_out: '拉远',
    spiral_in: '螺旋近',
    crane_up: '升起',
    orbit_360_right: '右旋一圈',
    orbit_360_left: '左旋一圈',
    half_orbit_right: '右半圈',
    half_orbit_left: '左半圈',
    high_orbit_right: '高位右旋',
    low_orbit_right: '低位右旋',
    orbit_360_spiral_in: '螺旋一圈',
    swing: '摆动',
};

export const MINIMAX_H3_MAX_FAL_CAMERA_RANGES: CameraRanges = resolveCameraRanges({
    time: { type: 'number', min: 0, max: 1 },
    azimuth: { type: 'number' },
    elevation: { type: 'number', min: -90, max: 90 },
    distance: { type: 'number' },
})!;

export const MINIMAX_H3_MAX_FAL_CAMERA_PRESETS: readonly MiniMaxH3MaxFalCameraPreset[] =
    CAMERA_PRESETS.map((preset) => ({
        id: preset.id,
        label: H3_MAX_CAMERA_PRESET_LABELS[preset.id] || preset.label,
        frames: preset.keyframes,
    }));

export const MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY: MiniMaxH3MaxFalCameraKeyframe[] =
    defaultPath(MINIMAX_H3_MAX_FAL_CAMERA_RANGES, 1);

export function isMiniMaxH3MaxFalModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === MINIMAX_H3_MAX_FAL_MODEL_ID;
}

export function isMiniMaxH3MaxFalTurboEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return Boolean(settings?.[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY]);
}

export function isMiniMaxH3MaxFalDirectorEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return Boolean(settings?.[MINIMAX_H3_MAX_FAL_DIRECTOR_SETTING_KEY]);
}

export function isMiniMaxH3MaxFalReferenceDirectorEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return Boolean(settings?.[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY]);
}

/** 普通导演或参考导演：都走 WMA 实时会话，不进队列生成。 */
export function isMiniMaxH3MaxFalLiveDirectorEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return isMiniMaxH3MaxFalDirectorEnabled(settings) || isMiniMaxH3MaxFalReferenceDirectorEnabled(settings);
}

export function isMiniMaxH3MaxFalCameraEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return Boolean(settings?.[MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY]);
}

export function isMiniMaxH3MaxFalLipSyncEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return Boolean(settings?.[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY]);
}

export function isMiniMaxH3MaxFalLipSyncTranscriptionEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return settings?.[MINIMAX_H3_MAX_FAL_LIPSYNC_TRANSCRIPTION_KEY] !== false;
}

export function isMiniMaxH3MaxFalReframeEnabled(
    settings: Record<string, unknown> | undefined | null,
): boolean {
    return Boolean(settings?.[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY]);
}

function clampNumber(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function cloneCameraFrames(frames: MiniMaxH3MaxFalCameraKeyframe[]): MiniMaxH3MaxFalCameraKeyframe[] {
    return frames.map((frame) => ({ ...frame }));
}

export function sanitizeMiniMaxH3MaxFalCameraTrajectory(
    raw: unknown,
): MiniMaxH3MaxFalCameraKeyframe[] {
    const list = Array.isArray(raw) ? raw : [];
    const out: MiniMaxH3MaxFalCameraKeyframe[] = [];
    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const time = Number(rec.time);
        const azimuth = Number(rec.azimuth);
        const elevation = Number(rec.elevation);
        let distance = Number(rec.distance);
        if (!Number.isFinite(time) || !Number.isFinite(azimuth) || !Number.isFinite(elevation)) continue;
        if (!Number.isFinite(distance) || distance <= 0) distance = 1;
        out.push({
            time: clampNumber(time, 0, 1),
            azimuth,
            elevation: clampNumber(elevation, -90, 90),
            distance: clampNumber(distance, 0.01, 8),
        });
    }
    out.sort((a, b) => a.time - b.time);
    enforceStrictlyIncreasingTimes(out);
    const maxTravel = MINIMAX_H3_MAX_FAL_CAMERA_MAX_AZIMUTH_TURNS * 360;
    let travel = 0;
    for (let i = 1; i < out.length; i++) {
        const delta = out[i].azimuth - out[i - 1].azimuth;
        const nextTravel = travel + Math.abs(delta);
        if (nextTravel <= maxTravel) {
            travel = nextTravel;
            continue;
        }
        const sign = delta >= 0 ? 1 : -1;
        out[i].azimuth = out[i - 1].azimuth + sign * (maxTravel - travel);
        for (let j = i + 1; j < out.length; j++) {
            out[j].azimuth = out[i].azimuth;
        }
        break;
    }
    if (out.length < MINIMAX_H3_MAX_FAL_CAMERA_MIN_KEYFRAMES) {
        return cloneCameraFrames(MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY);
    }
    return out.slice(0, MINIMAX_H3_MAX_FAL_CAMERA_MAX_KEYFRAMES);
}

const CAMERA_TIME_EPS = 0.001;

function enforceStrictlyIncreasingTimes(frames: MiniMaxH3MaxFalCameraKeyframe[]): void {
    if (frames.length < 2) return;
    const first = frames[0].time;
    const allSame = frames.every((frame) => Math.abs(frame.time - first) < 1e-6);
    if (allSame) {
        redistributeCameraTimes(frames, 0, 1);
        return;
    }
    for (let i = 1; i < frames.length; i++) {
        if (frames[i].time <= frames[i - 1].time) {
            frames[i].time = Number(Math.min(1, frames[i - 1].time + CAMERA_TIME_EPS).toFixed(4));
        }
    }
    let valid = frames[frames.length - 1].time <= 1;
    for (let i = 1; i < frames.length; i++) {
        if (frames[i].time <= frames[i - 1].time) valid = false;
    }
    if (!valid) redistributeCameraTimes(frames, 0, 1);
}

function redistributeCameraTimes(
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    start: number,
    end: number,
): void {
    const last = Math.max(frames.length - 1, 1);
    for (let i = 0; i < frames.length; i++) {
        frames[i].time = Number((start + ((end - start) * i) / last).toFixed(4));
    }
}

export function interpolateMiniMaxH3MaxFalCameraPose(
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    time: number,
): MiniMaxH3MaxFalCameraKeyframe {
    const list = frames.length >= 2 ? frames : MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY;
    return (
        sampleAt(list, time, MINIMAX_H3_MAX_FAL_CAMERA_RANGES.time) ?? {
            ...list[0],
            time: clampNumber(time, 0, 1),
        }
    );
}

export function addMiniMaxH3MaxFalCameraKeyframe(
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    atTime?: number,
): MiniMaxH3MaxFalCameraKeyframe[] {
    const current = sanitizeMiniMaxH3MaxFalCameraTrajectory(frames);
    if (current.length >= MINIMAX_H3_MAX_FAL_CAMERA_MAX_KEYFRAMES) return current;
    const requested = Number.isFinite(atTime) ? clampNumber(Number(atTime), 0, 1) : null;
    let insertTime: number;
    if (requested != null && current.every((frame) => Math.abs(frame.time - requested) > CAMERA_TIME_EPS)) {
        insertTime = requested;
    } else {
        let bestGap = -1;
        let bestIndex = 0;
        for (let i = 0; i < current.length - 1; i++) {
            const gap = current[i + 1].time - current[i].time;
            if (gap > bestGap) {
                bestGap = gap;
                bestIndex = i;
            }
        }
        const tailGap = 1 - current[current.length - 1].time;
        insertTime =
            tailGap > bestGap
                ? Number(((current[current.length - 1].time + 1) / 2).toFixed(4))
                : Number(((current[bestIndex].time + current[bestIndex + 1].time) / 2).toFixed(4));
    }
    const pose = interpolateMiniMaxH3MaxFalCameraPose(current, insertTime);
    return sanitizeMiniMaxH3MaxFalCameraTrajectory([...current, { ...pose, time: insertTime }]);
}

export function cameraKeyframeToWorldPosition(
    frame: MiniMaxH3MaxFalCameraKeyframe,
    distanceRange: { min: number; max: number } = { min: 0.1, max: 2 },
): { x: number; y: number; z: number } {
    const radius = distanceToRadius(frame.distance, distanceRange);
    const [x, y, z] = orbitPosition(frame.azimuth, frame.elevation, radius);
    return { x, y, z };
}

export function resolveMiniMaxH3MaxFalCameraHoldEnd(durationSec: number): number {
    return holdEndTime(durationSec, MINIMAX_H3_MAX_FAL_CAMERA_RANGES.time);
}

export function resolveMiniMaxH3MaxFalCameraDistanceRange(
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    prevMax = 2,
): { min: number; max: number; step: number } {
    return distanceRangeOf(
        MINIMAX_H3_MAX_FAL_CAMERA_RANGES.distance,
        maxSeenDistance(frames, prevMax),
    );
}

export function normalizeMiniMaxH3MaxFalCameraTrajectory(
    raw: unknown,
    durationSec: number,
): MiniMaxH3MaxFalCameraKeyframe[] {
    const frames = sanitizeMiniMaxH3MaxFalCameraTrajectory(raw);
    const end = resolveMiniMaxH3MaxFalCameraHoldEnd(durationSec);
    return sanitizeMiniMaxH3MaxFalCameraTrajectory(
        rescaleToDuration(frames, frames[0].time, frames[frames.length - 1].time, end),
    );
}

export function applyMiniMaxH3MaxFalCameraPreset(
    presetId: string,
    durationSec: number,
    frames: MiniMaxH3MaxFalCameraKeyframe[] = [],
): MiniMaxH3MaxFalCameraKeyframe[] {
    const preset = CAMERA_PRESETS.find((item) => item.id === presetId);
    if (!preset) return cloneCameraFrames(MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY);
    const end = resolveMiniMaxH3MaxFalCameraHoldEnd(durationSec);
    const distanceRange = resolveMiniMaxH3MaxFalCameraDistanceRange(
        [...frames, ...preset.keyframes],
    );
    return sanitizeMiniMaxH3MaxFalCameraTrajectory(
        applyPreset(preset, MINIMAX_H3_MAX_FAL_CAMERA_RANGES, distanceRange, end),
    );
}

export function resampleMiniMaxH3MaxFalCameraTrajectory(
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    count: number,
    durationSec: number,
): MiniMaxH3MaxFalCameraKeyframe[] {
    const current = sanitizeMiniMaxH3MaxFalCameraTrajectory(frames);
    const end = resolveMiniMaxH3MaxFalCameraHoldEnd(durationSec);
    return sanitizeMiniMaxH3MaxFalCameraTrajectory(
        resampleTrajectory(current, count, MINIMAX_H3_MAX_FAL_CAMERA_RANGES.time, end),
    );
}

export function upsertMiniMaxH3MaxFalCameraKeyframe(
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    playhead: number,
    patch: Partial<Omit<MiniMaxH3MaxFalCameraKeyframe, 'time'>>,
    durationSec: number,
): { frames: MiniMaxH3MaxFalCameraKeyframe[]; index: number } {
    const end = resolveMiniMaxH3MaxFalCameraHoldEnd(durationSec);
    const { trajectory, index } = upsertKeyframe(
        sanitizeMiniMaxH3MaxFalCameraTrajectory(frames),
        playhead,
        patch,
        MINIMAX_H3_MAX_FAL_CAMERA_RANGES,
        end,
    );
    const next = sanitizeMiniMaxH3MaxFalCameraTrajectory(trajectory);
    return {
        frames: next,
        index: Math.max(0, Math.min(next.length - 1, index)),
    };
}

export function resolveMiniMaxH3MaxFalCameraTrajectory(
    settings: Record<string, unknown> | undefined | null,
): MiniMaxH3MaxFalCameraKeyframe[] {
    return sanitizeMiniMaxH3MaxFalCameraTrajectory(settings?.[MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY]);
}

export function resolveMiniMaxH3MaxFalCameraPresetId(
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    durationSec = 5,
): string | null {
    const end = resolveMiniMaxH3MaxFalCameraHoldEnd(durationSec);
    const distanceRange = resolveMiniMaxH3MaxFalCameraDistanceRange(frames);
    return (
        matchPreset(
            frames,
            [...CAMERA_PRESETS],
            MINIMAX_H3_MAX_FAL_CAMERA_RANGES,
            distanceRange,
            end,
        )?.id ?? null
    );
}

export function normalizeMiniMaxH3MaxFalRefDirectorResolution(resolution: string | undefined): string {
    const digits = String(resolution || '').replace(/[^0-9]/g, '');
    const hit = MINIMAX_H3_MAX_FAL_REF_DIRECTOR_RESOLUTIONS.find(
        (item) => item.replace(/[^0-9]/g, '') === digits,
    );
    return hit || '768P';
}

export function resolveMiniMaxH3MaxFalGenUiMode(
    settings: Record<string, unknown> | undefined | null,
): MiniMaxH3MaxFalGenUiMode {
    if (isMiniMaxH3MaxFalDirectorEnabled(settings)) return 'director';
    if (isMiniMaxH3MaxFalReferenceDirectorEnabled(settings)) return 'ref-director';
    if (isMiniMaxH3MaxFalCameraEnabled(settings)) return 'camera';
    if (isMiniMaxH3MaxFalLipSyncEnabled(settings)) return 'lipsync';
    if (isMiniMaxH3MaxFalReframeEnabled(settings)) return 'reframe';
    if (isMiniMaxH3MaxFalTurboEnabled(settings)) return 'turbo';
    if (Boolean(settings?.veoFramesMode)) return 'frames';
    return 'reference';
}

export function applyMiniMaxH3MaxFalGenUiMode(
    settings: Record<string, unknown>,
    mode: MiniMaxH3MaxFalGenUiMode,
): Record<string, unknown> {
    const next: Record<string, unknown> = {
        ...settings,
        veoFramesMode: mode === 'frames',
        [MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY]: mode === 'turbo',
        [MINIMAX_H3_MAX_FAL_DIRECTOR_SETTING_KEY]: mode === 'director',
        [MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY]: mode === 'ref-director',
        [MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY]: mode === 'camera',
        [MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY]: mode === 'lipsync',
        [MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY]: mode === 'reframe',
    };
    if (mode === 'director' || mode === 'ref-director') {
        const ratio = String(next.ratio || '16:9').trim();
        next.ratio = (MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS as readonly string[]).includes(ratio)
            ? ratio
            : '16:9';
    }
    if (mode === 'ref-director') {
        next.resolution = normalizeMiniMaxH3MaxFalRefDirectorResolution(String(next.resolution || ''));
    }
    const fromRefDirector = Boolean(settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY]);
    const refDirectorResolutionFits = (raw: unknown, allow1080: boolean, allow2k: boolean) => {
        const res = String(raw || '').toUpperCase();
        if (res.includes('768') || res.includes('480')) return true;
        if (allow1080 && res.includes('1080')) return true;
        if (allow2k && res.includes('2K')) return true;
        return false;
    };
    if (mode === 'camera') {
        next[MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY] = resolveMiniMaxH3MaxFalCameraTrajectory(next);
        if (String(next.resolution || '').toUpperCase().includes('2K')) {
            next.resolution = '768P';
        }
        if (fromRefDirector && !refDirectorResolutionFits(next.resolution, true, false)) {
            next.resolution = '768P';
        }
    } else if (mode === 'reframe') {
        const ratio = String(next.ratio || '16:9').trim();
        next.ratio = (MINIMAX_H3_MAX_FAL_REFRAME_RATIOS as readonly string[]).includes(ratio)
            ? ratio
            : '16:9';
        if (String(next.resolution || '').toUpperCase().includes('2K')) {
            next.resolution = '768P';
        }
        if (fromRefDirector && !refDirectorResolutionFits(next.resolution, true, false)) {
            next.resolution = '768P';
        }
    } else if (mode === 'lipsync') {
        if (fromRefDirector && !refDirectorResolutionFits(next.resolution, true, true)) {
            next.resolution = '768P';
        }
    } else if (mode !== 'ref-director') {
        const res = String(next.resolution || '').toUpperCase();
        const leavingExtraRes =
            (Boolean(settings[MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY]) && res.includes('1080')) ||
            (Boolean(settings[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY]) &&
                (res.includes('1080') || res.includes('2K'))) ||
            (Boolean(settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY]) && res.includes('1080')) ||
            (Boolean(settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY]) &&
                res !== '480P' &&
                !res.includes('768'));
        if (leavingExtraRes) next.resolution = '768P';
    }
    if (mode !== 'reframe' && String(next.ratio || '').trim() === '9:21') {
        next.ratio = '16:9';
    }
    return next;
}

export function apiPathForMiniMaxH3MaxFal(mode: MiniMaxH3MaxFalMode): string {
    switch (mode) {
        case 'i2v':
            return MINIMAX_H3_MAX_FAL_I2V_PATH;
        case 'r2v':
            return MINIMAX_H3_MAX_FAL_R2V_PATH;
        case 'turbo':
            return MINIMAX_H3_MAX_FAL_TURBO_T2V_PATH;
        case 'turbo-i2v':
            return MINIMAX_H3_MAX_FAL_TURBO_I2V_PATH;
        case 'director':
            return MINIMAX_H3_MAX_FAL_DIRECTOR_PATH;
        case 'ref-director':
            return MINIMAX_H3_MAX_FAL_REF_DIRECTOR_PATH;
        case 'camera':
            return MINIMAX_H3_MAX_FAL_CAMERA_PATH;
        case 'lipsync':
            return MINIMAX_H3_MAX_FAL_LIPSYNC_PATH;
        case 'reframe':
            return MINIMAX_H3_MAX_FAL_REFRAME_PATH;
        default:
            return MINIMAX_H3_MAX_FAL_T2V_PATH;
    }
}

/**
 * 对齐现有底栏：相机控制 → camera-controls；口型同步 → lip-sync/image-to-video；
 * 画幅扩展 → reframe-video；Turbo 无图 → h3-max-turbo 文生，有参考图 → h3-max-turbo 图生；
 * 首尾帧 → image-to-video；全能参考有素材 → reference-to-video；无素材 → text-to-video。
 */
export function resolveMiniMaxH3MaxFalMode(params: {
    veoFramesMode: boolean;
    hasStartFrame: boolean;
    hasReferenceImage: boolean;
    imageCount?: number;
    videoCount?: number;
    audioCount?: number;
    turbo?: boolean;
    director?: boolean;
    camera?: boolean;
    lipsync?: boolean;
    reframe?: boolean;
}): MiniMaxH3MaxFalMode {
    const {
        veoFramesMode,
        hasStartFrame,
        hasReferenceImage,
        imageCount = 0,
        videoCount = 0,
        audioCount = 0,
        turbo = false,
        director = false,
        camera = false,
        lipsync = false,
        reframe = false,
    } = params;
    if (director) return 'director';
    if (camera) return 'camera';
    if (lipsync) return 'lipsync';
    if (reframe) return 'reframe';
    if (turbo) {
        if (hasStartFrame || hasReferenceImage || imageCount > 0) return 'turbo-i2v';
        return 'turbo';
    }
    if (veoFramesMode && (hasStartFrame || hasReferenceImage)) return 'i2v';
    if (imageCount > 0 || videoCount > 0 || audioCount > 0) return 'r2v';
    if (hasReferenceImage) return 'r2v';
    return 't2v';
}

export function normalizeMiniMaxH3MaxFalNodeSettings(settings: Record<string, unknown>): void {
    const dur = String(settings.duration || '5s').trim();
    settings.duration = (MINIMAX_H3_MAX_FAL_DURATIONS as readonly string[]).includes(dur)
        ? dur
        : '5s';
    const expansion = String(settings.promptExpansionMode || 'balanced').trim().toLowerCase();
    settings.promptExpansionMode = expansion === 'quality' ? 'quality' : 'balanced';
    settings[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY] = Boolean(
        settings[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY],
    );
    settings[MINIMAX_H3_MAX_FAL_DIRECTOR_SETTING_KEY] = Boolean(
        settings[MINIMAX_H3_MAX_FAL_DIRECTOR_SETTING_KEY],
    );
    settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY] = Boolean(
        settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY],
    );
    settings[MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY] = Boolean(
        settings[MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY],
    );
    settings[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY] = Boolean(
        settings[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY],
    );
    settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY] = Boolean(
        settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY],
    );
    if (settings[MINIMAX_H3_MAX_FAL_LIPSYNC_TRANSCRIPTION_KEY] != null) {
        settings[MINIMAX_H3_MAX_FAL_LIPSYNC_TRANSCRIPTION_KEY] = Boolean(
            settings[MINIMAX_H3_MAX_FAL_LIPSYNC_TRANSCRIPTION_KEY],
        );
    }
    if (settings[MINIMAX_H3_MAX_FAL_DIRECTOR_SETTING_KEY]) {
        settings.veoFramesMode = false;
        settings[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY] = false;
    } else if (settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY]) {
        settings.veoFramesMode = false;
        settings[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY] = false;
    } else if (settings[MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY]) {
        settings.veoFramesMode = false;
        settings[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY] =
            resolveMiniMaxH3MaxFalCameraTrajectory(settings);
    } else if (settings[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY]) {
        settings.veoFramesMode = false;
        settings[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY] = false;
    } else if (settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY]) {
        settings.veoFramesMode = false;
        settings[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY] = false;
        settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY] = false;
    } else if (settings[MINIMAX_H3_MAX_FAL_TURBO_SETTING_KEY]) {
        settings.veoFramesMode = false;
        settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY] = false;
    }
    const ratio = String(settings.ratio || '16:9').trim();
    if (
        settings[MINIMAX_H3_MAX_FAL_DIRECTOR_SETTING_KEY] ||
        settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY]
    ) {
        settings.ratio = (MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS as readonly string[]).includes(ratio)
            ? ratio
            : '16:9';
    } else if (settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY]) {
        settings.ratio = (MINIMAX_H3_MAX_FAL_REFRAME_RATIOS as readonly string[]).includes(ratio)
            ? ratio
            : '16:9';
    } else if (!(MINIMAX_H3_MAX_FAL_RATIOS as readonly string[]).includes(ratio)) {
        settings.ratio = '16:9';
    }
    const cameraOn = Boolean(settings[MINIMAX_H3_MAX_FAL_CAMERA_SETTING_KEY]);
    const lipsyncOn = Boolean(settings[MINIMAX_H3_MAX_FAL_LIPSYNC_SETTING_KEY]);
    const reframeOn = Boolean(settings[MINIMAX_H3_MAX_FAL_REFRAME_SETTING_KEY]);
    const refDirectorOn = Boolean(settings[MINIMAX_H3_MAX_FAL_REF_DIRECTOR_SETTING_KEY]);
    const res = String(settings.resolution || '768P').trim().toUpperCase();
    settings.resolution = refDirectorOn
        ? normalizeMiniMaxH3MaxFalRefDirectorResolution(res)
        : lipsyncOn
        ? res.includes('2K')
            ? '2K'
            : res.includes('1080')
              ? '1080P'
              : res.includes('480')
                ? '480P'
                : '768P'
        : cameraOn || reframeOn
          ? res.includes('1080')
            ? '1080P'
            : res.includes('480')
              ? '480P'
              : '768P'
          : res.includes('480')
            ? '480P'
            : '768P';
}

/** UI 时长 → Fal duration 整数秒（5–15） */
export function resolveMiniMaxH3MaxFalDuration(duration: string | undefined): number {
    const n = parseInt(String(duration || '5s').replace(/\D/g, ''), 10);
    if (!Number.isFinite(n) || n < 5) return 5;
    if (n > 15) return 15;
    return n;
}

const CONCRETE_ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;

/** UI 比例 → Fal aspect_ratio。文生 Auto → 16:9；全能参考 Auto → adaptive */
export function resolveMiniMaxH3MaxFalAspectRatio(
    ratio: string | undefined,
    mode?: MiniMaxH3MaxFalMode,
): string {
    const r = String(ratio || 'Auto').trim();
    if (mode === 'reframe') {
        if ((MINIMAX_H3_MAX_FAL_REFRAME_RATIOS as readonly string[]).includes(r)) return r;
        return '16:9';
    }
    if (mode === 'director' || mode === 'ref-director') {
        if (!r || r === 'Auto' || r.toLowerCase() === 'auto' || r === 'adaptive' || r === '自适应') {
            return '16:9';
        }
        if ((MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS as readonly string[]).includes(r)) return r;
        const [rw, rh] = r.split(':').map(Number);
        if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
            if (Math.abs(rw - rh) < 0.01) return '1:1';
            return rw / rh > 1 ? '16:9' : '9:16';
        }
        return '16:9';
    }
    const adaptiveFallback = mode === 'r2v' ? 'adaptive' : '16:9';
    if (!r || r === 'Auto' || r.toLowerCase() === 'auto' || r === 'adaptive' || r === '自适应') {
        return adaptiveFallback;
    }
    if ((CONCRETE_ASPECT_RATIOS as readonly string[]).includes(r)) {
        return r;
    }
    const [rw, rh] = r.split(':').map(Number);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rh > 0) {
        if (Math.abs(rw - rh) < 0.01) return '1:1';
        if (rw / rh > 2) return '21:9';
        return rw / rh > 1 ? '16:9' : '9:16';
    }
    return adaptiveFallback;
}

/** UI → Fal resolution：480P | 768P；相机控制与画幅扩展另支持 1080P；口型同步另支持 1080P / 2K */
export function resolveMiniMaxH3MaxFalResolution(
    resolution: string | undefined,
    mode?: MiniMaxH3MaxFalMode,
): MiniMaxH3MaxFalResolution {
    const res = String(resolution || '768P').trim().toUpperCase();
    if (mode === 'lipsync') {
        if (res.includes('2K')) return '2K';
        if (res.includes('1080')) return '1080P';
        return res.includes('480') ? '480P' : '768P';
    }
    if ((mode === 'camera' || mode === 'reframe') && res.includes('1080')) return '1080P';
    return res.includes('480') ? '480P' : '768P';
}

/** 画幅扩展接口要求小写 480p / 768p / 1080p */
export function mapMiniMaxH3MaxFalReframeResolution(
    resolution: string | undefined,
): '480p' | '768p' | '1080p' {
    const ui = resolveMiniMaxH3MaxFalResolution(resolution, 'reframe');
    if (ui === '1080P') return '1080p';
    if (ui === '480P') return '480p';
    return '768p';
}

export function resolveMiniMaxH3MaxFalPromptExpansion(
    mode: string | undefined,
): MiniMaxH3MaxFalPromptExpansion {
    return String(mode || 'balanced').trim().toLowerCase() === 'quality' ? 'quality' : 'balanced';
}

export function resolveMiniMaxH3MaxFalCameraPrompt(prompt: string | undefined): string {
    const trimmed = String(prompt || '').trim();
    return trimmed || MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_PROMPT;
}

/** 仅首尾帧/图生（含 Turbo 图生）：用户指定了非 Auto 比例时 letterbox（Fal i2v 无 aspect_ratio） */
export function shouldFitMiniMaxH3MaxFalReferenceImages(
    ratio: string | undefined,
    mode: MiniMaxH3MaxFalMode,
): boolean {
    if (mode !== 'i2v' && mode !== 'turbo-i2v') return false;
    const r = String(ratio || 'Auto').trim();
    return !!r && r !== 'Auto' && r.toLowerCase() !== 'auto' && r !== 'adaptive' && r !== '自适应';
}

function falReferenceLabel(type: MiniMaxH3MaxFalRefType, zeroBased: number): string {
    const n = zeroBased + 1;
    if (type === 'video') return `Video ${n}`;
    if (type === 'audio') return `Audio ${n}`;
    return `Image ${n}`;
}

/**
 * 画布 @1 / @图片1 / @视频2 / 图片1 → Fal「Image 1 / Video 1 / Audio 1」。
 * 序号按参考条槽位，再按图片/视频/音频各自从 1 起编号。
 */
export function convertMiniMaxH3MaxFalPromptTags(
    prompt: string,
    strip: Array<{ type: MiniMaxH3MaxFalRefType }>,
): string {
    const imageIndexBySlot: number[] = [];
    const videoIndexBySlot: number[] = [];
    const audioIndexBySlot: number[] = [];
    let imgN = 0;
    let vidN = 0;
    let audN = 0;
    for (let i = 0; i < strip.length; i++) {
        if (strip[i].type === 'video') {
            videoIndexBySlot[i] = vidN;
            vidN += 1;
        } else if (strip[i].type === 'audio') {
            audioIndexBySlot[i] = audN;
            audN += 1;
        } else {
            imageIndexBySlot[i] = imgN;
            imgN += 1;
        }
    }

    const fromSlot = (full: string, numStr: string): string => {
        const slot = parseInt(numStr, 10);
        if (!Number.isFinite(slot) || slot < 1) return full;
        const idx = slot - 1;
        if (strip.length === 0) {
            const zero = Math.max(0, slot - 1);
            if (/视频|video/i.test(full)) return falReferenceLabel('video', zero);
            if (/音频|audio/i.test(full)) return falReferenceLabel('audio', zero);
            return falReferenceLabel('image', zero);
        }
        if (idx >= strip.length) return full;
        const type = strip[idx].type;
        const zero =
            type === 'video'
                ? videoIndexBySlot[idx]
                : type === 'audio'
                  ? audioIndexBySlot[idx]
                  : imageIndexBySlot[idx];
        return falReferenceLabel(type, zero);
    };

    return String(prompt || '')
        .replace(/@(?:图片|视频|音频|img)?(\d+)/gi, fromSlot)
        .replace(/(?:图片|视频|音频)(\d+)/g, fromSlot);
}

export function buildMiniMaxH3MaxFalDefaultReferencePrompt(
    imageCount: number,
    videoCount: number,
    audioCount: number,
): string {
    const tags: string[] = [];
    for (let i = 0; i < imageCount; i++) tags.push(`Image ${i + 1}`);
    for (let i = 0; i < videoCount; i++) tags.push(`Video ${i + 1}`);
    for (let i = 0; i < audioCount; i++) tags.push(`Audio ${i + 1}`);
    return tags.length > 0 ? `${tags.join('. ')}. ` : '';
}

export function miniMaxH3MaxFalPromptHasReferenceLabels(prompt: string): boolean {
    return /\b(?:Image|Video|Audio)\s+\d+\b/i.test(String(prompt || ''));
}

export async function resolveMiniMaxH3MaxFalImageUrls(
    refImages: string[],
    options?: { targetAspectRatio?: string; mode?: MiniMaxH3MaxFalMode },
): Promise<string[]> {
    const base = await resolveGptImage2FalImageUrls(refImages);
    const mode = options?.mode ?? 'i2v';
    const targetRatio = options?.targetAspectRatio ?? 'Auto';
    if (!shouldFitMiniMaxH3MaxFalReferenceImages(targetRatio, mode)) {
        return base;
    }
    const falAspect = resolveMiniMaxH3MaxFalAspectRatio(targetRatio, 'i2v');
    const fitted: string[] = [];
    for (const url of base) {
        try {
            fitted.push(await letterboxImageToAspectRatio(url, falAspect));
        } catch (e) {
            console.warn('[MiniMax H3 Max Fal] 参考图画幅适配失败，使用原图:', e);
            fitted.push(url);
        }
    }
    if (fitted.length > 0) {
        console.log(
            `[MiniMax H3 Max Fal] 已将 ${fitted.length} 张参考图 letterbox 到 ${falAspect}，图生输出跟随首帧画幅`,
        );
    }
    return fitted;
}

export async function resolveMiniMaxH3MaxFalMediaUrls(
    urls: string[],
    opts: {
        apiKey: string;
        baseUrl: string;
        mediaType: 'video' | 'audio';
        assetIdByUrl?: Map<string, string | undefined>;
    },
): Promise<string[]> {
    if (urls.length === 0) return [];
    const { resolveFalMediaUrl } = await import('./agentAliyunOssMedia');
    const out: string[] = [];
    for (const raw of urls) {
        const url = String(raw || '').trim();
        if (!url) continue;
        const hosted = await resolveFalMediaUrl(url, {
            apiKey: opts.apiKey,
            baseUrl: opts.baseUrl,
            assetId: opts.assetIdByUrl?.get(url),
            mediaType: opts.mediaType,
            allowInlineAudioDataUrl: opts.mediaType === 'audio',
        });
        if (hosted) out.push(hosted);
    }
    return out;
}
