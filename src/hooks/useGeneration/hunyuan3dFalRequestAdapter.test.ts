import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    HUNYUAN_3D_PRO_FAL_MODEL_ID,
    HUNYUAN_3D_PRO_IMAGE_FAL_API_PATH,
    HUNYUAN_3D_PRO_TEXT_FAL_API_PATH,
    HUNYUAN_3D_RAPID_FAL_MODEL_ID,
    HUNYUAN_3D_RAPID_IMAGE_FAL_API_PATH,
    HUNYUAN_3D_SMART_TOPOLOGY_FAL_API_PATH,
    HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
} from '../../utils/hunyuan3dFal';
import { planHunyuan3dFalRequest } from './hunyuan3dFalRequestAdapter';

it('plans Hunyuan Fal text / image / topology endpoints without inventing generate()', () => {
    const text = planHunyuan3dFalRequest({
        currentModel: HUNYUAN_3D_PRO_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        imageCount: 0,
    });
    expect(text?.mode).toBe('text');
    expect(text?.endpoint).toBe(`https://comfly.invalid/fal/${HUNYUAN_3D_PRO_TEXT_FAL_API_PATH}`);
    expect('generate' in (text || {})).toBe(false);

    const image = planHunyuan3dFalRequest({
        currentModel: HUNYUAN_3D_PRO_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        imageCount: 2,
    });
    expect(image?.mode).toBe('image');
    expect(image?.endpoint).toBe(`https://comfly.invalid/fal/${HUNYUAN_3D_PRO_IMAGE_FAL_API_PATH}`);

    const rapidImage = planHunyuan3dFalRequest({
        currentModel: HUNYUAN_3D_RAPID_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid/fal',
        imageCount: 1,
    });
    expect(rapidImage?.mode).toBe('image');
    expect(rapidImage?.endpoint).toBe(`https://comfly.invalid/fal/${HUNYUAN_3D_RAPID_IMAGE_FAL_API_PATH}`);

    const topology = planHunyuan3dFalRequest({
        currentModel: HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        imageCount: 4,
    });
    expect(topology?.mode).toBe('topology');
    expect(topology?.endpoint).toBe(`https://comfly.invalid/fal/${HUNYUAN_3D_SMART_TOPOLOGY_FAL_API_PATH}`);

    expect(
        planHunyuan3dFalRequest({
            currentModel: 'tripo-h3',
            baseUrl: 'https://comfly.invalid',
        }),
    ).toBeNull();
});

it('adapter stays protocol-only and 3D node owns the runner', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/hunyuan3dFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain("from '../../App'");
    expect(adapter).not.toContain('function generate');

    const generate = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(generate).not.toContain('planHunyuan3dFalRequest');
    expect(generate).not.toContain('runHunyuan3dFalGeneration');
});
