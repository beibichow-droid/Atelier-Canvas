import { expect, it } from 'vitest';
import { MINIMAX_MUSIC_25_FAL_MODEL_ID, MINIMAX_MUSIC_FAL_MODEL_ID } from '../../utils/minimaxMusicFal';
import { planMinimaxMusicFalRequest } from './minimaxMusicFalRequestAdapter';

it('plans minimax music fal endpoint without inventing generate()', () => {
    const v26 = planMinimaxMusicFalRequest({
        currentModel: MINIMAX_MUSIC_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(v26?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/minimax-music/v2.6');
    expect(v26?.modelPath).toBe('fal-ai/minimax-music/v2.6');
    expect('generate' in (v26 || {})).toBe(false);

    const v25 = planMinimaxMusicFalRequest({
        currentModel: MINIMAX_MUSIC_25_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
    });
    expect(v25?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/minimax-music/v2.5');
    expect(v25?.modelPath).toBe('fal-ai/minimax-music/v2.5');

    expect(planMinimaxMusicFalRequest({
        currentModel: 'suno-v6',
        baseUrl: 'https://comfly.invalid',
    })).toBeNull();
});
