import { afterEach, describe, expect, it } from 'vitest';
import {
    claimCanvasHoverPlayback,
    claimCanvasSelectedPlayback,
    isCanvasHoverDecoderBusy,
    isCanvasHoverPlaybackOwner,
    isCanvasSelectedPlaybackOwner,
    releaseCanvasHoverPlayback,
    releaseCanvasSelectedPlayback,
} from '../canvasHoverPlayback';

describe('canvasHoverPlayback', () => {
    afterEach(() => {
        releaseCanvasHoverPlayback('a');
        releaseCanvasHoverPlayback('b');
        releaseCanvasSelectedPlayback('a');
        releaseCanvasSelectedPlayback('b');
        releaseCanvasSelectedPlayback('c');
    });

    it('keeps a single decoder owner', () => {
        expect(claimCanvasHoverPlayback('a')).toBe(true);
        expect(isCanvasHoverPlaybackOwner('a')).toBe(true);
        expect(claimCanvasHoverPlayback('b')).toBe(true);
        expect(isCanvasHoverPlaybackOwner('a')).toBe(false);
        expect(isCanvasHoverPlaybackOwner('b')).toBe(true);
        expect(isCanvasHoverDecoderBusy()).toBe(true);
        releaseCanvasHoverPlayback('b');
        expect(isCanvasHoverDecoderBusy()).toBe(false);
    });

    it('limits selected playback to one owner and blocks hover on another node', () => {
        expect(claimCanvasSelectedPlayback('a')).toBe(true);
        expect(isCanvasSelectedPlaybackOwner('a')).toBe(true);
        expect(claimCanvasSelectedPlayback('b')).toBe(true);
        expect(isCanvasSelectedPlaybackOwner('a')).toBe(false);
        expect(isCanvasSelectedPlaybackOwner('b')).toBe(true);
        expect(claimCanvasHoverPlayback('c')).toBe(false);
        expect(claimCanvasHoverPlayback('b')).toBe(true);
        releaseCanvasSelectedPlayback('b');
        expect(claimCanvasHoverPlayback('c')).toBe(true);
    });
});
