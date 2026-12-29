import type { VideoTimelineClip, VideoTimelineSource } from './types';

// qiaodomayi keeps the cut point at least one second away from both clip edges.
export const MIN_CLIP_DURATION = 1;
export const MAX_TIMELINE_SECONDS = 1200;
export const PRECISE_STEP_SECONDS = 0.01;
export const NUDGE_STEP_SECONDS = 0.1;
export const FAST_STEP_SECONDS = 1;
/** 即梦：方向键 12e4 tick = 1 秒；Page / Shift 6e5 tick = 5 秒。 */
export const PAGE_STEP_SECONDS = 5;
export const DRAG_CLICK_THRESHOLD_PX = 5;

export function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

export function keyboardTimeStep(event: { shiftKey: boolean; ctrlKey?: boolean; metaKey?: boolean }): number {
    if (event.shiftKey) return PAGE_STEP_SECONDS;
    return FAST_STEP_SECONDS;
}

/** 即梦播放头：Left/Down/PageDown = −1，Right/Up/PageUp = +1；Page 与 Shift 走 5 秒。 */
export function playheadSeekDelta(event: { key: string; shiftKey: boolean }): number | null {
    const negative = event.key === 'ArrowLeft' || event.key === 'ArrowDown' || event.key === 'PageDown';
    const positive = event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'PageUp';
    if (!negative && !positive) return null;
    const page = event.key === 'PageUp' || event.key === 'PageDown' || event.shiftKey;
    return (negative ? -1 : 1) * (page ? PAGE_STEP_SECONDS : FAST_STEP_SECONDS);
}

export function clipDuration(clip: VideoTimelineClip): number {
    return Math.max(0, clip.sourceEnd - clip.sourceStart);
}

export function timelineDuration(clips: VideoTimelineClip[]): number {
    return clips.reduce((total, clip) => total + clipDuration(clip), 0);
}

export function clipTimelineStart(clips: VideoTimelineClip[], clipIndex: number): number {
    let total = 0;
    for (let index = 0; index < Math.max(0, clipIndex); index += 1) {
        total += clipDuration(clips[index]);
    }
    return total;
}

export function resolveTimelinePosition(
    clips: VideoTimelineClip[],
    time: number,
): { clip: VideoTimelineClip; clipIndex: number; sourceTime: number; timelineStart: number } | null {
    if (clips.length === 0) return null;
    const total = timelineDuration(clips);
    const safeTime = Math.max(0, Math.min(time, Math.max(0, total - 0.001)));
    let timelineStart = 0;
    for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
        const clip = clips[clipIndex];
        const duration = clipDuration(clip);
        if (safeTime < timelineStart + duration || clipIndex === clips.length - 1) {
            return {
                clip,
                clipIndex,
                timelineStart,
                sourceTime: clip.sourceStart + Math.max(0, safeTime - timelineStart),
            };
        }
        timelineStart += duration;
    }
    return null;
}

export function splitClipAtTimelineTime(
    clips: VideoTimelineClip[],
    time: number,
    makeId: () => string,
): { clips: VideoTimelineClip[]; activeClipId: string } | null {
    const resolved = resolveTimelinePosition(clips, time);
    if (!resolved) return null;
    const { clip, clipIndex, sourceTime } = resolved;
    if (
        sourceTime - clip.sourceStart < MIN_CLIP_DURATION ||
        clip.sourceEnd - sourceTime < MIN_CLIP_DURATION
    ) {
        return null;
    }
    const left: VideoTimelineClip = { ...clip, sourceEnd: sourceTime };
    const right: VideoTimelineClip = {
        ...clip,
        id: makeId(),
        sourceStart: sourceTime,
    };
    return {
        clips: [...clips.slice(0, clipIndex), left, right, ...clips.slice(clipIndex + 1)],
        activeClipId: right.id,
    };
}

/** 当前片段播完后的下一段；没有下一段时返回 null，表示整条时间线结束。 */
export function nextTimelinePlayback(
    clips: VideoTimelineClip[],
    fromClipId: string,
): { clip: VideoTimelineClip; clipIndex: number; timelineTime: number } | null {
    const clipIndex = clips.findIndex((clip) => clip.id === fromClipId);
    if (clipIndex < 0 || clipIndex >= clips.length - 1) return null;
    const nextIndex = clipIndex + 1;
    return {
        clip: clips[nextIndex],
        clipIndex: nextIndex,
        timelineTime: clipTimelineStart(clips, nextIndex),
    };
}

export function canSplitClipAtTimelineTime(clips: VideoTimelineClip[], time: number): boolean {
    const resolved = resolveTimelinePosition(clips, time);
    if (!resolved) return false;
    return (
        resolved.sourceTime - resolved.clip.sourceStart >= MIN_CLIP_DURATION &&
        resolved.clip.sourceEnd - resolved.sourceTime >= MIN_CLIP_DURATION
    );
}

export function normalizeTimelineData(
    sources: VideoTimelineSource[],
    clips: VideoTimelineClip[],
): { sources: VideoTimelineSource[]; clips: VideoTimelineClip[] } {
    const validSources = sources.filter(
        (source) => source.id && (source.url || source.assetId) && Number.isFinite(source.duration) && source.duration > 0,
    );
    const sourcesById = new Map(validSources.map((source) => [source.id, source]));
    const validClips = clips
        .filter((clip) => sourcesById.has(clip.sourceId))
        .map((clip) => {
            const source = sourcesById.get(clip.sourceId)!;
            const sourceStart = Math.max(0, Math.min(clip.sourceStart, source.duration));
            const sourceEnd = Math.max(sourceStart, Math.min(clip.sourceEnd, source.duration));
            return { ...clip, sourceStart, sourceEnd };
        })
        .filter((clip) => clipDuration(clip) >= MIN_CLIP_DURATION);
    return { sources: validSources, clips: validClips };
}

export function formatTimelineTime(seconds: number, includeTenths = false): string {
    const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const minutes = Math.floor(safe / 60);
    const wholeSeconds = Math.floor(safe % 60);
    const base = `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}`;
    return includeTenths ? `${base}.${Math.floor((safe % 1) * 10)}` : base;
}

export function formatTimelineTimecode(seconds: number, round = false): string {
    const raw = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const total = round ? Math.round(raw) : Math.floor(raw);
    const hours = String(Math.floor(total / 3600)).padStart(2, '0');
    const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const secs = String(total % 60).padStart(2, '0');
    return `${hours}:${minutes}:${secs}`;
}

export function collectSnapTimes(clips: VideoTimelineClip[]): number[] {
    const times = [0];
    let cursor = 0;
    for (const clip of clips) {
        cursor += clipDuration(clip);
        times.push(cursor);
    }
    return times;
}

export function snapTime(
    time: number,
    targets: number[],
    threshold: number,
    precise = false,
): { time: number; snapped: boolean } {
    if (precise || threshold <= 0 || targets.length === 0) {
        return { time, snapped: false };
    }
    let best = time;
    let bestDiff = threshold;
    let snapped = false;
    for (const target of targets) {
        const diff = Math.abs(target - time);
        if (diff <= bestDiff) {
            best = target;
            bestDiff = diff;
            snapped = true;
        }
    }
    return { time: best, snapped };
}

/** Jimeng: 8px enter / 12px hold. Pixel space, not seconds. */
export const SNAP_ENTER_PIXELS = 8;
export const SNAP_HOLD_PIXELS = 12;
export const SNAP_GRID_SECONDS = 0.1;

export type SnapTargetKind = 'clip-edge' | 'playhead';

export interface SnapTarget {
    time: number;
    kind: SnapTargetKind;
}

export interface SnapResolution {
    time: number;
    snapped: boolean;
    kind: SnapTargetKind | null;
}

export interface TimelineClipLayout {
    clip: VideoTimelineClip;
    clipIndex: number;
    start: number;
    duration: number;
}

export function layoutTimelineClips(clips: VideoTimelineClip[]): TimelineClipLayout[] {
    const layouts: TimelineClipLayout[] = [];
    let start = 0;
    for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
        const clip = clips[clipIndex];
        const duration = clipDuration(clip);
        layouts.push({ clip, clipIndex, start, duration });
        start += duration;
    }
    return layouts;
}

export function collectSnapTargets(
    clips: VideoTimelineClip[],
    options: { playheadTime?: number; excludeClipId?: string } = {},
): SnapTarget[] {
    const targets: SnapTarget[] = [];
    let cursor = 0;
    for (const clip of clips) {
        const duration = clipDuration(clip);
        if (clip.id !== options.excludeClipId) {
            targets.push({ time: cursor, kind: 'clip-edge' });
            targets.push({ time: cursor + duration, kind: 'clip-edge' });
        }
        cursor += duration;
    }
    if (options.playheadTime != null && Number.isFinite(options.playheadTime)) {
        targets.push({ time: options.playheadTime, kind: 'playhead' });
    }
    targets.sort((left, right) => {
        const delta = left.time - right.time;
        if (delta !== 0) return delta;
        return left.kind === right.kind ? 0 : left.kind === 'playhead' ? -1 : 1;
    });
    return targets;
}

export function quantizeSnapTime(time: number): number {
    return Math.max(0, Math.round(time / SNAP_GRID_SECONDS) * SNAP_GRID_SECONDS);
}

export function resolveSnapTime(input: {
    time: number;
    targets: SnapTarget[];
    pixelsPerSecond: number;
    previous?: SnapResolution | null;
    precise?: boolean;
}): SnapResolution {
    const { time, targets, pixelsPerSecond, previous, precise } = input;
    if (precise || !(pixelsPerSecond > 0)) {
        return { time, snapped: false, kind: null };
    }

    if (previous?.snapped && previous.kind != null) {
        const holdPixels = Math.abs(time - previous.time) * pixelsPerSecond;
        if (holdPixels <= SNAP_HOLD_PIXELS) {
            return { time: previous.time, snapped: true, kind: previous.kind };
        }
    }

    let best: SnapTarget | null = null;
    let bestPixels = SNAP_ENTER_PIXELS;
    for (const target of targets) {
        const pixels = Math.abs(target.time - time) * pixelsPerSecond;
        if (pixels > SNAP_ENTER_PIXELS) continue;
        if (!best) {
            best = target;
            bestPixels = pixels;
            continue;
        }
        if (target.kind !== best.kind) {
            if (target.kind === 'playhead') {
                best = target;
                bestPixels = pixels;
            }
            continue;
        }
        if (pixels < bestPixels) {
            best = target;
            bestPixels = pixels;
        }
    }

    if (best) return { time: best.time, snapped: true, kind: best.kind };
    return { time: quantizeSnapTime(time), snapped: false, kind: null };
}

export function remainingTimelineCapacity(clips: VideoTimelineClip[]): number {
    return Math.max(0, MAX_TIMELINE_SECONDS - timelineDuration(clips));
}

export function applyClipTrim(
    clip: VideoTimelineClip,
    edge: 'start' | 'end',
    sourceTime: number,
    sourceDuration: number,
): VideoTimelineClip | null {
    const safeDuration = Math.max(0, sourceDuration);
    if (edge === 'start') {
        const sourceStart = clamp(sourceTime, 0, clip.sourceEnd - MIN_CLIP_DURATION);
        if (clip.sourceEnd - sourceStart < MIN_CLIP_DURATION) return null;
        return { ...clip, sourceStart };
    }
    const sourceEnd = clamp(sourceTime, clip.sourceStart + MIN_CLIP_DURATION, safeDuration);
    if (sourceEnd - clip.sourceStart < MIN_CLIP_DURATION) return null;
    return { ...clip, sourceEnd };
}

export function setClipEdgeAtSourceTime(
    clips: VideoTimelineClip[],
    clipId: string,
    edge: 'start' | 'end',
    sourceTime: number,
    sourceDuration: number,
): VideoTimelineClip[] | null {
    const index = clips.findIndex((clip) => clip.id === clipId);
    if (index < 0) return null;
    const clip = clips[index];
    if (edge === 'start' && (sourceTime < 0 || clip.sourceEnd - sourceTime < MIN_CLIP_DURATION)) return null;
    if (edge === 'end' && (sourceTime > sourceDuration || sourceTime - clip.sourceStart < MIN_CLIP_DURATION)) {
        return null;
    }
    const nextClip = applyClipTrim(clip, edge, sourceTime, sourceDuration);
    if (!nextClip) return null;
    if (nextClip.sourceStart === clip.sourceStart && nextClip.sourceEnd === clip.sourceEnd) return clips;
    const next = clips.slice();
    next[index] = nextClip;
    return next;
}

export function reorderClips(clips: VideoTimelineClip[], clipId: string, toIndex: number): VideoTimelineClip[] {
    const fromIndex = clips.findIndex((clip) => clip.id === clipId);
    if (fromIndex < 0) return clips;
    const dest = clamp(toIndex, 0, clips.length);
    if (dest === fromIndex || dest === fromIndex + 1) return clips;
    const next = clips.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(dest > fromIndex ? dest - 1 : dest, 0, moved);
    return next;
}

export function insertIndexFromTime(clips: VideoTimelineClip[], time: number): number {
    let cursor = 0;
    for (let index = 0; index < clips.length; index += 1) {
        const duration = clipDuration(clips[index]);
        if (time < cursor + duration / 2) return index;
        cursor += duration;
    }
    return clips.length;
}

const RULER_MANTISSAS = [1, 2, 5] as const;

function chooseRulerStep(
    pixelsPerSecond: number,
    minimumSpacingPixels: number,
    minimumStepSeconds: number,
    accepts?: (step: number) => boolean,
): number {
    const pps = pixelsPerSecond > 0 ? pixelsPerSecond : 1;
    for (let exp = 0; exp < 8; exp += 1) {
        const base = minimumStepSeconds * 10 ** exp;
        for (const mantissa of RULER_MANTISSAS) {
            const step = base * mantissa;
            if (step * pps >= minimumSpacingPixels && (accepts?.(step) ?? true)) return step;
        }
    }
    return minimumStepSeconds;
}

export function resolveRulerSteps(pixelsPerSecond: number): { labelStep: number; minorStep: number } {
    const pps = Number.isFinite(pixelsPerSecond) && pixelsPerSecond > 0 ? pixelsPerSecond : 1;
    const labelStep = chooseRulerStep(pps, 48, 1);
    const minorStep = chooseRulerStep(pps, 12, 0.1, (step) => {
        const ratio = labelStep / step;
        return Math.abs(ratio - Math.round(ratio)) < 1e-6;
    });
    return { labelStep, minorStep };
}

export function pickRulerStep(pixelsPerSecond: number, _duration = 0): { labelStep: number; minorStep: number } {
    return resolveRulerSteps(pixelsPerSecond);
}

export function resolveRulerDuration(
    contentSeconds: number,
    viewportEndSeconds: number,
    majorStep: number,
): number {
    const major = majorStep > 0 ? majorStep : 1;
    const needed = Math.max(contentSeconds, viewportEndSeconds, major);
    return Math.ceil(needed / major) * major;
}

export function buildRulerTicks(
    duration: number,
    labelStep: number,
    minorStep: number,
): Array<{ time: number; pct: number; major: boolean }> {
    if (!(duration > 0) || !(minorStep > 0)) return [];
    const ticks: Array<{ time: number; pct: number; major: boolean }> = [];
    const last = Math.floor(duration + 1e-6);
    for (let time = 0; time <= last; time += minorStep) {
        const pct = (time / duration) * 100;
        if (pct > 100) break;
        ticks.push({ time, pct, major: Math.abs((time / labelStep) - Math.round(time / labelStep)) < 1e-6 });
    }
    return ticks;
}
