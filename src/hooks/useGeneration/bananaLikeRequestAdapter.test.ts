import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    BANANA_LIKE_HD_MODEL,
    buildBananaLikeFormFields,
    buildBananaLikeOssPayload,
    buildBananaLikeT2iPayload,
    pickBananaLikeSourceImages,
    planBananaLikeRequest,
    resolveBananaLikeApiModel,
} from './bananaLikeRequestAdapter';

const planBase = {
    baseUrl: 'https://ai.comfly.invalid',
    ratio: '16:9',
    resolution: 'Auto',
    useAsyncMode: true,
    hasReferenceImage: false,
    useOssJson: false,
};

it('plans basic Banana generations vs edits and ignores Banana 2 / Fal / Qwen / Grsai', () => {
    const t2i = planBananaLikeRequest({
        ...planBase,
        currentModel: 'nano-banana',
        modelName: 'nano-banana',
    });
    expect(t2i?.endpoint).toBe('https://ai.comfly.invalid/v1/images/generations?async=true');
    expect(t2i?.useMultipart).toBe(false);
    expect(t2i?.model).toBe('nano-banana');
    expect(t2i?.aspectRatio).toBe('16:9');
    expect('generate' in (t2i || {})).toBe(false);
    expect('imageSize' in (t2i || {})).toBe(false);

    const hd = planBananaLikeRequest({
        ...planBase,
        currentModel: 'nano-banana',
        modelName: 'nano-banana',
        resolution: 'HD',
        ratio: 'Auto',
    });
    expect(hd?.model).toBe(BANANA_LIKE_HD_MODEL);
    expect(hd?.aspectRatio).toBeUndefined();

    const oss = planBananaLikeRequest({
        ...planBase,
        currentModel: 'nano-banana',
        hasReferenceImage: true,
        useOssJson: true,
    });
    expect(oss?.endpoint).toContain('/v1/images/generations?async=true');
    expect(oss?.useMultipart).toBe(false);

    const edits = planBananaLikeRequest({
        ...planBase,
        currentModel: 'nano-banana',
        hasReferenceImage: true,
        useOssJson: false,
        useAsyncMode: false,
    });
    expect(edits?.endpoint).toBe('https://ai.comfly.invalid/v1/images/edits');
    expect(edits?.useMultipart).toBe(true);

    const qwen = planBananaLikeRequest({
        ...planBase,
        currentModel: 'qwen-image',
        modelName: 'qwen-image',
    });
    expect(qwen?.model).toBe('qwen-image');
    expect(qwen?.endpoint).toContain('/v1/images/generations');

    expect(planBananaLikeRequest({ ...planBase, currentModel: 'nano-banana-2' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'nano-banana-2-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'nano-banana-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'gemini-3.1-flash-lite-image-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'gemini-3.1-flash-image-preview' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'gemini-nano-banana-2.1' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'gemini-nano-banana-2.1-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'gemini-nano-banana-3' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'nano-banana-3-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'qwen-image-edit' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'qwen-image-3-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'minimax-h3-image-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'z-image-turbo-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'moss-image-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'seedream-5.0-lite-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'seedream-5.0-pro-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'seedream-5.0-pro-us-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'seedream-5.5-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'muse-image-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'mai-image-2.5-pro-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'fibo-2-generate-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'grok-imagine-image-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'grok-imagine-image-quality-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'grok-imagine-image-2.0-fal' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'grsai-nano-banana' })).toBeNull();
    expect(planBananaLikeRequest({ ...planBase, currentModel: 'gpt-image-2' })).toBeNull();
});

it('maps HD model and builds JSON / form fields without FormData or size keys', () => {
    expect(resolveBananaLikeApiModel({
        currentModel: 'qwen-image',
        modelName: 'qwen-image',
        resolution: 'HD',
    })).toBe(BANANA_LIKE_HD_MODEL);

    const t2i = buildBananaLikeT2iPayload({
        model: 'nano-banana',
        prompt: 'a cat',
        aspectRatio: '1:1',
    });
    expect(t2i).toEqual({
        model: 'nano-banana',
        prompt: 'a cat',
        response_format: 'url',
        aspect_ratio: '1:1',
    });
    expect(t2i.n).toBeUndefined();
    expect(t2i.image_size).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const oss = buildBananaLikeOssPayload({
        model: BANANA_LIKE_HD_MODEL,
        prompt: '',
        image: 'https://cdn.invalid/a.png',
    });
    expect(oss).toMatchObject({
        model: BANANA_LIKE_HD_MODEL,
        prompt: 'enhance',
        n: 1,
        response_format: 'url',
        image: 'https://cdn.invalid/a.png',
    });
    expect(oss.image_size).toBeUndefined();
    expect(oss.aspect_ratio).toBeUndefined();

    expect(buildBananaLikeFormFields({
        model: 'nano-banana',
        prompt: '',
        aspectRatio: '9:16',
    })).toEqual({
        model: 'nano-banana',
        prompt: 'enhance',
        n: '1',
        response_format: 'url',
        aspect_ratio: '9:16',
    });
});

it('picks Banana Like refs only when marked i2i, whole strip', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickBananaLikeSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickBananaLikeSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickBananaLikeSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/bananaLikeRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('appendReferenceImagesViaPrepare');
    expect(source).not.toContain('processImageForAPI');
    expect(source).not.toContain('appendFirstMaskToFormData');
    expect(source).not.toContain('generate()');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('pickQwenImageEditSourceImages');
    expect(source).not.toContain('pickNanoBananaFalSourceImages');
});

it('useGeneration wires BananaLike protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planBananaLikeRequest');
    expect(source).toContain('pickBananaLikeSourceImages');
    expect(source).toContain('buildBananaLikeT2iPayload');
    expect(source).toContain('buildBananaLikeOssPayload');
    expect(source).toContain('buildBananaLikeFormFields');
    expect(source).toContain('bananaLikePayload');
});
