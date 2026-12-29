import { afterEach, expect, it, vi } from 'vitest';
import {
    DEFAULT_API_CONFIGS,
    getRatiosForModel,
    getResolutionsForModel,
    isGeminiNanoBanana3Model,
} from '../../config/api.constants';
import { extractResultUrls, isTerminalSuccessStatus, parseStatus } from '../../hooks/useGeneration/helpers';
import { isSoonGatewayOnlyGenModel } from '../gptImage26SoonIds';
import { resolveGenModelChannel } from '../genModelChannel';
import { resolveNodeApiKey } from '../nodeApiKeyResolver';
import {
    GEMINI_NANO_BANANA_3_SOON_API_MODEL,
    GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
    GEMINI_NANO_BANANA_3_SOON_RATIOS,
    GEMINI_NANO_BANANA_3_SOON_RESOLUTIONS,
    isGeminiNanoBanana3SoonModel,
    nanoBanana3SoonPollUrl,
    nanoBanana3SoonResultUrl,
    planNanoBanana3SoonRequest,
    resolveNanoBanana3GatewayModel,
    resolveNanoBanana3SoonAspectRatio,
    resolveNanoBanana3SoonImageSize,
    resolveNanoBanana3SoonPixelSize,
} from '../nanoBanana3Soon';

afterEach(() => vi.unstubAllGlobals());

const base = { apiKey: 'sk-soon_fixture', prompt: ' 大理石桌面产品摄影 ' };

it('routes existing gemini-nano-banana-3 nodes by their effective gateway', () => {
    expect(resolveNanoBanana3GatewayModel('gemini-nano-banana-3', 'https://api.soonstudio.ai/v1')).toBe(
        GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
    );
    expect(resolveNanoBanana3GatewayModel('gemini-nano-banana-3', 'https://api-hk.soonstudio.ai')).toBe(
        GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
    );
    expect(resolveNanoBanana3GatewayModel('gemini-nano-banana-3', 'https://ai.comfly.org')).toBe('gemini-nano-banana-3');
    expect(resolveNanoBanana3GatewayModel('nano-banana-3-fal', 'https://api.soonstudio.ai')).toBe('nano-banana-3-fal');
});

it('registers gemini-nano-banana-3-soon only under Soon with fixed URL and documented options', () => {
    const config = DEFAULT_API_CONFIGS.find(c => c.id === GEMINI_NANO_BANANA_3_SOON_MODEL_ID);
    expect(config).toMatchObject({
        provider: 'Nano Banana 3',
        modelName: GEMINI_NANO_BANANA_3_SOON_API_MODEL,
        type: 'Image',
        url: 'https://api.soonstudio.ai',
        followGlobalBaseUrl: false,
    });
    expect(getRatiosForModel(GEMINI_NANO_BANANA_3_SOON_MODEL_ID)).toEqual([...GEMINI_NANO_BANANA_3_SOON_RATIOS]);
    expect(getResolutionsForModel(GEMINI_NANO_BANANA_3_SOON_MODEL_ID)).toEqual([...GEMINI_NANO_BANANA_3_SOON_RESOLUTIONS]);
    expect(isGeminiNanoBanana3SoonModel(GEMINI_NANO_BANANA_3_SOON_MODEL_ID)).toBe(true);
    expect(isGeminiNanoBanana3Model(GEMINI_NANO_BANANA_3_SOON_MODEL_ID)).toBe(false);
    expect(isSoonGatewayOnlyGenModel(GEMINI_NANO_BANANA_3_SOON_MODEL_ID)).toBe(true);
    expect(resolveGenModelChannel(config)).toBe('platform');
    expect(resolveNodeApiKey('', base.apiKey, undefined, { modelId: GEMINI_NANO_BANANA_3_SOON_MODEL_ID, baseUrl: config?.url })).toBe(
        base.apiKey,
    );
});

it('plans text-to-image async requests according to SoonStudio docs', async () => {
    const plan = await planNanoBanana3SoonRequest({
        ...base,
        currentModel: GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
        ratio: 'Auto',
        resolution: 'Auto',
        settings: {},
    });
    expect(plan.endpoint).toBe('https://api.soonstudio.ai/v1/images/generations/async');
    expect(plan.useMultipart).toBe(false);
    expect(plan.headers).toEqual({
        Authorization: 'Bearer sk-soon_fixture',
        'Content-Type': 'application/json',
        'x-studio-channel-group': 'default',
        'x-studio-request-model': 'gemini-nano-banana-3',
    });
    expect(plan.payload).toEqual({
        model: 'gemini-nano-banana-3',
        prompt: '大理石桌面产品摄影',
        n: 1,
        size: '1024x1024',
        aspect_ratio: '1:1',
        image_size: '1K',
        response_format: 'url',
        output_format: 'jpeg',
    });
});

it('ignores the last GPT output format when editing a reference on Soon', async () => {
    const plan = await planNanoBanana3SoonRequest({
        ...base, ratio: '4:5', images: ['local-asset://chair'], settings: { gptImageOutputFormat: 'png' },
    }, async () => new Blob([Buffer.from('ffd8ffe000104a4649460001', 'hex')], { type: 'image/jpeg' }));
    const form = plan.payload as FormData;
    expect(form.get('output_format')).toBe('jpeg');
    expect(form.get('aspect_ratio')).toBe('4:5');
    expect(form.getAll('image')).toHaveLength(1);
});

it('maps 1:1 pixel sizes across 1K-8K and sends optional thinking_level, output_format, and channel group', async () => {
    expect(resolveNanoBanana3SoonAspectRatio('Auto')).toBe('1:1');
    expect(resolveNanoBanana3SoonAspectRatio('21:9')).toBe('21:9');
    expect(resolveNanoBanana3SoonImageSize('Auto')).toBe('1K');
    expect(resolveNanoBanana3SoonPixelSize('1:1', '1K')).toBe('1024x1024');
    expect(resolveNanoBanana3SoonPixelSize('1:1', '2K')).toBe('2048x2048');
    expect(resolveNanoBanana3SoonPixelSize('1:1', '4K')).toBe('4096x4096');
    expect(resolveNanoBanana3SoonPixelSize('1:1', '8K')).toBe('8192x8192');

    const plan = await planNanoBanana3SoonRequest({
        ...base,
        currentModel: GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
        ratio: '16:9',
        resolution: '4K',
        settings: {
            nb3SoonOutputFormat: 'png',
            nb3ThinkingLevel: 'high',
            platformGroup: 'gemini优质',
        },
    });
    expect(plan.headers['x-studio-channel-group']).toBe('gemini优质');
    expect(plan.payload).toMatchObject({
        aspect_ratio: '16:9',
        image_size: '4K',
        output_format: 'png',
        thinking_level: 'high',
    });
});

it('uploads local and remote originals in order as image files with matching MIME and extensions', async () => {
    const images = ['https://asset.localhost/a.png', 'https://cdn.example/b.png', 'blob:canvas/c'];
    const originals = [
        new Blob([Buffer.from('89504e470d0a1a0a0000000d', 'hex')], { type: 'application/octet-stream' }),
        new Blob([Buffer.from('ffd8ffe000104a4649460001', 'hex')], { type: 'image/png' }),
        new Blob(['RIFFxxxxWEBP'], { type: 'image/jpeg' }),
    ];
    const plan = await planNanoBanana3SoonRequest({
        ...base,
        currentModel: GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
        images,
        settings: { nb3ThinkingLevel: 'minimal', nb3SoonOutputFormat: 'svg' },
    }, async url => originals[images.indexOf(url)]);
    expect(plan.endpoint).toBe('https://api.soonstudio.ai/v1/images/edits');
    expect(plan.useMultipart).toBe(true);
    expect(plan.headers).not.toHaveProperty('Content-Type');
    expect(plan.headers['x-studio-request-model']).toBe('gemini-nano-banana-3');
    const request = new Request(plan.endpoint, { method: 'POST', headers: plan.headers, body: plan.payload as FormData });
    const form = await request.formData();
    expect(form.get('thinking_level')).toBe('minimal');
    expect(form.get('output_format')).toBe('svg');
    expect(form.get('prompt')).toBe(base.prompt.trim());
    const files = form.getAll('image') as File[];
    expect(files.map(file => file.type)).toEqual(['image/png', 'image/jpeg', 'image/webp']);
    expect(files.map(file => file.name.split('.').pop())).toEqual(['png', 'jpg', 'webp']);
    expect(await Promise.all(files.map(file => file.arrayBuffer()))).toEqual(await Promise.all(originals.map(blob => blob.arrayBuffer())));
});

it('checks masks and the 14-image limit before reading originals', async () => {
    const images = Array.from({ length: 14 }, (_, i) => `blob:canvas/${i}`);
    const read = vi.fn(async () => new Blob(['RIFFxxxxWEBP']));
    await expect(planNanoBanana3SoonRequest({ ...base, images: [...images, images[0]] }, read)).rejects.toThrow('14 张');
    await expect(planNanoBanana3SoonRequest({ ...base, images, hasMask: true }, read)).rejects.toThrow('蒙版');
    expect(read).not.toHaveBeenCalled();
    const plan = await planNanoBanana3SoonRequest({ ...base, images }, read);
    expect((plan.payload as FormData).getAll('image')).toHaveLength(14);
});

it('identifies a bad reference before submitting and never drops it or falls back to text generation', async () => {
    const images = ['blob:first', 'https://example.invalid/image?token=secret'];
    const read = async (url: string) => url === images[0] ? new Blob(['RIFFxxxxWEBP']) : new Blob(['<html>denied</html>'], { type: 'image/png' });
    await expect(planNanoBanana3SoonRequest({ ...base, images }, read)).rejects.toThrow(/第 2 张.*PNG/);
    await expect(planNanoBanana3SoonRequest({ ...base, images: [''] }, read)).rejects.toThrow(/第 1 张.*为空/);
    await expect(planNanoBanana3SoonRequest({ ...base, images }, async url => {
        if (url === images[1]) throw new Error(`HTTP 403 ${url}`);
        return read(url);
    })).rejects.toThrow(/^Nano Banana 3 第 2 张参考图读取失败，请检查原图是否可用或重新上传。$/);
});

it('rejects an oversized original before reading its contents', async () => {
    const oversized = new Blob();
    Object.defineProperty(oversized, 'size', { value: 35 * 1024 * 1024 + 1 });
    await expect(planNanoBanana3SoonRequest({ ...base, images: ['blob:large'] }, async () => oversized))
        .rejects.toThrow(/第 1 张.*35 MB/);
});

it('uses saved Soon endpoint/key and builds task status and result URLs on the submit origin', async () => {
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => key === 'qiaodoumayi_endpoint_connections_v1'
            ? JSON.stringify({ soonstudio: { baseUrl: 'https://api-hk.soonstudio.ai', globalApiKey: 'sk-soon_saved' } })
            : null,
    });
    const plan = await planNanoBanana3SoonRequest({
        currentModel: GEMINI_NANO_BANANA_3_SOON_MODEL_ID,
        prompt: 'test',
    });
    expect(plan.headers.Authorization).toBe('Bearer sk-soon_saved');
    expect(plan.endpoint).toBe('https://api-hk.soonstudio.ai/v1/images/generations/async');
    expect(nanoBanana3SoonPollUrl('task/1', plan.endpoint)).toBe('https://api-hk.soonstudio.ai/v1/images/tasks/task%2F1');
    expect(nanoBanana3SoonResultUrl('task/1', plan.endpoint)).toBe('https://api-hk.soonstudio.ai/v1/images/tasks/task%2F1/result');

    expect(isTerminalSuccessStatus(parseStatus({ status: 'IN_PROGRESS' }))).toBe(false);
    expect(isTerminalSuccessStatus(parseStatus({ status: 'FAILURE', error: 'failed' }))).toBe(false);
    const done = { status: 'SUCCESS', data: [{ url: 'https://cdn.example/nb3.png' }] };
    expect(isTerminalSuccessStatus(parseStatus(done))).toBe(true);
    expect(extractResultUrls(done, false, false, { quiet: true })).toEqual(['https://cdn.example/nb3.png']);
});
