import { describe, expect, it } from 'vitest';
import {
    MINIMAX_MUSIC_25_FAL_API_PATH,
    MINIMAX_MUSIC_25_FAL_MODEL_ID,
    MINIMAX_MUSIC_26_FAL_API_PATH,
    MINIMAX_MUSIC_FAL_API_PATH,
    MINIMAX_MUSIC_FAL_MODEL_ID,
    buildMinimaxMusicFalPayload,
    formatMinimaxMusicFalDisplayNameShort,
    isMinimaxMusicFalModel,
    resolveMinimaxMusicFalApiPath,
} from '../minimaxMusicFal';

const defaultAudioSetting = {
    sample_rate: 44100,
    bitrate: 256000,
    format: 'mp3',
};

describe('minimaxMusicFal', () => {
    it('identifies the canvas model ids', () => {
        expect(isMinimaxMusicFalModel(MINIMAX_MUSIC_FAL_MODEL_ID)).toBe(true);
        expect(isMinimaxMusicFalModel(MINIMAX_MUSIC_25_FAL_MODEL_ID)).toBe(true);
        expect(isMinimaxMusicFalModel('music-2.6')).toBe(false);
        expect(isMinimaxMusicFalModel('elevenlabs-music-v2.5-fal')).toBe(false);
        expect(formatMinimaxMusicFalDisplayNameShort(MINIMAX_MUSIC_FAL_MODEL_ID)).toBe('Music 2.6');
        expect(formatMinimaxMusicFalDisplayNameShort(MINIMAX_MUSIC_25_FAL_MODEL_ID)).toBe('Music 2.5');
        expect(MINIMAX_MUSIC_FAL_API_PATH).toBe(MINIMAX_MUSIC_26_FAL_API_PATH);
        expect(resolveMinimaxMusicFalApiPath(MINIMAX_MUSIC_25_FAL_MODEL_ID)).toBe(MINIMAX_MUSIC_25_FAL_API_PATH);
        expect(resolveMinimaxMusicFalApiPath(MINIMAX_MUSIC_FAL_MODEL_ID)).toBe(MINIMAX_MUSIC_26_FAL_API_PATH);
    });

    it('builds auto / custom / instrumental payloads like MiniMax music', () => {
        expect(buildMinimaxMusicFalPayload({
            prompt: '  City Pop, 80s retro, warm female vocal  ',
        })).toEqual({
            prompt: 'City Pop, 80s retro, warm female vocal',
            lyrics_optimizer: true,
            audio_setting: defaultAudioSetting,
        });

        expect(buildMinimaxMusicFalPayload({
            prompt: 'City Pop, 80s retro, groovy synth bass',
            lyrics: '[verse]\nStreetlights flicker\n[chorus]\nWandering',
        })).toEqual({
            prompt: 'City Pop, 80s retro, groovy synth bass',
            lyrics: '[verse]\nStreetlights flicker\n[chorus]\nWandering',
            lyrics_optimizer: false,
            audio_setting: defaultAudioSetting,
        });

        expect(buildMinimaxMusicFalPayload({
            prompt: 'lofi rain jazz piano',
            isInstrumental: true,
            lyrics: 'should be dropped',
        })).toEqual({
            prompt: 'lofi rain jazz piano',
            is_instrumental: true,
            lyrics_optimizer: false,
            audio_setting: defaultAudioSetting,
        });
    });
});
