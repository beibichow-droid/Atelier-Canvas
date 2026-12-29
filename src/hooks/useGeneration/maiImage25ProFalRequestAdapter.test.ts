import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    MAI_IMAGE_25_PRO_FAL_API_PATH,
    MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH,
} from '../../utils/maiImage25ProFal';
import {
    buildMaiImage25ProFalPayload,
    pickMaiImage25ProFalSourceImages,
    planMaiImage25ProFalRequest,
    MAI_IMAGE_25_PRO_FAL_MAX_REFERENCE_IMAGES,
} from './maiImage25ProFalRequestAdapter';

it('plans MAI Image 2.5 Pro Fal t2i / edit and ignores Muse / Banana / GPT', () => {
    const t2i = planMaiImage25ProFalRequest({
        currentModel: 'mai-image-2.5-pro-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${MAI_IMAGE_25_PRO_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBe('auto');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect('generate' in (t2i || {})).toBe(false);
    expect(MAI_IMAGE_25_PRO_FAL_MAX_REFERENCE_IMAGES).toBe(1);

    const edit = planMaiImage25ProFalRequest({
        currentModel: 'mai-image-2.5-pro-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '16:9',
        settings: { batchCount: 2 },
    });
    expect(edit?.endpoint).toContain(MAI_IMAGE_25_PRO_FAL_EDIT_API_PATH);
    expect(edit?.aspectRatio).toBe('16:9');
    expect(edit?.numImages).toBe(2);

    const fromSettings = planMaiImage25ProFalRequest({
        currentModel: 'mai-image-2.5-pro-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        settings: { ratio: '16.9' },
    });
    expect(fromSettings?.aspectRatio).toBe('16:9');

    expect(planMaiImage25ProFalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planMaiImage25ProFalRequest({
        currentModel: 'nano-banana-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planMaiImage25ProFalRequest({
        currentModel: 'gpt-image-2-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds MAI JSON with auto aspect and singular image_url', () => {
    const t2i = buildMaiImage25ProFalPayload({
        prompt: '  cat ',
        numImages: 1,
        outputFormat: 'png',
        syncMode: false,
        aspectRatio: 'auto',
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        aspect_ratio: 'auto',
        output_format: 'png',
        sync_mode: false,
    });
    expect(t2i.image_url).toBeUndefined();
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.safety_tolerance).toBeUndefined();
    expect(t2i.enable_web_search).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildMaiImage25ProFalPayload({
        prompt: 'edit',
        numImages: 2,
        outputFormat: 'jpeg',
        syncMode: true,
        aspectRatio: '9:16',
        imageUrls: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    });
    expect(edit).toMatchObject({
        aspect_ratio: '9:16',
        image_url: 'https://cdn.invalid/a.png',
        sync_mode: true,
    });
    expect(edit.width).toBeUndefined();
    expect(edit.height).toBeUndefined();
    expect(edit.image_urls).toBeUndefined();
});

it('picks MAI refs only when marked i2i, capped at one image', () => {
    const refs = ['https://cdn.invalid/0.png', 'https://cdn.invalid/1.png'];
    expect(pickMaiImage25ProFalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(['https://cdn.invalid/0.png']);
    expect(pickMaiImage25ProFalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickMaiImage25ProFalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/maiImage25ProFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveMaiImage25ProFalImageUrls');
    expect(source).not.toContain('falNanoBananaCommon');
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires MAI Image 2.5 Pro Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planMaiImage25ProFalRequest');
    expect(source).toContain('pickMaiImage25ProFalSourceImages');
    expect(source).toContain('buildMaiImage25ProFalPayload');
    expect(source).toContain('resolveMaiImage25ProFalImageUrls');
});
