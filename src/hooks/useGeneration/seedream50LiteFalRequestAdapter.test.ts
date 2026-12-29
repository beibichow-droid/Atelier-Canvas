import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    SEEDREAM_50_LITE_FAL_API_PATH,
    SEEDREAM_50_LITE_FAL_EDIT_API_PATH,
} from '../../utils/seedream50LiteFal';
import {
    buildSeedream50LiteFalPayload,
    pickSeedream50LiteFalSourceImages,
    planSeedream50LiteFalRequest,
    SEEDREAM_50_LITE_FAL_MAX_REFERENCE_IMAGES,
} from './seedream50LiteFalRequestAdapter';

it('plans Seedream 5.0 Lite Fal t2i / edit and ignores Ark / other Fal', () => {
    const t2i = planSeedream50LiteFalRequest({
        currentModel: 'seedream-5.0-lite-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: '2K',
        settings: { batchSize: 9, falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${SEEDREAM_50_LITE_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.imageSize).toBe('auto_2K');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.syncMode).toBe(true);
    expect('generate' in (t2i || {})).toBe(false);
    expect(SEEDREAM_50_LITE_FAL_MAX_REFERENCE_IMAGES).toBe(10);

    const edit = planSeedream50LiteFalRequest({
        currentModel: 'seedream-5.0-lite-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '16:9',
        settings: { batchCount: 2, resolution: '3K' },
    });
    expect(edit?.endpoint).toContain(SEEDREAM_50_LITE_FAL_EDIT_API_PATH);
    expect(edit?.imageSize).toEqual({ width: 3584, height: 2016 });
    expect(edit?.numImages).toBe(2);

    expect(planSeedream50LiteFalRequest({
        currentModel: 'seedream-5.0-api',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planSeedream50LiteFalRequest({
        currentModel: 'seedream-5.0-pro-api',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planSeedream50LiteFalRequest({
        currentModel: 'qwen-image-3-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds Fal JSON with safety checker and without banana-only fields', () => {
    const t2i = buildSeedream50LiteFalPayload({
        prompt: '  cat ',
        numImages: 1,
        syncMode: false,
        imageSize: 'auto_2K',
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        image_size: 'auto_2K',
        num_images: 1,
        max_images: 1,
        sync_mode: false,
        enable_safety_checker: true,
    });
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.safety_tolerance).toBeUndefined();
    expect(t2i.enable_prompt_expansion).toBeUndefined();
    expect(t2i.output_format).toBeUndefined();
    expect(t2i.aspect_ratio).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildSeedream50LiteFalPayload({
        prompt: 'edit',
        numImages: 2,
        syncMode: true,
        imageSize: { width: 2560, height: 1440 },
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit).toMatchObject({
        image_urls: ['https://cdn.invalid/a.png'],
        sync_mode: true,
        image_size: { width: 2560, height: 1440 },
        num_images: 2,
        max_images: 1,
    });
});

it('picks Seedream Fal refs only when marked i2i, capped at 10', () => {
    const refs = Array.from({ length: SEEDREAM_50_LITE_FAL_MAX_REFERENCE_IMAGES + 2 }, (_, i) =>
        `https://cdn.invalid/${i}.png`,
    );
    expect(pickSeedream50LiteFalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, SEEDREAM_50_LITE_FAL_MAX_REFERENCE_IMAGES));
    expect(pickSeedream50LiteFalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickSeedream50LiteFalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/seedream50LiteFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveSeedream50LiteFalImageUrls');
    expect(source).not.toContain("from './seedreamRequestAdapter'");
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires Seedream 5.0 Lite Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planSeedream50LiteFalRequest');
    expect(source).toContain('pickSeedream50LiteFalSourceImages');
    expect(source).toContain('buildSeedream50LiteFalPayload');
    expect(source).toContain('resolveSeedream50LiteFalImageUrls');
});
