import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    NANO_BANANA_2_FLASH_FAL_API_PATH,
    NANO_BANANA_2_FLASH_FAL_EDIT_API_PATH,
} from '../../utils/nanoBanana2FlashFal';
import {
    buildGemini31FlashImageFalPayload,
    pickGemini31FlashImageFalSourceImages,
    planGemini31FlashImageFalRequest,
} from './gemini31FlashImageFalRequestAdapter';

it('plans Flash Image Fal t2i / edit and ignores Pro / basic / Muse', () => {
    const t2i = planGemini31FlashImageFalRequest({
        currentModel: 'gemini-3.1-flash-image-preview-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: 'Auto',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${NANO_BANANA_2_FLASH_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBe('auto');
    expect(t2i?.resolution).toBe('1K');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect(t2i?.enableWebSearch).toBe(false);
    expect(t2i?.safetyTolerance).toBe('4');
    expect('generate' in (t2i || {})).toBe(false);

    const edit = planGemini31FlashImageFalRequest({
        currentModel: 'gemini-3.1-flash-image-preview-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '9:16',
        resolution: '512px',
        settings: {
            falEnableWebSearch: true,
            falSafetyTolerance: '1',
            batchCount: 2,
        },
    });
    expect(edit?.endpoint).toContain(NANO_BANANA_2_FLASH_FAL_EDIT_API_PATH);
    expect(edit?.aspectRatio).toBe('9:16');
    expect(edit?.resolution).toBe('0.5K');
    expect(edit?.enableWebSearch).toBe(true);
    expect(edit?.safetyTolerance).toBe('1');
    expect(edit?.numImages).toBe(2);

    expect(planGemini31FlashImageFalRequest({
        currentModel: 'nano-banana-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: '1K',
    })).toBeNull();
    expect(planGemini31FlashImageFalRequest({
        currentModel: 'nano-banana-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
        resolution: '1K',
    })).toBeNull();
    expect(planGemini31FlashImageFalRequest({
        currentModel: 'gemini-3.1-flash-lite-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: '1K',
    })).toBeNull();
    expect(planGemini31FlashImageFalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
});

it('builds Flash Fal JSON with limit_generations true', () => {
    const t2i = buildGemini31FlashImageFalPayload({
        prompt: '  cat ',
        numImages: 1,
        aspectRatio: 'auto',
        outputFormat: 'png',
        resolution: '1K',
        safetyTolerance: '4',
        syncMode: false,
        enableWebSearch: false,
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        aspect_ratio: 'auto',
        output_format: 'png',
        resolution: '1K',
        safety_tolerance: '4',
        sync_mode: false,
        limit_generations: true,
        enable_web_search: false,
    });
    expect(t2i.image_urls).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildGemini31FlashImageFalPayload({
        prompt: 'edit',
        numImages: 2,
        aspectRatio: '16:9',
        outputFormat: 'jpeg',
        resolution: '0.5K',
        safetyTolerance: '6',
        syncMode: true,
        enableWebSearch: true,
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit.limit_generations).toBe(true);
    expect(edit.image_urls).toEqual(['https://cdn.invalid/a.png']);
});

it('picks Flash Fal refs only when marked i2i, without inventing a cap', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickGemini31FlashImageFalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickGemini31FlashImageFalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickGemini31FlashImageFalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/gemini31FlashImageFalRequestAdapter.ts'),
        'utf8',
    );
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveGemini31FlashImageFalImageUrls');
    expect(source).not.toContain('nanoBanana2Fal.ts');
    expect(source).not.toContain('limit_generations: false');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planNanoBanana2FalRequest');
    expect(source).not.toContain('planNanoBananaFalRequest');
});

it('useGeneration wires Flash Image Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGemini31FlashImageFalRequest');
    expect(source).toContain('pickGemini31FlashImageFalSourceImages');
    expect(source).toContain('buildGemini31FlashImageFalPayload');
    expect(source).toContain('resolveGemini31FlashImageFalImageUrls');
});
