import { describe, expect, it } from 'vitest';
import {
    ELEVENLABS_MUSIC_FAL_MODEL_ID,
    ELEVENLABS_MUSIC_FAL_OUTPUT_FORMAT,
    ELEVENLABS_MUSIC_V2_FAL_MODEL_ID,
    ELEVENLABS_MUSIC_V25_FAL_MODEL_ID,
    buildElevenlabsMusicFalPayload,
    formatElevenlabsMusicFalDisplayNameShort,
    isElevenlabsMusicFalModel,
    resolveElevenlabsMusicFalApiPath,
    resolveElevenlabsMusicFalLengthMs,
} from '../elevenlabsMusicFal';

describe('elevenlabsMusicFal', () => {
    it('identifies the canvas model ids', () => {
        expect(isElevenlabsMusicFalModel(ELEVENLABS_MUSIC_V2_FAL_MODEL_ID)).toBe(true);
        expect(isElevenlabsMusicFalModel(ELEVENLABS_MUSIC_V25_FAL_MODEL_ID)).toBe(true);
        expect(isElevenlabsMusicFalModel(ELEVENLABS_MUSIC_FAL_MODEL_ID)).toBe(true);
        expect(isElevenlabsMusicFalModel('suno-v6')).toBe(false);
        expect(resolveElevenlabsMusicFalApiPath(ELEVENLABS_MUSIC_V2_FAL_MODEL_ID)).toBe('elevenlabs/music/v2');
        expect(resolveElevenlabsMusicFalApiPath(ELEVENLABS_MUSIC_V25_FAL_MODEL_ID)).toBe('elevenlabs/music/v2.5');
        expect(formatElevenlabsMusicFalDisplayNameShort(ELEVENLABS_MUSIC_V2_FAL_MODEL_ID)).toBe('Music v2');
    });

    it('clamps length to 3s–600s and omits auto', () => {
        expect(resolveElevenlabsMusicFalLengthMs(undefined)).toBeUndefined();
        expect(resolveElevenlabsMusicFalLengthMs(0)).toBeUndefined();
        expect(resolveElevenlabsMusicFalLengthMs(1)).toBe(3000);
        expect(resolveElevenlabsMusicFalLengthMs(30)).toBe(30000);
        expect(resolveElevenlabsMusicFalLengthMs(999)).toBe(600000);
    });

    it('builds prompt payload and omits empty optional fields', () => {
        expect(buildElevenlabsMusicFalPayload({
            prompt: '  Mysterious jungle soundtrack  ',
        })).toEqual({
            prompt: 'Mysterious jungle soundtrack',
            output_format: ELEVENLABS_MUSIC_FAL_OUTPUT_FORMAT,
        });

        expect(buildElevenlabsMusicFalPayload({
            prompt: 'rainforest woodwinds',
            musicLengthSec: 60,
            forceInstrumental: true,
        })).toEqual({
            prompt: 'rainforest woodwinds',
            music_length_ms: 60000,
            force_instrumental: true,
            output_format: ELEVENLABS_MUSIC_FAL_OUTPUT_FORMAT,
        });
    });
});
