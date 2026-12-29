import { expect, it } from 'vitest';
import { GEMINI_31_FLASH_TTS_FAL_MODEL_ID } from '../../utils/gemini31FlashTtsFal';
import { planGemini31FlashTtsFalRequest } from './gemini31FlashTtsFalRequestAdapter';

it('plans gemini 3.1 flash tts fal endpoint without inventing generate()', () => {
    const plan = planGemini31FlashTtsFalRequest({
        currentModel: GEMINI_31_FLASH_TTS_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(plan?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/gemini-3.1-flash-tts');
    expect(plan?.modelPath).toBe('fal-ai/gemini-3.1-flash-tts');
    expect('generate' in (plan || {})).toBe(false);
    expect(planGemini31FlashTtsFalRequest({
        currentModel: 'speech-2.6-hd',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();
});
