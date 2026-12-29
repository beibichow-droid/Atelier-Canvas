import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    MINIMAX_H3_IMAGE_FAL_API_PATH,
    MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH,
    MINIMAX_H3_IMAGE_FAL_HIGHSPEED_API_PATH,
    MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH,
} from '../../utils/minimaxH3ImageFal';
import {
    buildMiniMaxH3ImageFalPayload,
    pickMiniMaxH3ImageFalSourceImages,
    planMiniMaxH3ImageFalRequest,
    MINIMAX_H3_IMAGE_FAL_MAX_REFERENCE_IMAGES,
} from './minimaxH3ImageFalRequestAdapter';

it('plans MiniMax H3 Image Fal t2i / edit / highspeed and ignores H3 Max video', () => {
    const t2i = planMiniMaxH3ImageFalRequest({
        currentModel: 'minimax-h3-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: 'Auto',
        resolution: '2K',
        settings: { batchSize: 9, gptImageOutputFormat: 'WEBP', falSyncMode: true },
    });
    expect(t2i?.endpoint).toBe(`https://comfly.invalid/fal/${MINIMAX_H3_IMAGE_FAL_API_PATH}`);
    expect(t2i?.isEdit).toBe(false);
    expect(t2i?.highspeed).toBe(false);
    expect(t2i?.imageSize).toEqual({ width: 2048, height: 2048 });
    expect(t2i?.numImages).toBe(4);
    expect(t2i?.outputFormat).toBe('webp');
    expect(t2i?.syncMode).toBe(true);
    expect(t2i?.promptExtend).toBe(true);
    expect('generate' in (t2i || {})).toBe(false);
    expect(MINIMAX_H3_IMAGE_FAL_MAX_REFERENCE_IMAGES).toBe(16);

    const edit = planMiniMaxH3ImageFalRequest({
        currentModel: 'minimax-h3-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: '16:9',
        settings: { batchCount: 2, promptExtend: false, resolution: '1K' },
    });
    expect(edit?.endpoint).toContain(MINIMAX_H3_IMAGE_FAL_EDIT_API_PATH);
    expect(edit?.isEdit).toBe(true);
    expect(typeof edit?.imageSize).toBe('object');
    expect(edit?.numImages).toBe(2);
    expect(edit?.promptExtend).toBe(false);

    const highspeed = planMiniMaxH3ImageFalRequest({
        currentModel: 'minimax-h3-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: true,
        ratio: 'Auto',
        settings: { h3ImageFalHighspeed: true },
    });
    expect(highspeed?.endpoint).toContain(MINIMAX_H3_IMAGE_FAL_HIGHSPEED_EDIT_API_PATH);
    expect(highspeed?.highspeed).toBe(true);
    expect(highspeed?.imageSize).toBe('auto');

    const highspeedT2i = planMiniMaxH3ImageFalRequest({
        currentModel: 'minimax-h3-image-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
        settings: { h3ImageFalHighspeed: true, resolution: '4K' },
    });
    expect(highspeedT2i?.endpoint).toContain(MINIMAX_H3_IMAGE_FAL_HIGHSPEED_API_PATH);

    expect(planMiniMaxH3ImageFalRequest({
        currentModel: 'minimax-h3-max-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
    expect(planMiniMaxH3ImageFalRequest({
        currentModel: 'qwen-image-3-fal',
        baseUrl: 'https://comfly.invalid',
        isEdit: false,
        ratio: '1:1',
    })).toBeNull();
});

it('builds MiniMax H3 Image JSON omitting prompt expansion on edit', () => {
    const t2i = buildMiniMaxH3ImageFalPayload({
        prompt: '  cat ',
        numImages: 1,
        outputFormat: 'png',
        syncMode: false,
        promptExtend: true,
        imageSize: { width: 2048, height: 2048 },
    });
    expect(t2i).toMatchObject({
        prompt: 'cat',
        num_images: 1,
        output_format: 'png',
        sync_mode: false,
        enable_prompt_expansion: true,
        image_size: { width: 2048, height: 2048 },
    });
    expect(t2i.image_urls).toBeUndefined();
    expect(t2i.safety_tolerance).toBeUndefined();
    expect(t2i.aspect_ratio).toBeUndefined();
    expect('setNodes' in t2i).toBe(false);

    const edit = buildMiniMaxH3ImageFalPayload({
        prompt: '@1 戴上红围巾',
        numImages: 2,
        outputFormat: 'jpeg',
        syncMode: true,
        promptExtend: false,
        imageSize: 'auto',
        imageUrls: ['https://cdn.invalid/a.png'],
    });
    expect(edit).toMatchObject({
        prompt: 'Image 1 戴上红围巾',
        image_urls: ['https://cdn.invalid/a.png'],
        sync_mode: true,
        image_size: 'auto',
    });
    expect(edit.enable_prompt_expansion).toBeUndefined();
});

it('picks MiniMax H3 Image refs only when marked i2i, capped at 16', () => {
    const refs = Array.from({ length: MINIMAX_H3_IMAGE_FAL_MAX_REFERENCE_IMAGES + 2 }, (_, i) =>
        `https://cdn.invalid/${i}.png`,
    );
    expect(pickMiniMaxH3ImageFalSourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, MINIMAX_H3_IMAGE_FAL_MAX_REFERENCE_IMAGES));
    expect(pickMiniMaxH3ImageFalSourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickMiniMaxH3ImageFalSourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('sends the documented highspeed edit fields through the existing Fal gateway', () => {
    const plan = planMiniMaxH3ImageFalRequest({
        currentModel: 'minimax-h3-image-fal',
        baseUrl: 'https://comfly.invalid/fal',
        isEdit: true,
        ratio: 'Auto',
        settings: { h3ImageFalHighspeed: true, batchSize: 2, gptImageOutputFormat: 'webp', promptExtend: false },
    })!;
    const imageUrls = ['https://cdn.invalid/first.png', 'https://cdn.invalid/second.png'];
    expect(plan.endpoint).toBe('https://comfly.invalid/fal/minimax/h3-image/highspeed/edit');
    expect(buildMiniMaxH3ImageFalPayload({
        ...plan,
        prompt: '把@图片2放进@图片1',
        imageUrls,
    })).toEqual({
        prompt: '把Image 2放进Image 1',
        image_urls: imageUrls,
        image_size: 'auto',
        num_images: 2,
        output_format: 'webp',
        sync_mode: false,
    });
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/minimaxH3ImageFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain('resolveMiniMaxH3ImageFalImageUrls');
    expect(source).not.toContain('minimaxH3MaxFalRequestAdapter');
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires MiniMax H3 Image Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planMiniMaxH3ImageFalRequest');
    expect(source).toContain('pickMiniMaxH3ImageFalSourceImages');
    expect(source).toContain('buildMiniMaxH3ImageFalPayload');
    expect(source).toContain('resolveMiniMaxH3ImageFalImageUrls');
});
