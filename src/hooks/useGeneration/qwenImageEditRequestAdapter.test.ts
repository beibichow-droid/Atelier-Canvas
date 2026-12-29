import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildQwenImageEditFormFields,
    buildQwenImageEditOssPayload,
    pickQwenImageEditSourceImages,
    planQwenImageEditRequest,
    QWEN_IMAGE_EDIT_DEFAULT_MODEL,
    QWEN_IMAGE_EDIT_DEFAULT_PROMPT,
    QWEN_IMAGE_EDIT_MISSING_IMAGE_ERROR,
    resolveQwenImageEditSize,
} from './qwenImageEditRequestAdapter';

it('plans Qwen Image Edit OSS JSON vs edits and ignores Flux / Muse / GPT', () => {
    const oss = planQwenImageEditRequest({
        currentModel: 'qwen-image-edit',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '9:16',
        useAsyncMode: true,
        useOssJson: true,
    });
    expect(oss?.endpoint).toBe('https://ai.comfly.invalid/v1/images/generations?async=true');
    expect(oss?.useMultipart).toBe(false);
    expect(oss?.model).toBe(QWEN_IMAGE_EDIT_DEFAULT_MODEL);
    expect(oss?.size).toBe('1024x1792');
    expect('generate' in (oss || {})).toBe(false);

    const edits = planQwenImageEditRequest({
        currentModel: 'qwen-image-edit-2509',
        baseUrl: 'https://ai.comfly.invalid',
        modelName: 'qwen-image-edit-plus',
        ratio: 'Auto',
        useAsyncMode: false,
        useOssJson: false,
    });
    expect(edits?.endpoint).toBe('https://ai.comfly.invalid/v1/images/edits');
    expect(edits?.useMultipart).toBe(true);
    expect(edits?.model).toBe('qwen-image-edit-plus');
    expect(edits?.size).toBe('1024x1024');

    expect(planQwenImageEditRequest({
        currentModel: 'flux-kontext',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        useAsyncMode: true,
        useOssJson: false,
    })).toBeNull();
    expect(planQwenImageEditRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        useAsyncMode: true,
        useOssJson: false,
    })).toBeNull();
    expect(planQwenImageEditRequest({
        currentModel: 'gpt-image-2',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        useAsyncMode: true,
        useOssJson: false,
    })).toBeNull();
});

it('maps Qwen sizes and builds OSS JSON plus edits fields without FormData', () => {
    expect(resolveQwenImageEditSize('16:9')).toBe('1792x1024');
    expect(resolveQwenImageEditSize('21:9')).toBe('1792x1024');
    expect(resolveQwenImageEditSize('unknown')).toBe('1024x1024');

    const json = buildQwenImageEditOssPayload({
        model: QWEN_IMAGE_EDIT_DEFAULT_MODEL,
        prompt: '   ',
        size: '1024x1024',
        image: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    });
    expect(json).toMatchObject({
        model: QWEN_IMAGE_EDIT_DEFAULT_MODEL,
        prompt: QWEN_IMAGE_EDIT_DEFAULT_PROMPT,
        response_format: 'url',
        size: '1024x1024',
        n: 1,
        image: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    });
    expect('setNodes' in json).toBe(false);

    const fields = buildQwenImageEditFormFields({
        model: QWEN_IMAGE_EDIT_DEFAULT_MODEL,
        prompt: 'edit sky',
        size: '1536x1024',
    });
    expect(fields).toEqual({
        model: QWEN_IMAGE_EDIT_DEFAULT_MODEL,
        prompt: 'edit sky',
        size: '1536x1024',
        n: '1',
    });
});

it('requires Qwen edit refs and copies the whole strip', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickQwenImageEditSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickQwenImageEditSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickQwenImageEditSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
    expect(QWEN_IMAGE_EDIT_MISSING_IMAGE_ERROR).toMatch(/需要参考图片/);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/qwenImageEditRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('appendReferenceImagesViaPrepare');
    expect(source).not.toContain('processImageForAPI');
    expect(source).not.toContain('appendFirstMaskToFormData');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planFluxKontextRequest');
    expect(source).not.toContain('planBananaLikeRequest');
});

it('useGeneration wires Qwen Image Edit protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planQwenImageEditRequest');
    expect(source).toContain('pickQwenImageEditSourceImages');
    expect(source).toContain('buildQwenImageEditOssPayload');
    expect(source).toContain('buildQwenImageEditFormFields');
    expect(source).toContain('qwenImageEditPayload');
    expect(source).toContain('QWEN_IMAGE_EDIT_MISSING_IMAGE_ERROR');
});
