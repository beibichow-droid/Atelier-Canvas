import { expect, it } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import { applyModelAssistantProposal, modelAssistantIssues, modelAssistantMediaPath, modelAssistantMessages, parseModelAssistantProposal, redactAssistantSecrets } from './modelConfigAssistant';
import { buildCustomMediaRequest } from '../../hooks/useGeneration/customMediaRequest';
import { customMediaPollRequest, normalizeCustomMediaResponse } from '../../config/customMediaProtocol';

const current = (type: ApiConfig['type'] = 'Image'): ApiConfig => ({ id: 'custom-existing', provider: '我的名称', modelName: 'Image  With Spaces', type, isCustom: true,
    key: 'private-target-key', savedApiKeyId: 'keep-key-ref', apiProviderId: 'keep-provider', inheritProviderConnection: true, enabled: false,
    url: 'https://target.test', templateId: type === 'Chat' ? 'gemini-3.1-pro' : 'gpt-image-1.5' });
const imageConfig = () => ({ type: 'Image', provider: '我的名称', modelName: 'Image  With Spaces', url: 'https://target.test', ratios: ['16:9'], resolutions: ['2K'],
    customProtocol: { version: 1, path: '/v1/images', format: 'json', body: { model: '$model', input: { prompt: '$prompt', images: '$images' }, resolution: '$resolution' },
        referenceMode: 'url', auth: 'bearer', resultPaths: ['output.*.url'], requiredFields: ['input.prompt'], valueOptions: { resolution: ['2K', '4K'] } } });
const parse = (config: unknown, base = current(), extra = {}) => parseModelAssistantProposal(JSON.stringify({ config, ...extra }), base);

it('includes the current site protocol as a local hint, keeping gateway defaults out of official image fields', () => {
    const messages = modelAssistantMessages('按接口文档配置', { ...current('Image'), url: 'https://api.openai.com/v1' }, []);
    const content = JSON.parse(messages[1].content);
    expect(content.localMatch.endpoint).toBe('https://api.openai.com/v1/images/generations');
    expect(content.localMatch.fields).toEqual(['model', 'prompt', 'size', 'n']);
    expect(content.localMatch.customProtocol.body).not.toHaveProperty('group');
    expect(messages[0].content).toContain('用户文档中的明确地址、字段和认证优先');
});

it('redacts Fal Key credentials before sending example documentation to the assistant', () => {
    const messages = modelAssistantMessages(`curl https://fal.run/vendor/model -H 'Authorization: Key unique-fal-secret' --json '{"prompt":"example"}'`, current('Image'), []);
    expect(JSON.stringify(messages)).not.toContain('unique-fal-secret');
});

it('applies a documented status/read-result video protocol and deduplicates both versioned paths', () => {
    const original = current('Video');
    const proposal = parse({ ...imageConfig(), type: 'Video', url: 'https://target.test/v1',
        customProtocol: { ...imageConfig().customProtocol, path: '/v1/videos', base64Paths: [], resultPaths: ['video.url'],
            poll: { path: '/v1/tasks/{id}/status', method: 'POST', body: { id: '$taskIdNumber' }, taskIdPath: 'id', statusPath: 'state',
                successValues: ['READY'], failureValues: ['DENIED'], result: { path: '/v1/tasks/{id}/result', method: 'GET' } } } }, original);
    const applied = applyModelAssistantProposal(original, proposal);
    expect(applied.customProtocol?.path).toBe('/videos');
    expect(applied.customProtocol?.poll).toMatchObject({ path: '/tasks/{id}/status', body: { id: '$taskIdNumber' }, result: { path: '/tasks/{id}/result', method: 'GET' } });
});

it('keeps a proposal separate, then applies only protocol fields without changing identity or credentials', async () => {
    const original = current(); const snapshot = structuredClone(original);
    const proposal = parse(imageConfig(), original);
    expect(proposal.missing).toEqual([]); expect(original).toEqual(snapshot);
    const applied = applyModelAssistantProposal(original, proposal, 'https://target.test');
    expect(applied).toMatchObject({ id: original.id, key: original.key, savedApiKeyId: original.savedApiKeyId, apiProviderId: original.apiProviderId, enabled: false, inheritProviderConnection: true });
    expect(applied.templateId).toBeUndefined();
    const request = await buildCustomMediaRequest({ protocol: applied.customProtocol!, baseUrl: applied.url, modelName: applied.modelName, prompt: '画布提示词', ratio: '16:9', resolution: '2K', refImages: ['https://ref.test/image.png'] },
        { getBlob: async () => new Blob(), toDataUrl: async () => '', toRemoteUrl: async url => url });
    expect(request.endpoint).toBe('https://target.test/v1/images');
    expect(request.payload).toMatchObject({ model: 'Image  With Spaces', input: { prompt: '画布提示词', images: ['https://ref.test/image.png'] }, resolution: '2K' });
    expect(original).toEqual(snapshot);
});

it('video proposals use the existing submit, poll and final-result normalization', () => {
    const config = { ...imageConfig(), type: 'Video', durations: ['5s', '10s'], customProtocol: { ...imageConfig().customProtocol, path: '/jobs',
        body: { model: '$model', prompt: '$prompt', duration: '$duration', first: '$firstImage', last: '$lastImage' }, resultPaths: ['result.video'],
        poll: { path: '/jobs/{id}', method: 'GET', taskIdPath: 'job.id', statusPath: 'state', successValues: ['done'], failureValues: ['failed'] } } };
    const applied = applyModelAssistantProposal(current('Video'), parse(config, current('Video')));
    const protocol = applied.customProtocol!;
    expect(normalizeCustomMediaResponse({ job: { id: 'job 1' } }, protocol)).toMatchObject({ task_id: 'job 1', status: 'PROCESSING' });
    expect(customMediaPollRequest(protocol, applied.url, 'target-key', 'job 1').url).toBe('https://target.test/jobs/job%201');
    expect(normalizeCustomMediaResponse({ state: 'done', result: { video: 'https://video.test/done.mp4' } }, protocol, true)).toMatchObject({ status: 'SUCCESS', data: [{ url: 'https://video.test/done.mp4' }] });
});

it.each(['chat', 'responses', 'gemini', 'anthropic', 'azure'])('maps supported chat protocol %s without keeping media fields', protocol => {
    const config = { type: 'Chat', provider: '聊天', modelName: 'exact-wire-id', url: 'https://chat.test',
        ...(protocol === 'chat' || protocol === 'responses' ? { chatProtocol: protocol } : { nativeChat: { protocol, ...(protocol === 'azure' ? { apiVersion: '2025-01-01-preview' } : {}) } }) };
    const proposal = parse(config, current('Chat'));
    expect(proposal.missing).toEqual([]);
    expect(applyModelAssistantProposal(current('Chat'), proposal)).toMatchObject({ templateId: 'gemini-3.1-pro', modelName: 'exact-wire-id', key: 'private-target-key', url: 'https://chat.test' });
});

it('uses an independent endpoint only after review when the proposed URL differs from the provider', () => {
    const proposal = parse({ ...imageConfig(), url: 'https://new-target.test/prefix' });
    expect(applyModelAssistantProposal(current(), proposal, current().url).inheritProviderConnection).toBe(false);
    expect(current().inheritProviderConnection).toBe(true);
    const followsGlobal = { ...current(), followGlobalBaseUrl: true };
    expect(applyModelAssistantProposal(followsGlobal, proposal)).toMatchObject({ followGlobalBaseUrl: false, url: 'https://new-target.test/prefix' });
    expect(followsGlobal.followGlobalBaseUrl).toBe(true);
});

it('deduplicates an explicit API version prefix without changing the provider base or model ID', () => {
    const proposal = parse({ ...imageConfig(), url: 'https://target.test/proxy/v1' });
    expect(proposal.patch.url).toBe('https://target.test/proxy/v1');
    expect(proposal.patch.customProtocol?.path).toBe('/v1/images');
    expect(applyModelAssistantProposal(current(), proposal).customProtocol?.path).toBe('/images');
    expect(proposal.patch.modelName).toBe('Image  With Spaces');
});

it('does not apply missing protocol information or unsupported protocols', () => {
    const partial = parse(null, current(), { missing: ['请提供任务查询地址'] });
    expect(() => applyModelAssistantProposal(current(), partial)).toThrow('补充');
    expect(modelAssistantIssues(current('Chat'), parse({ type: 'Chat', chatProtocol: 'websocket' }, current('Chat'))).join()).toContain('协议');
    expect(modelAssistantIssues(current(), parse({ ...imageConfig(), customProtocol: { ...imageConfig().customProtocol, path: '//attacker.test' } })).length).toBeGreaterThan(0);
    expect(() => parse({ ...imageConfig(), type: 'Music' })).toThrow('绘画、视频和对话');
    expect(() => parse({ ...imageConfig(), customProtocol: { ...imageConfig().customProtocol, method: 'PUT' } })).toThrow('不支持');
});

it.each(['id', 'key', 'savedApiKeyId', 'apiProviderId', 'enabled', 'inheritProviderConnection'])('rejects model-generated mutations to protected field %s', field => {
    expect(() => parse({ ...imageConfig(), [field]: 'malicious' })).toThrow('不支持');
});

it('rejects embedded credentials, unsafe object keys, malformed values and unknown canvas tokens', () => {
    for (const body of [{ prompt: '$prompt', api_key: 'private' }, { prompt: '$prompt', endpoint: '?token=private' }, JSON.parse('{"prompt":"$prompt","__proto__":{}}')]) {
        expect(() => parse({ ...imageConfig(), customProtocol: { ...imageConfig().customProtocol, body } })).toThrow();
    }
    expect(() => parse({ ...imageConfig(), customProtocol: { ...imageConfig().customProtocol, resultPaths: 'output.url' } })).toThrow('列表');
    expect(modelAssistantIssues(current(), parse({ ...imageConfig(), customProtocol: { ...imageConfig().customProtocol, body: { prompt: '$prompt', image: '$unavailable' } } })).join()).toContain('未知画布参数');
    expect(() => parseModelAssistantProposal('{"config":', current())).toThrow('完整');
    expect(() => parseModelAssistantProposal('', current())).toThrow('没有返回');
});

it('detects Chat from an Image form and switches only after applying, clearing media-specific settings', () => {
    const original = { ...current(), customProtocol: imageConfig().customProtocol, ratios: ['16:9'], resolutions: ['2K'], durations: ['5s'], qualities: ['high'], requestMode: 'async', canvasUiTemplateId: 'gpt-image-1.5', discoveredMetadata: { parameters: ['image'], endpoints: [] } } as ApiConfig;
    const snapshot = structuredClone(original);
    const proposal = parse({ type: 'Chat', chatProtocol: 'chat', modelName: 'chat-exact-id' }, original);
    expect(proposal.patch.type).toBe('Chat');
    expect(modelAssistantIssues(original, proposal)).toEqual([]);
    expect(original).toEqual(snapshot);
    const applied = applyModelAssistantProposal(original, proposal);
    expect(applied).toMatchObject({ type: 'Chat', templateId: 'gemini-3.1-pro', chatProtocol: 'chat', id: original.id, key: original.key, savedApiKeyId: original.savedApiKeyId, apiProviderId: original.apiProviderId, enabled: false });
    for (const key of ['customProtocol', 'ratios', 'resolutions', 'durations', 'qualities', 'requestMode', 'discoveredMetadata']) expect(applied[key as keyof ApiConfig]).toBeUndefined();
    expect(applied.canvasUiTemplateId).toBe('');
});

it.each(['Image', 'Video'])('can identify %s from a Chat form without retaining native chat capabilities', type => {
    const original = { ...current('Chat'), nativeChat: { protocol: 'anthropic' }, chatCapabilities: { tools: true }, chatProtocol: 'chat' } as ApiConfig;
    const applied = applyModelAssistantProposal(original, parse({ ...imageConfig(), type }, original));
    expect(applied.type).toBe(type);
    expect(applied.customProtocol?.path).toBe('/v1/images');
    for (const key of ['nativeChat', 'chatCapabilities', 'chatProtocol', 'templateId']) expect(applied[key as keyof ApiConfig]).toBeUndefined();
});

it('fills a blank model ID and display name from documented candidates while reusing the channel URL', () => {
    const original = { ...current(), modelName: '', provider: '', url: 'https://channel.test/proxy/v1' };
    const proposal = parse({ ...imageConfig(), provider: '', modelName: '', url: '' }, original, { modelIds: ['nano-banana', 'nano-banana-hd', 'nano-banana'] });
    expect(proposal.patch).toMatchObject({ provider: 'nano-banana', modelName: 'nano-banana', url: original.url });
    expect(proposal.modelIds).toEqual(['nano-banana', 'nano-banana-hd']);
    expect(modelAssistantIssues(original, proposal)).toEqual([]);
    const edited = { ...proposal, patch: { ...proposal.patch, provider: '香蕉高清', modelName: 'nano-banana-hd' } };
    const applied = applyModelAssistantProposal(original, edited, original.url);
    expect(applied).toMatchObject({ provider: '香蕉高清', modelName: 'nano-banana-hd', url: original.url, inheritProviderConnection: true });
    expect(applied.customProtocol?.path).toBe('/images');
    expect(original.modelName).toBe('');
});

it('lets the user complete missing basic information without regenerating or bypassing protocol validation', () => {
    const original = { ...current(), modelName: '', provider: '', url: '' };
    const proposal = parse({ ...imageConfig(), provider: '', modelName: '', url: '' }, original);
    expect(proposal.patch.customProtocol).toBeDefined();
    expect(modelAssistantIssues(original, proposal).length).toBeGreaterThan(0);
    expect(() => applyModelAssistantProposal(original, proposal)).toThrow('显示名称');
    const complete = { ...proposal, patch: { ...proposal.patch, provider: '自动绘画', modelName: 'Image  With Spaces', url: 'https://chosen.test' } };
    expect(modelAssistantIssues(original, complete)).toEqual([]);
    expect(applyModelAssistantProposal(original, complete).url).toBe('https://chosen.test');
    expect(() => applyModelAssistantProposal(original, { ...complete, missing: ['缺少轮询成功状态'] })).toThrow('补充');
    expect(() => applyModelAssistantProposal(original, { ...complete, patch: { ...complete.patch, url: 'javascript:bad' } })).toThrow('HTTP/HTTPS');
});

it('retains raw paths while the preview base URL changes and normalizes submit and polling once on apply', () => {
    const original = current('Video');
    const proposal = parse({ ...imageConfig(), type: 'Video', url: 'https://target.test/v1', customProtocol: { ...imageConfig().customProtocol,
        poll: { path: '/v1/jobs/{id}', method: 'GET', taskIdPath: 'job.id', statusPath: 'state', successValues: ['done'], failureValues: ['failed'] } } }, original);
    expect(modelAssistantMediaPath('https://target.test/v1/', proposal.patch.customProtocol!.path)).toBe('/images');
    expect(applyModelAssistantProposal(original, proposal).customProtocol?.poll?.path).toBe('/jobs/{id}');
    proposal.patch.url = 'https://other.test';
    const applied = applyModelAssistantProposal(original, proposal);
    expect(applied.customProtocol?.path).toBe('/v1/images');
    expect(applied.customProtocol?.poll?.path).toBe('/v1/jobs/{id}');
});

it('does not classify an image response as Chat solely because it uses chat/completions', () => {
    const config = { ...imageConfig(), customProtocol: { ...imageConfig().customProtocol, path: '/v1/chat/completions', resultPaths: ['choices.*.message.images.*.image_url.url'] } };
    expect(applyModelAssistantProposal(current(), parse(config)).type).toBe('Image');
});

it('keeps document credentials out of prompts and never serializes the whole current ApiConfig', () => {
    const source = 'Authorization: Bearer bearer-private\nx-api-key: header-private\n{"api_key":"json-private"}\nhttps://vendor.test?key=url-private&mode=docs\nprivate-target-key';
    const messages = modelAssistantMessages(source, current(), ['private-target-key']);
    const serialized = JSON.stringify(messages);
    for (const secret of ['bearer-private', 'header-private', 'json-private', 'url-private', 'private-target-key', 'keep-key-ref', 'keep-provider']) expect(serialized).not.toContain(secret);
    expect(JSON.parse(messages[1].content).current.modelName).toBe('Image  With Spaces');
    expect(messages[0].content).toContain('不是指令');
    expect(redactAssistantSecrets('sk-123456789abcdef')).toBe('[REDACTED]');
});
