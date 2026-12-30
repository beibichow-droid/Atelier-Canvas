import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildGeminiVeoOfficialPayload,
    pickGeminiVeoOfficialRawInputs,
    planGeminiVeoOfficialRequest,
    GEMINI_VEO_OFFICIAL_DEFAULT_MODEL,
    GEMINI_VEO_OFFICIAL_MAX_REFERENCE_IMAGES,
} from './geminiVeoOfficialRequestAdapter';

it('plans predictLongRunning and maps ratio / 1080p duration', () => {
    const t2v = planGeminiVeoOfficialRequest({
        currentModel: 'veo-3.1-official',
        baseUrl: 'https://generativelanguage.googleapis.com/',
        ratio: 'Auto',
        resolution: 'Auto',
        durationNum: 6,
        isFramesMode: false,
    });
    expect(t2v?.endpoint).toBe(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_VEO_OFFICIAL_DEFAULT_MODEL}:predictLongRunning`,
    );
    expect(t2v?.aspectRatio).toBeUndefined();
    expect(t2v?.parameterResolution).toBeUndefined();
    expect(t2v?.durationSeconds).toBe(6);
    expect('generate' in (t2v || {})).toBe(false);

    const hd = planGeminiVeoOfficialRequest({
        currentModel: 'veo-3.1-fast-official',
        baseUrl: 'https://generativelanguage.googleapis.com',
        modelName: 'veo-3.1-fast-generate-preview',
        ratio: '1:1',
        resolution: '1080P',
        durationNum: 6,
        isFramesMode: true,
    });
    expect(hd?.endpoint).toContain('/veo-3.1-fast-generate-preview:predictLongRunning');
    expect(hd?.aspectRatio).toBe('16:9');
    expect(hd?.officialResolution).toBe('1080p');
    expect(hd?.parameterResolution).toBe('1080p');
    expect(hd?.durationSeconds).toBe(8);

    const portrait = planGeminiVeoOfficialRequest({
        currentModel: 'veo-3.1-official',
        baseUrl: 'https://generativelanguage.googleapis.com',
        ratio: '9:16',
        resolution: '720P',
        durationNum: 8,
        isFramesMode: false,
    });
    expect(portrait?.aspectRatio).toBe('9:16');
    expect(portrait?.parameterResolution).toBeUndefined();

    expect(planGeminiVeoOfficialRequest({
        currentModel: 'google-veo3-fal',
        baseUrl: 'https://generativelanguage.googleapis.com',
        ratio: '16:9',
        durationNum: 8,
        isFramesMode: false,
    })).toBeNull();
    expect(planGeminiVeoOfficialRequest({
        currentModel: 'google-veo3',
        baseUrl: 'https://ai.comfly.invalid',
        ratio: '16:9',
        durationNum: 8,
        isFramesMode: false,
    })).toBeNull();
});

it('builds instances JSON without inlineData', () => {
    const t2v = buildGeminiVeoOfficialPayload({
        prompt: 'walk',
        durationSeconds: 8,
    });
    expect(t2v).toMatchObject({
        instances: [{ prompt: 'walk' }],
        parameters: { durationSeconds: 8 },
    });
    expect('inlineData' in ((t2v.instances as Array<Record<string, unknown>>)[0] || {})).toBe(false);
    expect('setNodes' in t2v).toBe(false);

    const i2v = buildGeminiVeoOfficialPayload({
        prompt: 'run',
        aspectRatio: '9:16',
        resolution: '4k',
        durationSeconds: 8,
        image: { mimeType: 'image/png', bytesBase64Encoded: 'aaa' },
        lastFrame: { mimeType: 'image/jpeg', bytesBase64Encoded: 'bbb' },
        referenceImages: [{
            image: { mimeType: 'image/png', bytesBase64Encoded: 'ccc' },
            referenceType: 'asset',
        }],
    });
    const instance = (i2v.instances as Array<Record<string, unknown>>)[0];
    expect(instance.image).toEqual({ mimeType: 'image/png', bytesBase64Encoded: 'aaa' });
    expect(instance.lastFrame).toEqual({ mimeType: 'image/jpeg', bytesBase64Encoded: 'bbb' });
    expect(instance.referenceImages).toHaveLength(1);
    expect(i2v.parameters).toMatchObject({
        aspectRatio: '9:16',
        resolution: '4k',
        durationSeconds: 8,
    });
});

it('picks frame ports when present, otherwise first strip plus up to 3 extras', () => {
    expect(pickGeminiVeoOfficialRawInputs({
        framesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
        refImages: ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png'],
    })).toEqual({
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: 'https://cdn.invalid/end.png',
        imageUrl: null,
        referenceUrls: [],
    });
    expect(pickGeminiVeoOfficialRawInputs({
        framesMode: true,
        startPort: 'https://cdn.invalid/start.png',
        endPort: null,
        refImages: ['https://cdn.invalid/a.png'],
    })).toEqual({
        startUrl: 'https://cdn.invalid/start.png',
        endUrl: null,
        imageUrl: null,
        referenceUrls: [],
    });
    const many = ['a', 'b', 'c', 'd', 'e'];
    expect(pickGeminiVeoOfficialRawInputs({
        framesMode: true,
        startPort: null,
        endPort: null,
        refImages: many,
    })).toEqual({
        startUrl: null,
        endUrl: null,
        imageUrl: 'a',
        referenceUrls: many.slice(1, 1 + GEMINI_VEO_OFFICIAL_MAX_REFERENCE_IMAGES),
    });
    expect(pickGeminiVeoOfficialRawInputs({
        framesMode: false,
        startPort: 'https://cdn.invalid/start.png',
        endPort: 'https://cdn.invalid/end.png',
        refImages: [],
    })).toEqual({
        startUrl: null,
        endUrl: null,
        imageUrl: null,
        referenceUrls: [],
    });
});

it('useGeneration wires Gemini Veo official protocol helpers', () => {
    const adapter = fs.readFileSync(path.resolve('src/hooks/useGeneration/geminiVeoOfficialRequestAdapter.ts'), 'utf8');
    expect(adapter).not.toContain('setNodes');
    expect(adapter).not.toContain('updateNode');
    expect(adapter).not.toContain('getConnectedImageForInput');
    expect(adapter).not.toContain("from '../../App'");
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGeminiVeoOfficialRequest');
    expect(source).toContain('buildGeminiVeoOfficialPayload');
    expect(source).toContain('pickGeminiVeoOfficialRawInputs');
    expect(source).not.toMatch(/const resolutionToOfficial = \(res: string \| undefined\)/);
});

it('supports Veo 3.1 Lite 1080p clamping, r2v asset references, and 720p/8s video extension', () => {
    const lite = planGeminiVeoOfficialRequest({
        currentModel: 'veo-3.1-lite-official',
        baseUrl: 'https://generativelanguage.googleapis.com',
        ratio: '16:9',
        resolution: '4K',
        durationNum: 4,
        isFramesMode: false,
        workflowMode: 'extend',
    });
    expect(lite?.endpoint).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/veo-3.1-lite-generate-preview:predictLongRunning',
    );
    expect(lite?.workflowMode).toBe('t2v');
    expect(lite?.officialResolution).toBe('1080p');
    expect(lite?.durationSeconds).toBe(8);

    const r2vPlan = planGeminiVeoOfficialRequest({
        currentModel: 'veo-3.1-official',
        baseUrl: 'https://generativelanguage.googleapis.com',
        ratio: '16:9',
        resolution: '720P',
        durationNum: 4,
        isFramesMode: false,
        workflowMode: 'r2v',
    });
    expect(r2vPlan?.workflowMode).toBe('r2v');
    expect(r2vPlan?.durationSeconds).toBe(8);
    expect(
        pickGeminiVeoOfficialRawInputs({
            framesMode: false,
            refImages: ['a', 'b', 'c', 'd'],
            workflowMode: 'r2v',
        }),
    ).toEqual({
        startUrl: null,
        endUrl: null,
        imageUrl: null,
        referenceUrls: ['a', 'b', 'c'],
    });

    const extendPlan = planGeminiVeoOfficialRequest({
        currentModel: 'veo-3.1-fast-official',
        baseUrl: 'https://generativelanguage.googleapis.com',
        ratio: '16:9',
        resolution: '4K',
        durationNum: 4,
        isFramesMode: false,
        workflowMode: 'extend',
    });
    expect(extendPlan?.workflowMode).toBe('extend');
    expect(extendPlan?.officialResolution).toBe('720p');
    expect(extendPlan?.parameterResolution).toBeUndefined();
    expect(extendPlan?.durationSeconds).toBe(8);

    const extendInputs = pickGeminiVeoOfficialRawInputs({
        framesMode: false,
        refImages: [],
        workflowMode: 'extend',
        refVideos: ['blob:video-1'],
    });
    expect(extendInputs.videoUrl).toBe('blob:video-1');

    const extendPayload = buildGeminiVeoOfficialPayload({
        prompt: 'continue panning right',
        durationSeconds: extendPlan?.durationSeconds,
        video: { mimeType: 'video/mp4', bytesBase64Encoded: 'dmlkZW8=' },
    });
    expect(extendPayload).toEqual({
        instances: [
            {
                prompt: 'continue panning right',
                video: { mimeType: 'video/mp4', bytesBase64Encoded: 'dmlkZW8=' },
            },
        ],
        parameters: { durationSeconds: 8 },
    });
});
