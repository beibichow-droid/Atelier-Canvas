import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    NANO_BANANA_2_FAL_API_PATH,
    NANO_BANANA_2_FAL_EDIT_API_PATH,
} from '../../utils/nanoBanana2Fal';
import {
    buildNanoBanana2FalPayload,
    pickNanoBanana2FalSourceImages,
    planNanoBanana2FalRequest,
} from './nanoBanana2FalRequestAdapter';

it('plans Nano Banana Pro Fal t2i / edit and ignores Flash / basic / GPT Fal', () => {
    const t2i = planNanoBanana2FalRequest({
        currentModel: 'nano-banana-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: 'Auto',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${NANO_BANANA_2_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBe('1:1');
    expect(t2i?.resolution).toBe('1K');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect(t2i?.enableWebSearch).toBe(false);
    expect(t2i?.safetyTolerance).toBe('4');
    expect('generate' in (t2i || {})).toBe(false);

    const edit = planNanoBanana2FalRequest({
        currentModel: 'nano-banana-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: 'Auto',
        resolution: '4K',
        settings: {
            falEnableWebSearch: true,
            falSafetyTolerance: '6',
            batchCount: 2,
        },
    });
    expect(edit?.endpoint).toContain(NANO_BANANA_2_FAL_EDIT_API_PATH);
    expect(edit?.aspectRatio).toBe('auto');
    expect(edit?.resolution).toBe('4K');
    expect(edit?.enableWebSearch).toBe(true);
    expect(edit?.safetyTolerance).toBe('6');
    expect(edit?.numImages).toBe(2);

    expect(planNanoBanana2FalRequest({
        currentModel: 'gemini-3.1-flash-image-preview-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
        resolution: '1K',
    })).toBeNull();
    expect(planNanoBanana2FalRequest({
        currentModel: 'gemini-3.1-flash-lite-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
        resolution: '1K',
    })).toBeNull();
    expect(planNanoBanana2FalRequest({
        currentModel: 'nano-banana-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
        resolution: '1K',
    })).toBeNull();
    expect(planNanoBanana2FalRequest({
        currentModel: 'gpt-image-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
});

it('builds Pro Fal JSON with limit_generations false', () => {
    const t2i = buildNanoBanana2FalPayload({
        prompt: '  cat ',
        numImages: 1,
        aspectRatio: '1:1',
        outputFormat: 'png',
        resolution: '1K',
        safetyTolerance: '4',
        syncMode: false,
        enableWebSearch: false,
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        aspect_ratio: '1:1',
        output_format: 'png',
        resolution: '1K',
        safety_tolerance: '4',
        sync_mode: false,
        limit_generations: false,
        enable_web_search: false,
    });
    expect(t2i.image_urls).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildNanoBanana2FalPayload({
        prompt: 'edit',
        numImages: 2,
        aspectRatio: 'auto',
        outputFormat: 'jpeg',
        resolution: '2K',
        safetyTolerance: '1',
        syncMode: true,
        enableWebSearch: true,
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit.limit_generations).toBe(false);
    expect(edit.image_urls).toEqual(['https://cdn.invalid/a.png']);
});

it('picks Pro Fal refs only when marked i2i, without inventing a cap', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png', 'https://cdn.invalid/c.png'];
    expect(pickNanoBanana2FalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickNanoBanana2FalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickNanoBanana2FalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/nanoBanana2FalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveNanoBanana2FalImageUrls');
    expect(source).not.toContain('nanoBanana2FlashFal');
    expect(source).not.toContain('limit_generations: true');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planNanoBananaFalRequest');
    expect(source).not.toContain('planGemini31FlashImageFalRequest');
});

it('useGeneration wires Nano Banana Pro Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planNanoBanana2FalRequest');
    expect(source).toContain('pickNanoBanana2FalSourceImages');
    expect(source).toContain('buildNanoBanana2FalPayload');
    expect(source).toContain('resolveNanoBanana2FalImageUrls');
});
