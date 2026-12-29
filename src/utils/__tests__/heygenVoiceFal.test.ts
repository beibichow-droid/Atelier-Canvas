import { describe, expect, it } from 'vitest';
import {
    HEYGEN_VOICE_FAL_DEFAULT_EXPRESSIVENESS,
    HEYGEN_VOICE_FAL_DEFAULT_LANGUAGE,
    HEYGEN_VOICE_FAL_DEFAULT_VOICE,
    HEYGEN_VOICE_FAL_MODEL_ID,
    HEYGEN_VOICE_FAL_PREVIEW_TEXT,
    HEYGEN_VOICE_TURBO_FAL_MODEL_ID,
    buildHeygenVoiceFalPayload,
    heygenVoiceFalApiPath,
    isHeygenVoiceFalModel,
    normalizeHeygenVoiceFalNodeSettings,
    resolveHeygenVoiceFalExpressiveness,
    resolveHeygenVoiceFalLanguage,
    resolveHeygenVoiceFalVoice,
} from '../heygenVoiceFal';

describe('heygenVoiceFal', () => {
    it('identifies both canvas model ids', () => {
        expect(isHeygenVoiceFalModel(HEYGEN_VOICE_FAL_MODEL_ID)).toBe(true);
        expect(isHeygenVoiceFalModel(HEYGEN_VOICE_TURBO_FAL_MODEL_ID)).toBe(true);
        expect(isHeygenVoiceFalModel('qwen-audio-3-tts-fal')).toBe(false);
        expect(heygenVoiceFalApiPath(HEYGEN_VOICE_FAL_MODEL_ID)).toBe('heygen/heygen-voice');
        expect(heygenVoiceFalApiPath(HEYGEN_VOICE_TURBO_FAL_MODEL_ID)).toBe('heygen/heygen-voice/turbo');
    });

    it('accepts library voices and falls back to Jonah', () => {
        expect(resolveHeygenVoiceFalVoice('Nadine')).toBe('Nadine');
        expect(resolveHeygenVoiceFalVoice('sabrina')).toBe('Sabrina');
        expect(resolveHeygenVoiceFalVoice('male-qn-qingse')).toBe(HEYGEN_VOICE_FAL_DEFAULT_VOICE);
    });

    it('accepts language codes and falls back to auto', () => {
        expect(resolveHeygenVoiceFalLanguage('zh')).toBe('zh');
        expect(resolveHeygenVoiceFalLanguage('EN')).toBe('en');
        expect(resolveHeygenVoiceFalLanguage('Chinese')).toBe(HEYGEN_VOICE_FAL_DEFAULT_LANGUAGE);
        expect(resolveHeygenVoiceFalLanguage('')).toBe(HEYGEN_VOICE_FAL_DEFAULT_LANGUAGE);
    });

    it('clamps expressiveness to 0–1', () => {
        expect(resolveHeygenVoiceFalExpressiveness(0.4)).toBe(0.4);
        expect(resolveHeygenVoiceFalExpressiveness(2)).toBe(1);
        expect(resolveHeygenVoiceFalExpressiveness(-1)).toBe(0);
        expect(resolveHeygenVoiceFalExpressiveness('')).toBe(HEYGEN_VOICE_FAL_DEFAULT_EXPRESSIVENESS);
    });

    it('normalizes leftover MiniMax settings onto HeyGen defaults', () => {
        const settings: Record<string, unknown> = {
            voiceId: 'male-qn-qingse',
            speechTaskMode: 'voice-clone',
            heygenVoiceLanguage: 'zh-CN',
            heygenExpressiveness: 3,
        };
        normalizeHeygenVoiceFalNodeSettings(settings);
        expect(settings).toEqual({
            voiceId: HEYGEN_VOICE_FAL_DEFAULT_VOICE,
            speechTaskMode: 'tts',
            heygenVoiceLanguage: HEYGEN_VOICE_FAL_DEFAULT_LANGUAGE,
            heygenExpressiveness: 1,
        });
    });

    it('builds tts payload and drops voice when a reference clip is set', () => {
        expect(buildHeygenVoiceFalPayload({
            text: '  Hello on fal.  ',
            voice: 'nadine',
            language: 'en',
            expressiveness: 0.5,
        })).toEqual({
            text: 'Hello on fal.',
            voice: 'Nadine',
            language: 'en',
            expressiveness_boost: 0.5,
        });
        expect(buildHeygenVoiceFalPayload({
            referenceAudioUrl: ' https://cdn.example/ref.wav ',
        })).toEqual({
            text: HEYGEN_VOICE_FAL_PREVIEW_TEXT,
            expressiveness_boost: 1,
            reference_audio_url: 'https://cdn.example/ref.wav',
        });
    });
});
