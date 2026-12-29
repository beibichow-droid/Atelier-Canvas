import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { MOSS_IMAGE_FAL_API_PATH } from '../../utils/mossImageFal';
import {
    buildMossImageFalPayload,
    planMossImageFalRequest,
} from './mossImageFalRequestAdapter';

it('plans MOSS Image Fal t2i and ignores other image models', () => {
    const plan = planMossImageFalRequest({
        currentModel: 'moss-image-fal',
        baseUrl: 'https://comfly.invalid',
        ratio: '16:9',
        settings: { falSyncMode: true, seed: 7 },
    });
    expect(plan?.endpoint).toBe(`https://comfly.invalid/fal/${MOSS_IMAGE_FAL_API_PATH}`);
    expect(plan?.imageSize).toEqual({ width: 1280, height: 720 });
    expect(plan?.numInferenceSteps).toBe(50);
    expect(plan?.guidanceScale).toBe(3);
    expect(plan?.syncMode).toBe(true);
    expect(plan?.seed).toBe(7);
    expect('generate' in (plan || {})).toBe(false);

    expect(planMossImageFalRequest({
        currentModel: 'z-image-turbo-fal',
        baseUrl: 'https://comfly.invalid',
        ratio: '1:1',
    })).toBeNull();
});

it('builds Fal JSON without reference fields', () => {
    const payload = buildMossImageFalPayload({
        prompt: '  记得买牛奶 ',
        imageSize: 'square_hd',
        numInferenceSteps: 50,
        guidanceScale: 3,
        syncMode: false,
        seed: 42,
    });
    expect(payload).toEqual({
        prompt: '记得买牛奶',
        image_size: 'square_hd',
        num_inference_steps: 50,
        guidance_scale: 3,
        num_images: 1,
        enable_prompt_expansion: true,
        enable_safety_checker: true,
        output_format: 'jpeg',
        sync_mode: false,
        seed: 42,
    });
    expect(payload.image_urls).toBeUndefined();
    expect(payload.aspect_ratio).toBeUndefined();
    expect('setNodes' in payload).toBe(false);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/mossImageFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires MOSS Image Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planMossImageFalRequest');
    expect(source).toContain('buildMossImageFalPayload');
});
