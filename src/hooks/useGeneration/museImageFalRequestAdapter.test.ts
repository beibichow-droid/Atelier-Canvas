import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    MUSE_IMAGE_FAL_API_PATH,
    MUSE_IMAGE_FAL_EDIT_API_PATH,
} from '../../utils/museImageFal';
import {
    buildMuseImageFalPayload,
    pickMuseImageFalSourceImages,
    planMuseImageFalRequest,
    MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES,
} from './museImageFalRequestAdapter';

it('plans Muse Image Fal t2i / edit and ignores Banana / official GPT', () => {
    const t2i = planMuseImageFalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${MUSE_IMAGE_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBeUndefined();
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect('generate' in (t2i || {})).toBe(false);
    expect(MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES).toBe(10);

    const edit = planMuseImageFalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '16:9',
        settings: { batchCount: 2 },
    });
    expect(edit?.endpoint).toContain(MUSE_IMAGE_FAL_EDIT_API_PATH);
    expect(edit?.aspectRatio).toBe('16:9');
    expect(edit?.numImages).toBe(2);

    expect(planMuseImageFalRequest({
        currentModel: 'nano-banana-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planMuseImageFalRequest({
        currentModel: 'gpt-image-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planMuseImageFalRequest({
        currentModel: 'gpt-image-2',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds Muse JSON omitting Auto aspect and banana-only fields', () => {
    const t2i = buildMuseImageFalPayload({
        prompt: '  cat ',
        numImages: 1,
        outputFormat: 'png',
        syncMode: false,
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        output_format: 'png',
        sync_mode: false,
    });
    expect(t2i.aspect_ratio).toBeUndefined();
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.safety_tolerance).toBeUndefined();
    expect(t2i.enable_web_search).toBeUndefined();
    expect(t2i.limit_generations).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildMuseImageFalPayload({
        prompt: 'edit',
        numImages: 2,
        outputFormat: 'jpeg',
        syncMode: true,
        aspectRatio: '9:16',
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit).toMatchObject({
        aspect_ratio: '9:16',
        image_urls: ['https://cdn.invalid/a.png'],
        sync_mode: true,
    });
});

it('picks Muse refs only when marked i2i, capped at protocol max', () => {
    const refs = Array.from({ length: MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES + 2 }, (_, i) =>
        `https://cdn.invalid/${i}.png`,
    );
    expect(pickMuseImageFalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, MUSE_IMAGE_FAL_MAX_REFERENCE_IMAGES));
    expect(pickMuseImageFalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickMuseImageFalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/museImageFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveMuseImageFalImageUrls');
    expect(source).not.toContain('falNanoBananaCommon');
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires Muse Image Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planMuseImageFalRequest');
    expect(source).toContain('pickMuseImageFalSourceImages');
    expect(source).toContain('buildMuseImageFalPayload');
    expect(source).toContain('resolveMuseImageFalImageUrls');
});
