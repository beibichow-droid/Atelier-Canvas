import type { Director3DPersistedState } from '../director3d/director3dPersistence';
import { cameraAtFrame } from '../director3d/sceneVisibility';
import type { CameraKeyframe, CameraObject, DirectorTimeline } from '../director3d/types';

/** 时间线上的一段镜头：播放时这段时间由该机位取景（与 cameraAtFrame 的“上层优先”一致）。 */
export interface PrevisShotSegment {
    key: string;
    cameraId: string;
    name: string;
    /** 含 */
    startFrame: number;
    /** 不含 */
    endFrame: number;
    index: number;
}

export const DEFAULT_TIMELINE: DirectorTimeline = { fps: 24, durationSeconds: 15, loop: false, interpolation: 'linear', keyframes: [], objectKeyframes: [], characterAnimationClips: [] };

export const timelineOf = (scene: Pick<Director3DPersistedState, 'timeline'>): DirectorTimeline => scene.timeline ?? DEFAULT_TIMELINE;

export const totalFramesOf = (timeline: DirectorTimeline) =>
    Math.max(1, Math.round((timeline.durationSeconds || 15) * (timeline.fps || 24)));

/** 按帧求出实际播放的机位，再把相邻同机位合并成镜头段。 */
export function buildShotSegments(objects: Director3DPersistedState['objects'], totalFrames: number): PrevisShotSegment[] {
    const segments: PrevisShotSegment[] = [];
    let current: PrevisShotSegment | null = null;
    for (let frame = 0; frame < totalFrames; frame += 1) {
        const camera = cameraAtFrame(objects, frame, totalFrames);
        if (current && camera?.id === current.cameraId) { current.endFrame = frame + 1; continue; }
        current = camera ? { key: `${camera.id}:${frame}`, cameraId: camera.id, name: camera.name, startFrame: frame, endFrame: frame + 1, index: segments.length } : null;
        if (current) segments.push(current);
    }
    return segments;
}

export const segmentAtFrame = (segments: PrevisShotSegment[], frame: number) =>
    segments.find(s => frame >= s.startFrame && frame < s.endFrame) ?? segments[segments.length - 1] ?? null;

/** 某段镜头里属于该机位的关键帧（时间线“镜头关键帧”行）。 */
export function segmentKeyframes(timeline: DirectorTimeline, segment: PrevisShotSegment): CameraKeyframe[] {
    return (timeline.keyframes ?? []).filter(k => k.cameraId === segment.cameraId && k.frame >= segment.startFrame && k.frame <= segment.endFrame);
}

/** 缩略图采样时刻：按片段宽度自适应 1–8 帧，取每格中点。 */
export function thumbnailFrames(segment: PrevisShotSegment, widthPx: number, cellPx = 96): number[] {
    const count = Math.max(1, Math.min(8, Math.round(widthPx / cellPx)));
    const span = segment.endFrame - segment.startFrame;
    return Array.from({ length: count }, (_, i) => Math.min(segment.endFrame - 1, Math.round(segment.startFrame + span * (i + 0.5) / count)));
}

export const formatTimecode = (frame: number, fps: number) => {
    const total = Math.max(0, frame / Math.max(1, fps));
    const minutes = Math.floor(total / 60);
    const seconds = Math.floor(total % 60);
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

/** 刻度间隔（秒）：保证相邻刻度至少相隔 minGapPx。 */
export function rulerStepSeconds(pxPerSecond: number, minGapPx = 56) {
    return [0.5, 1, 2, 5, 10, 15, 30, 60].find(step => step * pxPerSecond >= minGapPx) ?? 60;
}

export const camerasOf = (objects: Director3DPersistedState['objects']) =>
    objects.filter((o): o is CameraObject => o.kind === 'camera');

/** 镜头最短 6 帧，拖动边界不会把相邻镜头挤没。 */
export const MIN_SHOT_FRAMES = 6;
export const MAX_TIMELINE_SECONDS = 180;

/** 拖动边界时允许的帧范围：中间边界在两侧镜头之间移动；最后一段的出点可以延长到 180 秒。 */
export function shotEdgeLimits(segments: PrevisShotSegment[], index: number, edge: 'start' | 'end', fps: number): { min: number; max: number } | null {
    const segment = segments[index];
    if (!segment) return null;
    if (edge === 'start') {
        const previous = segments[index - 1];
        if (!previous) return null;
        return { min: previous.startFrame + MIN_SHOT_FRAMES, max: segment.endFrame - MIN_SHOT_FRAMES };
    }
    const next = segments[index + 1];
    return { min: segment.startFrame + MIN_SHOT_FRAMES, max: next ? next.endFrame - MIN_SHOT_FRAMES : Math.round(MAX_TIMELINE_SECONDS * fps) };
}

const setCameraSpan = (camera: CameraObject, inFrame: number, outFrame: number): CameraObject =>
    ({ ...camera, inFrame, outFrame, clips: undefined });

/**
 * 拖动镜头边界（剪辑里的“滚动剪辑”）：两段相邻镜头共用的切点一起移动；拖最后一段的出点则改总时长。
 * 两侧机位的入出点都显式写入，避免“上层优先 / 空档沿用上一段”规则让改动看不出来。
 */
export function applyShotEdge(scene: Director3DPersistedState, segments: PrevisShotSegment[], index: number, edge: 'start' | 'end', frame: number): Director3DPersistedState {
    const timeline = timelineOf(scene);
    const fps = timeline.fps || 24;
    const limits = shotEdgeLimits(segments, index, edge, fps);
    if (!limits || limits.min > limits.max) return scene;
    const cut = Math.max(limits.min, Math.min(limits.max, Math.round(frame)));
    const leftIndex = edge === 'start' ? index - 1 : index;
    const left = segments[leftIndex];
    const right = segments[leftIndex + 1];
    const spans = new Map<string, [number, number]>([[left.cameraId, [left.startFrame, cut]]]);
    if (right) spans.set(right.cameraId, [cut, right.endFrame]);
    // 同一个机位如果在两侧都出现（中间没有别的机位），合并为一段，不需要改动。
    if (right && right.cameraId === left.cameraId) return scene;
    const objects = scene.objects.map(o => {
        const span = o.kind === 'camera' ? spans.get(o.id) : undefined;
        return span ? setCameraSpan(o as CameraObject, span[0], span[1]) : o;
    });
    const durationSeconds = right ? timeline.durationSeconds : Math.round((cut / fps) * 100) / 100;
    return { ...scene, objects, timeline: { ...timeline, durationSeconds } };
}
