import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildZImageOfficialPayload,
    planZImageOfficialRequest,
    resolveZImageOfficialSize,
    Z_IMAGE_OFFICIAL_API_MODEL,
    Z_IMAGE_OFFICIAL_DEFAULT_SIZE,
} from './zImageOfficialRequestAdapter';

it('plans Z-Image official DashScope JSON and ignores Wan / Grok / turbo id', () => {
    const plan = planZImageOfficialRequest({
        currentModel: 'z-image-official',
        baseUrl: 'https://dashscope.aliyuncs.invalid',
        ratio: '16:9',
        resolution: '2K',
    });
    expect(plan?.endpoint).toBe(
        'https://dashscope.aliyuncs.invalid/api/v1/services/aigc/multimodal-generation/generation',
    );
    expect(plan?.model).toBe(Z_IMAGE_OFFICIAL_API_MODEL);
    expect(plan?.size).toBe('1536*864');
    expect('generate' in (plan || {})).toBe(false);

    expect(planZImageOfficialRequest({
        currentModel: 'wan-2.6-image-official',
        baseUrl: 'https://dashscope.aliyuncs.invalid',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
    expect(planZImageOfficialRequest({
        currentModel: 'z-image-turbo',
        baseUrl: 'https://dashscope.aliyuncs.invalid',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
    expect(planZImageOfficialRequest({
        currentModel: 'z-image-turbo-fal',
        baseUrl: 'https://dashscope.aliyuncs.invalid',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
    expect(planZImageOfficialRequest({
        currentModel: 'grok-imagine-image',
        baseUrl: 'https://dashscope.aliyuncs.invalid',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
});

it('maps 1K and 2K/4K sizes without changing unknown 2K ratios', () => {
    expect(resolveZImageOfficialSize('1:1', 'Auto')).toBe('1024*1024');
    expect(resolveZImageOfficialSize('9:16', '1K')).toBe('720*1280');
    expect(resolveZImageOfficialSize('7:9', 'Auto')).toBe('896*1152');
    expect(resolveZImageOfficialSize('16:9', '2K')).toBe('1536*864');
    expect(resolveZImageOfficialSize('16:9', '4K')).toBe('1536*864');
    expect(resolveZImageOfficialSize('7:9', '2K')).toBe('1120*1440');
    expect(resolveZImageOfficialSize('Auto', '2K')).toBe(Z_IMAGE_OFFICIAL_DEFAULT_SIZE);
    expect(resolveZImageOfficialSize('unknown', '4K')).toBe(Z_IMAGE_OFFICIAL_DEFAULT_SIZE);
});

it('builds nested DashScope payload without FormData', () => {
    const payload = buildZImageOfficialPayload({
        model: Z_IMAGE_OFFICIAL_API_MODEL,
        prompt: 'a lantern',
        size: '1280*720',
    });
    expect(payload).toEqual({
        model: Z_IMAGE_OFFICIAL_API_MODEL,
        input: {
            messages: [{ role: 'user', content: [{ text: 'a lantern' }] }],
        },
        parameters: {
            prompt_extend: false,
            size: '1280*720',
        },
    });
    expect('setNodes' in payload).toBe(false);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/zImageOfficialRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('window.location');
    expect(source).not.toContain('processImageForAPI');
});

it('useGeneration wires Z-Image official protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planZImageOfficialRequest');
    expect(source).toContain('buildZImageOfficialPayload');
    expect(source).toContain('window.location.hostname');
});
