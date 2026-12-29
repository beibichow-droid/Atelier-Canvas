import { describe, expect, it } from 'vitest';
import {
    AUDIO_BASE_NAME,
    AUDIO_BITRATE,
    ERR_NO_AUDIO_TRACK,
    buildAudioFilename,
    checkExtractPrecondition,
    clampExtractRange,
    selectAudioOutput,
    toFriendlyExtractError,
} from '../audioExtractCore';

describe('audioExtractCore', () => {
    it('prefers mp3 @ 192kbps and falls back to wav', () => {
        expect(selectAudioOutput(true)).toMatchObject({
            ext: 'mp3',
            mime: 'audio/mpeg',
            bitrate: AUDIO_BITRATE,
        });
        expect(selectAudioOutput(false)).toMatchObject({
            ext: 'wav',
            mime: 'audio/wav',
            bitrate: null,
        });
        expect(buildAudioFilename(selectAudioOutput(true))).toBe(`${AUDIO_BASE_NAME}.mp3`);
        expect(buildAudioFilename('wav')).toBe(`${AUDIO_BASE_NAME}.wav`);
    });

    it('requires a primary audio track before extract', () => {
        expect(checkExtractPrecondition(null)).toBe(ERR_NO_AUDIO_TRACK);
        expect(checkExtractPrecondition({ hasAudioTrack: false })).toBe(ERR_NO_AUDIO_TRACK);
        expect(checkExtractPrecondition({ hasAudioTrack: true })).toBeNull();
    });

    it('clamps the extract window inside the source duration', () => {
        expect(clampExtractRange(-1, 99, 10)).toEqual({ start: 0, end: 10 });
        expect(clampExtractRange(2, 5, 10)).toEqual({ start: 2, end: 5 });
        expect(clampExtractRange(9.99, 10, 10).end).toBe(10);
        expect(clampExtractRange(0, 0, 8).end).toBeGreaterThanOrEqual(0.02);
    });

    it('maps cancelled and empty-track errors to the original copy', () => {
        expect(toFriendlyExtractError({ cancelled: true })).toBe('已取消提取音频');
        expect(toFriendlyExtractError(new Error(ERR_NO_AUDIO_TRACK))).toBe(ERR_NO_AUDIO_TRACK);
        expect(toFriendlyExtractError(new Error(''))).toBe('提取音频失败');
    });
});
