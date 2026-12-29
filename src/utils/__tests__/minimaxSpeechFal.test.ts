import { describe, expect, it } from 'vitest';
import {
    MINIMAX_SPEECH_02_HD_FAL_MODEL_ID,
    MINIMAX_SPEECH_26_HD_FAL_MODEL_ID,
    MINIMAX_SPEECH_26_TURBO_FAL_MODEL_ID,
    MINIMAX_SPEECH_28_HD_FAL_MODEL_ID,
    MINIMAX_SPEECH_FAL_DEFAULT_VOICE,
    MINIMAX_VOICE_CLONE_FAL_MODEL_ID,
    MINIMAX_VOICE_DESIGN_FAL_DEFAULT_PREVIEW,
    MINIMAX_VOICE_DESIGN_FAL_MODEL_ID,
    buildMinimaxSpeechFalClonePayload,
    buildMinimaxSpeechFalDesignPayload,
    buildMinimaxSpeechFalTtsPayload,
    isMinimaxSpeechFalCloneModel,
    isMinimaxSpeechFalDesignModel,
    isMinimaxSpeechFalModel,
    isMinimaxSpeechFalTtsModel,
    minimaxSpeechFalUsesPromptField,
    normalizeMinimaxSpeechFalNodeSettings,
    resolveMinimaxSpeechFalEmotion,
    resolveMinimaxSpeechFalTaskMode,
    resolveMinimaxSpeechFalVoice,
} from '../minimaxSpeechFal';

describe('minimaxSpeechFal', () => {
    it('identifies canvas model ids', () => {
        expect(isMinimaxSpeechFalModel(MINIMAX_SPEECH_26_HD_FAL_MODEL_ID)).toBe(true);
        expect(isMinimaxSpeechFalTtsModel(MINIMAX_SPEECH_02_HD_FAL_MODEL_ID)).toBe(true);
        expect(isMinimaxSpeechFalCloneModel(MINIMAX_VOICE_CLONE_FAL_MODEL_ID)).toBe(true);
        expect(isMinimaxSpeechFalDesignModel(MINIMAX_VOICE_DESIGN_FAL_MODEL_ID)).toBe(true);
        expect(isMinimaxSpeechFalModel('speech-2.6-hd')).toBe(false);
        expect(isMinimaxSpeechFalTtsModel(MINIMAX_VOICE_CLONE_FAL_MODEL_ID)).toBe(false);
        expect(minimaxSpeechFalUsesPromptField(MINIMAX_SPEECH_26_HD_FAL_MODEL_ID)).toBe(true);
        expect(minimaxSpeechFalUsesPromptField(MINIMAX_SPEECH_02_HD_FAL_MODEL_ID)).toBe(false);
    });

    it('keeps official MiniMax and Fal system voices, falls back otherwise', () => {
        expect(resolveMinimaxSpeechFalVoice('male-qn-qingse')).toBe('male-qn-qingse');
        expect(resolveMinimaxSpeechFalVoice('wise_woman')).toBe('Wise_Woman');
        expect(resolveMinimaxSpeechFalVoice('vcloneabc123')).toBe('vcloneabc123');
        expect(resolveMinimaxSpeechFalVoice('Kore')).toBe(MINIMAX_SPEECH_FAL_DEFAULT_VOICE);
        expect(resolveMinimaxSpeechFalVoice('')).toBe(MINIMAX_SPEECH_FAL_DEFAULT_VOICE);
        expect(resolveMinimaxSpeechFalEmotion('calm')).toBe('neutral');
        expect(resolveMinimaxSpeechFalEmotion('whisper')).toBeUndefined();
        expect(resolveMinimaxSpeechFalEmotion('happy')).toBe('happy');
    });

    it('locks clone / design models onto their task modes', () => {
        expect(resolveMinimaxSpeechFalTaskMode(MINIMAX_VOICE_CLONE_FAL_MODEL_ID, 'tts')).toBe('voice-clone');
        expect(resolveMinimaxSpeechFalTaskMode(MINIMAX_VOICE_DESIGN_FAL_MODEL_ID, 'tts')).toBe('voice-design');
        expect(resolveMinimaxSpeechFalTaskMode(MINIMAX_SPEECH_26_HD_FAL_MODEL_ID, 'voice-design')).toBe('voice-design');
        expect(resolveMinimaxSpeechFalTaskMode(MINIMAX_SPEECH_26_HD_FAL_MODEL_ID, 'voice-clone')).toBe('voice-clone');
        expect(resolveMinimaxSpeechFalTaskMode(MINIMAX_SPEECH_26_HD_FAL_MODEL_ID, 'tts')).toBe('tts');
    });

    it('normalizes leftover Gemini / official settings onto Fal defaults', () => {
        const settings: Record<string, unknown> = {
            model: MINIMAX_SPEECH_26_HD_FAL_MODEL_ID,
            voiceId: 'Kore',
            speechTaskMode: 'voice-clone',
            speechSpeed: 3,
            speechVol: 0,
            speechPitch: 40,
            emotion: 'whisper',
        };
        normalizeMinimaxSpeechFalNodeSettings(settings);
        expect(settings.voiceId).toBe(MINIMAX_SPEECH_FAL_DEFAULT_VOICE);
        expect(settings.speechTaskMode).toBe('voice-clone');
        expect(settings.speechSpeed).toBe(2);
        expect(settings.speechVol).toBe(0.01);
        expect(settings.speechPitch).toBe(12);
        expect(settings.emotion).toBe('whisper');
        expect(settings.speechDesignPreviewText).toBe(MINIMAX_VOICE_DESIGN_FAL_DEFAULT_PREVIEW);
    });

    it('builds tts / clone / design payloads', () => {
        expect(buildMinimaxSpeechFalTtsPayload({
            modelId: MINIMAX_SPEECH_02_HD_FAL_MODEL_ID,
            text: '  Hello on fal.  ',
            voice: 'male-qn-qingse',
            emotion: 'calm',
            languageBoost: 'chinese',
        })).toEqual({
            text: 'Hello on fal.',
            voice_setting: {
                voice_id: 'male-qn-qingse',
                speed: 1,
                vol: 1,
                pitch: 0,
                emotion: 'neutral',
            },
            audio_setting: {
                sample_rate: 32000,
                bitrate: 128000,
                format: 'mp3',
                channel: 1,
            },
            output_format: 'url',
            language_boost: 'Chinese',
        });

        expect(buildMinimaxSpeechFalTtsPayload({
            modelId: MINIMAX_SPEECH_28_HD_FAL_MODEL_ID,
            text: 'Speech 2.8 <#0.1#> (laughs)',
        }).prompt).toBe('Speech 2.8 <#0.1#> (laughs)');

        expect(buildMinimaxSpeechFalClonePayload({
            modelId: MINIMAX_SPEECH_26_TURBO_FAL_MODEL_ID,
            audioUrl: 'https://example.com/voice.wav',
            text: 'preview',
            noiseReduction: true,
        })).toEqual({
            audio_url: 'https://example.com/voice.wav',
            noise_reduction: true,
            need_volume_normalization: false,
            model: 'speech-02-turbo',
            text: 'preview',
        });

        expect(buildMinimaxSpeechFalDesignPayload({
            prompt: 'bubbly pop star',
        })).toEqual({
            prompt: 'bubbly pop star',
            preview_text: MINIMAX_VOICE_DESIGN_FAL_DEFAULT_PREVIEW,
        });
    });
});
