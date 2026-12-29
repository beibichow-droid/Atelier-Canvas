import { describe, expect, it } from 'vitest';
import {
    GROK_VOICE_FAL_MODEL_ID,
    GROK_VOICE_FAL_PREVIEW_TEXT,
    buildGrokVoiceFalTtsPayload,
    isGrokVoiceFalModel,
    resolveGrokVoiceFalPreviewVoice,
    resolveGrokVoiceFalVoice,
} from '../grokVoiceFal';

describe('grokVoiceFal', () => {
    it('identifies the canvas model id', () => {
        expect(isGrokVoiceFalModel(GROK_VOICE_FAL_MODEL_ID)).toBe(true);
        expect(isGrokVoiceFalModel('speech-2.6-hd')).toBe(false);
    });

    it('accepts built-in voices and drops MiniMax leftovers', () => {
        expect(resolveGrokVoiceFalVoice('Ara')).toBe('ara');
        expect(resolveGrokVoiceFalVoice('male-qn-qingse')).toBe('');
        expect(resolveGrokVoiceFalVoice('')).toBe('');
        expect(resolveGrokVoiceFalPreviewVoice('')).toBe('eve');
    });

    it('builds tts preview payload for fal xai/tts/v1', () => {
        expect(buildGrokVoiceFalTtsPayload({ voice: 'Carina' })).toEqual({
            text: GROK_VOICE_FAL_PREVIEW_TEXT,
            voice: 'carina',
            language: 'auto',
        });
    });
});
