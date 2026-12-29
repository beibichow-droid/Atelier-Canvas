import { describe, expect, it } from 'vitest';
import {
    QWEN_AUDIO_3_TTS_FAL_DEFAULT_LANGUAGE,
    QWEN_AUDIO_3_TTS_FAL_DEFAULT_VOICE,
    QWEN_AUDIO_3_TTS_FAL_MODEL_ID,
    QWEN_AUDIO_3_TTS_FAL_PREVIEW_TEXT,
    buildQwenAudio3TtsFalPayload,
    isQwenAudio3TtsFalModel,
    normalizeQwenAudio3TtsFalNodeSettings,
    resolveQwenAudio3TtsFalLanguage,
    resolveQwenAudio3TtsFalVoice,
} from '../qwenAudio3TtsFal';

describe('qwenAudio3TtsFal', () => {
    it('identifies the canvas model id', () => {
        expect(isQwenAudio3TtsFalModel(QWEN_AUDIO_3_TTS_FAL_MODEL_ID)).toBe(true);
        expect(isQwenAudio3TtsFalModel('grok-voice-fal')).toBe(false);
        expect(isQwenAudio3TtsFalModel('speech-2.6-hd')).toBe(false);
    });

    it('accepts built-in voices and falls back to Cherry', () => {
        expect(resolveQwenAudio3TtsFalVoice('Cherry')).toBe('Cherry');
        expect(resolveQwenAudio3TtsFalVoice('kiki')).toBe('Kiki');
        expect(resolveQwenAudio3TtsFalVoice('male-qn-qingse')).toBe(QWEN_AUDIO_3_TTS_FAL_DEFAULT_VOICE);
        expect(resolveQwenAudio3TtsFalVoice('')).toBe(QWEN_AUDIO_3_TTS_FAL_DEFAULT_VOICE);
    });

    it('accepts built-in languages and falls back to Auto', () => {
        expect(resolveQwenAudio3TtsFalLanguage('English')).toBe('English');
        expect(resolveQwenAudio3TtsFalLanguage('chinese')).toBe('Chinese');
        expect(resolveQwenAudio3TtsFalLanguage('zh')).toBe(QWEN_AUDIO_3_TTS_FAL_DEFAULT_LANGUAGE);
        expect(resolveQwenAudio3TtsFalLanguage('')).toBe(QWEN_AUDIO_3_TTS_FAL_DEFAULT_LANGUAGE);
    });

    it('normalizes leftover MiniMax settings onto Qwen defaults', () => {
        const settings: Record<string, unknown> = {
            voiceId: 'male-qn-qingse',
            speechTaskMode: 'voice-clone',
            qwenTtsLanguage: 'zh',
        };
        normalizeQwenAudio3TtsFalNodeSettings(settings);
        expect(settings).toEqual({
            voiceId: QWEN_AUDIO_3_TTS_FAL_DEFAULT_VOICE,
            speechTaskMode: 'tts',
            qwenTtsLanguage: QWEN_AUDIO_3_TTS_FAL_DEFAULT_LANGUAGE,
        });
    });

    it('builds tts payload for fal alibaba/qwen-audio-3-tts', () => {
        expect(buildQwenAudio3TtsFalPayload({
            text: '  Hello on fal.  ',
            voice: 'serena',
            language: 'english',
        })).toEqual({
            text: 'Hello on fal.',
            voice: 'Serena',
            language: 'English',
        });
        expect(buildQwenAudio3TtsFalPayload({})).toEqual({
            text: QWEN_AUDIO_3_TTS_FAL_PREVIEW_TEXT,
            voice: QWEN_AUDIO_3_TTS_FAL_DEFAULT_VOICE,
            language: QWEN_AUDIO_3_TTS_FAL_DEFAULT_LANGUAGE,
        });
    });
});

describe('qwenAudio 3.1 tts fal (plus / flash)', () => {
    it('recognizes both 3.1 variants as Qwen TTS Fal models', async () => {
        const m = await import('../qwenAudio3TtsFal');
        expect(m.isQwenAudio3TtsFalModel(m.QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID)).toBe(true);
        expect(m.isQwenAudio3TtsFalModel(m.QWEN_AUDIO_31_TTS_FLASH_FAL_MODEL_ID)).toBe(true);
        expect(m.getQwenAudio3TtsFalApiPath(m.QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID)).toBe('alibaba/qwen-audio-3.1-tts/plus');
        expect(m.getQwenAudio3TtsFalApiPath(m.QWEN_AUDIO_31_TTS_FLASH_FAL_MODEL_ID)).toBe('alibaba/qwen-audio-3.1-tts/flash');
        expect(m.getQwenAudio3TtsFalApiPath(m.QWEN_AUDIO_3_TTS_FAL_MODEL_ID)).toBe('alibaba/qwen-audio-3-tts');
    });

    it('limits Plus to its four system voices and Flash to its larger list', async () => {
        const m = await import('../qwenAudio3TtsFal');
        const plus = m.QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID;
        const flash = m.QWEN_AUDIO_31_TTS_FLASH_FAL_MODEL_ID;
        expect(m.getQwenAudio3TtsFalVoiceOptions(plus)).toHaveLength(4);
        expect(m.getQwenAudio3TtsFalVoiceOptions(flash)).toHaveLength(84);
        expect(m.resolveQwenAudio3TtsFalVoice('Emily_v3.1', plus)).toBe('longanhuan_v3.1');
        expect(m.resolveQwenAudio3TtsFalVoice('emily_v3.1', flash)).toBe('Emily_v3.1');
        expect(m.resolveQwenAudio3TtsFalVoice('qwen-audio-3.1-tts-flash-nagi_ja', flash)).toBe('qwen-audio-3.1-tts-flash-nagi_ja');
        expect(m.resolveQwenAudio3TtsFalVoice('Cherry', flash)).toBe('longanhuan_v3.1');
    });

    it('accepts 3.1 dialect languages only on 3.1 models', async () => {
        const m = await import('../qwenAudio3TtsFal');
        expect(m.resolveQwenAudio3TtsFalLanguage('Cantonese', m.QWEN_AUDIO_31_TTS_FLASH_FAL_MODEL_ID)).toBe('Cantonese');
        expect(m.resolveQwenAudio3TtsFalLanguage('Cantonese', m.QWEN_AUDIO_3_TTS_FAL_MODEL_ID)).toBe('Auto');
        expect(m.getQwenAudio3TtsFalLanguageOptions(m.QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID)).toHaveLength(38);
    });

    it('normalizes node settings using settings.model and builds the payload', async () => {
        const m = await import('../qwenAudio3TtsFal');
        const settings: Record<string, unknown> = {
            model: m.QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID,
            voiceId: 'Cherry',
            qwenTtsLanguage: 'sichuan',
        };
        m.normalizeQwenAudio3TtsFalNodeSettings(settings);
        expect(settings.voiceId).toBe('longanhuan_v3.1');
        expect(settings.qwenTtsLanguage).toBe('Sichuan');
        expect(m.buildQwenAudio3TtsFalPayload({
            text: 'Hi',
            voice: 'xunanchuan_v3.1',
            language: 'English',
            modelId: m.QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID,
        })).toEqual({ text: 'Hi', voice: 'xunanchuan_v3.1', language: 'English' });
    });
});
