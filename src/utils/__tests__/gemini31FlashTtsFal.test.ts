import { describe, expect, it } from 'vitest';
import {
    GEMINI_31_FLASH_TTS_FAL_DEFAULT_FORMAT,
    GEMINI_31_FLASH_TTS_FAL_DEFAULT_LANGUAGE,
    GEMINI_31_FLASH_TTS_FAL_DEFAULT_TEMPERATURE,
    GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE,
    GEMINI_31_FLASH_TTS_FAL_MODEL_ID,
    GEMINI_31_FLASH_TTS_FAL_PREVIEW_TEXT,
    buildGemini31FlashTtsFalPayload,
    gemini31FlashTtsFalFileExt,
    isGemini31FlashTtsFalModel,
    normalizeGemini31FlashTtsFalNodeSettings,
    resolveGemini31FlashTtsFalFormat,
    resolveGemini31FlashTtsFalLanguage,
    resolveGemini31FlashTtsFalSpeakers,
    resolveGemini31FlashTtsFalTemperature,
    resolveGemini31FlashTtsFalVoice,
} from '../gemini31FlashTtsFal';

describe('gemini31FlashTtsFal', () => {
    it('identifies the canvas model id', () => {
        expect(isGemini31FlashTtsFalModel(GEMINI_31_FLASH_TTS_FAL_MODEL_ID)).toBe(true);
        expect(isGemini31FlashTtsFalModel('qwen-audio-3-tts-fal')).toBe(false);
        expect(isGemini31FlashTtsFalModel('speech-2.6-hd')).toBe(false);
    });

    it('accepts built-in voices and falls back to Kore', () => {
        expect(resolveGemini31FlashTtsFalVoice('Kore')).toBe('Kore');
        expect(resolveGemini31FlashTtsFalVoice('puck')).toBe('Puck');
        expect(resolveGemini31FlashTtsFalVoice('male-qn-qingse')).toBe(GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE);
        expect(resolveGemini31FlashTtsFalVoice('')).toBe(GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE);
    });

    it('accepts Fal language codes and falls back to Auto', () => {
        expect(resolveGemini31FlashTtsFalLanguage('English (US)')).toBe('English (US)');
        expect(resolveGemini31FlashTtsFalLanguage('chinese mandarin (china)')).toBe('Chinese Mandarin (China)');
        expect(resolveGemini31FlashTtsFalLanguage('zh')).toBe(GEMINI_31_FLASH_TTS_FAL_DEFAULT_LANGUAGE);
        expect(resolveGemini31FlashTtsFalLanguage('')).toBe(GEMINI_31_FLASH_TTS_FAL_DEFAULT_LANGUAGE);
    });

    it('normalizes leftover MiniMax settings onto Gemini defaults', () => {
        const settings: Record<string, unknown> = {
            voiceId: 'male-qn-qingse',
            speechTaskMode: 'voice-clone',
            geminiTtsLanguage: 'zh',
            geminiTtsTemperature: 'fast',
            geminiTtsOutputFormat: 'aac',
        };
        normalizeGemini31FlashTtsFalNodeSettings(settings);
        expect(settings).toEqual({
            voiceId: GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE,
            speechTaskMode: 'tts',
            geminiTtsLanguage: GEMINI_31_FLASH_TTS_FAL_DEFAULT_LANGUAGE,
            geminiTtsStyleInstructions: '',
            geminiTtsTemperature: GEMINI_31_FLASH_TTS_FAL_DEFAULT_TEMPERATURE,
            geminiTtsOutputFormat: GEMINI_31_FLASH_TTS_FAL_DEFAULT_FORMAT,
            geminiTtsSpeakers: [],
        });
    });

    it('builds tts payload for fal-ai/gemini-3.1-flash-tts', () => {
        expect(buildGemini31FlashTtsFalPayload({
            text: '  Hello on fal.  ',
            voice: 'zephyr',
            language: 'english (us)',
            styleInstructions: 'Speak warmly',
            temperature: 0.8,
            outputFormat: 'wav',
        })).toEqual({
            prompt: 'Hello on fal.',
            voice: 'Zephyr',
            language_code: 'English (US)',
            style_instructions: 'Speak warmly',
            temperature: 0.8,
            output_format: 'wav',
        });
        expect(buildGemini31FlashTtsFalPayload({})).toEqual({
            prompt: GEMINI_31_FLASH_TTS_FAL_PREVIEW_TEXT,
            voice: GEMINI_31_FLASH_TTS_FAL_DEFAULT_VOICE,
            temperature: GEMINI_31_FLASH_TTS_FAL_DEFAULT_TEMPERATURE,
            output_format: GEMINI_31_FLASH_TTS_FAL_DEFAULT_FORMAT,
        });
    });

    it('omits voice when speakers are set', () => {
        expect(buildGemini31FlashTtsFalPayload({
            text: 'Host: Hello\nDrChen: Hi',
            voice: 'Kore',
            speakers: [
                { speaker_id: 'Host', voice: 'Charon' },
                { speaker_id: 'DrChen', voice: 'kore' },
                { speaker_id: '', voice: 'Puck' },
            ],
        })).toEqual({
            prompt: 'Host: Hello\nDrChen: Hi',
            speakers: [
                { speaker_id: 'Host', voice: 'Charon' },
                { speaker_id: 'DrChen', voice: 'Kore' },
            ],
            temperature: GEMINI_31_FLASH_TTS_FAL_DEFAULT_TEMPERATURE,
            output_format: GEMINI_31_FLASH_TTS_FAL_DEFAULT_FORMAT,
        });
        expect(resolveGemini31FlashTtsFalSpeakers('nope')).toEqual([]);
        expect(resolveGemini31FlashTtsFalFormat('ogg')).toBe('ogg_opus');
        expect(resolveGemini31FlashTtsFalTemperature(-1)).toBe(0);
        expect(resolveGemini31FlashTtsFalTemperature(3)).toBe(2);
        expect(gemini31FlashTtsFalFileExt('ogg_opus')).toBe('ogg');
        expect(gemini31FlashTtsFalFileExt('wav')).toBe('wav');
    });
});
