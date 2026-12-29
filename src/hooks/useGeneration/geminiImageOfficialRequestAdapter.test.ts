import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildGeminiImageOfficialPayload,
    pickGeminiImageOfficialSourceImages,
    planGeminiImageOfficialRequest,
    resolveGeminiImageOfficialImageSize,
    toGeminiImageOfficialInlineData,
    GEMINI_IMAGE_OFFICIAL_DEFAULT_MODEL,
    GEMINI_IMAGE_OFFICIAL_MAX_REFERENCE_IMAGES,
} from './geminiImageOfficialRequestAdapter';

it('plans Gemini official generateContent and ignores Fal / Veo / preview-without-official', () => {
    const flash = planGeminiImageOfficialRequest({
        currentModel: 'gemini-3.1-flash-image-official',
        baseUrl: 'https://generativelanguage.googleapis.com/',
        ratio: 'Auto',
        resolution: 'Auto',
    });
    expect(flash?.endpoint).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image:generateContent',
    );
    expect(flash?.model).toBe(GEMINI_IMAGE_OFFICIAL_DEFAULT_MODEL);
    expect(flash?.aspectRatio).toBeUndefined();
    expect(flash?.imageSize).toBe('2K');
    expect(flash?.includeImageSize).toBe(true);
    expect(flash?.maxRefs).toBe(GEMINI_IMAGE_OFFICIAL_MAX_REFERENCE_IMAGES);
    expect('generate' in (flash || {})).toBe(false);

    const gemini25 = planGeminiImageOfficialRequest({
        currentModel: 'gemini-2.5-flash-image-official',
        baseUrl: 'https://generativelanguage.googleapis.com',
        modelName: 'gemini-2.5-flash-image',
        ratio: '16:9',
        resolution: '1K',
    });
    expect(gemini25?.includeImageSize).toBe(false);
    expect(gemini25?.aspectRatio).toBe('16:9');
    expect(gemini25?.maxRefs).toBe(3);
    expect(gemini25?.endpoint).toContain('/gemini-2.5-flash-image:generateContent');

    expect(planGeminiImageOfficialRequest({
        currentModel: 'gemini-3.1-flash-image-preview-fal',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
    expect(planGeminiImageOfficialRequest({
        currentModel: 'gemini-3.1-flash-image-preview',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
    expect(planGeminiImageOfficialRequest({
        currentModel: 'veo-3.1-official',
        baseUrl: 'https://generativelanguage.googleapis.com',
        ratio: '16:9',
        resolution: '720P',
    })).toBeNull();
    expect(planGeminiImageOfficialRequest({
        currentModel: 'wan-2.6-image-official',
        baseUrl: 'https://dashscope.invalid',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
});

it('maps imageSize and builds camelCase payload without FormData', () => {
    expect(resolveGeminiImageOfficialImageSize('4K')).toBe('4K');
    expect(resolveGeminiImageOfficialImageSize('512px')).toBe('512');
    expect(resolveGeminiImageOfficialImageSize('Auto')).toBe('2K');

    const inline = toGeminiImageOfficialInlineData('data:image/jpeg;base64,abc');
    expect(inline).toEqual({ inline_data: { mime_type: 'image/jpeg', data: 'abc' } });

    const withSize = buildGeminiImageOfficialPayload({
        prompt: 'a lantern',
        aspectRatio: '9:16',
        imageSize: '2K',
        includeImageSize: true,
        inlineDataParts: [inline],
    });
    expect(withSize).toEqual({
        contents: [{
            role: 'user',
            parts: [
                { text: 'a lantern' },
                { inline_data: { mime_type: 'image/jpeg', data: 'abc' } },
            ],
        }],
        generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
            imageConfig: { aspectRatio: '9:16', imageSize: '2K' },
        },
    });
    expect('setNodes' in withSize).toBe(false);

    const noSize = buildGeminiImageOfficialPayload({
        prompt: 'sky',
        aspectRatio: '1:1',
        imageSize: '2K',
        includeImageSize: false,
    });
    expect(noSize.generationConfig).toEqual({
        responseModalities: ['TEXT', 'IMAGE'],
        imageConfig: { aspectRatio: '1:1' },
    });
});

it('picks Gemini official refs only when marked i2i, capped by maxRefs', () => {
    const refs = Array.from({ length: 16 }, (_, i) => `https://cdn.invalid/${i}.png`);
    expect(pickGeminiImageOfficialSourceImages({
        hasReferenceImage: true,
        refImages: refs,
        maxRefs: GEMINI_IMAGE_OFFICIAL_MAX_REFERENCE_IMAGES,
    })).toEqual(refs.slice(0, GEMINI_IMAGE_OFFICIAL_MAX_REFERENCE_IMAGES));
    expect(pickGeminiImageOfficialSourceImages({
        hasReferenceImage: false,
        refImages: refs,
        maxRefs: GEMINI_IMAGE_OFFICIAL_MAX_REFERENCE_IMAGES,
    })).toEqual([]);
    expect(pickGeminiImageOfficialSourceImages({
        hasReferenceImage: true,
        refImages: [],
        maxRefs: GEMINI_IMAGE_OFFICIAL_MAX_REFERENCE_IMAGES,
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/geminiImageOfficialRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('processImageForAPI');
    expect(source).not.toContain('fal-ai/nano-banana');
    expect(source).not.toContain('predictLongRunning');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('pickGeminiVeoOfficialRawInputs');
    expect(source).not.toContain('pickGemini31FlashImageFalSourceImages');
});

it('useGeneration wires Gemini image official protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGeminiImageOfficialRequest');
    expect(source).toContain('pickGeminiImageOfficialSourceImages');
    expect(source).toContain('buildGeminiImageOfficialPayload');
    expect(source).toContain('toGeminiImageOfficialInlineData');
    expect(source).not.toContain('refImages.slice(0, geminiImagePlan.maxRefs)');
});
