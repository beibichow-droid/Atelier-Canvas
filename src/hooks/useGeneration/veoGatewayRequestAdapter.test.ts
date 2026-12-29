import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildVeoGatewayVideoPayload,
    hasVeoGatewayFrames,
    pickVeoGatewayFrameImages,
    pickVeoGatewaySourceImages,
    planVeoGatewayRequest,
    resolveVeoGatewayModelName,
    VEO_GATEWAY_DEFAULT_MODEL,
    VEO_GATEWAY_MAX_REFERENCE_IMAGES,
} from './veoGatewayRequestAdapter';

it('plans gateway endpoint and resolution flags without official/Fal', () => {
    const t2v = planVeoGatewayRequest({
        currentModel: 'google-veo3',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: 'Auto',
        resolution: 'Auto',
    });
    expect(t2v?.endpoint).toBe('https://ai.comfly.invalid/v2/videos/generations');
    expect(t2v?.aspectRatio).toBeUndefined();
    expect(t2v?.userSelectedResolution).toBe('720P');
    expect(t2v?.enableUpsample).toBe(false);
    expect(t2v?.payloadResolution).toBeUndefined();
    expect(t2v?.isFastModel).toBe(false);
    expect('generate' in (t2v || {})).toBe(false);

    const hd = planVeoGatewayRequest({
        currentModel: 'google-veo3.1-pro',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '1:1',
        resolution: '1080P',
    });
    expect(hd?.aspectRatio).toBe('16:9');
    expect(hd?.enableUpsample).toBe(true);
    expect(hd?.payloadResolution).toBeUndefined();
    expect(hd?.isProModel).toBe(true);

    const fourK = planVeoGatewayRequest({
        currentModel: 'google-veo3.1-fast',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '9:16',
        resolution: '4K',
    });
    expect(fourK?.isVeo31FastOnly).toBe(true);
    expect(fourK?.isFastModel).toBe(true);
    expect(fourK?.payloadResolution).toBe('4K');
    expect(fourK?.aspectRatio).toBe('9:16');

    expect(planVeoGatewayRequest({
        currentModel: 'veo-3.1-official',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
    })).toBeNull();
    expect(planVeoGatewayRequest({
        currentModel: 'google-veo3-fal',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
    })).toBeNull();
});

it('resolves gateway MODEL ID by fast/lite/frames/image count/4K', () => {
    expect(resolveVeoGatewayModelName({
        isVeo31FastOnly: true,
        isVeo31LiteOnly: false,
        isProModel: false,
        hasFrames: true,
        imageCount: 2,
        is4K: true,
    })).toBe('veo3.1-fast');
    expect(resolveVeoGatewayModelName({
        isVeo31FastOnly: false,
        isVeo31LiteOnly: true,
        isProModel: false,
        hasFrames: false,
        imageCount: 0,
        is4K: false,
    })).toBe('veo3.1-lite');
    expect(resolveVeoGatewayModelName({
        isVeo31FastOnly: false,
        isVeo31LiteOnly: false,
        isProModel: true,
        hasFrames: true,
        imageCount: 2,
        is4K: true,
    })).toBe('veo3.1-pro-4k');
    expect(resolveVeoGatewayModelName({
        isVeo31FastOnly: false,
        isVeo31LiteOnly: false,
        isProModel: false,
        hasFrames: true,
        imageCount: 1,
        is4K: false,
    })).toBe('veo3.1');
    expect(resolveVeoGatewayModelName({
        isVeo31FastOnly: false,
        isVeo31LiteOnly: false,
        isProModel: true,
        hasFrames: false,
        imageCount: 1,
        is4K: false,
    })).toBe('veo3.1-pro');
    expect(resolveVeoGatewayModelName({
        isVeo31FastOnly: false,
        isVeo31LiteOnly: false,
        isProModel: true,
        hasFrames: false,
        imageCount: 2,
        is4K: false,
    })).toBe(VEO_GATEWAY_DEFAULT_MODEL);
    expect(resolveVeoGatewayModelName({
        isVeo31FastOnly: false,
        isVeo31LiteOnly: false,
        isProModel: false,
        hasFrames: false,
        imageCount: 0,
        is4K: true,
    })).toBe('veo3.1-components-4k');
});

it('builds gateway JSON without inventing generate() or mode', () => {
    const t2v = buildVeoGatewayVideoPayload({
        prompt: 'walk',
        model: 'veo3.1-pro',
        enableUpsample: true,
        aspectRatio: '16:9',
    });
    expect(t2v).toMatchObject({
        model: 'veo3.1-pro',
        prompt: 'walk',
        enhance_prompt: false,
        enable_upsample: true,
        aspect_ratio: '16:9',
    });
    expect('mode' in t2v).toBe(false);
    expect('resolution' in t2v).toBe(false);
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildVeoGatewayVideoPayload({
        prompt: 'run',
        model: 'veo3.1-4k',
        images: ['data:image/png;base64,aaa'],
        resolution: '4K',
    });
    expect(i2v.images).toEqual(['data:image/png;base64,aaa']);
    expect(i2v.resolution).toBe('4K');
});

it('picks gateway frame ports only in frames mode; 1-2 images count as hasFrames', () => {
    expect(pickVeoGatewayFrameImages({
        framesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual(['https://cdn.invalid/start.png', 'https://cdn.invalid/end.png']);
    expect(pickVeoGatewayFrameImages({
        framesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: null,
    })).toEqual(['https://cdn.invalid/start.png']);
    expect(pickVeoGatewayFrameImages({
        framesMode: false,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
    })).toEqual([]);
    expect(hasVeoGatewayFrames(true, ['a'])).toBe(true);
    expect(hasVeoGatewayFrames(true, ['a', 'b'])).toBe(true);
    expect(hasVeoGatewayFrames(true, [])).toBe(false);
    expect(hasVeoGatewayFrames(false, ['a'])).toBe(false);
});

it('picks Veo gateway refs only when marked i2v, capped at 3', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png', 'https://cdn.invalid/c.png', 'https://cdn.invalid/d.png'];
    expect(pickVeoGatewaySourceImages({
        hasReferenceImage: true,
        refImages: refs,
    })).toEqual(refs.slice(0, VEO_GATEWAY_MAX_REFERENCE_IMAGES));
    expect(pickVeoGatewaySourceImages({
        hasReferenceImage: false,
        refImages: refs,
    })).toEqual([]);
    expect(pickVeoGatewaySourceImages({
        hasReferenceImage: true,
        refImages: [],
    })).toEqual([]);
});

it('useGeneration wires Veo gateway protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/veoGatewayRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain("from '../../App'");
    expect(adapter).not.toContain('resolveVeoContentRef');
    expect(adapter).not.toContain('pickGeminiVeoOfficialRawInputs');
    expect(adapter).not.toContain('pickVeo31Fal');
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planVeoGatewayRequest');
    expect(source).toContain('buildVeoGatewayVideoPayload');
    expect(source).toContain('resolveVeoGatewayModelName');
    expect(source).toContain('pickVeoGatewayFrameImages');
    expect(source).toContain('pickVeoGatewaySourceImages');
    expect(source).toContain('hasVeoGatewayFrames');
    expect(source).not.toContain('refImages.slice(0, 3)');
    expect(source).not.toMatch(/const veoPayload: Record<string, unknown> = \{/);
});
