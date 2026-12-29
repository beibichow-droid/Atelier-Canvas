import { afterEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { downloadWithFallback } from '../tauriDownloader';
import { fetchWithTauriProxy } from '../tauriProxy';
import { fetchNativeChatOrCompatible } from '../../features/apiAccess/nativeChatTransport';
import { retryLocalSkillModel } from '../localSkillRetry';
import { RUNWARE_MODELS, runwareSchemaError } from '../../config/runwareModels';
import { getReasoningEffortOptionsForModel } from '../reasoningEffort';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../tauriDownloader', () => ({
    downloadWithFallback: vi.fn(async () => new Blob([Uint8Array.of(1, 2, 3)], { type: 'image/png' })),
}));
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

const model = 'anthropic:claude@opus-5.5';
const soon = 'https://api.soonstudio.ai/runware/v1/chat/completions';
const request = (extra = {}) => ({ method: 'POST', headers: { Authorization: 'Bearer fixture-key' },
    body: JSON.stringify({ model: 'runware:anthropic-claude-opus-5-5', messages: [{ role: 'user', content: '你好' }], ...extra }) });

it.each([soon, 'https://api.runware.ai/v1/chat/completions'])('sends Opus 5.5 images and tool history through the compatible endpoint: %s', async url => {
    vi.stubGlobal('window', { __TAURI__: {} });
    const messages = [
        { role: 'system', content: 'Answer in Chinese' },
        { role: 'user', content: [{ type: 'text', text: '描述图片' }, { type: 'image_url', image_url: { url: 'https://example.com/image.png' } }] },
        { role: 'assistant', tool_calls: [{ id: 'read-1', type: 'function', function: { name: 'read_file', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'read-1', content: 'hello' },
    ];
    const tools = [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object', properties: {} } } }];
    const sse = 'data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: [DONE]\n\n';
    vi.mocked(invoke).mockResolvedValue(undefined);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(String(input).endsWith('/health') ? 'ok' : sse, { headers: { 'content-type': 'text/event-stream' } }));
    const result = await fetchNativeChatOrCompatible(url + '?group=origin', request({ messages, tools, stream: true, max_tokens: 2048, temperature: 0.7, top_p: 0.9, top_k: 40, thinking: { type: 'adaptive', display: 'summarized' } }));
    expect(await result.text()).toBe(sse);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(vi.mocked(invoke).mock.calls[0][0]).toBe('ensure_builtin_proxy');
    const proxyCall = fetchSpy.mock.calls.find(([url]) => String(url).endsWith('/proxy'))!;
    const args = JSON.parse(String(proxyCall[1]?.body));
    expect(args.streamResponse).toBe(true);
    expect(args.url).toBe(url);
    const parsed = JSON.parse(args.body);
    expect(parsed.messages[1].content[1].image_url.url).toMatch(/^data:image\/png;base64,/);
    parsed.messages[1].content[1].image_url.url = 'https://example.com/image.png';
    expect(parsed).toEqual({ model, messages, tools, stream: true, max_tokens: 2048, stream_options: { include_usage: true } });
    expect(args.headers.authorization).toBe('Bearer fixture-key');
    if (url === soon) {
        expect(args.headers['x-studio-channel-group']).toBe('runware');
        expect(args.headers['x-studio-request-model']).toBe(model);
        expect(args.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    } else expect(args.headers['x-studio-channel-group']).toBeUndefined();
});

it('reads a POS bucket image with the saved key before sending it to Runware', async () => {
    vi.stubGlobal('window', { __TAURI__: {}, dispatchEvent: () => true });
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); } });
    const { invalidateOssConfigCacheExternal, saveMediaHostingOssConfig } = await import('../mediaHostingOss');
    invalidateOssConfigCacheExternal();
    saveMediaHostingOssConfig({
        provider: 'pos', bucket: 'studio', endpoint: 's3.piflow.xyz:9443', accessKeyId: 'key', accessKeySecret: 'secret',
        prefix: '', globalUploadEnabled: true, materialPrefix: '', cloudinaryCloudName: '', cloudinaryApiKey: '', cloudinaryApiSecret: '', cloudinaryFolder: '', qiniuDomain: '',
    });
    const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0);
    vi.mocked(invoke).mockImplementation(async (command: string) => command === 's3_get_object' ? { body_base64: btoa(String.fromCharCode(...jpeg)) } : undefined);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => new Response(String(input).endsWith('/health') ? 'ok' : 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }));
    const image = 'https://s3.piflow.xyz:9443/studio/refs/a.png';
    await fetchNativeChatOrCompatible(soon, request({ stream: true, messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: image } }] }] }));
    expect(downloadWithFallback).not.toHaveBeenCalled();
    const get = vi.mocked(invoke).mock.calls.find(call => call[0] === 's3_get_object');
    expect(get?.[1]).toMatchObject({ args: { endpoint: 's3.piflow.xyz:9443', bucket: 'studio', object_key: 'refs/a.png' } });
    const proxyCall = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/proxy'))!;
    const body = JSON.parse(JSON.parse(String(proxyCall[1]?.body)).body);
    expect(body.messages[0].content[0].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
});

it.each(RUNWARE_MODELS.filter(item => item.type === 'Chat'))('preserves the public-model rejection for $label without suggesting a different key', async item => {
    vi.stubGlobal('window', { __TAURI__: {} });
    vi.mocked(invoke).mockResolvedValue({ status: 403, headers: {}, body: JSON.stringify({ error: {
        type: 'runware_public_model_required', code: 'runware_public_model_required',
        message: 'This model is not verified as public and compatible. Ask an administrator to review its availability. No generation was submitted.',
    } }) });
    await expect(retryLocalSkillModel(() => fetchNativeChatOrCompatible(soon, request({ model: item.air })))).rejects.toThrow(/公开兼容.*未提交生成/);
    expect(invoke).toHaveBeenCalledTimes(1);
});

it.each(RUNWARE_MODELS.filter(item => item.type === 'Chat' && !item.compatibleOnly))('keeps the documented native endpoint and supported media for $label', async item => {
    vi.stubGlobal('window', { __TAURI__: {} });
    const inputs = item.request.properties.inputs?.properties || {};
    const parts: any[] = [{ type: 'text', text: '分析素材' }];
    if (inputs.images) parts.push({ type: 'image_url', image_url: { url: 'https://example.com/image.png' } });
    if (inputs.videos) parts.push({ type: 'video_url', video_url: { url: 'https://example.com/video.mp4' } });
    if (inputs.audios) parts.push({ type: 'audio_url', audio_url: { url: 'https://example.com/audio.mp3' } });
    vi.mocked(invoke).mockResolvedValue({ status: 200, headers: {}, body: JSON.stringify({ data: [{ text: '已分析' }] }) });
    const result = await fetchNativeChatOrCompatible(soon, request({ model: item.doc, messages: [{ role: 'user', content: parts }] }));
    expect((await result.json()).choices[0].message.content).toBe('已分析');
    expect(invoke).toHaveBeenCalledTimes(1);
    const args = vi.mocked(invoke).mock.calls[0][1]?.args as any;
    expect(args.url).toBe('https://api.soonstudio.ai/runware/v1');
    expect(args.headers['x-studio-channel-group']).toBe('runware');
    expect(args.headers['x-studio-request-model']).toBe('runware/*');
    const [task] = JSON.parse(args.body);
    expect(task).toMatchObject({ taskType: 'textInference', model: item.air, deliveryMethod: 'async' });
    expect(runwareSchemaError(item.request, task)).toBeUndefined();
    expect(Object.keys(task.inputs || {})).toEqual(['images', 'videos', 'audios'].filter(key => inputs[key]));
});

it('does not resubmit an uncertain compatible request and retains its lookup ID', async () => {
    vi.stubGlobal('window', { __TAURI__: {} });
    vi.mocked(invoke).mockRejectedValue(new Error('connection reset'));
    let message = '';
    try { await fetchNativeChatOrCompatible(soon, request()); } catch (error) { message = String(error); }
    const args = vi.mocked(invoke).mock.calls[0][1]?.args as any;
    expect(message).toContain(`/runware/compatible/requests/${args.headers['x-request-id']}`);
    expect(invoke).toHaveBeenCalledTimes(1);
});

it('rejects the unsupported Responses endpoint before submitting Opus 5.5', async () => {
    vi.stubGlobal('window', { __TAURI__: {} });
    await expect(fetchWithTauriProxy(soon.replace('chat/completions', 'responses'), request())).rejects.toThrow(/Chat Completions/);
    expect(invoke).not.toHaveBeenCalled();
});

it('does not let the Harness retry an uncertain gateway 502', async () => {
    vi.stubGlobal('window', { __TAURI__: {} });
    vi.mocked(invoke).mockResolvedValue({ status: 502, headers: {}, body: '{"error":{"message":"connection reset"}}' });
    await expect(retryLocalSkillModel(() => fetchNativeChatOrCompatible(soon, request()))).rejects.toMatchObject({ status: 502, retryable: false });
    expect(invoke).toHaveBeenCalledTimes(1);
});

it('aligns Opus 5.5 output and reasoning controls, and rejects forced tools before submitting', async () => {
    vi.stubGlobal('window', { __TAURI__: {} });
    vi.mocked(invoke).mockResolvedValue({ status: 200, headers: {}, body: '{}' });
    expect(getReasoningEffortOptionsForModel('runware:anthropic-claude-opus-5-5').map(option => option.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    await fetchNativeChatOrCompatible(soon, request({ max_completion_tokens: 999999.9, reasoning_effort: 'none' }));
    const body = JSON.parse((vi.mocked(invoke).mock.calls[0][1]?.args as any).body);
    expect(body.max_tokens).toBe(128000);
    expect(body).not.toHaveProperty('max_completion_tokens');
    expect(body).not.toHaveProperty('reasoning_effort');
    await expect(fetchNativeChatOrCompatible(soon, request({ tool_choice: 'required' }))).rejects.toThrow(/不支持强制工具调用/);
    expect(invoke).toHaveBeenCalledTimes(1);
});

it.each([
    ['runware:anthropic-claude-opus-5-6', 'anthropic:claude@opus-5.6'],
    ['runware:anthropic-claude-sonnet-5-6', 'anthropic:claude@sonnet-5.6'],
] as const)('sanitizes %s as an adaptive Claude model on the compatible endpoint', async (id, air) => {
    vi.stubGlobal('window', { __TAURI__: {} });
    vi.mocked(invoke).mockResolvedValue({ status: 200, headers: {}, body: '{}' });
    expect(getReasoningEffortOptionsForModel(id).map(option => option.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    await fetchNativeChatOrCompatible(soon, {
        method: 'POST',
        headers: { Authorization: 'Bearer fixture-key' },
        body: JSON.stringify({
            model: id,
            messages: [{ role: 'user', content: '你好' }],
            temperature: 0.7,
            top_p: 0.9,
            top_k: 40,
            thinking: { type: 'adaptive' },
            max_completion_tokens: 999999.9,
            reasoning_effort: 'none',
        }),
    });
    const args = vi.mocked(invoke).mock.calls[0][1]?.args as any;
    expect(args.url).toBe(soon);
    expect(args.headers['x-studio-channel-group']).toBe('runware');
    expect(args.headers['x-studio-request-model']).toBe(air);
    const body = JSON.parse(args.body);
    expect(body.model).toBe(air);
    expect(body.max_tokens).toBe(128000);
    for (const key of ['temperature', 'top_p', 'top_k', 'thinking', 'max_completion_tokens', 'reasoning_effort']) {
        expect(body).not.toHaveProperty(key);
    }
    await expect(fetchNativeChatOrCompatible(soon, {
        method: 'POST',
        headers: { Authorization: 'Bearer fixture-key' },
        body: JSON.stringify({ model: id, messages: [{ role: 'user', content: '你好' }], tool_choice: 'required' }),
    })).rejects.toThrow(/不支持强制工具调用/);
    expect(invoke).toHaveBeenCalledTimes(1);
});
