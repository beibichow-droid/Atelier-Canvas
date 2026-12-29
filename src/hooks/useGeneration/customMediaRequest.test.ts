import { describe, expect, it, vi } from 'vitest';
import { buildCustomMediaRequest, retryCustomImageRoute } from './customMediaRequest';
import { createCustomMediaProtocol, createGeminiImageProtocol, customMediaHeaders, normalizeCustomMediaResponse, validateCustomMediaProtocol } from '../../config/customMediaProtocol';
import { importCustomMediaExample } from '../../config/customMediaImport';

const input = () => ({ protocol: createCustomMediaProtocol(), baseUrl: 'https://example.test', modelName: 'custom-image', prompt: 'draw', ratio: '16:9', resolution: '2k', duration: '7s', seed: 0, refImages: [] as string[] });
const assets = () => ({ getBlob: vi.fn(async () => new Blob(['image'], { type: 'image/png' })), toDataUrl: vi.fn(async () => 'data:image/png;base64,aW1hZ2U='), toRemoteUrl: vi.fn(async (url: string) => `https://assets.test/${url}`) });
describe('custom request uses canvas materials', () => {
    it.each(['wan3.0-video', 'wan3.0-video-prime'])('sends plain resolution for custom %s without changing the model', async (modelName) => {
        const protocol = { ...createCustomMediaProtocol(), body: { model: '$model', parameters: { resolution: '$resolution' } },
            valueOptions: { 'parameters.resolution': ['480P', '720P', '1080P'] } };
        for (const resolution of ['480P', '720P', '1080P']) {
            for (const suffix of ['（极速版）', '-prime', '']) {
                const request = await buildCustomMediaRequest({ ...input(), modelName, protocol, resolution: resolution + suffix }, assets());
                expect(request.payload).toEqual({ model: modelName, parameters: { resolution } });
            }
        }
    });
    it.each(['json', 'multipart'] as const)('preserves numeric and named duration values in %s requests', async (format) => {
        const protocol = { ...createCustomMediaProtocol(), format, body: { seconds: '$duration', text: '$durationText' } };
        for (const [duration, expected] of [['1', 1], ['2s', 2], ['2.5s', 2.5], ['-1', -1], ['0', 0], ['自适应', '自适应'], ['auto', 'auto']] as const) {
            const request = await buildCustomMediaRequest({ ...input(), protocol, duration }, assets());
            if (format === 'multipart') {
                expect((request.payload as FormData).get('seconds')).toBe(String(expected));
                expect((request.payload as FormData).get('text')).toBe(String(expected));
            } else expect(request.payload).toEqual({ seconds: expected, text: String(expected) });
        }
        expect((await buildCustomMediaRequest({ ...input(), protocol: { ...protocol, format: 'json' }, duration: undefined }, assets())).payload).toEqual({});
    });
    it('keeps the provider enum spelling and type for durations with a seconds suffix', async () => {
        const protocol = { ...createCustomMediaProtocol(), body: { input: { duration: '$durationText' } },
            valueOptions: { 'input.duration': ['auto', '1s', '2s'] } };
        const request = await buildCustomMediaRequest({ ...input(), protocol, duration: '2s' }, assets());
        expect(request.payload).toEqual({ input: { duration: '2s' } });
        await expect(buildCustomMediaRequest({ ...input(), protocol, duration: '3s' }, assets())).rejects.toThrow('不支持');
    });
    it.each(['json', 'multipart'] as const)('preserves model ID spaces in %s payloads and encodes model paths', async (format) => {
        const modelName = 'Nano  Banana 2';
        const imported = importCustomMediaExample(JSON.stringify({ model: modelName, prompt: 'example' }));
        expect(imported.modelName).toBe(modelName);
        const request = await buildCustomMediaRequest({ ...input(), modelName: imported.modelName!,
            protocol: { ...imported.protocol, format, path: '/models/{model}/generate' } }, assets());
        expect(request.endpoint).toBe('https://example.test/models/Nano%20%20Banana%202/generate');
        if (format === 'multipart') expect((request.payload as FormData).get('model')).toBe(modelName);
        else expect(JSON.parse(JSON.stringify(request.payload))).toMatchObject({ model: modelName });
    });
    it('imports Gemini text examples and sends canvas references, prompt and the exact wire model', async () => {
        const imported = importCustomMediaExample(`curl 'https://example.test/proxy/v1/models/gemini-2.5-flash-image-preview:generateContent' -H 'Authorization: Bearer YOUR_API_KEY' -H 'Content-Type: application/json' -d '${JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: '文档提示词' }] }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '1:1', imageSize: '1K' }, temperature: 0.7 },
            safetySettings: [{ category: 'example', threshold: 'example' }],
        })}'`);
        expect(imported.modelName).toBe('gemini-2.5-flash-image-preview');
        expect(imported.key).toBeUndefined();
        expect(imported.resolution).toBe('1K');
        expect(validateCustomMediaProtocol(imported.protocol)).toBeNull();
        const a = assets();
        a.toDataUrl.mockResolvedValueOnce('data:image/jpeg;base64,YQ==').mockResolvedValueOnce('data:image/png;base64,Yg==');
        const request = await buildCustomMediaRequest({ ...input(), protocol: imported.protocol, baseUrl: imported.url!, modelName: 'provider/model-with-suffix', refImages: ['first', 'second'] }, a);
        expect(request.endpoint).toBe('https://example.test/proxy/v1/models/provider%2Fmodel-with-suffix:generateContent');
        expect(request.payload).toEqual({ contents: [{ role: 'user', parts: [{ text: 'draw' }, { inlineData: { mimeType: 'image/jpeg', data: 'YQ==' } }, { inlineData: { mimeType: 'image/png', data: 'Yg==' } }] }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: '16:9', imageSize: '2K' }, temperature: 0.7 },
            safetySettings: [{ category: 'example', threshold: 'example' }] });
        expect(a.toRemoteUrl).not.toHaveBeenCalled();
        expect(normalizeCustomMediaResponse({ candidates: [{ content: { parts: [{ text: 'result' }, { inlineData: { mimeType: 'image/jpeg', data: 'YQ==' } }, { inline_data: { mime_type: 'image/webp', data: 'Yg==' } }] } }] }, imported.protocol))
            .toEqual({ status: 'SUCCESS', data: [{ url: 'data:image/jpeg;base64,YQ==' }, { url: 'data:image/webp;base64,Yg==' }] });
    });
    it('replaces example reference data once, keeps native authentication and supports no-reference generation', async () => {
        const imported = importCustomMediaExample(`curl 'https://example.test/v1beta/models/gemini-test:generateContent?key=YOUR_API_KEY' -d '${JSON.stringify({ contents: [{ parts: [{ text: 'example' }, { inline_data: { mime_type: 'image/png', data: 'example' } }, { inlineData: { data: 'second' } }] }] })}'`);
        expect(imported.protocol.path).toBe('/v1beta/models/{model}:generateContent');
        expect(imported.key).toBeUndefined();
        expect(customMediaHeaders(imported.protocol, 'fixture')).toMatchObject({ 'x-goog-api-key': 'fixture' });
        expect(JSON.stringify(imported.protocol.body)).not.toContain('example');
        expect((await buildCustomMediaRequest({ ...input(), protocol: imported.protocol }, assets())).payload).toEqual({ contents: [{ parts: [{ text: 'draw' }] }] });
        const native = createGeminiImageProtocol();
        expect(importCustomMediaExample(JSON.stringify(native.body)).protocol.body).toEqual(native.body);
        expect(importCustomMediaExample('{"contents":[{"parts":[{"text":"example"}]}]}').protocol.body).toEqual({ contents: [{ parts: [{ text: '$prompt' }, '$imageParts'] }] });
        expect(importCustomMediaExample('{"prompt":"example","image_size":"square_hd"}').protocol.body).toEqual({ prompt: '$prompt', image_size: 'square_hd' });
        expect((await buildCustomMediaRequest({ ...input(), protocol: native, ratio: 'Auto' }, assets())).payload).toMatchObject({ generationConfig: { imageConfig: {} } });
        expect(validateCustomMediaProtocol({ ...native, format: 'multipart' })).toContain('JSON');
        const a = assets(); a.toDataUrl.mockResolvedValue('not-image-data');
        await expect(buildCustomMediaRequest({ ...input(), protocol: native, refImages: ['a'] }, a)).rejects.toThrow('Base64');
    });
    it('validates required schema fields and enum values before submitting', async () => {
        const i = input(); i.protocol.body = { prompt: '$prompt', image: '$images', resolution: '$resolution' };
        i.protocol.requiredFields = ['image']; i.protocol.valueOptions = { resolution: ['1K', '2K'] };
        await expect(buildCustomMediaRequest(i, assets())).rejects.toThrow('必填参数 image');
        await expect(buildCustomMediaRequest({ ...i, refImages: ['a'], resolution: '4K' }, assets())).rejects.toThrow('参数 resolution 不支持');
        const request = await buildCustomMediaRequest({ ...i, refImages: ['a'] }, assets());
        expect(request.payload).toMatchObject({ resolution: '2K' });
    });
    it('maps nested fields, preserves fixed parameters, sends one output per canvas task', async () => {
        const i = input(); i.protocol.body = { input: { text: '$prompt', images: '$images' }, seconds: '$duration', count: '$count', seed: '$seed', quality: 'low' }; i.refImages = ['first', 'second'];
        const a = assets(); const request = await buildCustomMediaRequest(i, a);
        expect(request.payload).toEqual({ input: { text: 'draw', images: ['https://assets.test/first', 'https://assets.test/second'] }, seconds: 7, count: 1, seed: 0, quality: 'low' });
        expect(a.getBlob).not.toHaveBeenCalled(); expect(request.endpoint).toBe('https://example.test/v1/images/generations');
    });
    it('uses inline references and first/last frames in their existing canvas order', async () => {
        const i = input(); i.protocol.referenceMode = 'dataUrl'; i.protocol.body = { first: '$firstImage', last: '$lastImage' }; i.refImages = ['first', 'last'];
        const a = assets(); await buildCustomMediaRequest(i, a); expect(a.getBlob.mock.calls).toHaveLength(2); expect(a.toRemoteUrl).not.toHaveBeenCalled();
    });
    it('sends actual multipart blobs, not file paths or JSON-serialized blobs', async () => {
        const i = input(); i.protocol.format = 'multipart'; i.protocol.body = { 'image[]': '$images', prompt: '$prompt', mask: '$mask' }; i.refImages = ['a', 'b'];
        const request = await buildCustomMediaRequest({ ...i, mask: 'mask' }, assets()); const form = request.payload as FormData;
        expect(request.useMultipart).toBe(true); expect(form.getAll('image[]')).toHaveLength(2); expect(form.get('mask')).toBeInstanceOf(Blob); expect(form.get('prompt')).toBe('draw');
    });
    it('rejects missing reference or mask mappings before sending the request', async () => {
        await expect(buildCustomMediaRequest({ ...input(), refImages: ['a'] }, assets())).rejects.toThrow('参考图');
        await expect(buildCustomMediaRequest({ ...input(), mask: 'mask' }, assets())).rejects.toThrow('蒙版');
    });
    it('sends provider ratio tokens unchanged', async () => {
        const i = input(); i.protocol.body = { prompt: '$prompt', aspect_ratio: '$ratio' }; i.ratio = 'portrait';
        expect((await buildCustomMediaRequest(i, assets())).payload).toEqual({ prompt: 'draw', aspect_ratio: 'portrait' });
    });
    it('sends auto for $size when canvas ratio is Auto instead of computing 4096x4096', async () => {
        const i = input(); i.protocol.body = { prompt: '$prompt', size: '$size' }; i.ratio = 'Auto'; i.resolution = '4K';
        expect((await buildCustomMediaRequest(i, assets())).payload).toEqual({ prompt: 'draw', size: 'auto' });
    });
    it('omits optional references for text-only generation', async () => {
        const i = input(); i.protocol.body = { prompt: '$prompt', images: '$images', first: '$firstImage' };
        expect((await buildCustomMediaRequest(i, assets())).payload).toEqual({ prompt: 'draw' });
    });
    it('rejects nested file fields instead of silently sending an empty JSON object', async () => {
        const i = input(); i.protocol.format = 'multipart'; i.protocol.body = { input: { images: '$images' } }; i.refImages = ['a'];
        await expect(buildCustomMediaRequest(i, assets())).rejects.toThrow('顶层字段');
    });
});

describe('custom OpenAI image channel auto-routes references to edits', () => {
    const gpt = () => ({ ...input(), modelName: 'gpt-image-2', protocol: { ...createCustomMediaProtocol(), body: { model: '$model', prompt: '$prompt', size: '$size', image_url: '$images' } } });
    it('switches to multipart /v1/images/edits with image files when references are connected', async () => {
        const a = assets();
        const request = await buildCustomMediaRequest({ ...gpt(), refImages: ['a', 'b'] }, a);
        expect(request.endpoint).toBe('https://example.test/v1/images/edits');
        expect(request.useMultipart).toBe(true);
        const form = request.payload as FormData;
        expect(form.getAll('image')).toHaveLength(2);
        expect(form.get('image_url')).toBeNull();
        expect(form.get('model')).toBe('gpt-image-2');
        expect(a.toRemoteUrl).not.toHaveBeenCalled();
    });
    it('keeps generations for text-to-image', async () => {
        const request = await buildCustomMediaRequest(gpt(), assets());
        expect(request.endpoint).toBe('https://example.test/v1/images/generations');
        expect(request.useMultipart).toBe(false);
    });
    it('routes to edits when the body has no reference mapping, using the canvas template to identify GPT Image', async () => {
        const request = await buildCustomMediaRequest({ ...input(), modelName: 'my-model', canvasUiTemplateId: 'gpt-image-2', refImages: ['a'] }, assets());
        expect(request.endpoint).toBe('https://example.test/v1/images/edits');
    });
    it('leaves non-OpenAI models that send images in generations JSON unchanged', async () => {
        const i = input(); i.modelName = 'seedream-v5.5'; i.protocol.body = { model: '$model', prompt: '$prompt', image: '$images' };
        const request = await buildCustomMediaRequest({ ...i, refImages: ['a'] }, assets());
        expect(request.endpoint).toBe('https://example.test/v1/images/generations');
        expect(request.payload).toMatchObject({ image: ['https://assets.test/a'] });
    });
});

describe('custom image endpoint selection for reference images', () => {
    const seedream = () => ({ ...input(), modelName: 'seedream-v5.5', refImages: ['a'], protocol: { ...createCustomMediaProtocol(), body: { model: '$model', prompt: '$prompt', image: '$images' } } });
    it('keeps the async query and poll settings when switching to edits', async () => {
        const protocol = { ...createCustomMediaProtocol(), path: '/v1/images/generations?async=true', body: { model: '$model', prompt: '$prompt' },
            poll: { path: '/v1/images/tasks/{id}', method: 'GET' as const, taskIdPath: 'task_id', statusPath: 'status', successValues: ['done'], failureValues: ['failed'] } };
        const request = await buildCustomMediaRequest({ ...input(), modelName: 'gpt-image-2', protocol, refImages: ['a'] }, assets());
        expect(request.endpoint).toBe('https://example.test/v1/images/edits?async=true');
        expect(request.useMultipart).toBe(true);
    });
    it('honours a manual edits or generations setting', async () => {
        const edits = await buildCustomMediaRequest({ ...seedream(), protocol: { ...seedream().protocol, imageEditRoute: 'edits' as const } }, assets());
        expect(edits.endpoint).toBe('https://example.test/v1/images/edits');
        expect(edits.customRouteFallback).toBeUndefined();
        const gpt = { ...seedream(), modelName: 'gpt-image-2' };
        const kept = await buildCustomMediaRequest({ ...gpt, protocol: { ...gpt.protocol, imageEditRoute: 'generations' as const } }, assets());
        expect(kept.endpoint).toBe('https://example.test/v1/images/generations');
        expect(kept.customRouteFallback).toBeUndefined();
    });
    it('offers no fallback for text-to-image', async () => {
        expect((await buildCustomMediaRequest({ ...seedream(), refImages: [] }, assets())).customRouteFallback).toBeUndefined();
    });
    const failed = (status: number, message: string) => new Response(JSON.stringify({ error: { message } }), { status });
    it('retries once on edits when generations asks for /v1/images/edits', async () => {
        const request = await buildCustomMediaRequest(seedream(), assets());
        expect(request.customRouteFallback?.from).toBe('generations');
        const send = vi.fn(async () => new Response('{"data":[]}', { status: 200 }));
        const response = await retryCustomImageRoute({ response: failed(400, '当前请求使用了/v1/images/generations,但提示词需要参考图或图片编辑;请改用/v1/images/edits'),
            fallback: request.customRouteFallback, headers: { Authorization: 'Bearer k', 'Content-Type': 'application/json' } }, send);
        expect(response.status).toBe(200);
        const [url, init] = send.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: FormData }];
        expect(url).toBe('https://example.test/v1/images/edits');
        expect(init.body).toBeInstanceOf(FormData);
        expect(init.body.getAll('image')).toHaveLength(1);
        expect(init.headers['Content-Type']).toBeUndefined();
        expect(init.headers.Authorization).toBe('Bearer k');
    });
    it('retries once on generations JSON when edits rejects the body as invalid JSON', async () => {
        const gpt = { ...seedream(), modelName: 'gpt-image-2' };
        const request = await buildCustomMediaRequest(gpt, assets());
        expect(request.endpoint).toBe('https://example.test/v1/images/edits');
        const send = vi.fn(async () => new Response('{}', { status: 200 }));
        await retryCustomImageRoute({ response: failed(400, '请求体不是有效的json'), fallback: request.customRouteFallback, headers: { Authorization: 'Bearer k' } }, send);
        const [url, init] = send.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
        expect(url).toBe('https://example.test/v1/images/generations');
        expect(JSON.parse(init.body)).toMatchObject({ model: 'gpt-image-2', image: ['https://assets.test/a'] });
        expect(init.headers['Content-Type']).toBe('application/json');
    });
    it('does not retry on unrelated errors or successful responses', async () => {
        const request = await buildCustomMediaRequest(seedream(), assets());
        const send = vi.fn();
        for (const response of [failed(401, 'invalid api key'), failed(400, 'prompt blocked'), new Response('{}', { status: 200 })])
            expect(await retryCustomImageRoute({ response, fallback: request.customRouteFallback, headers: {} }, send)).toBe(response);
        expect(send).not.toHaveBeenCalled();
    });
});
