import { describe, expect, it } from 'vitest';
import { sampleCharacterAnimation, splitCharacterAnimationClipAt } from './characterAnimationTimeline';
import type { CharacterAnimationClip } from './types';

const clip = (patch: Partial<CharacterAnimationClip> = {}): CharacterAnimationClip => ({
    id: 'clip-a',
    objectId: 'character-a',
    animationId: 'dance',
    name: '舞蹈',
    startFrame: 12,
    durationFrames: 24,
    sourceDurationSeconds: 1,
    mode: 'once',
    ...patch,
});

describe('character animation timeline sampling', () => {
    it('time-stretches a once clip and holds its final pose', () => {
        expect(sampleCharacterAnimation([clip()], 'character-a', 24, 24)?.timeSeconds).toBeCloseTo(0.5);
        expect(sampleCharacterAnimation([clip()], 'character-a', 60, 24)?.timeSeconds).toBeCloseTo(1);
    });

    it('loops using the stretched clip duration', () => {
        const looping = clip({ mode: 'loop', durationFrames: 48 });
        expect(sampleCharacterAnimation([looping], 'character-a', 36, 24)?.timeSeconds).toBeCloseTo(0.5);
        expect(sampleCharacterAnimation([looping], 'character-a', 60, 24)?.timeSeconds).toBeCloseTo(0);
    });

    it('lets the most recently started clip override earlier clips', () => {
        const later = clip({ id: 'clip-b', animationId: 'walk', startFrame: 30 });
        expect(sampleCharacterAnimation([clip(), later], 'character-a', 31, 24)?.clip.id).toBe('clip-b');
    });

    it('continues from sourceStartSeconds after a split', () => {
        const left = clip({ durationFrames: 12, sourceDurationSeconds: 0.5, sourceStartSeconds: 0 });
        const right = clip({ id: 'clip-b', startFrame: 24, durationFrames: 12, sourceDurationSeconds: 0.5, sourceStartSeconds: 0.5 });
        expect(sampleCharacterAnimation([left, right], 'character-a', 24, 24)?.timeSeconds).toBeCloseTo(0.5);
        expect(sampleCharacterAnimation([left, right], 'character-a', 36, 24)?.timeSeconds).toBeCloseTo(1);
    });
});

describe('character animation clip split', () => {
    it('cuts one clip into two sequential source halves without changing others', () => {
        const source = clip({ startFrame: 10, durationFrames: 20, sourceDurationSeconds: 2 });
        const other = clip({ id: 'other', objectId: 'character-b', startFrame: 0, durationFrames: 8 });
        const next = splitCharacterAnimationClipAt([source, other], source.id, 20, 'clip-right');
        expect(next).not.toBeNull();
        expect(next).toHaveLength(3);
        expect(next?.[0]).toMatchObject({ id: 'clip-a', startFrame: 10, durationFrames: 10, sourceDurationSeconds: 1, sourceStartSeconds: 0 });
        expect(next?.[1]).toMatchObject({ id: 'clip-right', startFrame: 20, durationFrames: 10, sourceDurationSeconds: 1, sourceStartSeconds: 1 });
        expect(next?.[2].id).toBe('other');
    });

    it('does not split at the clip edges', () => {
        expect(splitCharacterAnimationClipAt([clip()], 'clip-a', 12, 'right')).toBeNull();
        expect(splitCharacterAnimationClipAt([clip()], 'clip-a', 36, 'right')).toBeNull();
    });
});
