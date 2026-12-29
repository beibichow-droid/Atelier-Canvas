import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { planWan26Request } from './wan26RequestAdapter';
import {
    buildWan26ImageOfficialParameters,
    buildWan26ImageOfficialPayload,
    buildWan26ImageOfficialPrompt,
    pickWan26ImageOfficialSourceImages,
    planWan26ImageOfficialRequest,
    resolveWan26ImageOfficialSize,
    WAN26_IMAGE_OFFICIAL_API_MODEL,
    WAN26_IMAGE_OFFICIAL_AUDIO_FALLBACK,
    WAN26_IMAGE_OFFICIAL_DEFAULT_SIZE,
} from './wan26ImageOfficialRequestAdapter';

const planBase = {
    currentModel: 'wan-2.6-image-official',
    baseUrl: 'https://dashscope.aliyuncs.invalid',
    ratio: '16:9',
    enableInterleave: false,
    hasReferenceImage: true,
    useStream: false,
    useAsyncMode: true,
};

it('plans edit vs interleave endpoints and forces interleave without refs', () => {
    const edit = planWan26ImageOfficialRequest(planBase);
    expect(edit?.endpoint).toBe(
        'https://dashscope.aliyuncs.invalid/api/v1/services/aigc/image-generation/generation',
    );
    expect(edit?.enableInterleave).toBe(false);
    expect(edit?.forcedInterleave).toBe(false);
    expect(edit?.maxRefs).toBe(4);
    expect(edit?.size).toBe('1280*720');
    expect(edit?.model).toBe(WAN26_IMAGE_OFFICIAL_API_MODEL);
    expect('generate' in (edit || {})).toBe(false);

    const syncEdit = planWan26ImageOfficialRequest({ ...planBase, useAsyncMode: false });
    expect(syncEdit?.endpoint).toBe(
        'https://dashscope.aliyuncs.invalid/api/v1/services/aigc/multimodal-generation/generation',
    );

    const interleave = planWan26ImageOfficialRequest({
        ...planBase,
        enableInterleave: true,
        hasReferenceImage: false,
    });
    expect(interleave?.enableInterleave).toBe(true);
    expect(interleave?.maxRefs).toBe(1);
    expect(interleave?.useStream).toBe(false);
    expect(interleave?.endpoint).toContain('/image-generation/generation');

    const stream = planWan26ImageOfficialRequest({
        ...planBase,
        enableInterleave: true,
        useStream: true,
    });
    expect(stream?.useStream).toBe(true);
    expect(stream?.endpoint).toContain('/multimodal-generation/generation');

    const forced = planWan26ImageOfficialRequest({
        ...planBase,
        hasReferenceImage: false,
        enableInterleave: false,
    });
    expect(forced?.enableInterleave).toBe(true);
    expect(forced?.forcedInterleave).toBe(true);
});

it('ignores Wan video / Z-Image / Gemini', () => {
    expect(planWan26ImageOfficialRequest({ ...planBase, currentModel: 'wan-2.6-official' })).toBeNull();
    expect(planWan26ImageOfficialRequest({ ...planBase, currentModel: 'wan-2.6' })).toBeNull();
    expect(planWan26ImageOfficialRequest({ ...planBase, currentModel: 'z-image-official' })).toBeNull();
    expect(planWan26ImageOfficialRequest({ ...planBase, currentModel: 'gemini-3.1-flash-image-official' })).toBeNull();
    expect(planWan26Request({
        currentModel: 'wan-2.6-image-official',
        baseUrl: 'https://dashscope.invalid',
        prompt: 'walk',
        durationNum: 5,
    })).toBeNull();
});

it('builds prompt suffix, sizes, parameters and nested payload without FormData', () => {
    expect(resolveWan26ImageOfficialSize('9:16')).toBe('720*1280');
    expect(resolveWan26ImageOfficialSize('Auto')).toBe(WAN26_IMAGE_OFFICIAL_DEFAULT_SIZE);

    expect(buildWan26ImageOfficialPrompt('a garden', 'https://cdn.invalid/a.mp3')).toBe(
        `a garden\n\n【音频参考】${WAN26_IMAGE_OFFICIAL_AUDIO_FALLBACK}`,
    );
    expect(buildWan26ImageOfficialPrompt('a garden', undefined, 'jazz')).toBe(
        'a garden\n\n【音频参考】jazz',
    );
    expect(buildWan26ImageOfficialPrompt('a garden')).toBe('a garden');

    const editParams = buildWan26ImageOfficialParameters({
        size: '1280*1280',
        enableInterleave: false,
        useStream: false,
        seed: 0,
    });
    expect(editParams).toMatchObject({
        size: '1280*1280',
        enable_interleave: false,
        watermark: false,
        prompt_extend: true,
        n: 4,
        seed: 0,
    });
    expect(editParams.stream).toBeUndefined();

    const mixParams = buildWan26ImageOfficialParameters({
        size: '1280*720',
        enableInterleave: true,
        useStream: true,
        negativePrompt: 'blur',
    });
    expect(mixParams).toMatchObject({
        enable_interleave: true,
        n: 1,
        max_images: 5,
        stream: true,
        negative_prompt: 'blur',
        watermark: false,
    });
    expect(mixParams.prompt_extend).toBeUndefined();

    const payload = buildWan26ImageOfficialPayload({
        model: WAN26_IMAGE_OFFICIAL_API_MODEL,
        prompt: 'edit this',
        images: ['https://cdn.invalid/a.png'],
        parameters: editParams,
    });
    expect(payload).toMatchObject({
        model: WAN26_IMAGE_OFFICIAL_API_MODEL,
        input: {
            messages: [{
                role: 'user',
                content: [{ text: 'edit this' }, { image: 'https://cdn.invalid/a.png' }],
            }],
        },
        parameters: editParams,
    });
    expect('setNodes' in payload).toBe(false);
});

it('picks Wan 2.6 Image official refs only when marked i2i, capped by maxRefs', () => {
    const refs = ['https://cdn.invalid/a.png', 'https://cdn.invalid/b.png', 'https://cdn.invalid/c.png', 'https://cdn.invalid/d.png', 'https://cdn.invalid/e.png'];
    expect(pickWan26ImageOfficialSourceImages({
        hasReferenceImage: true,
        refImages: refs,
        maxRefs: 4,
    })).toEqual(refs.slice(0, 4));
    expect(pickWan26ImageOfficialSourceImages({
        hasReferenceImage: true,
        refImages: refs,
        maxRefs: 1,
    })).toEqual(refs.slice(0, 1));
    expect(pickWan26ImageOfficialSourceImages({
        hasReferenceImage: false,
        refImages: refs,
        maxRefs: 4,
    })).toEqual([]);
    expect(pickWan26ImageOfficialSourceImages({
        hasReferenceImage: true,
        refImages: [],
        maxRefs: 4,
    })).toEqual([]);
});

it('adapter stays protocol-only', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/wan26ImageOfficialRequestAdapter.ts'), 'utf8');
    expect(source).not.toContain('new FormData');
    expect(source).not.toContain('setNodes');
    expect(source).not.toContain('updateNode');
    expect(source).not.toContain('processImageForVideoAPI');
    expect(source).not.toContain('getBlobFromUrl');
    expect(source).not.toContain('video-synthesis');
    expect(source).not.toContain("from '../../App'");
    expect(source).not.toContain('pickWan26SourceImages');
    expect(source).not.toContain('planWan26Request');
    expect(source).not.toContain('wan-3.0');
});

it('useGeneration wires Wan 2.6 image official protocol helpers', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('planWan26ImageOfficialRequest');
    expect(source).toContain('pickWan26ImageOfficialSourceImages');
    expect(source).toContain('buildWan26ImageOfficialPayload');
    expect(source).toContain('buildWan26ImageOfficialParameters');
    expect(source).toContain('processImageForVideoAPI');
    expect(source).not.toContain('refImages.slice(0, wan26ImagePlan.maxRefs)');
});
