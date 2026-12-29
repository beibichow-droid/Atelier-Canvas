import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    TRIPO_H3_FAL_MODEL_ID,
    TRIPO_H3_IMAGE_FAL_API_PATH,
    TRIPO_H3_MULTIVIEW_FAL_API_PATH,
    TRIPO_H3_TEXT_FAL_API_PATH,
} from '../../utils/tripo3dFal';
import { planTripo3dFalRequest } from './tripo3dFalRequestAdapter';

it('plans Tripo Fal text / image / multiview endpoints without inventing generate()', () => {
    const text = planTripo3dFalRequest({
        currentModel: TRIPO_H3_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        imageCount: 0,
    });
    expect(text?.mode).toBe('text');
    expect(text?.endpoint).toBe(`https://comfly.invalid/fal/${TRIPO_H3_TEXT_FAL_API_PATH}`);
    expect('generate' in (text || {})).toBe(false);

    const image = planTripo3dFalRequest({
        currentModel: TRIPO_H3_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid',
        imageCount: 1,
    });
    expect(image?.mode).toBe('image');
    expect(image?.endpoint).toBe(`https://comfly.invalid/fal/${TRIPO_H3_IMAGE_FAL_API_PATH}`);

    const multiview = planTripo3dFalRequest({
        currentModel: TRIPO_H3_FAL_MODEL_ID,
        baseUrl: 'https://comfly.invalid/fal',
        imageCount: 3,
    });
    expect(multiview?.mode).toBe('multiview');
    expect(multiview?.endpoint).toBe(`https://comfly.invalid/fal/${TRIPO_H3_MULTIVIEW_FAL_API_PATH}`);

    expect(
        planTripo3dFalRequest({
            currentModel: 'hunyuan-3d-pro-fal',
            baseUrl: 'https://comfly.invalid',
        }),
    ).toBeNull();
});

it('adapter stays protocol-only and 3D node owns the runner', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/tripo3dFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain("from '../../App'");
    expect(adapter).not.toContain('function generate');

    const generate = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(generate).not.toContain('planTripo3dFalRequest');
    expect(generate).not.toContain('runTripo3dFalGeneration');
});
