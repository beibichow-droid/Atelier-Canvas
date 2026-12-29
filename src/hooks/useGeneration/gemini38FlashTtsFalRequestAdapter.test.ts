import { expect, it } from 'vitest';
import {
    GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID,
    GEMINI_38_FLASH_TTS_FAL_MODEL_ID,
} from '../../utils/gemini38FlashTtsFal';
import { planGemini38FlashTtsFalRequest } from './gemini38FlashTtsFalRequestAdapter';

it('plans gemini 3.8 flash tts fal endpoints without inventing generate()', () => {
    const flash = planGemini38FlashTtsFalRequest({
        currentModel: GEMINI_38_FLASH_TTS_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(flash?.endpoint).toBe('https://comfly.invalid/fal/google/gemini-3.8-flash-tts');
    expect(flash?.modelPath).toBe('google/gemini-3.8-flash-tts');
    expect('generate' in (flash || {})).toBe(false);

    const lite = planGemini38FlashTtsFalRequest({
        currentModel: GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid/',
    });
    expect(lite?.endpoint).toBe('https://comfly.invalid/fal/google/gemini-3.8-flash-lite-tts');
    expect(lite?.modelPath).toBe('google/gemini-3.8-flash-lite-tts');
    expect(planGemini38FlashTtsFalRequest({
        currentModel: 'gemini-3.1-flash-tts-fal',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();
});
