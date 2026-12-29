import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    NANO_BANANA_21_FAL_API_PATH,
    NANO_BANANA_21_FAL_EDIT_API_PATH,
} from '../../utils/nanoBanana21Fal';
import {
    buildGeminiNanoBanana21FalPayload,
    pickGeminiNanoBanana21FalSourceImages,
    planGeminiNanoBanana21FalRequest,
} from './nanoBanana21FalRequestAdapter';

it('plans Nano Banana 2.1 Fal t2i / edit and ignores other banana channels', () => {
    const t2i = planGeminiNanoBanana21FalRequest({
        currentModel: 'gemini-nano-banana-2.1-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: 'Auto',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${NANO_BANANA_21_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBe('auto');
    expect(t2i?.resolution).toBe('1K');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect(t2i?.enableWebSearch).toBe(false);
    expect(t2i?.safetyTolerance).toBe('4');
    expect(t2i?.thinkingLevel).toBe('medium');
    expect('generate' in (t2i || {})).toBe(false);

    const edit = planGeminiNanoBanana21FalRequest({
        currentModel: 'gemini-nano-banana-2.1-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '8:1',
        resolution: '4K',
        settings: {
            falEnableWebSearch: true,
            falSafetyTolerance: '1',
            batchCount: 2,
        },
    });
    expect(edit?.endpoint).toContain(NANO_BANANA_21_FAL_EDIT_API_PATH);
    expect(edit?.endpoint).not.toContain('/edit/edit');
    expect(edit?.aspectRatio).toBe('8:1');
    expect(edit?.resolution).toBe('4K');
    expect(edit?.enableWebSearch).toBe(true);
    expect(edit?.safetyTolerance).toBe('1');
    expect(edit?.numImages).toBe(2);

    for (const currentModel of [
        'gemini-nano-banana-2.1',
        'nano-banana-2-fal',
        'gemini-3.1-flash-image-preview-fal',
        'gemini-3.1-flash-lite-image-fal',
        'nano-banana-fal',
    ]) {
        expect(planGeminiNanoBanana21FalRequest({
            currentModel,
            baseUrl: 'https://comfly.invalid',
            isEdit: false,
            ratio: 'Auto',
            resolution: '1K',
        })).toBeNull();
    }
});

it('builds Nano Banana 2.1 Fal JSON with limit_generations and medium thinking', () => {
    const t2i = buildGeminiNanoBanana21FalPayload({
        prompt: '  cat ',
        numImages: 1,
        aspectRatio: 'auto',
        outputFormat: 'png',
        resolution: '1K',
        safetyTolerance: '4',
        syncMode: false,
        enableWebSearch: false,
        thinkingLevel: 'medium',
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
        thinking_level: 'medium',
    });
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.system_prompt).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildGeminiNanoBanana21FalPayload({
        prompt: 'edit',
        numImages: 2,
        aspectRatio: '16:9',
        outputFormat: 'jpeg',
        resolution: '2K',
        safetyTolerance: '6',
        syncMode: true,
        enableWebSearch: true,
        thinkingLevel: 'medium',
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit.limit_generations).toBe(true);
    expect(edit.thinking_level).toBe('medium');
    expect(edit.image_urls).toEqual(['https://cdn.invalid/a.png']);
});

it('picks Nano Banana 2.1 Fal refs only when marked i2i', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'];
    expect(pickGeminiNanoBanana21FalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs);
    expect(pickGeminiNanoBanana21FalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickGeminiNanoBanana21FalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/nanoBanana21FalRequestAdapter.ts'),
        'utf8',
    );
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveGeminiNanoBanana21FalImageUrls');
    expect(source).not.toContain('nanoBanana2Fal.ts');
    expect(source).not.toContain('nanoBanana2FlashFal.ts');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planNanoBanana2FalRequest');
    expect(source).not.toContain('planGemini31FlashImageFalRequest');
});

it('useGeneration wires Nano Banana 2.1 Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGeminiNanoBanana21FalRequest');
    expect(source).toContain('pickGeminiNanoBanana21FalSourceImages');
    expect(source).toContain('buildGeminiNanoBanana21FalPayload');
    expect(source).toContain('resolveGeminiNanoBanana21FalImageUrls');
});
