import { expect, it } from 'vitest';
import {
    MINIMAX_SPEECH_02_HD_FAL_MODEL_ID,
    MINIMAX_SPEECH_26_HD_FAL_MODEL_ID,
    MINIMAX_VOICE_CLONE_FAL_MODEL_ID,
    MINIMAX_VOICE_DESIGN_FAL_MODEL_ID,
} from '../../utils/minimaxSpeechFal';
import { planMinimaxSpeechFalRequest, planMinimaxSpeechFalTtsRequest } from './minimaxSpeechFalRequestAdapter';

it('plans minimax speech fal endpoints without inventing generate()', () => {
    const tts = planMinimaxSpeechFalRequest({
        currentModel: MINIMAX_SPEECH_26_HD_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(tts?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/minimax/speech-2.6-hd');
    expect(tts?.modelPath).toBe('fal-ai/minimax/speech-2.6-hd');
    expect('generate' in (tts || {})).toBe(false);

    const clone = planMinimaxSpeechFalRequest({
        currentModel: MINIMAX_SPEECH_02_HD_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        mode: 'voice-clone',
    });
    expect(clone?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/minimax/voice-clone');

    const design = planMinimaxSpeechFalRequest({
        currentModel: MINIMAX_VOICE_DESIGN_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(design?.modelPath).toBe('fal-ai/minimax/voice-design');

    const lockedClone = planMinimaxSpeechFalRequest({
        currentModel: MINIMAX_VOICE_CLONE_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(lockedClone?.modelPath).toBe('fal-ai/minimax/voice-clone');

    const followupTts = planMinimaxSpeechFalTtsRequest({
        currentModel: MINIMAX_VOICE_CLONE_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(followupTts?.modelPath).toBe('fal-ai/minimax/speech-02-hd');

    expect(planMinimaxSpeechFalRequest({
        currentModel: 'speech-2.6-hd',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();
});
