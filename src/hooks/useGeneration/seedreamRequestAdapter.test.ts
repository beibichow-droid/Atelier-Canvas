import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildSeedreamJsonPayload,
    pickSeedreamSourceImages,
    planSeedreamRequest,
    resolveSeedreamImageField,
    SEEDREAM_50_PRO_MAX_REFS,
    SEEDREAM_50_REF_MAX_DIM,
    SEEDREAM_DEFAULT_MAX_REFS,
    SEEDREAM_DEFAULT_REF_MAX_DIM,
} from './seedreamRequestAdapter';

it('plans Seedream official vs API endpoints and 5.0 Pro constraints', () => {
    const official = planSeedreamRequest({
        currentModel: 'seedream-4.0',
        baseUrl: 'https://ark.invalid/',
        prompt: '  a lake  ',
        ratio: 'Auto',
        resolution: '2K',
        hasReferenceImage: false,
    });
    expect(official?.endpoint).toBe('https://ark.invalid/api/v3/images/generations');
    expect(official?.isApiVersion).toBe(false);
    expect(official?.model).toBe('seedream-4.0');
    expect(official?.prompt).toBe('a lake');
    expect(official?.size).toBe('2K');
    expect(official?.omitSequentialImageGeneration).toBe(false);
    expect(official?.maxRefs).toBe(SEEDREAM_DEFAULT_MAX_REFS);
    expect(official?.refMaxDim).toBe(SEEDREAM_DEFAULT_REF_MAX_DIM);
    expect(official?.imageFieldAsArray).toBe(false);
    expect('generate' in (official || {})).toBe(false);

    const api = planSeedreamRequest({
        currentModel: 'seedream-4.0-api',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'walk',
        ratio: '1:1',
        resolution: '2K',
        hasReferenceImage: false,
    });
    expect(api?.endpoint).toBe('https://ai.comfly.invalid/v1/images/generations');
    expect(api?.isApiVersion).toBe(true);
    expect(api?.model).toBe('seedream-4.0');

    const pro = planSeedreamRequest({
        currentModel: 'seedream-5.0-pro-api',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'seedream-v5-pro',
        prompt: 'a garden',
        ratio: '16:9',
        resolution: '1K',
        hasReferenceImage: true,
    });
    expect(pro?.omitSequentialImageGeneration).toBe(true);
    expect(pro?.maxRefs).toBe(SEEDREAM_50_PRO_MAX_REFS);
    expect(pro?.refMaxDim).toBe(SEEDREAM_50_REF_MAX_DIM);
    expect(pro?.imageFieldAsArray).toBe(true);
    expect(pro?.model).toBe('seedream-v5-pro');
    expect(pro?.prompt).toContain('16:9');
    expect(pro?.size).toBe('1424x800');

    const lite = planSeedreamRequest({
        currentModel: 'seedream-5.0-api',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'x',
        ratio: '1:1',
        resolution: '2K',
        hasReferenceImage: false,
    });
    expect(lite?.refMaxDim).toBe(SEEDREAM_50_REF_MAX_DIM);
    expect(lite?.imageFieldAsArray).toBe(false);
    expect(lite?.omitSequentialImageGeneration).toBe(false);

    const sd45Api = planSeedreamRequest({
        currentModel: 'seedream-4.5-api',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'doubao-seedream-4-5-251128',
        prompt: 'doll',
        ratio: '1:1',
        resolution: '2K',
        hasReferenceImage: false,
    });
    expect(sd45Api?.size).toBe('2048x2048');
    expect(sd45Api?.model).toBe('doubao-seedream-4-5-251128');

    const sd45Api4k = planSeedreamRequest({
        currentModel: 'seedream-4.5-api',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'doll',
        ratio: '16:9',
        resolution: '4K',
        hasReferenceImage: false,
    });
    expect(sd45Api4k?.size).toBe('5504x3040');

    const sd45ApiAuto = planSeedreamRequest({
        currentModel: 'seedream-4.5-api',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'doll',
        ratio: 'Auto',
        resolution: '2K',
        hasReferenceImage: false,
    });
    expect(sd45ApiAuto?.size).toBe('2K');

    const sd45Official = planSeedreamRequest({
        currentModel: 'seedream-4.5',
        baseUrl: 'https://ark.invalid',
        prompt: 'doll',
        ratio: '1:1',
        resolution: '2K',
        hasReferenceImage: false,
    });
    expect(sd45Official?.size).toBe('2K');
});

it('ignores Grsai / Gemini official / Fal Seedream', () => {
    const skip = {
        baseUrl: 'https://ai.invalid',
        prompt: 'x',
        ratio: '1:1',
        resolution: '2K',
        hasReferenceImage: false,
    };
    expect(planSeedreamRequest({ ...skip, currentModel: 'grsai-nano-banana' })).toBeNull();
    expect(planSeedreamRequest({ ...skip, currentModel: 'gemini-3.1-flash-image-official' })).toBeNull();
    expect(planSeedreamRequest({ ...skip, currentModel: 'seedream-5.0-lite-fal' })).toBeNull();
    expect(planSeedreamRequest({ ...skip, currentModel: 'seedream-5.0-pro-fal' })).toBeNull();
    expect(planSeedreamRequest({ ...skip, currentModel: 'seedream-5.0-pro-us-fal' })).toBeNull();
    expect(planSeedreamRequest({ ...skip, currentModel: 'seedream-5.5-fal' })).toBeNull();
});

it('builds JSON payload and image field shape without FormData', () => {
    const json = buildSeedreamJsonPayload({
        model: 'seedream-4.0',
        prompt: 'a lake',
        size: '2K',
        omitSequentialImageGeneration: false,
        image: 'data:image/png;base64,aaa',
    });
    expect(json).toMatchObject({
        model: 'seedream-4.0',
        prompt: 'a lake',
        size: '2K',
        response_format: 'b64_json',
        watermark: false,
        sequential_image_generation: 'disabled',
        image: 'data:image/png;base64,aaa',
    });
    expect('setNodes' in json).toBe(false);

    const pro = buildSeedreamJsonPayload({
        model: 'seedream-v5-pro',
        prompt: 'a garden',
        size: '1424x800',
        omitSequentialImageGeneration: true,
        image: ['https://cdn.invalid/a.png'],
    });
    expect(pro.sequential_image_generation).toBeUndefined();
    expect(pro.image).toEqual(['https://cdn.invalid/a.png']);

    expect(resolveSeedreamImageField(['a'], false)).toBe('a');
    expect(resolveSeedreamImageField(['a', 'b'], false)).toEqual(['a', 'b']);
    expect(resolveSeedreamImageField(['a'], true)).toEqual(['a']);
});

it('picks Seedream refs only when marked i2i, capped by maxRefs', () => {
    const refs = Array.from({ length: 16 }, (_, i) => `https://cdn.invalid/${i}.png`);
    expect(pickSeedreamSourceImages({
        hasReferenceImage: true,
        refImages: refs,
        maxRefs: SEEDREAM_DEFAULT_MAX_REFS,
    })).toEqual(refs.slice(0, SEEDREAM_DEFAULT_MAX_REFS));
    expect(pickSeedreamSourceImages({
        hasReferenceImage: true,
        refImages: refs,
        maxRefs: SEEDREAM_50_PRO_MAX_REFS,
    })).toEqual(refs.slice(0, SEEDREAM_50_PRO_MAX_REFS));
    expect(pickSeedreamSourceImages({
        hasReferenceImage: false,
        refImages: refs,
        maxRefs: SEEDREAM_DEFAULT_MAX_REFS,
    })).toEqual([]);
    expect(pickSeedreamSourceImages({
        hasReferenceImage: true,
        refImages: [],
        maxRefs: SEEDREAM_DEFAULT_MAX_REFS,
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/seedreamRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('prepareAssetForModel');
    expect(source).not.toContain('resizeBlobForApi');
    expect(source).not.toContain('nano-banana');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planGrsaiRequest');
    expect(source).not.toContain('resolveVolcArkOfficialRefImageUrls');
});

it('useGeneration wires Seedream protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planSeedreamRequest');
    expect(source).toContain('pickSeedreamSourceImages');
    expect(source).toContain('buildSeedreamJsonPayload');
    expect(source).toContain('resolveSeedreamImageField');
    expect(source).not.toContain('refImages.slice(0, maxRef)');
    expect(source).not.toContain('refImages.slice(0, seedreamPlan.maxRefs)');
});
