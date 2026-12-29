import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { FIBO_2_GENERATE_FAL_API_PATH } from '../../utils/fibo2GenerateFal';
import {
    buildFibo2GenerateFalPayload,
    planFibo2GenerateFalRequest,
} from './fibo2GenerateFalRequestAdapter';

it('plans Fibo 2.0 Generate on one endpoint', () => {
    const plan = planFibo2GenerateFalRequest({
        currentModel: 'fibo-2-generate-fal',
        baseUrl: 'https://comfly.invalid',
        isReference: false,
        ratio: '16:9',
        settings: { falSyncMode: true, seed: 7, fiboStyle: 'Hard Flash' },
    });
    expect(plan?.endpoint).toBe(`https://comfly.invalid/fal/${FIBO_2_GENERATE_FAL_API_PATH}`);
    expect(plan?.aspectRatio).toBe('16:9');
    expect(plan?.syncMode).toBe(true);
    expect(plan?.seed).toBe(7);
    expect(plan?.style).toBe('Hard Flash');
    expect(plan?.isReference).toBe(false);

    expect(planFibo2GenerateFalRequest({
        currentModel: 'muse-image-fal',
        baseUrl: 'https://comfly.invalid',
        isReference: false,
        ratio: '1:1',
    })).toBeNull();
});

it('drops style when a reference image is present', () => {
    const plan = planFibo2GenerateFalRequest({
        currentModel: 'fibo-2-generate-fal',
        baseUrl: 'https://comfly.invalid',
        isReference: true,
        ratio: 'Auto',
        settings: { fiboStyle: 'Kodak Film', seed: 3 },
    });
    expect(plan?.aspectRatio).toBe('1:1');
    expect(plan?.style).toBeUndefined();
    expect(plan?.isReference).toBe(true);
});

it('builds Fal JSON without vgl or num_images, and omits style beside image_url', () => {
    expect(buildFibo2GenerateFalPayload({
        prompt: '  a product scene ',
        aspectRatio: '1:1',
        syncMode: false,
        seed: 42,
        style: 'Rough Realism',
    })).toEqual({
        prompt: 'a product scene',
        aspect_ratio: '1:1',
        sync_mode: false,
        seed: 42,
        style: 'Rough Realism',
    });

    const withRef = buildFibo2GenerateFalPayload({
        prompt: 'same scene',
        aspectRatio: '9:16',
        syncMode: false,
        seed: 1,
        style: 'Kodak Film',
        imageUrl: 'https://cdn.example/ref.png',
    });
    expect(withRef.image_url).toBe('https://cdn.example/ref.png');
    expect(withRef.style).toBeUndefined();
    expect(withRef.vgl).toBeUndefined();
    expect(withRef.num_images).toBeUndefined();
});

it('adapter stays protocol-only and useGeneration wires it', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/fibo2GenerateFalRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('getConnectedImageForInput');
    const useGeneration = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(useGeneration).toContain('planFibo2GenerateFalRequest');
    expect(useGeneration).toContain('buildFibo2GenerateFalPayload');
});
