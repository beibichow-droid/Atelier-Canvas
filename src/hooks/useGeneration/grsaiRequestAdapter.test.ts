import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildGrsaiJsonPayload,
    pickGrsaiSourceImages,
    planGrsaiRequest,
    resolveGrsaiImageSize,
    GRSAI_DEFAULT_MODEL,
    GRSAI_MAX_REFERENCE_IMAGES,
    GRSAI_WEBHOOK_POLL,
} from './grsaiRequestAdapter';

it('plans Grsai nano-banana poll JSON and ignores Fal / official', () => {
    const plan = planGrsaiRequest({
        currentModel: 'grsai-nano-banana-fast',
        baseUrl: 'https://grsaiapi.com/',
        prompt: '  a cat  ',
        ratio: 'Auto',
        resolution: 'Auto',
    });
    expect(plan?.endpoint).toBe('https://grsaiapi.com/v1/draw/nano-banana');
    expect(plan?.model).toBe(GRSAI_DEFAULT_MODEL);
    expect(plan?.prompt).toBe('a cat');
    expect(plan?.aspectRatio).toBe('auto');
    expect(plan?.imageSize).toBe('2K');
    expect(plan?.maxRefs).toBe(GRSAI_MAX_REFERENCE_IMAGES);
    expect('generate' in (plan || {})).toBe(false);

    const pro = planGrsaiRequest({
        currentModel: 'grsai-nano-banana-pro',
        baseUrl: 'https://grsaiapi.com',
        modelName: 'nano-banana-pro',
        prompt: 'walk',
        ratio: '16:9',
        resolution: '4K',
    });
    expect(pro?.model).toBe('nano-banana-pro');
    expect(pro?.aspectRatio).toBe('16:9');
    expect(pro?.imageSize).toBe('4K');

    expect(planGrsaiRequest({
        currentModel: 'gemini-3.1-flash-image-preview-fal',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'x',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
    expect(planGrsaiRequest({
        currentModel: 'gemini-3.1-flash-image-official',
        baseUrl: 'https://generativelanguage.googleapis.com',
        prompt: 'x',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
    expect(planGrsaiRequest({
        currentModel: 'nano-banana-fal',
        baseUrl: 'https://ai.comfly.invalid',
        prompt: 'x',
        ratio: '1:1',
        resolution: '1K',
    })).toBeNull();
});

it('maps imageSize and builds payload without FormData', () => {
    expect(resolveGrsaiImageSize('1K')).toBe('1K');
    expect(resolveGrsaiImageSize('2K')).toBe('2K');
    expect(resolveGrsaiImageSize('512px')).toBe('2K');

    const t2i = buildGrsaiJsonPayload({
        model: GRSAI_DEFAULT_MODEL,
        prompt: 'a cat',
        aspectRatio: 'auto',
        imageSize: '2K',
    });
    expect(t2i).toEqual({
        model: GRSAI_DEFAULT_MODEL,
        prompt: 'a cat',
        aspectRatio: 'auto',
        imageSize: '2K',
        webHook: GRSAI_WEBHOOK_POLL,
        shutProgress: true,
    });
    expect('urls' in t2i).toBe(false);
    expect('setNodes' in t2i).toBe(false);

    const i2i = buildGrsaiJsonPayload({
        model: GRSAI_DEFAULT_MODEL,
        prompt: 'edit',
        aspectRatio: '9:16',
        imageSize: '1K',
        urls: ['https://cdn.invalid/a.png'],
    });
    expect(i2i.urls).toEqual(['https://cdn.invalid/a.png']);
});

it('picks Grsai refs only when marked i2i, capped by maxRefs', () => {
    const refs = Array.from({ length: 16 }, (_, i) => `https://cdn.invalid/${i}.png`);
    expect(pickGrsaiSourceImages({
        hasReferenceImage: true,
        refImages: refs,
        maxRefs: GRSAI_MAX_REFERENCE_IMAGES,
    })).toEqual(refs.slice(0, GRSAI_MAX_REFERENCE_IMAGES));
    expect(pickGrsaiSourceImages({
        hasReferenceImage: false,
        refImages: refs,
        maxRefs: GRSAI_MAX_REFERENCE_IMAGES,
    })).toEqual([]);
    expect(pickGrsaiSourceImages({
        hasReferenceImage: true,
        refImages: [],
        maxRefs: GRSAI_MAX_REFERENCE_IMAGES,
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/grsaiRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('prepareAssetForModel');
    expect(source).not.toContain('getBlobFromUrl');
    expect(source).not.toContain('fal-ai/nano-banana');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('planSeedreamRequest');
    expect(source).not.toContain('planGeminiImageOfficialRequest');
});

it('useGeneration wires Grsai protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planGrsaiRequest');
    expect(source).toContain('pickGrsaiSourceImages');
    expect(source).toContain('buildGrsaiJsonPayload');
    expect(source).not.toContain('refImages.slice(0, grsaiPlan.maxRefs)');
});
