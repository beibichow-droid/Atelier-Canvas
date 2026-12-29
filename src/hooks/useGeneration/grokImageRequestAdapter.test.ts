import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildGrokImageChatPayload,
    buildGrokImageFormFields,
    buildGrokImageJsonPayload,
    buildGrokImagePrompt,
    pickGrokImageSourceImages,
    planGrokImageRequest,
} from './grokImageRequestAdapter';

const planBase = {
    baseUrl: 'https://ai.comfly.invalid',
    prompt: 'a cat',
    ratio: '16:9',
    resolution: '2K',
    hasReferenceImage: false,
    hasRefImages: false,
    useAsyncMode: true,
    canComflyOssUrlJsonGenerations: false,
    outputN: 1,
};

it('plans Grok Image async t2i / 2.0 JSON / OSS JSON / edits / sync chat', () => {
    const t2i = planGrokImageRequest({
        ...planBase,
        currentModel: 'grok-imagine-image',
        modelName: 'grok-imagine-image',
    });
    expect(t2i?.mode).toBe('async-generations');
    expect(t2i?.endpoint).toBe('https://ai.comfly.invalid/v1/images/generations?async=true');
    expect(t2i?.useMultipart).toBe(false);
    expect(t2i?.maxRefs).toBe(3);
    expect(t2i?.aspectRatio).toBe('16:9');
    expect(t2i?.resolution).toBe('2k');
    expect(t2i?.useGrok20ImagesField).toBe(false);
    expect('generate' in (t2i || {})).toBe(false);

    const grok20 = planGrokImageRequest({
        ...planBase,
        currentModel: 'grok-imagine-image-2.0',
        hasReferenceImage: true,
        hasRefImages: true,
        quality: 'low',
        outputN: 4,
    });
    expect(grok20?.mode).toBe('async-generations');
    expect(grok20?.useGrok20ImagesField).toBe(true);
    expect(grok20?.maxRefs).toBe(5);
    expect(grok20?.quality).toBe('low');
    expect(grok20?.outputN).toBe(4);

    const oss = planGrokImageRequest({
        ...planBase,
        currentModel: 'grok-imagine-image-quality',
        hasReferenceImage: true,
        hasRefImages: true,
        canComflyOssUrlJsonGenerations: true,
    });
    expect(oss?.mode).toBe('async-generations');
    expect(oss?.useGrok20ImagesField).toBe(false);

    const edits = planGrokImageRequest({
        ...planBase,
        currentModel: 'grok-4.1-image',
        hasReferenceImage: true,
        hasRefImages: true,
        canComflyOssUrlJsonGenerations: false,
    });
    expect(edits?.mode).toBe('async-edits');
    expect(edits?.endpoint).toBe('https://ai.comfly.invalid/v1/images/edits?async=true');
    expect(edits?.useMultipart).toBe(true);

    const chat = planGrokImageRequest({
        ...planBase,
        currentModel: 'grok-imagine-image',
        useAsyncMode: false,
        ratio: 'Auto',
        resolution: 'Auto',
    });
    expect(chat?.mode).toBe('sync-chat');
    expect(chat?.endpoint).toBe('https://ai.comfly.invalid/v1/chat/completions');
    expect(chat?.aspectRatio).toBeUndefined();
    expect(chat?.resolution).toBeUndefined();
});

it('ignores Grok video / Flux / Qwen', () => {
    expect(planGrokImageRequest({ ...planBase, currentModel: 'grok-3' })).toBeNull();
    expect(planGrokImageRequest({ ...planBase, currentModel: 'grok-imagine-video-1.5' })).toBeNull();
    expect(planGrokImageRequest({ ...planBase, currentModel: 'flux-kontext' })).toBeNull();
    expect(planGrokImageRequest({ ...planBase, currentModel: 'qwen-image-edit' })).toBeNull();
    expect(planGrokImageRequest({ ...planBase, currentModel: 'grok-imagine-image-2.0-fal' })).toBeNull();
    expect(planGrokImageRequest({ ...planBase, currentModel: 'grok-imagine-image-fal' })).toBeNull();
    expect(planGrokImageRequest({ ...planBase, currentModel: 'grok-imagine-image-quality-fal' })).toBeNull();
});

it('builds prompt suffixes and JSON / form / chat payloads without FormData', () => {
    expect(buildGrokImagePrompt({
        prompt: '  ',
        ratio: '9:16',
        resolution: '1K',
        hasReferenceImage: true,
    })).toBe('参考上图修改\n\n请忽略参考图原始比例，按 9:16 比例输出图片。\n\n请生成 1K 分辨率的图片。');
    expect(buildGrokImagePrompt({
        prompt: 'walk',
        ratio: 'Auto',
        resolution: 'Auto',
        hasReferenceImage: false,
    })).toBe('walk');

    const json = buildGrokImageJsonPayload({
        model: 'grok-imagine-image-2.0',
        prompt: 'a cat',
        aspectRatio: '16:9',
        quality: 'medium',
        n: 2,
        images: [{ type: 'image_url', url: 'https://cdn.invalid/a.png' }],
    });
    expect(json).toMatchObject({
        model: 'grok-imagine-image-2.0',
        prompt: 'a cat',
        response_format: 'url',
        aspect_ratio: '16:9',
        quality: 'medium',
        n: 2,
        images: [{ type: 'image_url', url: 'https://cdn.invalid/a.png' }],
    });
    expect('image' in json).toBe(false);
    expect('setNodes' in json).toBe(false);

    const t2i = buildGrokImageJsonPayload({
        model: 'grok-imagine-image',
        prompt: 'sky',
        n: 1,
        image: 'https://cdn.invalid/a.png',
    });
    expect(t2i.n).toBeUndefined();
    expect(t2i.image).toBe('https://cdn.invalid/a.png');

    expect(buildGrokImageFormFields({
        model: 'grok-4.1-image',
        prompt: 'edit',
        resolution: '2k',
    })).toEqual({
        model: 'grok-4.1-image',
        prompt: 'edit',
        response_format: 'url',
        resolution: '2k',
    });

    const chat = buildGrokImageChatPayload({
        model: 'grok-imagine-image',
        prompt: 'a cat',
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(chat).toMatchObject({
        model: 'grok-imagine-image',
        stream: false,
        messages: [{
            role: 'user',
            content: [
                { type: 'text', text: 'a cat' },
                { type: 'image_url', image_url: { url: 'https://cdn.invalid/a.png' } },
            ],
        }],
    });
});

it('picks Grok Image refs only when marked i2i, capped by maxRefs', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png', 'https://cdn.invalid/c.png', 'https://cdn.invalid/d.png'];
    expect(pickGrokImageSourceImages({
        hasReferenceImage: true,
        refImages: refs,
        maxRefs: 3,
    })).toEqual(refs.slice(0, 3));
    expect(pickGrokImageSourceImages({
        hasReferenceImage: true,
        refImages: refs,
        maxRefs: 5,
    })).toEqual(refs);
    expect(pickGrokImageSourceImages({
        hasReferenceImage: false,
        refImages: refs,
        maxRefs: 3,
    })).toEqual([]);
    expect(pickGrokImageSourceImages({
        hasReferenceImage: true,
        refImages: [],
        maxRefs: 3,
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/grokImageRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('appendReferenceImagesViaPrepare');
    expect(source).not.toContain('processImageForAPI');
    expect(source).not.toContain('appendFirstMaskToFormData');
    expect(source).not.toContain('getBlobFromUrl');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planFluxKontextRequest');
    expect(source).not.toContain('planQwenImageEditRequest');
});

it('useGeneration wires Grok Image protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrokImageRequest');
    expect(source).toContain('pickGrokImageSourceImages');
    expect(source).toContain('buildGrokImageJsonPayload');
    expect(source).toContain('buildGrokImageFormFields');
    expect(source).toContain('buildGrokImageChatPayload');
    expect(source).toContain('grokImagePayload');
    expect(source).not.toContain('refImages.slice(0, grokPlan.maxRefs)');
});
