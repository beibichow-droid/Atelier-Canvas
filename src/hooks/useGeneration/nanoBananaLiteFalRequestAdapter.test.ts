import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID,
    NANO_BANANA_LITE_FAL_API_PATH,
    NANO_BANANA_LITE_FAL_EDIT_API_PATH,
} from '../../utils/nanoBananaLiteFal';
import {
    buildGemini31FlashLiteImageFalPayload,
    pickGemini31FlashLiteImageFalSourceImages,
    planGemini31FlashLiteImageFalRequest,
} from './nanoBananaLiteFalRequestAdapter';

it('plans Lite Fal t2i / edit and ignores Pro / Flash / basic / Muse', () => {
    const t2i = planGemini31FlashLiteImageFalRequest({
        currentModel: GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${NANO_BANANA_LITE_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBe('auto');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect(t2i?.safetyTolerance).toBe('4');
    expect('resolution' in (t2i || {})).toBe(false);
    expect('enableWebSearch' in (t2i || {})).toBe(false);
    expect('generate' in (t2i || {})).toBe(false);

    const edit = planGemini31FlashLiteImageFalRequest({
        currentModel: GEMINI_31_FLASH_LITE_IMAGE_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '9:16',
        settings: {
            falSafetyTolerance: '1',
            batchCount: 2,
        },
    });
    expect(edit?.endpoint).toContain(NANO_BANANA_LITE_FAL_EDIT_API_PATH);
    expect(edit?.aspectRatio).toBe('9:16');
    expect(edit?.safetyTolerance).toBe('1');
    expect(edit?.numImages).toBe(2);

    expect(planGemini31FlashLiteImageFalRequest({
        currentModel: 'nano-banana-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
    })).toBeNull();
    expect(planGemini31FlashLiteImageFalRequest({
        currentModel: 'gemini-3.1-flash-image-preview-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
    })).toBeNull();
    expect(planGemini31FlashLiteImageFalRequest({
        currentModel: 'nano-banana-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
    })).toBeNull();
    expect(planGemini31FlashLiteImageFalRequest({
        currentModel: 'gemini-3.1-flash-lite-image',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds Lite Fal JSON without resolution / web search', () => {
    const t2i = buildGemini31FlashLiteImageFalPayload({
        prompt: '  cat ',
        numImages: 1,
        aspectRatio: 'auto',
        outputFormat: 'png',
        safetyTolerance: '4',
        syncMode: false,
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        aspect_ratio: 'auto',
        output_format: 'png',
        safety_tolerance: '4',
        sync_mode: false,
        limit_generations: true,
    });
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.resolution).toBeUndefined();
    expect(t2i.enable_web_search).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildGemini31FlashLiteImageFalPayload({
        prompt: 'edit',
        numImages: 2,
        aspectRatio: '16:9',
        outputFormat: 'jpeg',
        safetyTolerance: '6',
        syncMode: true,
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit.limit_generations).toBe(true);
    expect(edit.image_urls).toEqual(['https://cdn.invalid/a.png']);
    expect(edit.resolution).toBeUndefined();
    expect(edit.enable_web_search).toBeUndefined();
});

it('picks Lite Fal refs only when marked i2i, without inventing a cap', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickGemini31FlashLiteImageFalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickGemini31FlashLiteImageFalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickGemini31FlashLiteImageFalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/nanoBananaLiteFalRequestAdapter.ts'),
        'utf8',
    );
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveGemini31FlashLiteImageFalImageUrls');
    expect(source).not.toContain('nanoBanana2Fal.ts');
    expect(source).not.toContain('enable_web_search');
    expect(source).not.toContain('resolution');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planNanoBanana2FalRequest');
    expect(source).not.toContain('planNanoBananaFalRequest');
    expect(source).not.toContain('planGemini31FlashImageFalRequest');
});

it('useGeneration wires Lite Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGemini31FlashLiteImageFalRequest');
    expect(source).toContain('pickGemini31FlashLiteImageFalSourceImages');
    expect(source).toContain('buildGemini31FlashLiteImageFalPayload');
    expect(source).toContain('resolveGemini31FlashLiteImageFalImageUrls');
});
