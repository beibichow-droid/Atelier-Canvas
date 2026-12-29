import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    GROK_IMAGINE_IMAGE_FAL_API_PATH,
    GROK_IMAGINE_IMAGE_FAL_EDIT_API_PATH,
    GROK_IMAGINE_IMAGE_QUALITY_FAL_API_PATH,
    GROK_IMAGINE_IMAGE_QUALITY_FAL_EDIT_API_PATH,
} from '../../utils/grokImagineImageFal';
import {
    buildGrokImagineImageFalPayload,
    pickGrokImagineImageFalSourceImages,
    planGrokImagineImageFalRequest,
    GROK_IMAGINE_IMAGE_FAL_MAX_REFERENCE_IMAGES,
} from './grokImagineImageFalRequestAdapter';

it('plans Grok Imagine / Quality Fal t2i / edit and ignores official Grok / 2.0 Fal', () => {
    const t2i = planGrokImagineImageFalRequest({
        currentModel: 'grok-imagine-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: '2K',
        settings: { batchSize: 9, falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${GROK_IMAGINE_IMAGE_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBe('1:1');
    expect(t2i?.resolution).toBe('2k');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.syncMode).toBe(true);
    expect(t2i && 'quality' in t2i).toBe(false);
    expect('generate' in (t2i || {})).toBe(false);
    expect(GROK_IMAGINE_IMAGE_FAL_MAX_REFERENCE_IMAGES).toBe(3);

    const qualityT2i = planGrokImagineImageFalRequest({
        currentModel: 'grok-imagine-image-quality-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '16:9',
        settings: { batchCount: 2, resolution: '1K' },
    });
    expect(qualityT2i?.endpoint).toBe(`https://comfly.invalid/fal/${GROK_IMAGINE_IMAGE_QUALITY_FAL_API_PATH}`);
    expect(qualityT2i?.aspectRatio).toBe('16:9');
    expect(qualityT2i?.numImages).toBe(2);

    const edit = planGrokImagineImageFalRequest({
        currentModel: 'grok-imagine-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: 'Auto',
        settings: { batchCount: 2, resolution: '1K' },
    });
    expect(edit?.endpoint).toContain(GROK_IMAGINE_IMAGE_FAL_EDIT_API_PATH);
    expect(edit?.aspectRatio).toBe('auto');
    expect(edit?.numImages).toBe(2);

    const qualityEdit = planGrokImagineImageFalRequest({
        currentModel: 'grok-imagine-image-quality-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '9:16',
    });
    expect(qualityEdit?.endpoint).toContain(GROK_IMAGINE_IMAGE_QUALITY_FAL_EDIT_API_PATH);
    expect(qualityEdit?.aspectRatio).toBe('9:16');

    expect(planGrokImagineImageFalRequest({
        currentModel: 'grok-imagine-image',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planGrokImagineImageFalRequest({
        currentModel: 'grok-imagine-image-2.0-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planGrokImagineImageFalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds Fal JSON without official n / images / quality fields', () => {
    const t2i = buildGrokImagineImageFalPayload({
        prompt: '  cat ',
        numImages: 1,
        aspectRatio: '1:1',
        resolution: '1k',
        syncMode: false,
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        aspect_ratio: '1:1',
        resolution: '1k',
        sync_mode: false,
    });
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.n).toBeUndefined();
    expect(t2i.images).toBeUndefined();
    expect(t2i.model).toBeUndefined();
    expect(t2i.quality).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildGrokImagineImageFalPayload({
        prompt: 'edit',
        numImages: 2,
        aspectRatio: 'auto',
        resolution: '2k',
        syncMode: true,
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit).toMatchObject({
        aspect_ratio: 'auto',
        resolution: '2k',
        image_urls: ['https://cdn.invalid/a.png'],
        sync_mode: true,
    });
    expect(edit.quality).toBeUndefined();
});

it('picks Fal refs only when marked i2i, capped at 3', () => {
    const refs = Array.from({ length: GROK_IMAGINE_IMAGE_FAL_MAX_REFERENCE_IMAGES + 2 }, (_, i) =>
        `https://cdn.invalid/${i}.png`,
    );
    expect(pickGrokImagineImageFalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, GROK_IMAGINE_IMAGE_FAL_MAX_REFERENCE_IMAGES));
    expect(pickGrokImagineImageFalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickGrokImagineImageFalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/grokImagineImageFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveGrokImagineImageFalImageUrls');
    expect(source).not.toContain('planGrokImageRequest');
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires Grok Imagine Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrokImagineImageFalRequest');
    expect(source).toContain('pickGrokImagineImageFalSourceImages');
    expect(source).toContain('buildGrokImagineImageFalPayload');
    expect(source).toContain('resolveGrokImagineImageFalImageUrls');
});
