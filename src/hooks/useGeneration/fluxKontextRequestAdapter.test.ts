import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildFluxKontextFormFields,
    buildFluxKontextOssPayload,
    pickFluxKontextSourceImages,
    planFluxKontextRequest,
    FLUX_KONTEXT_DEFAULT_MODEL,
} from './fluxKontextRequestAdapter';

it('plans Flux Kontext OSS JSON vs edits and ignores Qwen / Muse / GPT', () => {
    const oss = planFluxKontextRequest({
        currentModel: 'flux-kontext',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        useAsyncMode: true,
        useOssJson: true,
    });
    expect(oss?.endpoint).toBe('https://ai.comfly.invalid/v1/images/generations?async=true');
    expect(oss?.useMultipart).toBe(false);
    expect(oss?.model).toBe(FLUX_KONTEXT_DEFAULT_MODEL);
    expect(oss?.aspectRatio).toBe('16:9');
    expect('generate' in (oss || {})).toBe(false);

    const edits = planFluxKontextRequest({
        currentModel: 'flux-kontext-pro',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'flux-kontext-max',
        ratio: 'Auto',
        useAsyncMode: false,
        useOssJson: false,
    });
    expect(edits?.endpoint).toBe('https://ai.comfly.invalid/v1/images/edits');
    expect(edits?.useMultipart).toBe(true);
    expect(edits?.model).toBe('flux-kontext-max');
    expect(edits?.aspectRatio).toBeUndefined();

    expect(planFluxKontextRequest({
        currentModel: 'qwen-image-edit',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        useAsyncMode: true,
        useOssJson: false,
    })).toBeNull();
    expect(planFluxKontextRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        useAsyncMode: true,
        useOssJson: false,
    })).toBeNull();
    expect(planFluxKontextRequest({
        currentModel: 'gpt-image-2',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        useAsyncMode: true,
        useOssJson: false,
    })).toBeNull();
});

it('builds OSS JSON and edits fields without FormData', () => {
    const json = buildFluxKontextOssPayload({
        model: FLUX_KONTEXT_DEFAULT_MODEL,
        prompt: 'edit this',
        aspectRatio: '9:16',
        image: 'https://cdn.invalid/a.png',
    });
    expect(json).toMatchObject({
        model: FLUX_KONTEXT_DEFAULT_MODEL,
        prompt: 'edit this',
        response_format: 'url',
        aspect_ratio: '9:16',
        image: 'https://cdn.invalid/a.png',
    });
    expect('setNodes' in json).toBe(false);

    const fields = buildFluxKontextFormFields({
        model: FLUX_KONTEXT_DEFAULT_MODEL,
        prompt: 'walk',
    });
    expect(fields).toEqual({
        model: FLUX_KONTEXT_DEFAULT_MODEL,
        prompt: 'walk',
    });
    expect(fields.aspect_ratio).toBeUndefined();
});

it('picks Flux Kontext refs only when marked i2i, without inventing a cap', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickFluxKontextSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickFluxKontextSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickFluxKontextSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/fluxKontextRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('appendReferenceImagesViaPrepare');
    expect(source).not.toContain('processImageForAPI');
    expect(source).not.toContain('appendFirstMaskToFormData');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planQwenImageEditRequest');
    expect(source).not.toContain('planBananaLikeRequest');
});

it('useGeneration wires Flux Kontext protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planFluxKontextRequest');
    expect(source).toContain('pickFluxKontextSourceImages');
    expect(source).toContain('buildFluxKontextOssPayload');
    expect(source).toContain('buildFluxKontextFormFields');
    expect(source).toContain('fluxKontextPayload');
});
