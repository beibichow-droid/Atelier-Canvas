import { afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    buildMidjourneyImagineRequest,
    isMjDiscordPromptImageUrl,
    needsMjBase64ImageUpload,
    mjImagineRoute,
    mjImaginePollUrl,
    type MidjourneyImagineRequestInput,
} from './midjourneyImagineRequestAdapter';

function setup(patch: Partial<MidjourneyImagineRequestInput> = {}) {
    const input: MidjourneyImagineRequestInput = {
        settings: {},
        refImages: [],
        legacyOref: null,
        legacySref: null,
        prompt: 'a quiet street',
        ratio: '16:9',
        baseUrl: 'https://mj.invalid',
        apiKey: 'key-1',
        ...patch,
    };
    const assets = {
        toUploadBase64: vi.fn(async (url: string) => `data:image/png;base64,${url}`),
        onUploadProgress: vi.fn(),
    };
    return { input, assets, build: () => buildMidjourneyImagineRequest(input, assets) };
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('keeps Discord CDN urls inline and skips upload-discord-images', () => {
    expect(isMjDiscordPromptImageUrl('https://cdn.discordapp.com/attachments/1/a.png')).toBe(true);
    expect(needsMjBase64ImageUpload('https://cdn.discordapp.com/attachments/1/a.png')).toBe(false);
    expect(needsMjBase64ImageUpload('blob:http://localhost/1')).toBe(true);
    expect(needsMjBase64ImageUpload('')).toBe(false);
});

it('builds a text-only imagine request without generate or document writes', async () => {
    const f = setup();
    const request = await f.build();
    expect(request).toEqual({
        endpoint: 'https://mj.invalid/fast/mj/submit/imagine',
        useMultipart: false,
        payload: { prompt: 'a quiet street --v 7 --ar 16:9', base64Array: [] },
    });
    expect(f.assets.toUploadBase64).not.toHaveBeenCalled();
    expect(f.assets.onUploadProgress).not.toHaveBeenCalled();
    expect('generate' in request).toBe(false);
    expect('setNodes' in request).toBe(false);
});

it('uploads local refs then substitutes Discord urls in the imagine prompt', async () => {
    const fetchMock = vi.fn(async () => ({
        ok: true,
        json: async () => ({ code: 1, result: ['https://cdn.discordapp.com/attachments/9/up.png'] }),
        text: async () => '',
    }));
    vi.stubGlobal('fetch', fetchMock);
    const f = setup({
        refImages: ['blob:http://localhost/ref'],
        settings: { mjMode: 'turbo', mjVersion: '--v 6' },
    });
    const request = await f.build();
    expect(f.assets.onUploadProgress).toHaveBeenCalledOnce();
    expect(f.assets.toUploadBase64).toHaveBeenCalledWith('blob:http://localhost/ref');
    expect(fetchMock).toHaveBeenCalledWith(
        'https://mj.invalid/mj/submit/upload-discord-images',
        expect.objectContaining({ method: 'POST' }),
    );
    expect(request).toMatchObject({
        endpoint: 'https://mj.invalid/turbo/mj/submit/imagine',
        useMultipart: false,
    });
    expect((request as { payload: { prompt: string } }).payload.prompt).toContain(
        'https://cdn.discordapp.com/attachments/9/up.png',
    );
    expect((request as { payload: { prompt: string } }).payload.prompt).toContain('--v 6');
});

it('returns an upload error without writing history or nodes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
        ok: false,
        status: 502,
        text: async () => 'bad gateway',
        json: async () => ({}),
    })));
    const result = await setup({ refImages: ['blob:http://localhost/ref'] }).build();
    expect(result).toEqual({ error: '图片上传失败: 图片上传失败: 502 - bad gateway' });
    expect('endpoint' in result).toBe(false);
});

it.each([
    ['https://ai.comfly.org', '--v 9'],
    ['https://ai.comfly.chat', '--v 7'],
    ['https://ai.t8star.org', '--v 9'],
    ['https://ai.t8star.cn', '--v 7'],
])('sends a connected OSS image with imagine on %s without a separate Discord upload', async (baseUrl, mjVersion) => {
    const url = 'https://media.example.org/canvas-materials/images/cat.png';
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 4, description: 'upload_failed_invalid_oss' })));
    const f = setup({ baseUrl, refImages: [url], settings: { mjVersion, mjIw: 1.5 } });
    f.assets.toUploadBase64.mockResolvedValue('data:image/png;base64,Y2F0');
    expect(await f.build()).toEqual({
        endpoint: baseUrl + '/fast/mj/submit/imagine', useMultipart: false,
        payload: { prompt: 'a quiet street ' + mjVersion + ' --ar 16:9 --iw 1.5', base64Array: ['data:image/png;base64,Y2F0'] },
    });
    expect(f.assets.toUploadBase64).toHaveBeenCalledWith(url);
    expect(fetch).not.toHaveBeenCalled();
});

it('retains Comfly style and subject roles if the upload service rejects its OSS storage', async () => {
    const style = 'https://media.example.org/canvas-materials/images/style.png';
    const subject = 'https://media.example.org/canvas-materials/images/subject.jpg';
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 4, description: 'upload_failed_invalid_oss' })));
    const f = setup({
        baseUrl: 'https://ai.comfly.org', refImages: ['blob:input', style, subject],
        refMetaByRawUrl: new Map([[style, { assetId: 'style-id' }], [subject, { assetId: 'subject-id' }]]),
        settings: { mjStyleKeys: ['style-id'], mjSubjectKey: 'subject-id', mjSw: 70, mjOw: 100 },
    });
    expect(await f.build()).toMatchObject({ payload: {
        prompt: 'a quiet street --v 7 --ar 16:9 --oref ' + subject + ' --ow 100 --sref ' + style + ' --sw 70',
        base64Array: ['data:image/png;base64,blob:input'],
    } });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith('https://ai.comfly.org/mj/submit/upload-discord-images', expect.objectContaining({
        body: JSON.stringify({ base64Array: ['data:image/png;base64,' + style, 'data:image/png;base64,' + subject] }),
    }));
});

it.each(['blob:private', 'https://media.example.org/canvas-materials/images/private.png?signature=abc'])(
    'does not expose a private reference in the prompt after an OSS failure (%s)', async legacySref => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 4, description: 'upload_failed_invalid_oss' })));
        const f = setup({ baseUrl: 'https://ai.comfly.org', legacySref });
        expect(await f.build()).toMatchObject({ error: expect.stringContaining('upload_failed_invalid_oss') });
        expect(fetch).toHaveBeenCalledOnce();
    },
);

it('keeps mixed Comfly Discord and local images, and ignores the old subject in V9', async () => {
    const cdn = 'https://cdn.discordapp.com/attachments/1/two.png';
    const subject = 'https://media.example.org/canvas-materials/images/subject.jpg';
    const f = setup({
        baseUrl: 'https://ai.comfly.org', refImages: ['blob:one', cdn, subject],
        refMetaByRawUrl: new Map([[subject, { assetId: 'subject-id' }]]),
        settings: { mjVersion: '--v 9', mjSubjectKey: 'subject-id', mjV9Iw: 2.3 },
    });
    vi.stubGlobal('fetch', vi.fn());
    expect(await f.build()).toMatchObject({ payload: {
        prompt: cdn + ' a quiet street --v 9 --ar 16:9 --iw 2.3',
        base64Array: ['data:image/png;base64,blob:one'],
    } });
    expect(fetch).not.toHaveBeenCalled();
});

it('retains T8Star style and subject roles on upload_failed_invalid_oss just like Comfly', async () => {
    const style = 'https://media.example.org/canvas-materials/images/style.png';
    const subject = 'https://media.example.org/canvas-materials/images/subject.jpg';
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 4, description: 'upload_failed_invalid_oss' })));
    const f = setup({
        baseUrl: 'https://ai.t8star.org', refImages: ['blob:input', style, subject],
        refMetaByRawUrl: new Map([[style, { assetId: 'style-id' }], [subject, { assetId: 'subject-id' }]]),
        settings: { mjStyleKeys: ['style-id'], mjSubjectKey: 'subject-id', mjSw: 70, mjOw: 100 },
    });
    expect(await f.build()).toMatchObject({
        endpoint: 'https://ai.t8star.org/fast/mj/submit/imagine',
        payload: {
            prompt: 'a quiet street --v 7 --ar 16:9 --oref ' + subject + ' --ow 100 --sref ' + style + ' --sw 70',
            base64Array: ['data:image/png;base64,blob:input'],
        },
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith('https://ai.t8star.org/mj/submit/upload-discord-images', expect.objectContaining({
        body: JSON.stringify({ base64Array: ['data:image/png;base64,' + style, 'data:image/png;base64,' + subject] }),
    }));
});

it('preserves generic gateway uploads and errors for ordinary OSS image prompts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 4, description: 'upload_failed_invalid_oss' })));
    const f = setup({ baseUrl: 'https://mj.invalid', refImages: ['https://media.example.org/canvas-materials/images/cat.png'] });
    expect(await f.build()).toEqual({ error: '图片上传失败: upload_failed_invalid_oss' });
    expect(fetch).toHaveBeenCalledOnce();
});

it.each([
    ['https://soonstudio.ai', 'fast', 'https://api.soonstudio.ai/mj'],
    ['https://api-hk.soonstudio.ai/v1', 'relax', 'https://api-hk.soonstudio.ai/mj-relax/mj'],
    ['https://api-us.soonstudio.ai', 'turbo', 'https://api-us.soonstudio.ai/mj-turbo/mj'],
])('uses one Soon %s route for references, submit and polling', async (baseUrl, mode, root) => {
    const style = 'https://cdn.discordapp.com/attachments/9/style.png';
    const upload = vi.fn(async () => ({ ok: true, json: async () => ({ code: 1, result: ['https://cdn.invalid/s.png'] }) }));
    vi.stubGlobal('fetch', upload);
    const f = setup({
        baseUrl, refImages: ['blob:input', style],
        settings: { mjMode: mode, mjImageKeys: ['blob:input'], mjStyleKeys: [style], mjIw: 1.5, mjSw: 80 },
    });
    const request = await f.build();
    const headers = { 'x-studio-request-model': 'Midjourney', 'x-studio-channel-group': 'default' };
    expect(upload).toHaveBeenCalledOnce();
    expect(upload).toHaveBeenCalledWith(root + '/submit/upload', expect.objectContaining({
        headers: expect.objectContaining({ ...headers, Authorization: 'Bearer key-1' }),
        body: JSON.stringify({ base64Array: ['data:image/png;base64,' + style] }),
    }));
    expect(request).toEqual({
        endpoint: root + '/submit/imagine', headers, useMultipart: false,
        payload: {
            prompt: 'a quiet street --v 7 --ar 16:9 --iw 1.5 --sref https://cdn.invalid/s.png --sw 80 --' + mode,
            base64Array: ['data:image/png;base64,blob:input'], botType: 'MID_JOURNEY',
        },
    });
    expect(mjImagineRoute(baseUrl, mode, 'key-1')).toEqual({ root, headers });
});

it('keeps V8.2 HD in the original Comfly format', async () => {
    const f = setup({ baseUrl: 'https://ai.comfly.org', settings: { mjVersion: '--v 8.2', mjHd: true, mjV9Hd: false } });
    expect(await f.build()).toEqual({
        endpoint: 'https://ai.comfly.org/fast/mj/submit/imagine', useMultipart: false,
        payload: { prompt: 'a quiet street --v 8.2 --ar 16:9 --hd', base64Array: [] },
    });
});

it('keeps Soon V7 subject uploads and legacy parameters when leaving V9', async () => {
    const upload = vi.fn(async () => Response.json({ code: 1, result: ['https://example.org/subject.png'] }));
    vi.stubGlobal('fetch', upload);
    const f = setup({
        baseUrl: 'https://soonstudio.ai', legacyOref: 'blob:subject', settings: {
            mjVersion: '--v 7', mjMode: 'turbo', mjOw: 450, mjQuality: '2', mjThinking: true, mjV9Mode: 'relax', mjV9Hd: true,
        },
    });
    expect(await f.build()).toMatchObject({
        endpoint: 'https://api.soonstudio.ai/mj-turbo/mj/submit/imagine',
        payload: { prompt: 'a quiet street --v 7 --ar 16:9 --oref https://example.org/subject.png --ow 450 --q 2 --turbo' },
    });
    expect(upload).toHaveBeenCalledWith('https://api.soonstudio.ai/mj-turbo/mj/submit/upload', expect.anything());
});

it('routes Soon V9 to /v1/images/generations with Midjourney-v9 model, 2K quality from mjV9Hd, and no forbidden flags', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const f = setup({
        baseUrl: 'https://soonstudio.ai', refImages: ['blob:old-subject'],
        settings: {
            mjVersion: '--v 9', mjMode: 'turbo', mjSubjectKey: 'blob:old-subject', mjOw: 500,
            mjQuality: '2', mjRaw: true, mjV9Hd: true, mjThinking: true, mjTile: 'x',
        },
    });
    expect(await f.build()).toEqual({
        endpoint: 'https://api.soonstudio.ai/v1/images/generations',
        headers: { 'x-studio-channel-group': 'default', 'x-studio-request-model': 'Midjourney-v9' },
        useMultipart: false,
        isSoonV9: true,
        payload: {
            model: 'Midjourney-v9',
            prompt: 'a quiet street --raw --thinking --tile x',
            aspect_ratio: '16:9',
            quality: '2K',
        },
    });
    expect(f.assets.toUploadBase64).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
});

it.each([
    ['https://soonstudio.ai', 'https://api.soonstudio.ai'],
    ['https://api-hk.soonstudio.ai/v1', 'https://api-hk.soonstudio.ai'],
    ['https://api-us.soonstudio.ai', 'https://api-us.soonstudio.ai'],
])('uses region-matched Soon Midjourney-v9 submit and /v1/images/tasks poll routes (%s)', async (baseUrl, origin) => {
    const f = setup({
        baseUrl,
        ratio: 'Auto',
        settings: { mjVersion: '--v 9', mjV9Quality: '1K', platformGroup: 'art' },
    });
    const req = await f.build();
    if ('error' in req) throw new Error(req.error);
    expect(req).toEqual({
        endpoint: `${origin}/v1/images/generations`,
        headers: { 'x-studio-channel-group': 'art', 'x-studio-request-model': 'Midjourney-v9' },
        useMultipart: false,
        isSoonV9: true,
        payload: {
            model: 'Midjourney-v9',
            prompt: 'a quiet street',
            aspect_ratio: '1:1',
            quality: '1K',
        },
    });
    expect(mjImaginePollUrl(req.endpoint, 'a/b')).toBe(`${origin}/v1/images/tasks/a%2Fb`);
});

it('sends Soon Midjourney-v9 image prompt in JSON images[] with --iw and style refs in --sref without base64Array', async () => {
    const localImg = 'blob:http://localhost/ref-1';
    const uploadedImg = 'https://oss.example.org/canvas/ref-1.png';
    const styleUrl = 'https://cdn.example.org/style.png';
    const toPublicHttpsUrl = vi.fn(async () => uploadedImg);
    const f = setup({
        baseUrl: 'https://soonstudio.ai',
        refImages: [localImg, styleUrl],
        settings: {
            mjVersion: '--v 9',
            mjV9Quality: '2K',
            mjImageKeys: [localImg],
            mjStyleKeys: [styleUrl],
            mjV9Iw: 2.2,
            mjSw: 180,
            mjStylize: 300,
        },
    });
    const req = await buildMidjourneyImagineRequest(f.input, { ...f.assets, toPublicHttpsUrl });
    expect(toPublicHttpsUrl).toHaveBeenCalledWith(localImg);
    expect(f.assets.onUploadProgress).toHaveBeenCalledOnce();
    expect(req).toEqual({
        endpoint: 'https://api.soonstudio.ai/v1/images/generations',
        headers: { 'x-studio-channel-group': 'default', 'x-studio-request-model': 'Midjourney-v9' },
        useMultipart: false,
        isSoonV9: true,
        payload: {
            model: 'Midjourney-v9',
            prompt: `a quiet street --iw 2.2 --sref ${styleUrl} --sw 180 --stylize 300`,
            images: [uploadedImg],
            aspect_ratio: '16:9',
            quality: '2K',
        },
    });
});

it('enforces Soon Midjourney-v9 4K restrictions (no reference images, no --thinking) and image count limits', async () => {
    const httpsImg = 'https://oss.example.org/a.png';
    expect(await setup({
        baseUrl: 'https://soonstudio.ai',
        refImages: [httpsImg],
        settings: { mjVersion: '--v 9', mjV9Quality: '4K' },
    }).build()).toMatchObject({ error: expect.stringContaining('4K') });

    expect(await setup({
        baseUrl: 'https://soonstudio.ai',
        prompt: 'hero portrait --thinking',
        settings: { mjVersion: '--v 9', mjV9Quality: '4K' },
    }).build()).toMatchObject({ error: expect.stringContaining('--thinking') });

    // Stale UI mjThinking toggle does not break 4K text-only generation; --thinking is omitted
    expect(await setup({
        baseUrl: 'https://soonstudio.ai',
        prompt: 'hero portrait',
        settings: { mjVersion: '--v 9', mjV9Quality: '4K', mjThinking: true },
    }).build()).toEqual({
        endpoint: 'https://api.soonstudio.ai/v1/images/generations',
        headers: { 'x-studio-channel-group': 'default', 'x-studio-request-model': 'Midjourney-v9' },
        useMultipart: false,
        isSoonV9: true,
        payload: {
            model: 'Midjourney-v9',
            prompt: 'hero portrait',
            aspect_ratio: '16:9',
            quality: '4K',
        },
    });

    // Generate allows at most 1 image prompt
    expect(await setup({
        baseUrl: 'https://soonstudio.ai',
        refImages: ['https://oss.example.org/1.png', 'https://oss.example.org/2.png'],
        settings: { mjVersion: '--v 9', mjV9Quality: '1K' },
    }).build()).toMatchObject({ error: expect.stringContaining('最多支持 1 张') });
});

it('builds Soon Midjourney-v9 blend payload with 2-5 HTTPS images and blend-only aspect ratios', async () => {
    const imgs = ['https://oss.example.org/1.png', 'https://oss.example.org/2.png', 'https://oss.example.org/3.png'];
    expect(await setup({
        baseUrl: 'https://soonstudio.ai',
        prompt: '',
        ratio: '3:2',
        refImages: imgs,
        settings: { mjVersion: '--v 9', mjV9Action: 'blend', mjV9Quality: '4K' },
    }).build()).toEqual({
        endpoint: 'https://api.soonstudio.ai/v1/images/generations',
        headers: { 'x-studio-channel-group': 'default', 'x-studio-request-model': 'Midjourney-v9' },
        useMultipart: false,
        isSoonV9: true,
        payload: {
            model: 'Midjourney-v9',
            action: 'blend',
            images: imgs,
            aspect_ratio: '3:2',
        },
    });

    // Non-blend ratios normalize to 1:1
    expect(await setup({
        baseUrl: 'https://soonstudio.ai',
        prompt: '',
        ratio: '16:9',
        refImages: imgs.slice(0, 2),
        settings: { mjVersion: '--v 9', mjV9Action: 'blend' },
    }).build()).toMatchObject({ payload: { aspect_ratio: '1:1' } });

    // Rejects < 2 images
    expect(await setup({
        baseUrl: 'https://soonstudio.ai',
        prompt: '',
        refImages: imgs.slice(0, 1),
        settings: { mjVersion: '--v 9', mjV9Action: 'blend' },
    }).build()).toMatchObject({ error: expect.stringContaining('2 到 5 张') });
});

it.each(['https://ai.comfly.org', 'https://ai.t8star.org', 'https://soonstudio.ai.example.org'])(
    'keeps legacy flags and endpoints on %s after switching back from V9', async baseUrl => {
        const ref = 'https://cdn.discordapp.com/attachments/9/ref.png';
        const settings = {
            mjVersion: '--v 9', mjSubjectKey: ref, mjOw: 130, mjQuality: '2', mjMode: 'turbo',
            mjRaw: true, mjV9Mode: 'relax', mjThinking: true, mjTile: 'both', mjV9Hd: true,
        };
        const f = setup({ baseUrl, settings, refImages: [ref] });
        expect(await f.build()).toEqual({
            endpoint: baseUrl + '/relax/mj/submit/imagine', useMultipart: false,
            payload: { prompt: 'a quiet street --v 9 --ar 16:9 --raw --hd --thinking --tile', base64Array: [] },
        });
        settings.mjVersion = '--v 7';
        expect(await f.build()).toEqual({
            endpoint: baseUrl + '/turbo/mj/submit/imagine', useMultipart: false,
            payload: { prompt: 'a quiet street --v 7 --ar 16:9 --oref ' + ref + ' --ow 130 --style raw --q 2', base64Array: [] },
        });
    },
);

it.each([
    ['tea --version 9 --q 2 --oref https://example.org/a.png --ow 50 --turbo', '--v 8.2'],
    ['tea', 'v 9 --quality 2 --cref https://example.org/a.png --cw 20'],
])('recognizes V9 in prompt or extras and filters forbidden flags on Soon (%s)', async (prompt, mjExtraParams) => {
    const f = setup({
        prompt, baseUrl: 'https://soonstudio.ai',
        settings: { mjExtraParams, mjVersion: '--v 7', mjTile: 'y', platformGroup: 'default' },
    });
    expect(await f.build()).toEqual({
        endpoint: 'https://api.soonstudio.ai/v1/images/generations',
        headers: { 'x-studio-channel-group': 'default', 'x-studio-request-model': 'Midjourney-v9' },
        useMultipart: false,
        isSoonV9: true,
        payload: { model: 'Midjourney-v9', prompt: 'tea --tile y', aspect_ratio: '16:9', quality: '1K' },
    });
});

it('preserves explicit prompt flags and channel group on Soon V9 while stripping forbidden speed and version flags', async () => {
    const f = setup({
        baseUrl: 'https://soonstudio.ai', prompt: 'tea --v 9 --relax --raw --tile x --thinking',
        settings: { platformGroup: 'art', mjRaw: true, mjTile: 'y', mjThinking: true },
    });
    const request = await f.build();
    if ('error' in request) throw new Error(request.error);
    expect(request.endpoint).toBe('https://api.soonstudio.ai/v1/images/generations');
    expect(request.payload).toEqual({
        model: 'Midjourney-v9',
        prompt: 'tea --raw --tile x --thinking',
        aspect_ratio: '16:9',
        quality: '1K',
    });
    expect(request.headers).toEqual({ 'x-studio-channel-group': 'art', 'x-studio-request-model': 'Midjourney-v9' });
    expect(mjImaginePollUrl(request.endpoint, 'a/b')).toBe('https://api.soonstudio.ai/v1/images/tasks/a%2Fb');
});

it('rejects non-HTTPS style refs on Soon V9 without invoking legacy MJ upload or uploading disabled subjects', async () => {
    const upload = vi.fn(async () => ({ ok: true, json: async () => ({ code: 1, result: [] }) }));
    vi.stubGlobal('fetch', upload);
    const f = setup({ baseUrl: 'https://soonstudio.ai', legacySref: 'blob:style', legacyOref: 'blob:subject', settings: { mjVersion: '--v 9' } });
    expect(await f.build()).toMatchObject({ error: expect.stringContaining('HTTPS') });
    expect(f.assets.toUploadBase64).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
});

it.each([0, 2.7, 3])('uses the V9 image weight %s without changing legacy weights, Raw or style version', async mjV9Iw => {
    const ref = 'https://cdn.discordapp.com/attachments/9/image.png';
    const style = 'https://cdn.discordapp.com/attachments/9/style.png';
    const settings = { mjVersion: '--v 9', mjV9Iw, mjIw: 1.5, mjSv: 4, mjSw: 150, mjV9Raw: true };
    const f = setup({ settings, refImages: [ref], legacySref: style });
    expect(await f.build()).toMatchObject({
        payload: { prompt: ref + ' a quiet street --v 9 --ar 16:9 --iw ' + mjV9Iw + ' --sref ' + style + ' --sw 150 --raw' },
    });
    settings.mjVersion = '--v 7';
    expect(await f.build()).toMatchObject({
        payload: { prompt: ref + ' a quiet street --v 7 --ar 16:9 --iw 1.5 --sref ' + style + ' --sw 150 --sv 4' },
    });
});

it('keeps the V9 selection on Soon when old extra parameters include a version', async () => {
    const f = setup({ baseUrl: 'https://soonstudio.ai', settings: { mjVersion: '--v 9', mjExtraParams: '--v 7 --q 2 --seed 123' } });
    expect(await f.build()).toMatchObject({
        endpoint: 'https://api.soonstudio.ai/v1/images/generations',
        payload: { model: 'Midjourney-v9', prompt: 'a quiet street --seed 123', aspect_ratio: '16:9', quality: '1K' },
    });
});

it('skips a paid Soon upload if the prompt already supplies the reference', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const f = setup({
        baseUrl: 'https://soonstudio.ai', legacySref: 'blob:style', legacyOref: 'blob:subject',
        prompt: 'city --sref 123 --oref https://example.org/subject.png',
    });
    expect(await f.build()).toMatchObject({
        payload: { prompt: 'city --sref 123 --oref https://example.org/subject.png --v 7 --ar 16:9 --fast' },
    });
    expect(fetch).not.toHaveBeenCalled();
});

it('validates Soon image prompt size before billable uploads', async () => {
    const f = setup({ baseUrl: 'https://soonstudio.ai', refImages: ['blob:input'], legacySref: 'blob:style' });
    f.assets.toUploadBase64.mockResolvedValue('data:image/png;base64,' + 'a'.repeat(8 * 1024 * 1024 + 4));
    vi.stubGlobal('fetch', vi.fn());
    expect(await f.build()).toMatchObject({ error: expect.stringContaining('6 MB') });
    expect(fetch).not.toHaveBeenCalled();
});

it('useGeneration delegates Comfly MJ imagine to the adapter', () => {
    const source = fs.readFileSync(path.resolve('src/hooks/useGeneration/useGeneration.ts'), 'utf8');
    expect(source).toContain('buildMidjourneyImagineRequest');
    expect(source).not.toMatch(/const uploadEndpoint = `\$\{baseUrl\}\/mj\/submit\/upload-discord-images`/);
    expect(source).not.toMatch(/endpoint = `\$\{baseUrl\}\/\$\{mjMode\}\/mj\/submit\/imagine`/);
});
