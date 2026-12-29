import type { CharacterAnimationClip } from './types';

export interface CharacterAnimationSample {
    clip: CharacterAnimationClip;
    timeSeconds: number;
    speed: number;
}

const sourceSpanOf = (clip: CharacterAnimationClip) => Math.max(0.001, clip.sourceDurationSeconds);
const sourceStartOf = (clip: CharacterAnimationClip) => Math.max(0, clip.sourceStartSeconds ?? 0);

export const clipContainsPlayhead = (clip: CharacterAnimationClip, frame: number) => {
    const start = clip.startFrame;
    const end = start + Math.max(1, clip.durationFrames);
    return frame > start && frame < end;
};

/** 播放头压在该角色的哪条动画上（重叠时取最后开始的一条）。 */
export const findCharacterAnimationClipAtPlayhead = (
    clips: CharacterAnimationClip[],
    objectId: string,
    frame: number,
): CharacterAnimationClip | null => {
    const hits = clips.filter((clip) => clip.objectId === objectId && clipContainsPlayhead(clip, frame));
    if (!hits.length) return null;
    return [...hits].sort((a, b) => (b.startFrame - a.startFrame) || b.id.localeCompare(a.id))[0] ?? null;
};

/**
 * 在播放头切开一条动画片段，不改角色图层。
 * 左半段保留原 id；右半段用 newId，并从切开处继续播源动画。
 */
export const splitCharacterAnimationClipAt = (
    clips: CharacterAnimationClip[],
    clipId: string,
    frame: number,
    newId: string,
): CharacterAnimationClip[] | null => {
    const clip = clips.find((item) => item.id === clipId);
    if (!clip || !clipContainsPlayhead(clip, frame)) return null;
    const durationFrames = Math.max(1, clip.durationFrames);
    const leftFrames = frame - clip.startFrame;
    const rightFrames = clip.startFrame + durationFrames - frame;
    if (leftFrames < 1 || rightFrames < 1) return null;
    const t = leftFrames / durationFrames;
    const sourceStart = sourceStartOf(clip);
    const sourceSpan = sourceSpanOf(clip);
    const leftSource = sourceSpan * t;
    const rightSource = sourceSpan * (1 - t);
    const left: CharacterAnimationClip = {
        ...clip,
        durationFrames: leftFrames,
        sourceDurationSeconds: leftSource,
        sourceStartSeconds: sourceStart,
    };
    const right: CharacterAnimationClip = {
        ...clip,
        id: newId,
        startFrame: frame,
        durationFrames: rightFrames,
        sourceDurationSeconds: rightSource,
        sourceStartSeconds: sourceStart + leftSource,
    };
    return clips.flatMap((item) => (item.id === clipId ? [left, right] : [item]));
};

/**
 * AE 式动画片段采样：同一角色以最后开始的片段为准。
 * 循环片段按拉伸后的片段长度循环，单次片段结束后保持最后一帧。
 */
export const sampleCharacterAnimation = (
    clips: CharacterAnimationClip[],
    objectId: string,
    frame: number,
    fps: number,
): CharacterAnimationSample | null => {
    const active = clips
        .filter((clip) => clip.objectId === objectId && clip.startFrame <= frame)
        .sort((a, b) => (b.startFrame - a.startFrame) || b.id.localeCompare(a.id))[0];
    if (!active) return null;
    const durationFrames = Math.max(1, active.durationFrames);
    const elapsedFrames = Math.max(0, frame - active.startFrame);
    const localFrames = active.mode === 'loop'
        ? elapsedFrames % durationFrames
        : Math.min(durationFrames, elapsedFrames);
    const sourceSpan = sourceSpanOf(active);
    return {
        clip: active,
        timeSeconds: sourceStartOf(active) + (localFrames / durationFrames) * sourceSpan,
        speed: (sourceSpan * Math.max(1, fps)) / durationFrames,
    };
};
