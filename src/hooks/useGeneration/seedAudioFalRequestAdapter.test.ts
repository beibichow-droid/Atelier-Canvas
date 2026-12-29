import { expect, it } from 'vitest';
import { SEED_AUDIO_FAL_MODEL_ID } from '../../utils/seedAudioFal';
import { SEED_AUDIO_15_FAL_MODEL_ID } from '../../utils/seedAudio15Fal';
import { planSeedAudioFalRequest } from './seedAudioFalRequestAdapter';

it('plans seed audio fal endpoint without inventing generate()', () => {
    const plan = planSeedAudioFalRequest({
        currentModel: SEED_AUDIO_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(plan?.endpoint).toBe('https://comfly.invalid/fal/bytedance/seed-audio-1.0');
    expect(plan?.modelPath).toBe('bytedance/seed-audio-1.0');
    expect('generate' in (plan || {})).toBe(false);
    expect(planSeedAudioFalRequest({
        currentModel: 'suno-v4',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();
});

it('plans seed audio 1.5 fal endpoints for all 4 modes', () => {
    expect(planSeedAudioFalRequest({
        currentModel: SEED_AUDIO_15_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        mode: 'text-to-audio',
    })).toEqual({
        modelPath: 'bytedance/seed-audio-1.5/text-to-audio',
        endpoint: 'https://comfly.invalid/fal/bytedance/seed-audio-1.5/text-to-audio',
    });
    expect(planSeedAudioFalRequest({
        currentModel: SEED_AUDIO_15_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        mode: 'video-dubbing',
    })?.modelPath).toBe('bytedance/seed-audio-1.5/video-dubbing');
    expect(planSeedAudioFalRequest({
        currentModel: SEED_AUDIO_15_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        mode: 'stem-separation',
    })?.modelPath).toBe('bytedance/seed-audio-1.5/stem-separation');
    expect(planSeedAudioFalRequest({
        currentModel: SEED_AUDIO_15_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        mode: 'video-translation',
    })?.modelPath).toBe('bytedance/seed-audio-1.5/video-translation');
});
