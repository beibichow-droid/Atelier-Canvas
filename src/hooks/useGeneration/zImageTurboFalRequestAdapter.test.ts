import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { Z_IMAGE_TURBO_FAL_API_PATH } from '../../utils/zImageTurboFal';
import {
    buildZImageTurboFalPayload,
    planZImageTurboFalRequest,
} from './zImageTurboFalRequestAdapter';

it('plans Z-Image Turbo Fal t2i and ignores official / removed turbo id', () => {
    const plan = planZImageTurboFalRequest({
        currentModel: 'z-image-turbo-fal',
        baseUrl: 'https://comfly.invalid',
        ratio: '16:9',
        settings: { falSyncMode: true, seed: 7 },
    });
    expect(plan?.endpoint).toBe(`https://comfly.invalid/fal/${Z_IMAGE_TURBO_FAL_API_PATH}`);
    expect(plan?.imageSize).toEqual({ width: 1280, height: 720 });
    expect(plan?.numInferenceSteps).toBe(8);
    expect(plan?.syncMode).toBe(true);
    expect(plan?.seed).toBe(7);
    expect('generate' in (plan || {})).toBe(false);

    expect(planZImageTurboFalRequest({
        currentModel: 'z-image-official',
        baseUrl: 'https://comfly.invalid',
        ratio: '1:1',
    })).toBeNull();
    expect(planZImageTurboFalRequest({
        currentModel: 'z-image-turbo',
        baseUrl: 'https://comfly.invalid',
        ratio: '1:1',
    })).toBeNull();
    expect(planZImageTurboFalRequest({
        currentModel: 'qwen-image-3-fal',
        baseUrl: 'https://comfly.invalid',
        ratio: '1:1',
    })).toBeNull();
});

it('builds Fal JSON without banana / edit fields', () => {
    const payload = buildZImageTurboFalPayload({
        prompt: '  lantern ',
        imageSize: { width: 1280, height: 720 },
        numInferenceSteps: 8,
        syncMode: false,
        seed: 42,
    });
    expect(payload).toEqual({
        prompt: 'lantern',
        image_size: { width: 1280, height: 720 },
        num_inference_steps: 8,
        num_images: 1,
        enable_safety_checker: true,
        output_format: 'png',
        acceleration: 'regular',
        enable_prompt_expansion: false,
        sync_mode: false,
        seed: 42,
    });
    expect(payload.image_urls).toBeUndefined();
    expect(payload.aspect_ratio).toBeUndefined();
    expect('setNodes' in payload).toBe(false);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/zImageTurboFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    expect(source).not.toContain("from '../../App'");
});

it('useGeneration wires Z-Image Turbo Fal protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planZImageTurboFalRequest');
    expect(source).toContain('buildZImageTurboFalPayload');
});
