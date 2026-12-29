import { expect, it } from 'vitest';
import { buildCanvasAgentSettings } from '../../app/canvasAgent/canvasAgentSettings';
import { applyImageModelMemoryToNodeSettings } from '../../utils/modelSettingsMemory';
import { planSeedreamSoonRequest } from '../../utils/seedreamSoon';
import { buildSeedream55FalPayload } from './seedream55FalRequestAdapter';
import { buildSeedreamJsonPayload, planSeedreamRequest } from './seedreamRequestAdapter';

const apiParams = { baseUrl: 'https://example.invalid', prompt: 'sticker', ratio: '1:1', resolution: '1K' };
const reference = 'https://example.invalid/ref.png';

it.each(['seedream-5.5-api', 'seedream-5.5-soon', 'seedream-5.5-fal'])(
    '%s restores the saved background selection and agent setting', model => {
        const settings: Record<string, unknown> = {};
        applyImageModelMemoryToNodeSettings(model, { seedreamBackground: 'transparent' }, settings);
        expect(settings.seedreamBackground).toBe('transparent');
        expect(buildCanvasAgentSettings({ model, background: 'auto' }).seedreamBackground).toBe('auto');
    },
);

it.each([undefined, 'auto', 'opaque', 'transparent', 'invalid'])(
    'sends the selected background (%s) for generation and reference editing', seedreamBackground => {
        const expected = seedreamBackground === 'transparent' || seedreamBackground === 'opaque' ? seedreamBackground : 'auto';
        for (const images of [[], [reference]]) {
            const plan = planSeedreamRequest({ ...apiParams, currentModel: 'seedream-5.5-api', modelName: 'seedream-v5.5',
                seedreamBackground, hasReferenceImage: images.length > 0 })!;
            const api = buildSeedreamJsonPayload({ ...plan, image: images.length ? images : undefined });
            expect(api).toMatchObject({ background: expected, output_format: expected === 'opaque' ? 'jpeg' : 'png', response_format: 'b64_json' });
            expect(String(api.prompt).includes('transparent background')).toBe(expected === 'transparent');
            expect(api.image).toEqual(images.length ? images : undefined);

            const { payload: soon } = planSeedreamSoonRequest({ ...apiParams, currentModel: 'seedream-5.5-soon',
                apiKey: 'sk-soon_fixture', seedreamBackground, images });
            expect(soon).toMatchObject({ background: expected, outputFormat: expected === 'opaque' ? 'jpeg' : 'png',
                mode: images.length ? 'image-to-image' : 'text-to-image' });
            expect(soon.prompt.includes('transparent background')).toBe(expected === 'transparent');
            expect(soon.images).toEqual(images.length ? images : undefined);

            const fal = buildSeedream55FalPayload({ prompt: apiParams.prompt, numImages: 1, syncMode: false,
                imageSize: 'auto_1K', seedreamBackground, imageUrls: images });
            expect(fal).toMatchObject({ background: expected, output_format: 'png' });
            expect(fal.image_urls).toEqual(images.length ? images : undefined);
        }
    },
);

it('keeps the 5.5 fields off older API and Soon requests even with a saved background', () => {
    const params = { ...apiParams, seedreamBackground: 'transparent' };
    const plan = planSeedreamRequest({ ...params, currentModel: 'seedream-5.0-pro-api', hasReferenceImage: false })!;
    const api = buildSeedreamJsonPayload(plan);
    expect(api).not.toHaveProperty('background');
    expect(api).not.toHaveProperty('output_format');
    const { payload } = planSeedreamSoonRequest({ ...params, currentModel: 'seedream-5.0-flash-soon', apiKey: 'sk-soon_fixture' });
    expect(payload).not.toHaveProperty('background');
    expect(payload.outputFormat).toBe('jpeg');
});
