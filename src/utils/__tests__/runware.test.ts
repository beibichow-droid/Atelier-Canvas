import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS, getRatiosForModel, getResolutionsForModel, getDurationsForModel } from '../../config/api.constants';
import { RUNWARE_MODELS, getRunwareConfig, getRunwareModel, runwareSchemaError } from '../../config/runwareModels';
import { buildRunwareMediaTask } from '../runwareMedia';
import { fetchRunwareChat, fetchRunwareTask } from '../runwareTransport';
import { getRunwareSendPlatform, resolveRunwareBaseUrl, setRunwareSendPlatform } from '../runwareSoon';
import { resolveNodeApiKey } from '../nodeApiKeyResolver';
import { ENDPOINT_CONNECTIONS_STORAGE_KEY } from '../../config/endpointConnections';
import { filterModelsBySelectedChatChannel, filterModelsBySelectedGenChannel } from '../genModelChannel';
import { normalizeCustomMediaResponse } from '../../config/customMediaProtocol';

beforeEach(() => {
    const values = new Map<string, string>();
    const localStorage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const assets = { getBlob: async () => new Blob(['image'], { type: 'image/png' }), toDataUrl: async () => 'data:image/png;base64,aW1hZ2U=', toRemoteUrl: async (url: string) => url };
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });

it('adds only existing canvas model counterparts and exposes matching channel controls', () => {
    const configs = DEFAULT_API_CONFIGS.filter(config => config.id.startsWith('runware:'));
    expect(configs).toHaveLength(RUNWARE_MODELS.length);
    for (const model of RUNWARE_MODELS) {
        expect(DEFAULT_API_CONFIGS.some(config => config.id === model.sourceId && config.type === model.type)).toBe(true);
        const id = `runware:${model.doc}`, config = getRunwareConfig(id)!;
        expect(config.modelName).toBe(model.modelName || model.air);
        if (model.type === 'Image' || model.type === 'Video') {
            expect(getRatiosForModel(id)).toEqual(config.ratios);
            expect(getResolutionsForModel(id)).toEqual(config.resolutions);
            if (model.type === 'Video') expect(getDurationsForModel(id)).toEqual(config.durations);
        }
    }
    expect(filterModelsBySelectedChatChannel(configs.filter(config => config.type === 'Chat'), 'runware').length).toBeGreaterThan(0);
    expect(filterModelsBySelectedGenChannel(configs.filter(config => config.type === 'Image'), 'runware').length).toBeGreaterThan(0);
});

it('adds MiniMax H3 Image and Highspeed from the Fal canvas source', async () => {
    const standard = getRunwareConfig('runware:minimax-h3-image')!;
    const highspeed = getRunwareConfig('runware:minimax-h3-image-highspeed')!;
    expect(standard).toMatchObject({ provider: 'MiniMax H3 Image · Runware', modelName: 'minimax:h3@image', type: 'Image' });
    expect(highspeed).toMatchObject({ provider: 'MiniMax H3 Image Highspeed · Runware', modelName: 'minimax:h3@image-highspeed', type: 'Image' });
    expect(getRunwareModel(standard.id)?.sourceId).toBe('minimax-h3-image-fal');
    expect(getRunwareModel(highspeed.id)?.sourceId).toBe('minimax-h3-image-fal');
    expect(standard.resolutions).toEqual(['1K', '2K', '4K']);
    expect(getRunwareModel(standard.id)?.request.properties.inputs.properties.referenceImages.maxItems).toBe(16);

    const model = getRunwareModel(standard.id)!;
    const t2i = await buildRunwareMediaTask({
        modelName: standard.modelName, prompt: 'A cinematic wooden cabin by a quiet lake',
        ratio: '1:1', resolution: '2K', refImages: [],
    }, assets);
    expect(runwareSchemaError(model.request, t2i)).toBeUndefined();
    expect(t2i.inputs).toBeUndefined();
    expect(t2i.width).toBeGreaterThanOrEqual(468);
    expect(t2i.height).toBeGreaterThanOrEqual(468);

    const edit = await buildRunwareMediaTask({
        modelName: standard.modelName, prompt: 'In image 1, keep the product and change the background',
        ratio: '16:9', resolution: '2K', refImages: ['https://example.com/input.png'],
    }, assets);
    expect(runwareSchemaError(model.request, edit)).toBeUndefined();
    expect(edit.inputs.referenceImages).toHaveLength(1);
    expect(runwareSchemaError(model.request, { ...edit, settings: { promptOptimizer: false } })).toBeDefined();
    expect(runwareSchemaError(model.request, { ...t2i, resolution: '2K' })).toBeDefined();
});

it('includes the documented Opus 5.5 AIR and output limit', () => {
    const config = getRunwareConfig('runware:anthropic-claude-opus-5-5')!;
    expect(config).toMatchObject({ provider: 'Claude Opus 5.5 · Runware', modelName: 'anthropic:claude@opus-5.5', type: 'Chat', chatCapabilities: { tools: true, images: true } });
    expect(getRunwareModel(config.id)?.request.properties.settings.properties.maxTokens.maximum).toBe(128000);
    expect(filterModelsBySelectedChatChannel(DEFAULT_API_CONFIGS.filter(item => item.type === 'Chat'), 'runware')).toContainEqual(config);
});

it.each([
    ['runware:anthropic-claude-opus-5-6', 'Claude Opus 5.6 · Runware', 'anthropic:claude@opus-5.6'],
    ['runware:anthropic-claude-sonnet-5-6', 'Claude Sonnet 5.6 · Runware', 'anthropic:claude@sonnet-5.6'],
] as const)('includes %s backed by its OpenRouter metadata and Runware channel rules', (id, provider, air) => {
    const config = getRunwareConfig(id)!;
    expect(config).toMatchObject({
        id,
        provider,
        modelName: air,
        type: 'Chat',
        chatProtocol: 'chat',
        followGlobalBaseUrl: false,
        chatCapabilities: { contextWindow: 1000000, maxOutputTokens: 128000, tools: true, images: true, videos: false },
    });
    expect(getRunwareModel(id)?.request.properties.settings.properties.maxTokens.maximum).toBe(128000);
    expect(getRunwareModel(id)?.request.properties.settings.properties.thinkingLevel.default).toBe('medium');
    expect(filterModelsBySelectedChatChannel(DEFAULT_API_CONFIGS.filter(item => item.type === 'Chat'), 'runware')).toContainEqual(config);
});

const alignedModels = [
    ['bytedance-seedream-5-5', 'bytedance:seedream@5.5', 'Image', 10],
    ['minimax-h3-image', 'minimax:h3@image', 'Image', 16],
    ['minimax-h3-image-highspeed', 'minimax:h3@image-highspeed', 'Image', 16],
    ['google-gemini-omni-flash-1-2', 'google:gemini@omni-flash-1.2', 'Video', 10],
    ['openai-gpt-image-2-6-flare', 'openai:gpt-image@2.6-flare', 'Image', 16],
    ['openai-gpt-image-2-6-sunburst', 'openai:gpt-image@2.6-sunburst', 'Image', 16],
] as const;

it.each(alignedModels)('aligns the documented controls and reference limits: %s', async (doc, air, type, maxImages) => {
    const config = getRunwareConfig(`runware:${doc}`)!;
    const model = getRunwareModel(config.id)!;
    expect(config).toMatchObject({ modelName: air, type });
    for (const ratio of config.ratios!) for (const resolution of config.resolutions!) for (const refImages of [[], ['https://example.com/reference.png']]) {
        const task = await buildRunwareMediaTask({ modelName: air, prompt: 'A wooden cabin by a quiet lake', ratio, resolution, duration: '6s', refImages }, assets);
        expect(runwareSchemaError(model.request, task), `${doc} ${ratio} ${resolution}`).toBeUndefined();
        expect(task.width / task.height).toBeCloseTo(Number(ratio.split(':')[0]) / Number(ratio.split(':')[1]), 1);
        for (const bound of model.constraints) {
            const value = bound.operation === 'area' ? task.width * task.height : task.width / task.height;
            expect(value).toBeGreaterThanOrEqual(bound.minimum ?? 0);
            expect(value).toBeLessThanOrEqual(bound.maximum ?? Infinity);
        }
    }
    await expect(buildRunwareMediaTask({ modelName: air, prompt: 'A wooden cabin', ratio: config.ratios![0], resolution: config.resolutions![0],
        refImages: Array(maxImages + 1).fill('https://example.com/reference.png') }, assets)).rejects.toThrow();
});

it('keeps MiniMax and GPT ratios within 1:3–3:1 and preserves the Seedream release status', () => {
    for (const [doc] of alignedModels.filter(([doc]) => /minimax|openai/.test(doc))) {
        const ratios = getRunwareConfig(`runware:${doc}`)!.ratios!;
        expect(ratios).toContain('21:9');
        expect(ratios).not.toContain('4:1');
        expect(ratios).not.toContain('1:8');
    }
    expect(getRunwareConfig('runware:bytedance-seedream-5-5')!.provider).toContain('即将上线');
    expect(getResolutionsForModel('runware:bytedance-seedream-5-5')).toEqual(['1K', '1.5K', '2K']);
});

it.each(['flare', 'sunburst'])('sends the supported GPT 2.6 %s quality and transparent output', async variant => {
    const config = getRunwareConfig(`runware:openai-gpt-image-2-6-${variant}`)!;
    expect(config.qualities).toEqual(['auto', 'max', 'xhigh', 'high', 'medium', 'low']);
    const task = await buildRunwareMediaTask({ modelName: config.modelName, prompt: 'A glass bottle', ratio: '1:1', resolution: '2K',
        refImages: [], quality: 'xhigh', settings: { gptImageBackground: 'transparent' } }, assets);
    expect(task).toMatchObject({ outputFormat: 'PNG', settings: { quality: 'xhigh', background: 'transparent' } });
});

it('limits Omni 1.2 reference video generation to 10 seconds while allowing 15 seconds from text or a first frame', async () => {
    const input = { modelName: 'google:gemini@omni-flash-1.2', prompt: 'A cabin by a lake', ratio: '16:9', resolution: '1080p', duration: '15s', refImages: [] };
    expect((await buildRunwareMediaTask(input, assets)).duration).toBe(15);
    expect((await buildRunwareMediaTask({ ...input, refImages: ['https://example.com/first.png'], settings: { customVideoMode: 'first' } }, assets)).resolution).toBe('1080p');
    await expect(buildRunwareMediaTask({ ...input, refImages: ['https://example.com/reference.png'] }, assets)).rejects.toThrow();
    const task = await buildRunwareMediaTask({ ...input, duration: '10s', refImages: ['https://example.com/reference.png'], refVideos: ['https://example.com/video.mp4'] }, assets);
    expect(task.inputs).toMatchObject({ referenceImages: ['https://example.com/reference.png'], referenceVideos: ['https://example.com/video.mp4'] });
});

it('inherits existing Runware credentials for all six aligned models', async () => {
    localStorage.setItem('qiaodoumayi_api_configs', JSON.stringify([{ ...getRunwareConfig('runware:openai-gpt-image-2'), key: 'existing-runware-key' }]));
    const { ApiConfigManager } = await import('../../config/api.manager');
    const manager = new ApiConfigManager();
    for (const [doc] of alignedModels) expect(manager.getConfigById(`runware:${doc}`)?.key).toBe('existing-runware-key');
});

it.each([false, true])('inherits the Runware key when upgrading to Opus 5.5 (empty config exists: %s)', async emptyConfig => {
    localStorage.setItem('qiaodoumayi_api_configs', JSON.stringify([
        { ...getRunwareConfig('runware:anthropic-claude-opus-4-8'), key: 'existing-runware-key' },
        ...(emptyConfig ? [{ ...getRunwareConfig('runware:anthropic-claude-opus-5-5'), key: '' }] : []),
        { id: 'gpt-5.5', modelName: 'gpt-5.5', type: 'Chat', key: 'other-channel-key' },
    ]));
    const { ApiConfigManager } = await import('../../config/api.manager');
    const manager = new ApiConfigManager();
    expect(manager.getConfigById('runware:anthropic-claude-opus-5-5')?.key).toBe('existing-runware-key');
    expect(manager.getConfigById('gpt-5.5')?.key).toBe('other-channel-key');
});

for (const model of RUNWARE_MODELS.filter(model => model.type === 'Image' || model.type === 'Video')) it(`builds a schema-valid default task: ${model.doc}`, async () => {
    const config = getRunwareConfig(`runware:${model.doc}`)!;
    const requiredInputs = model.request.properties.inputs?.required || [];
    const needsVideo = requiredInputs.includes('video');
    const needsImage = !needsVideo && (model.request.required?.includes('inputs') || requiredInputs.includes('frameImages'));
    const task = await buildRunwareMediaTask({ modelName: config.modelName, prompt: 'A cinematic wooden cabin by a quiet lake', ratio: config.ratios![0], resolution: config.resolutions![0] || 'Auto',
        duration: config.durations?.[0], refImages: needsImage ? ['https://example.com/input.png'] : [], refVideos: needsVideo ? ['https://example.com/input.mp4'] : [] }, assets);
    expect(runwareSchemaError(model.request, task)).toBeUndefined();
    expect(task.model).toBe(model.air);
    expect(task.deliveryMethod).toBe('async');
});

it('keeps Runware official keys independent and uses only Soon runware credentials', () => {
    const id = 'runware:openai-gpt-image-2';
    expect(resolveNodeApiKey('official-key', 'comfly-key', undefined, { modelId: id })).toBe('official-key');
    expect(resolveNodeApiKey('', 'comfly-key', undefined, { modelId: id })).toBe('');
    localStorage.setItem(ENDPOINT_CONNECTIONS_STORAGE_KEY, JSON.stringify({ soonstudio: { baseUrl: 'https://soonstudio.ai', globalApiKey: 'soon-global', modelKeys: {}, platform: {
        systemToken: '', userId: '', savedKeys: [], deletedGroupKeyIds: [], groupTokens: [{ group: 'openrouter', key: 'wrong-channel' }, { group: 'runware', key: 'soon-runware' }],
    } } }));
    setRunwareSendPlatform('soon');
    expect(getRunwareSendPlatform()).toBe('soon');
    expect(resolveRunwareBaseUrl()).toBe('https://api.soonstudio.ai/runware');
    expect(resolveNodeApiKey('official-key', 'comfly-key', undefined, { modelId: id })).toBe('soon-runware');
    setRunwareSendPlatform('official');
    expect(resolveNodeApiKey('official-key', 'comfly-key', undefined, { modelId: id })).toBe('official-key');
});

it('submits unique task arrays, applies Soon headers and queries the original UUID', async () => {
    const send = vi.fn(async (_url: string, init: RequestInit) => json({ data: [{ taskUUID: JSON.parse(String(init.body))[0].taskUUID, status: 'processing' }] }));
    const init = { method: 'POST', headers: { Authorization: 'Bearer fixture' }, body: JSON.stringify({ taskType: 'imageInference', model: 'openai:gpt-image@2' }) };
    const a = await (await fetchRunwareTask('https://api.soonstudio.ai/runware/v1', init, send)).json();
    const b = await (await fetchRunwareTask('https://api.soonstudio.ai/runware/v1', init, send)).json();
    expect(a.task_id).not.toBe(b.task_id);
    const headers = new Headers(send.mock.calls[0][1].headers);
    expect(headers.get('x-studio-channel-group')).toBe('runware');
    expect(headers.get('x-studio-request-model')).toBe('runware/*');
    await fetchRunwareTask('https://api.soonstudio.ai/runware/v1', { ...init, body: JSON.stringify({ taskType: 'getResponse', taskUUID: a.task_id }) }, send);
    expect(JSON.parse(String(send.mock.calls[2][1].body))).toEqual([{ taskType: 'getResponse', taskUUID: a.task_id }]);
});

it('returns a recoverable pending UUID after an uncertain submit, without resubmitting', async () => {
    const send = vi.fn(async () => { throw new Error('timeout'); });
    const result = await (await fetchRunwareTask('https://api.runware.ai/v1', { body: JSON.stringify({ taskType: 'videoInference' }) }, send)).json();
    expect(send).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('processing');
    expect(result.task_id).toMatch(/^[0-9a-f-]{36}$/);
});

it('converts native text results to the existing chat format and preserves usage', async () => {
    const send = vi.fn(async (_url: string, init: RequestInit) => {
        const task = JSON.parse(String(init.body));
        expect(task.settings.systemPrompt).toBe('Answer in Chinese');
        expect(task.messages).toEqual([{ role: 'user', content: '你好' }]);
        return json({ task_id: 'fixture-uuid', status: 'success', data: [{ text: '你好！', finishReason: 'stop', usage: { promptTokens: 10, completionTokens: 3, totalTokens: 13 } }] });
    });
    const response = await fetchRunwareChat('https://api.runware.ai/v1/chat/completions', { body: JSON.stringify({ model: 'openai:gpt@5.5', messages: [{ role: 'system', content: 'Answer in Chinese' }, { role: 'user', content: '你好' }] }) }, send);
    const result = await response.json();
    expect(result.choices[0].message.content).toBe('你好！');
    expect(result.usage.total_tokens).toBe(13);
    expect(send.mock.calls[0][0]).toBe('https://api.runware.ai/v1');
});

it('polls the saved UUID to completion even after switching the active sending platform', async () => {
    const send = vi.fn(async (_url: string, init: RequestInit) => {
        const task = JSON.parse(String(init.body))[0];
        return json({ data: [{ taskUUID: task.taskUUID, ...(task.taskType === 'getResponse' ? { imageURL: 'https://example.com/result.png' } : { status: 'processing' }) }] });
    });
    const url = 'https://api.soonstudio.ai/runware/v1';
    const initial = await (await fetchRunwareTask(url, { body: JSON.stringify({ taskType: 'imageInference' }) }, send)).json();
    setRunwareSendPlatform('official');
    const result = await (await fetchRunwareTask(url, { body: JSON.stringify({ taskType: 'getResponse', taskUUID: initial.task_id }) }, send)).json();
    expect(normalizeCustomMediaResponse(result, getRunwareConfig('runware:openai-gpt-image-2')!.customProtocol!, true)).toEqual({ status: 'SUCCESS', data: [{ url: 'https://example.com/result.png' }] });
    expect(new Headers(send.mock.calls[1][1].headers).get('x-studio-channel-group')).toBe('runware');
});

it('shares official Runware settings within its channel and keeps other channel keys unchanged', async () => {
    const { ApiConfigManager } = await import('../../config/api.manager');
    const manager = new ApiConfigManager();
    manager.updateConfig('runware:openai-gpt-image-2', { key: 'runware-official-key' });
    expect(manager.getConfigs().filter(config => config.id.startsWith('runware:')).every(config => config.key === 'runware-official-key')).toBe(true);
    expect(manager.getConfigById('openrouter:openai/gpt-image-2')?.key).not.toBe('runware-official-key');
    manager.applyGlobalBaseUrlFromPicker('https://ai.t8star.org');
    expect(manager.getResolvedModelBaseUrl('runware:openai-gpt-image-2')).toBe('https://api.runware.ai');
});

it('maps existing video_url attachments into the native LLM video input', async () => {
    const send = vi.fn(async (_url: string, init: RequestInit) => {
        const task = JSON.parse(String(init.body));
        expect(task.inputs.videos).toEqual(['https://example.com/reference.mp4']);
        const model = RUNWARE_MODELS.find(item => item.doc === 'google-gemini-3-5-flash')!;
        expect(runwareSchemaError(model.request, task)).toBeUndefined();
        return json({ task_id: 'fixture-uuid', status: 'success', data: [{ text: 'Video reply' }] });
    });
    await fetchRunwareChat('https://api.runware.ai/v1/chat/completions', { body: JSON.stringify({ model: 'google:gemini@3.5-flash', messages: [{ role: 'user', content: [
        { type: 'text', text: 'Describe the video' }, { type: 'video_url', video_url: { url: 'https://example.com/reference.mp4' } },
    ] }] }) }, send);
});

it('strips gateway query parameters before sending native tasks', async () => {
    const send = vi.fn(async () => json({ task_id: 'fixture-uuid', status: 'success', data: [{ text: 'OK' }] }));
    await fetchRunwareChat('https://api.soonstudio.ai/runware/v1/chat/completions?group=origin', { body: JSON.stringify({ model: 'openai:gpt@5.5', messages: [{ role: 'user', content: 'Hello' }] }) }, send);
    expect(send.mock.calls[0][0]).toBe('https://api.soonstudio.ai/runware/v1');
});

it('migrates the document IDs saved by the first Runware version to canonical AIR IDs', async () => {
    localStorage.setItem('qiaodoumayi_api_configs', JSON.stringify([{ ...getRunwareConfig('runware:anthropic-claude-opus-4-7'), modelName: 'anthropic-claude-opus-4-7' }]));
    const { ApiConfigManager } = await import('../../config/api.manager');
    const manager = new ApiConfigManager();
    expect(manager.getConfigById('runware:anthropic-claude-opus-4-7')?.modelName).toBe('anthropic:claude@opus-4.7');
    const send = vi.fn(async (_url: string, init: RequestInit) => {
        expect(JSON.parse(String(init.body)).model).toBe('anthropic:claude@opus-4.7');
        return json({ task_id: 'fixture-uuid', status: 'success', data: [{ text: '在的' }] });
    });
    const result = await fetchRunwareChat('https://api.soonstudio.ai/runware/v1/chat/completions', { body: JSON.stringify({ model: 'anthropic-claude-opus-4-7', messages: [{ role: 'user', content: '在吗' }] }) }, send);
    expect((await result.json()).choices[0].message.content).toBe('在的');
});

it('recognizes a native tool-only result as completed', async () => {
    const result = await fetchRunwareTask('https://api.runware.ai/v1', { body: JSON.stringify({ taskType: 'textInference' }) }, async () => json({ data: [{
        taskUUID: 'fixture-uuid', finishReason: 'tools', tools: [{ id: 'read-1', name: 'read_file', input: { path: 'test.txt' } }],
    }] }));
    expect((await result.json()).status).toBe('success');
});

it.each(RUNWARE_MODELS.filter(model => model.type === 'Chat' && !model.compatibleOnly))('runs a native tool-call and tool-result round trip: $doc', async model => {
    expect(getRunwareConfig(`runware:${model.doc}`)?.chatCapabilities?.tools).toBe(true);
    const tools = [{ type: 'function', function: { name: 'read_file', description: 'Read a file', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } } }];
    const messages: any[] = [{ role: 'user', content: '读取 test.txt 并告诉我内容' }];
    const send = vi.fn(async (_url: string, init: RequestInit) => {
        const task = JSON.parse(String(init.body));
        expect(runwareSchemaError(model.request, task)).toBeUndefined();
        expect(task.tools[0]).toMatchObject({ type: 'function', name: 'read_file', description: 'Read a file', schema: tools[0].function.parameters });
        if (send.mock.calls.length === 1) return json({ task_id: 'fixture-uuid', status: 'success', data: [{ finishReason: 'tools', tools: [{ id: 'read-1', name: 'read_file', input: { path: 'test.txt' } }] }] });
        const call = JSON.parse(task.messages.at(-2).content), result = JSON.parse(task.messages.at(-1).content);
        expect(call.tools[0]).toMatchObject({ id: 'read-1', name: 'read_file' });
        expect(result).toMatchObject({ type: 'tool_result', id: 'read-1', output: '文件内容：hello' });
        return json({ task_id: 'fixture-uuid-2', status: 'success', data: [{ text: '文件内容为 hello', finishReason: 'stop' }] });
    });
    const request = () => ({ body: JSON.stringify({ model: model.air, messages, tools, tool_choice: 'auto' }) });
    const first = await (await fetchRunwareChat('https://api.soonstudio.ai/runware/v1/chat/completions', request(), send)).json();
    expect(first.choices[0].finish_reason).toBe('tool_calls');
    messages.push(first.choices[0].message, { role: 'tool', tool_call_id: 'read-1', content: '文件内容：hello' });
    const second = await (await fetchRunwareChat('https://api.soonstudio.ai/runware/v1/chat/completions', request(), send)).json();
    expect(second.choices[0].message.content).toBe('文件内容为 hello');
    expect(send).toHaveBeenCalledTimes(2);
});

it('preserves Responses function calls and their outputs through the native protocol', async () => {
    const input: any[] = [{ role: 'user', content: 'Read test.txt' }];
    const send = vi.fn(async (_url: string, init: RequestInit) => {
        const task = JSON.parse(String(init.body));
        if (send.mock.calls.length === 1) {
            expect(task.toolChoice).toEqual({ type: 'tool', name: 'read_file' });
            return json({ task_id: 'fixture-uuid', status: 'success', data: [{ tools: [{ id: 'read-1', name: 'read_file', input: { path: 'test.txt' } }] }] });
        }
        expect(JSON.parse(task.messages.at(-1).content)).toEqual({ type: 'tool_result', id: 'read-1', output: 'hello' });
        return json({ task_id: 'fixture-uuid-2', status: 'success', data: [{ text: 'hello' }] });
    });
    const request = () => ({ body: JSON.stringify({ model: 'anthropic:claude@opus-4.8', input,
        tools: [{ type: 'function', name: 'read_file', parameters: { type: 'object', properties: { path: { type: 'string' } } } }], tool_choice: { type: 'function', name: 'read_file' } }) });
    const first = await (await fetchRunwareChat('https://api.runware.ai/v1/responses', request(), send)).json();
    expect(first.output[0]).toEqual({ type: 'function_call', call_id: 'read-1', name: 'read_file', arguments: '{"path":"test.txt"}' });
    input.push(first.output[0], { type: 'function_call_output', call_id: 'read-1', output: 'hello' });
    const second = await (await fetchRunwareChat('https://api.runware.ai/v1/responses', request(), send)).json();
    expect(second.output_text).toBe('hello');
});

it('sends HappyWan Prime as a Runware extend task with one source video', async () => {
    const config = getRunwareConfig('runware:alibaba-happywan-prime-extend')!;
    expect(config.modelName).toBe('alibaba-happywan-prime-extend');
    const task = await buildRunwareMediaTask({ modelName: config.modelName, prompt: 'keep walking', ratio: 'Auto', resolution: '720p',
        duration: '12s', refImages: [], refVideos: ['https://example.com/src.mp4'] }, assets);
    expect(task).toMatchObject({ taskType: 'videoInference', model: 'alibaba:happywan@prime', positivePrompt: 'keep walking', duration: 12,
        resolution: '720p', inputs: { video: 'https://example.com/src.mp4' }, settings: { operation: 'extend', audio: true } });
    expect(task).not.toHaveProperty('width');
});
