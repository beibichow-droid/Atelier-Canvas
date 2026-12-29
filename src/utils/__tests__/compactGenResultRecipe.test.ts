import { describe, expect, it } from 'vitest';
import {
    applyCompactGenResultRecipeToSettings,
    captureCompactGenResultRecipe,
    mergeCompactGenResultRecipe,
    normalizeCompactGenResultRecipe,
} from '../compactGenResultRecipe';

describe('compactGenResultRecipe', () => {
    it('captures prompt and generation settings but omits display state', () => {
        const recipe = captureCompactGenResultRecipe({
            prompt: 'a cat',
            settings: {
                model: 'seedream-4',
                ratio: '1:1',
                generationVersions: [{ id: 'v1' }],
                _ossRemoteUrl: 'https://oss.example.com/a.png',
                compactImageWidget: true,
            },
        });
        expect(recipe).toEqual({
            prompt: 'a cat',
            settings: { model: 'seedream-4', ratio: '1:1' },
        });
    });

    it('applies a recipe without wiping current display fields', () => {
        const next = applyCompactGenResultRecipeToSettings(
            {
                generatedImages: [{ id: 'keep' }],
                model: 'old',
            },
            { prompt: 'x', settings: { model: 'new', ratio: '16:9' } },
        );
        expect(next.generatedImages).toEqual([{ id: 'keep' }]);
        expect(next.model).toBe('new');
        expect(next.ratio).toBe('16:9');
    });

    it('merges older recipe fields when a later rewrite only has partial params', () => {
        const merged = mergeCompactGenResultRecipe(
            { prompt: 'first', settings: { model: 'a', ratio: '1:1' } },
            { settings: { resolution: '2K' } },
        );
        expect(merged).toEqual({
            prompt: 'first',
            settings: { model: 'a', ratio: '1:1', resolution: '2K' },
        });
        expect(normalizeCompactGenResultRecipe({
            prompt: 'ok',
            settings: { model: 'x', generationVersions: [] },
        })).toEqual({ prompt: 'ok', settings: { model: 'x' } });
    });
});
