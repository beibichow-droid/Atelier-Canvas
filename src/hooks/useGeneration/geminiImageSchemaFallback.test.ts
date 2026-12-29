import { expect, it, vi } from 'vitest';
import { retryGeminiImageSchemaError, submitGeminiImageNative } from './geminiImageSchemaFallback';

const schemaError = 'Invalid JSON payload received. Unknown name "imageOutputOptions" at \'generation_config.image_config\': Cannot find field.';
const rejected = (message = schemaError, status = 400) => new Response(JSON.stringify({ error: { message } }), { status });
const model = 'gemini-nano-banana-2.1';
const input = () => ({ response: rejected(), endpoint: 'https://provider.invalid/proxy/v1/images/edits?async=true',
    headers: { Authorization: 'Bearer fixture-group-key' }, payload: { model, prompt: 'Japanese animation; misty blue palette', image_size: '1K', response_format: 'url' } as FormData | Record<string, unknown> });
const nativeResponse = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [
    { thought: true, inlineData: { mimeType: 'image/png', data: 'dGhvdWdodA==' } },
    { inlineData: { mimeType: 'image/webp', data: 'ZmluYWw=' } },
] } }] }));
const transport = () => ({ fetch: vi.fn(async () => nativeResponse()), toDataUrl: vi.fn(async (blob: Blob) => `data:${blob.type};base64,${btoa(await blob.text())}`) });

it('retries an explicitly rejected multipart request once on the same provider and model, preserving reference order and prompt', async () => {
    const params = input(), io = transport();
    const form = new FormData();
    Object.entries(params.payload).forEach(([key, value]) => form.append(key, String(value)));
    form.append('image', new Blob(['one'], { type: 'image/png' }), 'one.png');
    form.append('image', new Blob(['two'], { type: 'image/jpeg' }), 'two.jpg');
    params.payload = form;
    const result = await retryGeminiImageSchemaError(params, io);
    expect(io.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = io.fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://provider.invalid/proxy/v1beta/models/${model}:generateContent`);
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer fixture-group-key');
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts).toEqual([{ text: form.get('prompt') },
        { inline_data: { mime_type: 'image/png', data: 'b25l' } }, { inline_data: { mime_type: 'image/jpeg', data: 'dHdv' } }]);
    expect(body.generationConfig).toEqual({ responseModalities: ['TEXT', 'IMAGE'], imageConfig: { imageSize: '1K' } });
    expect(JSON.stringify(body)).not.toContain('imageOutputOptions');
    expect(await result.json()).toMatchObject({ data: [{ url: 'data:image/webp;base64,ZmluYWw=' }] });
    expect(form.getAll('image')).toHaveLength(2);
});

it('keeps JSON reference bytes, aspect ratio and image size, and accepts snake case native responses', async () => {
    const params = input(), io = transport();
    params.payload = { ...params.payload, aspect_ratio: '16:9', image_size: '4K', image: ['data:image/png;base64,b25l', 'data:image/jpeg;base64,dHdv'] };
    io.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inline_data: { mime_type: 'image/jpeg', data: 'ZmluYWw=' } }] } }] })));
    const result = await retryGeminiImageSchemaError(params, io);
    const body = JSON.parse(String((io.fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.contents[0].parts).toHaveLength(3);
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '16:9', imageSize: '4K' });
    expect(await result.json()).toMatchObject({ data: [{ url: 'data:image/jpeg;base64,ZmluYWw=' }] });
});

it('does not retry successful, ambiguous, unrelated, native, or non-Gemini requests, or drop unsupported edit fields', async () => {
    for (const override of [
        { response: nativeResponse() }, { response: rejected('timeout', 504) }, { response: rejected(schemaError, 401) },
        { response: rejected('Invalid API key') }, { endpoint: 'https://provider.invalid/v1beta/models/gemini-image:generateContent' },
        { payload: { ...input().payload, model: 'gpt-image-1' } }, { payload: { ...input().payload, mask: 'mask.png' } },
        { payload: { ...input().payload, denoising_strength: 0.8 } }, { payload: { ...input().payload, n: 2 } },
    ]) {
        const params = { ...input(), ...override }, io = transport();
        expect(await retryGeminiImageSchemaError(params, io)).toBe(params.response);
        expect(io.fetch).not.toHaveBeenCalled();
    }
});

it('returns a native failure without a second fallback or losing the server error', async () => {
    const io = transport();
    io.fetch.mockResolvedValueOnce(rejected('native endpoint unavailable', 404));
    const result = await retryGeminiImageSchemaError(input(), io);
    expect(result.status).toBe(404);
    expect(await result.text()).toContain('native endpoint unavailable');
    expect(io.fetch).toHaveBeenCalledTimes(1);
});

it('fetches OSS references without provider credentials and keeps their original bytes', async () => {
    const params = input(), io = transport();
    params.payload = { ...params.payload, image: 'https://assets.invalid/reference.png' };
    io.fetch.mockResolvedValueOnce(new Response(new Blob(['original'], { type: 'image/png' })));
    await retryGeminiImageSchemaError(params, io);
    expect(io.fetch.mock.calls[0]).toEqual(['https://assets.invalid/reference.png']);
    const body = JSON.parse(String((io.fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(body.contents[0].parts[1].inline_data).toEqual({ mime_type: 'image/png', data: 'b3JpZ2luYWw=' });
});

it('never repeats a native request after a network exception with an unknown outcome', async () => {
    const io = transport();
    io.fetch.mockRejectedValueOnce(new Error('network disconnected'));
    await expect(retryGeminiImageSchemaError(input(), io)).rejects.toThrow('network disconnected');
    expect(io.fetch).toHaveBeenCalledTimes(1);
});


it('submits the native request directly with both references and the requested image settings', async () => {
    const params = input(), io = transport();
    params.payload = { ...params.payload, image: ['data:image/png;base64,b25l', 'data:image/jpeg;base64,dHdv'], aspect_ratio: '3:2', image_size: '2K' };
    const result = await submitGeminiImageNative(params, io);
    expect(io.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = io.fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://provider.invalid/proxy/v1beta/models/${model}:generateContent`);
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts).toEqual([{ text: 'Japanese animation; misty blue palette' },
        { inline_data: { mime_type: 'image/png', data: 'b25l' } }, { inline_data: { mime_type: 'image/jpeg', data: 'dHdv' } }]);
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '3:2', imageSize: '2K' });
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer fixture-group-key');
    expect(await result!.json()).toMatchObject({ data: [{ url: 'data:image/webp;base64,ZmluYWw=' }] });
});

it('does not drop unsupported fields or send more than 14 references', async () => {
    for (const payload of [{ ...input().payload, mask: 'mask.png' }, { ...input().payload, n: 2 },
        { ...input().payload, image: Array(15).fill('data:image/png;base64,b25l') }]) {
        const io = transport();
        expect(await submitGeminiImageNative({ ...input(), payload }, io)).toBeNull();
        expect(io.fetch).not.toHaveBeenCalled();
    }
});
