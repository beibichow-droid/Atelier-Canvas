import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildViduQ3MixFalPayload,
    planViduQ3MixFalRequest,
    sliceViduQ3MixFalImages,
    VIDU_Q3_MIX_FAL_EMPTY_PROMPT,
    VIDU_Q3_MIX_FAL_NEED_REF_ERROR,
} from './viduQ3MixFalRequestAdapter';

it('plans Fal Mix r2v without inventing generate()', () => {
    const plan = planViduQ3MixFalRequest({
        currentModel: 'vidu-q3-mix-fal',
        baseUrl: 'https://comfly.invalid',
        durationUi: '8s',
        resolutionUi: '1080p',
        ratioUi: '9:16',
        settings: { viduQ3MixAudio: false, seed: 7 },
    });
    expect(plan?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/vidu/q3/reference-to-video/mix');
    expect(plan?.durationSec).toBe(8);
    expect(plan?.resolutionStr).toBe('1080p');
    expect(plan?.aspectRatio).toBe('9:16');
    expect(plan?.audio).toBe(false);
    expect(plan?.seed).toBe(7);
    expect('generate' in (plan || {})).toBe(false);

    expect(
        planViduQ3MixFalRequest({
            currentModel: 'vidu-q3-pro',
            baseUrl: 'https://comfly.invalid',
            durationUi: '5s',
            resolutionUi: '720p',
            ratioUi: '16:9',
        }),
    ).toBeNull();
});

it('builds Fal JSON with 1–4 reference images and Q3 audio', () => {
    const payload = buildViduQ3MixFalPayload({
        prompt: '',
        durationSec: 5,
        resolutionStr: '720p',
        aspectRatio: '16:9',
        audio: true,
        referenceImageUrls: [
            'https://cdn.invalid/a.png',
            'https://cdn.invalid/b.png',
            'https://cdn.invalid/c.png',
            'https://cdn.invalid/d.png',
            'https://cdn.invalid/e.png',
        ],
    });
    expect(payload).toMatchObject({
        prompt: VIDU_Q3_MIX_FAL_EMPTY_PROMPT,
        duration: 5,
        resolution: '720p',
        aspect_ratio: '16:9',
        audio: true,
    });
    expect(payload.reference_image_urls).toEqual([
        'https://cdn.invalid/a.png',
        'https://cdn.invalid/b.png',
        'https://cdn.invalid/c.png',
        'https://cdn.invalid/d.png',
    ]);
    expect(payload).not.toHaveProperty('images');
    expect(payload).not.toHaveProperty('movement_amplitude');
    expect('setNodes' in payload).toBe(false);
    expect(sliceViduQ3MixFalImages(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'd']);
    expect(VIDU_Q3_MIX_FAL_NEED_REF_ERROR).toMatch(/参考图/);
});

it('useGeneration wires Vidu Q3 Mix Fal protocol helpers', () => {
    const adapter = fs.readFileSync(
        path.resolve('src/hooks/useGeneration/viduQ3MixFalRequestAdapter.ts'),
        'utf8',
    );
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain('resolveViduQ3MixFalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planViduQ3MixFalRequest');
    expect(source).toContain('buildViduQ3MixFalPayload');
    expect(source).not.toMatch(/const falApiPath = VIDU_Q3_MIX_FAL_R2V_PATH/);
});
