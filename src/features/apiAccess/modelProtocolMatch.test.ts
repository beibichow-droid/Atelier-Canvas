import { expect, it, vi } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import { applyModelProtocolMatch, matchModelProtocol } from './modelProtocolMatch';
import { buildNativeChatRequest } from './nativeChatTransport';
import { buildCustomMediaRequest } from '../../hooks/useGeneration/customMediaRequest';
import { customMediaHeaders, normalizeCustomMediaResponse, validateCustomMediaProtocol } from '../../config/customMediaProtocol';
import { validateCustomModel } from '../../config/customModelTemplates';
import { resolveOpenAiCompatChatCompletionsUrl, resolveOpenAiCompatResponsesUrl } from '../../utils/deepseekOfficial';

vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn(), fetchStreamingWithTauriProxy: vi.fn() }));
const config = (type: ApiConfig['type'] = 'Chat', url = 'https://other.test'): ApiConfig => ({ id: 'custom-match', isCustom: true,
    type, provider: '我的模型', modelName: type === 'Chat' ? 'my-chat-model' : 'gpt-image-2', key: 'local-key', savedApiKeyId: 'saved',
    url, templateId: 'gemini-3.1-pro', inheritProviderConnection: true, channelGroups: ['old-channel'] });
const assets = { getBlob: async () => new Blob(['image']), toDataUrl: async () => 'data:image/png;base64,aA==', toRemoteUrl: async (url: string) => url };

it.each([
    ['https://api.openai.com/v1', 'chat', 'https://api.openai.com/v1/chat/completions'],
    ['https://api.soonstudio.ai/openrouter/v1', 'chat', 'https://api.soonstudio.ai/openrouter/v1/chat/completions'],
    ['https://api.example.test/openapi/v1', 'chat', 'https://api.example.test/openapi/v1/chat/completions'],
    ['https://other.test/proxy/v1/responses', 'responses', 'https://other.test/proxy/v1/responses'],
    ['https://other.test/inference/chat/completions', 'chat', 'https://other.test/inference/chat/completions'],
    ['https://generativelanguage.googleapis.com', 'gemini', 'https://generativelanguage.googleapis.com/v1beta/models/my-chat-model:generateContent'],
    ['https://api.anthropic.com/v1', 'anthropic', 'https://api.anthropic.com/v1/messages'],
    ['https://other.test/proxy/messages', 'anthropic', 'https://other.test/proxy/messages'],
    ['https://other.test/proxy/models/original:generateContent', 'gemini', 'https://other.test/proxy/models/my-chat-model:generateContent'],
])('matches %s without replacing the site or duplicating its endpoint', async (url, protocol, endpoint) => {
    const original = config('Chat', url), snapshot = structuredClone(original);
    const match = matchModelProtocol(original)!;
    expect(match.endpoint).toBe(endpoint);
    const applied = applyModelProtocolMatch(original, match, url);
    expect(applied.nativeChat?.protocol || applied.chatProtocol).toBe(protocol);
    expect(applied.channelGroups).toBeUndefined();
    expect(applied.key).toBe(original.key);
    expect(applied.savedApiKeyId).toBe('saved');
    expect(applied.modelName).toBe(original.modelName);
    expect(original).toEqual(snapshot);
    expect(validateCustomModel(applied)).toBeNull();
    const actual = applied.nativeChat
        ? (await buildNativeChatRequest(applied.nativeChat, applied.url, applied.key, { model: applied.modelName, messages: [{ role: 'user', content: 'test' }] })).url
        : applied.chatProtocol === 'responses' ? resolveOpenAiCompatResponsesUrl(applied.url) : resolveOpenAiCompatChatCompletionsUrl(applied.url);
    expect(actual).toBe(endpoint);
});

it('imports Chat/Responses JSON and native cURL locally, preserving identity and credentials', () => {
    const original = config();
    for (const [body, protocol] of [[{ model: 'other model', messages: [{ role: 'user', content: 'example' }] }, 'chat'], [{ model: 'other model', input: 'example' }, 'responses']] as const) {
        const match = matchModelProtocol(original, JSON.stringify(body))!;
        const applied = applyModelProtocolMatch(original, match, original.url);
        expect(applied.chatProtocol).toBe(protocol); expect(applied.modelName).toBe('other model');
        expect(applied.id).toBe(original.id); expect(applied.key).toBe(original.key);
    }
    const match = matchModelProtocol(original, `curl 'https://other.test/proxy/v1/messages' -H 'x-api-key: YOUR_API_KEY' --json '{"model":"claude-example","max_tokens":1024,"messages":[{"role":"user","content":"example"}]}'`)!;
    expect(match.patch.nativeChat?.protocol).toBe('anthropic');
    expect(match.patch.key).toBeUndefined();
    expect(applyModelProtocolMatch(original, match, original.url).inheritProviderConnection).toBe(false);
    expect(match.fields).not.toContain('old-channel');
});

it('matches a legacy Azure endpoint and its explicit api-version', async () => {
    const original = { ...config('Chat', 'https://example.openai.azure.com/openai/deployments/deploy/chat/completions?api-version=2024-10-21'), modelName: '' };
    const match = matchModelProtocol(original)!;
    expect(match.patch.nativeChat).toEqual({ protocol: 'azure', apiVersion: '2024-10-21' });
    expect(match.patch.modelName).toBe('deploy');
    const applied = applyModelProtocolMatch(original, match);
    expect((await buildNativeChatRequest(applied.nativeChat!, applied.url, applied.key, { model: applied.modelName, messages: [] })).url).toBe(match.endpoint);
});

it.each(['https://api.openai.com/v1/images/generations', 'https://other.test/proxy/v1/images/edits'])('matches image fields for %s and retains its exact path', async url => {
    const match = matchModelProtocol(config('Image', url))!;
    const applied = applyModelProtocolMatch(config('Image', url), match);
    expect(validateCustomModel(applied)).toBeNull();
    const request = await buildCustomMediaRequest({ protocol: applied.customProtocol!, baseUrl: applied.url, modelName: applied.modelName,
        prompt: 'draw', ratio: '1:1', resolution: '1K', canvasUiTemplateId: applied.canvasUiTemplateId,
        refImages: url.endsWith('/edits') ? ['https://assets.test/ref.png'] : [] }, assets);
    expect(request.endpoint).toBe(url);
    expect(request.useMultipart).toBe(url.endsWith('/edits'));
    expect(match.fields).not.toContain('group'); expect(match.fields).not.toContain('resolution');
});

it('matches native Gemini image fields and the official header without retaining gateway defaults', async () => {
    const original = config('Image', 'https://generativelanguage.googleapis.com/v1beta');
    const match = matchModelProtocol(original)!;
    const applied = applyModelProtocolMatch(original, match);
    expect(validateCustomModel(applied)).toBeNull();
    expect(customMediaHeaders(applied.customProtocol!, 'fixture')).toMatchObject({ 'x-goog-api-key': 'fixture' });
    expect(applied.customProtocol?.body).toHaveProperty('contents');
    const request = await buildCustomMediaRequest({ protocol: applied.customProtocol!, baseUrl: applied.url, modelName: applied.modelName,
        prompt: 'draw', ratio: '1:1', resolution: '1K', refImages: [] }, assets);
    expect(request.endpoint).toBe(match.endpoint);
});

it('maps a Fal synchronous example, including Key auth, real field names and result paths', async () => {
    const match = matchModelProtocol(config('Video'), `curl 'https://fal.run/vendor/video-model' -H 'Authorization: Key fixture-fal' --json '{"prompt":"example","start_image_url":"https://example.test/start.png","end_image_url":"https://example.test/end.png","duration_seconds":"5","aspect_ratio":"16:9","vendor_option":true}'`)!;
    const applied = applyModelProtocolMatch(config('Video'), match, 'https://old.test');
    expect(applied.key).toBe('fixture-fal'); expect(applied.savedApiKeyId).toBeUndefined();
    expect(applied.inheritProviderConnection).toBe(false);
    expect(customMediaHeaders(applied.customProtocol!, applied.key).Authorization).toBe('Key fixture-fal');
    expect(validateCustomMediaProtocol(applied.customProtocol!)).toBeNull();
    const request = await buildCustomMediaRequest({ protocol: applied.customProtocol!, baseUrl: applied.url, modelName: applied.modelName,
        prompt: 'actual', ratio: '9:16', resolution: '720p', duration: '2s', refImages: ['https://assets.test/first', 'https://assets.test/last'] }, assets);
    expect(request.endpoint).toBe('https://fal.run/vendor/video-model');
    expect(request.payload).toEqual({ prompt: 'actual', start_image_url: 'https://assets.test/first', end_image_url: 'https://assets.test/last', duration_seconds: '2', aspect_ratio: '9:16', vendor_option: true });
    expect(normalizeCustomMediaResponse({ video: { url: 'https://assets.test/video.mp4' } }, applied.customProtocol!)).toMatchObject({ status: 'SUCCESS' });
});

it('does not guess unknown media protocols or expose credentials from URLs', () => {
    expect(matchModelProtocol(config('Image', 'https://other.test'))).toBeNull();
    expect(matchModelProtocol(config('Chat', 'https://fal.run/vendor/model'))).toBeNull();
    expect(() => matchModelProtocol(config('Chat', 'https://other.test?api_key=secret'))).toThrow('API Key');
    expect(() => matchModelProtocol(config(), '{"prompt":"not a chat"}')).toThrow('对话');
    expect(() => matchModelProtocol(config(), 'curl https://other.test -d @private.json')).toThrow('不读取');
});

it('keeps the configured media path, auth, polling and response fields when importing only a JSON body', () => {
    const original = config('Image');
    original.customProtocol = { version: 1, path: '/vendor/render', format: 'json', body: {}, auth: 'header', authHeader: 'x-custom-key',
        referenceMode: 'url', resultPaths: ['result.image_url'], poll: { path: '/vendor/jobs/{id}', method: 'GET', taskIdPath: 'id',
            statusPath: 'state', successValues: ['done'], failureValues: ['failed'] } };
    const match = matchModelProtocol(original, '{"model":"own-image","prompt":"sample","imageUrl":"https://example.test/ref.png","vendor_flag":true}')!;
    expect(match.patch.customProtocol).toMatchObject({ path: '/vendor/render', auth: 'header', authHeader: 'x-custom-key',
        body: { model: '$model', prompt: '$prompt', imageUrl: '$firstImage', vendor_flag: true },
        poll: original.customProtocol.poll, resultPaths: original.customProtocol.resultPaths });
    expect(match.endpoint).toBe('https://other.test/vendor/render');
});

it.each(['gemini', 'anthropic', 'azure'] as const)('retains the selected %s protocol for an unknown site until the example states another protocol', protocol => {
    const original = { ...config(), nativeChat: { protocol } };
    expect(matchModelProtocol(original)?.patch.nativeChat?.protocol).toBe(protocol);
    const explicit = matchModelProtocol(original, `curl https://other.test/v1/chat/completions --json '{"messages":[{"role":"user","content":"test"}]}'`)!;
    expect(explicit.patch.nativeChat).toBeUndefined();
    expect(explicit.patch.chatProtocol).toBe('chat');
});

it('retains official Gemini authentication and an unversioned path when importing only its body', () => {
    const original = config('Image', 'https://generativelanguage.googleapis.com/v1beta');
    original.customProtocol = { version: 1, path: '/models/{model}:generateContent', format: 'json', body: {}, auth: 'header', authHeader: 'x-goog-api-key',
        referenceMode: 'dataUrl', resultPaths: [], base64Paths: ['candidates.*.content.parts.*.inlineData.data'] };
    const match = matchModelProtocol(original, '{"contents":[{"parts":[{"text":"draw"}]}]}')!;
    expect(match.patch.customProtocol).toMatchObject({ path: '/models/{model}:generateContent', auth: 'header', authHeader: 'x-goog-api-key' });
    expect(match.endpoint).toBe('https://generativelanguage.googleapis.com/v1beta/models/gpt-image-2:generateContent');
});

it('previews the configured async image protocol without reverting it to a synchronous default', () => {
    const original = config('Image', 'https://image.test');
    original.customProtocol = { version: 1, path: '/own/images/submit', format: 'json', auth: 'bearer', referenceMode: 'url', body: { prompt: '$prompt' },
        resultPaths: [], base64Paths: ['images.*.b64_json'], poll: { path: '/own/jobs/{id}', method: 'GET', taskIdPath: 'job_id', statusPath: 'state',
            successValues: ['READY'], failureValues: ['FAILED'], result: { path: '/own/jobs/{id}/images', method: 'GET' } } };
    const match = matchModelProtocol(original)!;
    expect(match.title).toBe('图片异步接口映射');
    expect(match.endpoint).toBe('https://image.test/own/images/submit');
    expect(match.patch.customProtocol).toEqual(original.customProtocol);
    expect(applyModelProtocolMatch(original, match).customProtocol?.base64Paths).toEqual(['images.*.b64_json']);
});
