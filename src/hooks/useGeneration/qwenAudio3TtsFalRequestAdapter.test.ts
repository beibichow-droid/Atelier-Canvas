import { expect, it } from 'vitest';
import { QWEN_AUDIO_3_TTS_FAL_MODEL_ID } from '../../utils/qwenAudio3TtsFal';
import { planQwenAudio3TtsFalRequest } from './qwenAudio3TtsFalRequestAdapter';

it('plans qwen audio 3 tts fal endpoint without inventing generate()', () => {
    const plan = planQwenAudio3TtsFalRequest({
        currentModel: QWEN_AUDIO_3_TTS_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(plan?.endpoint).toBe('https://comfly.invalid/fal/alibaba/qwen-audio-3-tts');
    expect(plan?.modelPath).toBe('alibaba/qwen-audio-3-tts');
    expect('generate' in (plan || {})).toBe(false);
    expect(planQwenAudio3TtsFalRequest({
        currentModel: 'speech-2.6-hd',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();
});

it('plans qwen audio 3.1 plus / flash fal endpoints', async () => {
    const m = await import('../../utils/qwenAudio3TtsFal');
    expect(planQwenAudio3TtsFalRequest({
        currentModel: m.QWEN_AUDIO_31_TTS_PLUS_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    })?.endpoint).toBe('https://comfly.invalid/fal/alibaba/qwen-audio-3.1-tts/plus');
    expect(planQwenAudio3TtsFalRequest({
        currentModel: m.QWEN_AUDIO_31_TTS_FLASH_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    })?.modelPath).toBe('alibaba/qwen-audio-3.1-tts/flash');
});
