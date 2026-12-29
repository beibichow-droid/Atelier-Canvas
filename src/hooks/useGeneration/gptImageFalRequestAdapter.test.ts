import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    GPT_IMAGE_25_FLARE_FAL_EDIT_API_PATH,
    GPT_IMAGE_2_FAL_API_PATH,
} from '../../utils/gptImage2Fal';
import {
    buildGptImageFalPayload,
    maxGptImageFalReferenceImages,
    pickGptImageFalSourceImages,
    planGptImageFalRequest,
    GPT_IMAGE_FAL_DEFAULT_MAX_REFERENCE_IMAGES,
} from './gptImageFalRequestAdapter';

it('plans GPT Image Fal t2i / edit and ignores official / Nano Banana', () => {
    const t2i = planGptImageFalRequest({
        currentModel: 'gpt-image-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        settings: { gptImageQuality: 'medium', batchSize: 8, falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${GPT_IMAGE_2_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.quality).toBe('medium');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.syncMode).toBe(true);
    expect(t2i?.background).toBeUndefined();
    expect(t2i?.outputFormat).toBe('png');
    expect('generate' in (t2i || {})).toBe(false);

    const edit25 = planGptImageFalRequest({
        currentModel: 'gpt-image-2.5-flare-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        settings: {
            gptImageQuality: 'xhigh',
            gptImageBackground: 'transparent',
            batchCount: 12,
            gptImage2AspectRatio: '1:1',
            gptImage2Resolution: 'auto',
        },
    });
    expect(edit25?.endpoint).toContain(GPT_IMAGE_25_FLARE_FAL_EDIT_API_PATH);
    expect(edit25?.isEdit).toBe(true);
    expect(edit25?.quality).toBe('xhigh');
    expect(edit25?.background).toBe('transparent');
    expect(edit25?.numImages).toBe(10);
    expect(edit25?.imageSize).toBe('auto');
    expect(maxGptImageFalReferenceImages('gpt-image-2-fal')).toBe(
        GPT_IMAGE_FAL_DEFAULT_MAX_REFERENCE_IMAGES,
    );
    expect(maxGptImageFalReferenceImages('gpt-image-2.5-sunburst-fal')).toBe(16);

    expect(planGptImageFalRequest({
        currentModel: 'gpt-image-2',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
    })).toBeNull();
    expect(planGptImageFalRequest({
        currentModel: 'nano-banana-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
    })).toBeNull();
});

it('builds Fal JSON without setNodes / generate()', () => {
    const t2i = buildGptImageFalPayload({
        prompt: '  cat ',
        imageSize: 'square',
        quality: 'high',
        numImages: 2,
        outputFormat: 'png',
        syncMode: false,
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        image_size: 'square',
        quality: 'high',
        num_images: 2,
        output_format: 'png',
        sync_mode: false,
    });
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.background).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildGptImageFalPayload({
        prompt: 'edit',
        imageSize: 'auto',
        quality: 'auto',
        numImages: 1,
        outputFormat: 'png',
        syncMode: true,
        background: 'transparent',
        imageUrls: ['https://cdn.invalid/a.png'],
        maskBase64: 'abc',
    });
    expect(edit).toMatchObject({
        background: 'transparent',
        image_urls: ['https://cdn.invalid/a.png'],
        mask_url: 'data:image/png;base64,abc',
        sync_mode: true,
    });
});

it('picks GPT Image Fal refs only when marked i2i, using 2.0 / 2.5 caps', () => {
    const refs = Array.from({ length: 18 }, (_, i) => `https://cdn.invalid/${i}.png`);
    expect(pickGptImageFalSourceImages({
        currentModel: 'gpt-image-2-fal',
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, maxGptImageFalReferenceImages('gpt-image-2-fal')));
    expect(pickGptImageFalSourceImages({
        currentModel: 'gpt-image-2.5-sunburst-fal',
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, maxGptImageFalReferenceImages('gpt-image-2.5-sunburst-fal')));
    expect(pickGptImageFalSourceImages({
        currentModel: 'gpt-image-2-fal',
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickGptImageFalSourceImages({
        currentModel: 'gpt-image-2-fal',
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/gptImageFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveGptImage2FalImageUrls');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('buildOpenAiImageRequest');
});

it('useGeneration wires GPT Image Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGptImageFalRequest');
    expect(source).toContain('pickGptImageFalSourceImages');
    expect(source).toContain('buildGptImageFalPayload');
    expect(source).toContain('resolveGptImage2FalImageUrls');
    expect(source).toContain('await prepareGptImageFalMask(markerMasks[0].mask)');
    expect(source).not.toContain('maxGptImageFalReferenceImages');
});
