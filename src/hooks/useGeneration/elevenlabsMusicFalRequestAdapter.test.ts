import { expect, it } from 'vitest';
import {
    ELEVENLABS_MUSIC_V2_FAL_MODEL_ID,
    ELEVENLABS_MUSIC_V25_FAL_MODEL_ID,
} from '../../utils/elevenlabsMusicFal';
import { planElevenlabsMusicFalRequest } from './elevenlabsMusicFalRequestAdapter';

it('plans elevenlabs music fal endpoint without inventing generate()', () => {
    const v25 = planElevenlabsMusicFalRequest({
        currentModel: ELEVENLABS_MUSIC_V25_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(v25?.endpoint).toBe('https://comfly.invalid/fal/elevenlabs/music/v2.5');
    expect(v25?.modelPath).toBe('elevenlabs/music/v2.5');
    expect('generate' in (v25 || {})).toBe(false);

    const v2 = planElevenlabsMusicFalRequest({
        currentModel: ELEVENLABS_MUSIC_V2_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(v2?.endpoint).toBe('https://comfly.invalid/fal/elevenlabs/music/v2');
    expect(v2?.modelPath).toBe('elevenlabs/music/v2');

    expect(planElevenlabsMusicFalRequest({
        currentModel: 'suno-v6',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();
});
