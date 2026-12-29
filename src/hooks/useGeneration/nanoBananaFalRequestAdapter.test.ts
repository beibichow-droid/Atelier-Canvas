import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    NANO_BANANA_FAL_API_PATH,
    NANO_BANANA_FAL_EDIT_API_PATH,
} from '../../utils/nanoBananaFal';
import {
    buildNanoBananaFalPayload,
    pickNanoBananaFalSourceImages,
    planNanoBananaFalRequest,
} from './nanoBananaFalRequestAdapter';

it('plans basic Nano Banana Fal t2i / edit and ignores Pro / Flash / Muse', () => {
    const t2i = planNanoBananaFalRequest({
        currentModel: 'nano-banana-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${NANO_BANANA_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBe('1:1');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect(t2i?.enableWebSearch).toBe(false);
    expect(t2i?.safetyTolerance).toBe('4');
    expect('resolution' in (t2i || {})).toBe(false);
    expect('generate' in (t2i || {})).toBe(false);

    const edit = planNanoBananaFalRequest({
        currentModel: 'nano-banana-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: 'Auto',
        settings: {
            falEnableWebSearch: true,
            falSafetyTolerance: '6',
            batchCount: 2,
        },
    });
    expect(edit?.endpoint).toContain(NANO_BANANA_FAL_EDIT_API_PATH);
    expect(edit?.aspectRatio).toBe('auto');
    expect(edit?.enableWebSearch).toBe(true);
    expect(edit?.safetyTolerance).toBe('6');
    expect(edit?.numImages).toBe(2);

    expect(planNanoBananaFalRequest({
        currentModel: 'nano-banana-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
    })).toBeNull();
    expect(planNanoBananaFalRequest({
        currentModel: 'gemini-3.1-flash-image-preview-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
    })).toBeNull();
    expect(planNanoBananaFalRequest({
        currentModel: 'gemini-3.1-flash-lite-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
    })).toBeNull();
    expect(planNanoBananaFalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds basic Fal JSON without resolution', () => {
    const t2i = buildNanoBananaFalPayload({
        prompt: '  cat ',
        numImages: 1,
        aspectRatio: '1:1',
        outputFormat: 'png',
        safetyTolerance: '4',
        syncMode: false,
        enableWebSearch: false,
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        aspect_ratio: '1:1',
        output_format: 'png',
        safety_tolerance: '4',
        sync_mode: false,
        limit_generations: false,
        enable_web_search: false,
    });
    expect(t2i.resolution).toBeUndefined();
    expect(t2i.image_urls).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildNanoBananaFalPayload({
        prompt: 'edit',
        numImages: 2,
        aspectRatio: 'auto',
        outputFormat: 'jpeg',
        safetyTolerance: '1',
        syncMode: true,
        enableWebSearch: true,
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit.limit_generations).toBe(false);
    expect(edit.resolution).toBeUndefined();
    expect(edit.image_urls).toEqual(['https://cdn.invalid/a.png']);
});

it('picks basic Fal refs only when marked i2i, without inventing a cap', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickNanoBananaFalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickNanoBananaFalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickNanoBananaFalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/nanoBananaFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveNanoBananaFalImageUrls');
    expect(source).not.toContain('nanoBanana2Fal.ts');
    expect(source).not.toContain('nanoBanana2FlashFal');
    expect(source).not.toContain('resolution:');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planNanoBanana2FalRequest');
    expect(source).not.toContain('planGemini31FlashImageFalRequest');
});

it('useGeneration wires basic Nano Banana Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planNanoBananaFalRequest');
    expect(source).toContain('pickNanoBananaFalSourceImages');
    expect(source).toContain('buildNanoBananaFalPayload');
    expect(source).toContain('resolveNanoBananaFalImageUrls');
});
