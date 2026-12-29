import { expect, it } from 'vitest';
import {
    HEYGEN_VOICE_FAL_MODEL_ID,
    HEYGEN_VOICE_TURBO_FAL_MODEL_ID,
} from '../../utils/heygenVoiceFal';
import { planHeygenVoiceFalRequest } from './heygenVoiceFalRequestAdapter';

it('plans heygen voice fal endpoints without inventing generate()', () => {
    const voice = planHeygenVoiceFalRequest({
        currentModel: HEYGEN_VOICE_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(voice?.endpoint).toBe('https://comfly.invalid/fal/heygen/heygen-voice');
    expect(voice?.modelPath).toBe('heygen/heygen-voice');
    const turbo = planHeygenVoiceFalRequest({
        currentModel: HEYGEN_VOICE_TURBO_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(turbo?.endpoint).toBe('https://comfly.invalid/fal/heygen/heygen-voice/turbo');
    expect(turbo?.modelPath).toBe('heygen/heygen-voice/turbo');
    expect('generate' in (voice || {})).toBe(false);
    expect(planHeygenVoiceFalRequest({
        currentModel: 'speech-2.6-hd',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();
});
