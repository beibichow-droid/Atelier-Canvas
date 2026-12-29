import { expect, it } from 'vitest';
import { GROK_VOICE_FAL_MODEL_ID } from '../../utils/grokVoiceFal';
import {
    buildGrokVoiceFalPayload,
    planGrokVoiceFalRequest,
    planGrokVoiceFalTtsRequest,
} from './grokVoiceFalRequestAdapter';

it('plans grok-voice fal endpoint without inventing generate()', () => {
    const plan = planGrokVoiceFalRequest({
        currentModel: GROK_VOICE_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(plan?.endpoint).toBe('https://comfly.invalid/fal/xai/grok-voice');
    expect(plan?.modelPath).toBe('xai/grok-voice');
    expect('generate' in (plan || {})).toBe(false);
    expect(planGrokVoiceFalRequest({
        currentModel: 'speech-2.6-hd',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();

    const tts = planGrokVoiceFalTtsRequest({
        currentModel: GROK_VOICE_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(tts?.endpoint).toBe('https://comfly.invalid/fal/xai/tts/v1');
});

it('builds required audio_url and omits empty optional fields', () => {
    expect(buildGrokVoiceFalPayload({
        audioUrl: 'https://cdn.invalid/user.wav',
    })).toEqual({
        audio_url: 'https://cdn.invalid/user.wav',
    });

    expect(buildGrokVoiceFalPayload({
        audioUrl: 'https://cdn.invalid/user.wav',
        prompt: '  You are a friendly assistant.  ',
        voice: 'Ara',
    })).toEqual({
        audio_url: 'https://cdn.invalid/user.wav',
        prompt: 'You are a friendly assistant.',
        voice: 'ara',
    });

    expect(buildGrokVoiceFalPayload({
        audioUrl: 'https://cdn.invalid/user.wav',
        prompt: '   ',
        voice: 'male-qn-qingse',
    })).toEqual({
        audio_url: 'https://cdn.invalid/user.wav',
    });
});
