import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    GROK_IMAGINE_IMAGE_20_FAL_API_PATH,
    GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH,
} from '../../utils/grokImagineImage20Fal';
import {
    buildGrokImagineImage20FalPayload,
    pickGrokImagineImage20FalSourceImages,
    planGrokImagineImage20FalRequest,
    GROK_IMAGINE_IMAGE_20_FAL_MAX_REFERENCE_IMAGES,
} from './grokImagineImage20FalRequestAdapter';

it('plans Grok Imagine 2.0 Fal t2i / edit and ignores official Grok / other Fal', () => {
    const t2i = planGrokImagineImage20FalRequest({
        currentModel: 'grok-imagine-image-2.0-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: '2K',
        settings: { batchSize: 9, grokImageQuality: 'low', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${GROK_IMAGINE_IMAGE_20_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.aspectRatio).toBe('1:1');
    expect(t2i?.resolution).toBe('2k');
    expect(t2i?.quality).toBe('low');
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.syncMode).toBe(true);
    expect('generate' in (t2i || {})).toBe(false);
    expect(GROK_IMAGINE_IMAGE_20_FAL_MAX_REFERENCE_IMAGES).toBe(3);

    const edit = planGrokImagineImage20FalRequest({
        currentModel: 'grok-imagine-image-2.0-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: 'Auto',
        settings: { batchCount: 2, grokImageQuality: 'medium', resolution: '1K' },
    });
    expect(edit?.endpoint).toContain(GROK_IMAGINE_IMAGE_20_FAL_EDIT_API_PATH);
    expect(edit?.aspectRatio).toBe('auto');
    expect(edit?.numImages).toBe(2);
    expect(edit?.quality).toBe('medium');

    expect(planGrokImagineImage20FalRequest({
        currentModel: 'grok-imagine-image-2.0',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planGrokImagineImage20FalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planGrokImagineImage20FalRequest({
        currentModel: 'grok-3-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds Fal JSON without official n / images fields', () => {
    const t2i = buildGrokImagineImage20FalPayload({
        prompt: '  cat ',
        numImages: 1,
        aspectRatio: '1:1',
        resolution: '1k',
        quality: 'medium',
        syncMode: false,
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        aspect_ratio: '1:1',
        resolution: '1k',
        quality: 'medium',
        sync_mode: false,
    });
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.n).toBeUndefined();
    expect(t2i.images).toBeUndefined();
    expect(t2i.model).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildGrokImagineImage20FalPayload({
        prompt: 'edit',
        numImages: 2,
        aspectRatio: 'auto',
        resolution: '2k',
        quality: 'low',
        syncMode: true,
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit).toMatchObject({
        aspect_ratio: 'auto',
        resolution: '2k',
        image_urls: ['https://cdn.invalid/a.png'],
        sync_mode: true,
    });
});

it('picks Fal refs only when marked i2i, capped at 3', () => {
    const refs = Array.from({ length: GROK_IMAGINE_IMAGE_20_FAL_MAX_REFERENCE_IMAGES + 2 }, (_, i) =>
        `https://cdn.invalid/${i}.png`,
    );
    expect(pickGrokImagineImage20FalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, GROK_IMAGINE_IMAGE_20_FAL_MAX_REFERENCE_IMAGES));
    expect(pickGrokImagineImage20FalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickGrokImagineImage20FalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/grokImagineImage20FalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveGrokImagineImage20FalImageUrls');
    expect(source).not.toContain('planGrokImageRequest');
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires Grok Imagine 2.0 Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrokImagineImage20FalRequest');
    expect(source).toContain('pickGrokImagineImage20FalSourceImages');
    expect(source).toContain('buildGrokImagineImage20FalPayload');
    expect(source).toContain('resolveGrokImagineImage20FalImageUrls');
});
