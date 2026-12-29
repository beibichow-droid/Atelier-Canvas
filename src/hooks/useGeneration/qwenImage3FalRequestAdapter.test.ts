import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    QWEN_IMAGE_3_FAL_API_PATH,
    QWEN_IMAGE_3_FAL_EDIT_API_PATH,
} from '../../utils/qwenImage3Fal';
import {
    buildQwenImage3FalPayload,
    pickQwenImage3FalSourceImages,
    planQwenImage3FalRequest,
    QWEN_IMAGE_3_FAL_MAX_REFERENCE_IMAGES,
} from './qwenImage3FalRequestAdapter';

it('plans Qwen Image 3 Fal t2i / edit and ignores Qwen Image Edit / other Fal', () => {
    const t2i = planQwenImage3FalRequest({
        currentModel: 'qwen-image-3-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: '2K',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true, seed: 7 },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${QWEN_IMAGE_3_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.imageSize).toEqual({ width: 2048, height: 2048 });
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect(t2i?.promptExtend).toBe(true);
    expect(t2i?.seed).toBe(7);
    expect('generate' in (t2i || {})).toBe(false);
    expect(QWEN_IMAGE_3_FAL_MAX_REFERENCE_IMAGES).toBe(3);

    const edit = planQwenImage3FalRequest({
        currentModel: 'qwen-image-3-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '16:9',
        settings: { batchCount: 2, promptExtend: false, resolution: '1K' },
    });
    expect(edit?.endpoint).toContain(QWEN_IMAGE_3_FAL_EDIT_API_PATH);
    expect(edit?.imageSize).toEqual({ width: 1024, height: 576 });
    expect(edit?.numImages).toBe(2);
    expect(edit?.promptExtend).toBe(false);

    expect(planQwenImage3FalRequest({
        currentModel: 'qwen-image-edit',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planQwenImage3FalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planQwenImage3FalRequest({
        currentModel: 'qwen-image',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds Qwen JSON omitting Auto edit size and banana-only fields', () => {
    const t2i = buildQwenImage3FalPayload({
        prompt: '  cat ',
        numImages: 1,
        outputFormat: 'png',
        syncMode: false,
        promptExtend: true,
        imageSize: 'square_hd',
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        output_format: 'png',
        sync_mode: false,
        enable_prompt_expansion: true,
        image_size: 'square_hd',
    });
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.safety_tolerance).toBeUndefined();
    expect(t2i.enable_web_search).toBeUndefined();
    expect(t2i.aspect_ratio).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildQwenImage3FalPayload({
        prompt: 'edit',
        numImages: 2,
        outputFormat: 'jpeg',
        syncMode: true,
        promptExtend: false,
        seed: 42,
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit).toMatchObject({
        image_urls: ['https://cdn.invalid/a.png'],
        sync_mode: true,
        enable_prompt_expansion: false,
        seed: 42,
    });
    expect(edit.image_size).toBeUndefined();
});

it('picks Qwen refs only when marked i2i, capped at 3', () => {
    const refs = Array.from({ length: QWEN_IMAGE_3_FAL_MAX_REFERENCE_IMAGES + 2 }, (_, i) =>
        `https://cdn.invalid/${i}.png`,
    );
    expect(pickQwenImage3FalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, QWEN_IMAGE_3_FAL_MAX_REFERENCE_IMAGES));
    expect(pickQwenImage3FalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickQwenImage3FalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/qwenImage3FalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveQwenImage3FalImageUrls');
    expect(source).not.toContain('qwenImageEditRequestAdapter');
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires Qwen Image 3 Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planQwenImage3FalRequest');
    expect(source).toContain('pickQwenImage3FalSourceImages');
    expect(source).toContain('buildQwenImage3FalPayload');
    expect(source).toContain('resolveQwenImage3FalImageUrls');
});
