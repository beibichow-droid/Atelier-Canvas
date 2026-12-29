import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildSora2FalVideoPayload,
    pickSora2FalSourceImages,
    planSora2FalRequest,
    SORA2_FAL_UNREADABLE_IMAGE_ERROR,
} from './sora2VideoFalRequestAdapter';

it('plans t2v / i2v and Pro paths without inventing generate()', () => {
    const t2v = planSora2FalRequest({
        currentModel: 'sora-2-fal',
        baseUrl: 'https://comfly.invalid',
        hasReferenceImage: false,
        refImageCount: 0,
    });
    expect(t2v?.mode).toBe('t2v');
    expect(t2v?.isPro).toBe(false);
    expect(t2v?.endpoint).toBe('https://comfly.invalid/fal/fal-ai/sora-2/text-to-video');
    expect('generate' in (t2v || {})).toBe(false);

    const i2vPro = planSora2FalRequest({
        currentModel: 'sora-2-pro-fal',
        baseUrl: 'https://comfly.invalid',
        hasReferenceImage: true,
        refImageCount: 1,
    });
    expect(i2vPro?.mode).toBe('i2v');
    expect(i2vPro?.isPro).toBe(true);
    expect(i2vPro?.endpoint).toContain('/image-to-video/pro');

    expect(planSora2FalRequest({
        currentModel: 'google-veo3.1-fast-fal',
        baseUrl: 'https://comfly.invalid',
        hasReferenceImage: false,
        refImageCount: 0,
    })).toBeNull();
});

it('builds Fal JSON with sora-2 model only on standard t2v', () => {
    const t2v = buildSora2FalVideoPayload({
        prompt: '  walk  ',
        ratio: 'Auto',
        durationSetting: '8s',
        resolution: 'auto',
        isPro: false,
        isHd: false,
        mode: 't2v',
        characterIds: ['char-1'],
    });
    expect(t2v).toMatchObject({
        prompt: 'walk',
        aspect_ratio: '16:9',
        duration: 8,
        resolution: 'auto',
        delete_video: false,
        detect_and_block_ip: false,
        model: 'sora-2',
        character_ids: ['char-1'],
    });
    expect('setNodes' in t2v).toBe(false);

    const proI2v = buildSora2FalVideoPayload({
        prompt: '',
        ratio: 'Auto',
        durationSetting: '12s',
        resolution: '1080p',
        isPro: true,
        isHd: true,
        mode: 'i2v',
        characterIds: [],
        imageUrl: 'https://cdn.invalid/a.png',
    });
    expect(proI2v.prompt).toBe(' ');
    expect(proI2v.aspect_ratio).toBe('auto');
    expect(proI2v.resolution).toBe('true_1080p');
    expect(proI2v.model).toBeUndefined();
    expect(proI2v.image_url).toBe('https://cdn.invalid/a.png');
    expect(SORA2_FAL_UNREADABLE_IMAGE_ERROR).toMatch(/参考图/);
});

it('picks the first strip image only for i2v', () => {
    expect(pickSora2FalSourceImages({
        mode: 'i2v',
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual(['https://cdn.invalid/a.png']);
    expect(pickSora2FalSourceImages({
        mode: 't2v',
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual([]);
    expect(pickSora2FalSourceImages({
        mode: 'i2v',
        refImages: [],
    })).toEqual([]);
});

it('useGeneration wires Sora 2 Fal protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/sora2VideoFalRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('resolveSora2FalImageUrls');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planSora2FalRequest');
    expect(source).toContain('buildSora2FalVideoPayload');
    expect(source).toContain('pickSora2FalSourceImages');
    expect(source).not.toMatch(/const falApiPath = apiPathForSora2Fal\(mode, isPro\)/);
});
