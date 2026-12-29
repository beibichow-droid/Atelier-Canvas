import { describe, expect, it } from 'vitest';
import {
    GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID,
    GEMINI_38_FLASH_TTS_FAL_DEFAULT_VOICE,
    GEMINI_38_FLASH_TTS_FAL_MODEL_ID,
    GEMINI_38_FLASH_TTS_FAL_PREVIEW_TEXT,
    buildGemini38FlashTtsFalPayload,
    formatGemini38FlashTtsFalDisplayName,
    gemini38FlashTtsFalApiPath,
    isGemini38FlashTtsFalModel,
    normalizeGemini38FlashTtsFalNodeSettings,
    resolveGemini38FlashTtsFalSpeakers,
    resolveGemini38FlashTtsFalVoice,
} from '../gemini38FlashTtsFal';

describe('gemini38FlashTtsFal', () => {
    it('identifies both canvas model ids', () => {
        expect(isGemini38FlashTtsFalModel(GEMINI_38_FLASH_TTS_FAL_MODEL_ID)).toBe(true);
        expect(isGemini38FlashTtsFalModel(GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID)).toBe(true);
        expect(isGemini38FlashTtsFalModel('gemini-3.1-flash-tts-fal')).toBe(false);
        expect(gemini38FlashTtsFalApiPath(GEMINI_38_FLASH_TTS_FAL_MODEL_ID)).toBe('google/gemini-3.8-flash-tts');
        expect(gemini38FlashTtsFalApiPath(GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID)).toBe('google/gemini-3.8-flash-lite-tts');
        expect(formatGemini38FlashTtsFalDisplayName(GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID)).toBe('Gemini 3.8 Flash Lite TTS - Fal');
    });

    it('accepts the same 30 voices and falls back to Kore', () => {
        expect(resolveGemini38FlashTtsFalVoice('zephyr')).toBe('Zephyr');
        expect(resolveGemini38FlashTtsFalVoice('male-qn-qingse')).toBe(GEMINI_38_FLASH_TTS_FAL_DEFAULT_VOICE);
    });

    it('builds a single-speaker payload without 3.1-only fields', () => {
        expect(buildGemini38FlashTtsFalPayload({
            text: '  Have a wonderful day!  ',
            voice: 'kore',
            styleInstructions: 'cheerful and friendly',
        })).toEqual({
            prompt: 'Have a wonderful day!',
            voice: 'Kore',
            style_instructions: 'cheerful and friendly',
        });
        expect(buildGemini38FlashTtsFalPayload({})).toEqual({
            prompt: GEMINI_38_FLASH_TTS_FAL_PREVIEW_TEXT,
            voice: GEMINI_38_FLASH_TTS_FAL_DEFAULT_VOICE,
        });
    });

    it('sends dialogue only when there are exactly two speakers and labeled turns', () => {
        expect(buildGemini38FlashTtsFalPayload({
            text: 'Host: 你好\nGuest: 你好啊 <laugh>',
            voice: 'Puck',
            styleInstructions: '轻松',
            speakers: [
                { speaker_id: 'Host', voice: 'Charon' },
                { speaker_id: 'Guest', voice: 'kore' },
                { speaker_id: 'Extra', voice: 'Puck' },
            ],
        })).toEqual({
            style_instructions: '轻松',
            speakers: [
                { speaker_id: 'Host', voice: 'Charon' },
                { speaker_id: 'Guest', voice: 'Kore' },
            ],
            turns: [
                { speaker_id: 'Host', text: '你好' },
                { speaker_id: 'Guest', text: '你好啊 <laugh>' },
            ],
        });
        expect(buildGemini38FlashTtsFalPayload({
            text: '没有说话人标记的整段',
            speakers: [
                { speaker_id: 'Host', voice: 'Charon' },
                { speaker_id: 'Guest', voice: 'Kore' },
            ],
        })).toEqual({
            prompt: '没有说话人标记的整段',
            voice: GEMINI_38_FLASH_TTS_FAL_DEFAULT_VOICE,
        });
        expect(resolveGemini38FlashTtsFalSpeakers([
            { speaker_id: 'Host', voice: 'Charon' },
            { speaker_id: 'host', voice: 'Puck' },
        ])).toEqual([{ speaker_id: 'Host', voice: 'Charon' }]);
    });

    it('normalizes leftover MiniMax settings onto Gemini 3.8 defaults', () => {
        const settings: Record<string, unknown> = {
            voiceId: 'male-qn-qingse',
            speechTaskMode: 'voice-clone',
            geminiTtsSpeakers: [
                { speaker_id: 'A', voice: 'Puck' },
                { speaker_id: 'B', voice: 'Kore' },
                { speaker_id: 'C', voice: 'Zephyr' },
            ],
        };
        normalizeGemini38FlashTtsFalNodeSettings(settings);
        expect(settings.voiceId).toBe('Kore');
        expect(settings.speechTaskMode).toBe('tts');
        expect(settings.geminiTtsStyleInstructions).toBe('');
        expect(settings.geminiTtsSpeakers).toEqual([
            { speaker_id: 'A', voice: 'Puck' },
            { speaker_id: 'B', voice: 'Kore' },
        ]);
    });
});
