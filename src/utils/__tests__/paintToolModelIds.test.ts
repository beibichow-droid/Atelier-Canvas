import { describe, expect, it } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import { createProvider, createProviderModel } from '../../features/apiAccess/providerConfig';
import { createCustomMediaProtocol } from '../../config/customMediaProtocol';
import {
    buildEditImageConfigList,
    buildExpandToolImageConfigList,
    isEditImageFamilyModelId,
    isJimengNativeExpandModel,
} from '../paintToolModelIds';

function img(id: string, provider = id): ApiConfig {
    return { id, provider, modelName: id, type: 'Image', key: '', url: '' };
}

describe('edit image model list', () => {
    it('keeps enabled custom image templates and reference-capable HTTP models without changing their identity', () => {
        const provider = { ...createProvider(), url: 'https://example.test/v1', key: 'fixture' };
        const templates = ['gpt-image-2.5-flare', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']
            .map(name => createProviderModel(provider, 'Image', name));
        const alias = createProviderModel(provider, 'Image', 'my-image-alias', 'gpt-image-1.5');
        const http = { ...createProviderModel(provider, 'Image', 'http-edit', 'http'), customProtocol: { ...createCustomMediaProtocol(), body: { image: '$firstImage' } } };
        const textOnly = { ...http, id: 'custom-text-only', customProtocol: { ...http.customProtocol, body: { prompt: '$prompt' } } };
        const disabled = { ...templates[0], id: 'custom-disabled', enabled: false };
        const chat = createProviderModel(provider, 'Chat', 'gpt-6.1-sol');
        const expected = [...templates, alias, http];
        const actual = buildEditImageConfigList([...expected, textOnly, disabled, chat], false);
        expect(actual).toEqual(expected);
        actual.forEach((config, index) => expect(config).toBe(expected[index]));
    });

    const catalog: ApiConfig[] = [
        img('nano-banana'),
        img('nano-banana-fal', 'Nano Banana - Fal'),
        img('gpt-image-2'),
        img('muse-image-fal', 'Muse-Image - Fal'),
        img('mai-image-2.5-pro-fal', 'MAI Image 2.5 Pro - Fal'),
        img('grok-imagine-image-fal', 'Grok-Imagine - Fal'),
        img('grok-imagine-image-quality-fal', 'Grok-Quality - Fal'),
        img('grok-imagine-image-2.0-fal', 'Grok-Imagine 2.0 - Fal'),
        img('mj-v6', 'Midjourney'),
        img('jimeng-cli-5.0-pro', '即梦 CLI 5.0 Pro'),
        img('seedream-5.0-pro', 'Seedream 5.0 Pro'),
        img('flux-kontext'),
    ];

    it('keeps 即梦 / GPT / Nano Banana and drops Midjourney / Flux', () => {
        const ids = buildEditImageConfigList(catalog).map((c) => c.id);
        expect(ids).toEqual([
            'nano-banana',
            'nano-banana-fal',
            'gpt-image-2',
            'muse-image-fal',
            'mai-image-2.5-pro-fal',
            'grok-imagine-image-fal',
            'grok-imagine-image-quality-fal',
            'grok-imagine-image-2.0-fal',
            'jimeng-cli-5.0-pro',
            'seedream-5.0-pro',
        ]);
        expect(isEditImageFamilyModelId('mj-v6')).toBe(false);
        expect(isEditImageFamilyModelId('flux-kontext')).toBe(false);
    });
});

describe('expand tool model list', () => {
    const catalog: ApiConfig[] = [
        img('nano-banana'),
        img('gpt-image-2'),
        img('seedream-5.0-pro', 'Seedream 5.0 Pro'),
        img('seedream-5.0-api', 'Seedream 5.0 API'),
        img('jimeng-cli-5.0', '即梦 CLI 5.0'),
        img('flux-kontext'),
    ];

    it('adds 即梦 API and excludes canvas CLI when expanding', () => {
        const shown = buildExpandToolImageConfigList(catalog, { includeJimengNative: true }).map((c) => c.id);
        expect(shown).toContain('nano-banana');
        expect(shown).toContain('gpt-image-2');
        expect(shown).toContain('seedream-5.0-pro');
        expect(shown).toContain('seedream-5.0-api');
        expect(shown).not.toContain('jimeng-cli-5.0');
        expect(shown).not.toContain('flux-kontext');
    });

    it('does not restore removed CLI outpaint models', () => {
        const ids = buildExpandToolImageConfigList([img('nano-banana')], false, {
            includeJimengNative: true,
        }).map((c) => c.id);
        expect(ids).not.toContain('jimeng-cli-5.0');
    });

    it('does not add 即梦 native models to the eraser whitelist by default', () => {
        const ids = buildExpandToolImageConfigList(catalog, false).map((c) => c.id);
        expect(ids).toContain('nano-banana');
        expect(ids).not.toContain('jimeng-cli-5.0');
        expect(ids).not.toContain('seedream-5.0-pro');
    });

    it('routes supported Seedream APIs to native outpaint', () => {
        expect(isJimengNativeExpandModel('jimeng-cli-5.0')).toBe(false);
        expect(isJimengNativeExpandModel('seedream-5.0-api')).toBe(true);
        expect(isJimengNativeExpandModel('gpt-image-2')).toBe(false);
        expect(isJimengNativeExpandModel('nano-banana')).toBe(false);
        expect(isJimengNativeExpandModel('seedream-5.0-lite-fal')).toBe(false);
        expect(isJimengNativeExpandModel('seedream-5.0-pro-fal')).toBe(false);
        expect(isJimengNativeExpandModel('seedream-5.0-pro-us-fal')).toBe(false);
        expect(isJimengNativeExpandModel('seedream-5.5-fal')).toBe(false);
    });
});
