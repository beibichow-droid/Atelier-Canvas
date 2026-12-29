import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS } from '../api.constants';
import { DEFAULT_API_CONFIGS as legacyDefaults } from '../api.config';
import { fetchNativeChatOrCompatible } from '../../features/apiAccess/nativeChatTransport';
import { filterModelsBySelectedChatChannel } from '../../utils/genModelChannel';
import { resolveReasoningEffortForModel } from '../../utils/reasoningEffort';
import { supportsWebSearchForModel } from '../../utils/webSearchChat';
import { isSeedanceArkBuiltinProxyUrl, resolveModelRequestBaseUrl } from '../../utils/seedanceArkUrl';

vi.mock('../../features/apiAccess/nativeChatTransport', () => ({
    fetchNativeChatOrCompatible: vi.fn(async () => new Response('data: [DONE]\n\n')),
}));
vi.mock('react', async importOriginal => ({
    ...await importOriginal<typeof import('react')>(),
    useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, vi.fn()],
    useCallback: (callback: unknown) => callback,
}));

const models = [
    ['deepseek-v4-flash-official', 'gateway/deepseek-v4-flash'],
    ['deepseek-v4-pro-official', 'DeepSeek-Pro-Custom'],
    ['doubao-seed-2-0-pro-260215', 'ep-custom-seed'],
    ['mimo-v2.6-flash-official', 'gateway/mimo-flash'],
    ['mimo-v2.6-pro-official', 'MiMo-Pro-Custom'],
] as const;

let store: Map<string, string>;
beforeEach(() => {
    store = new Map();
    const storage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
        removeItem: (key: string) => { store.delete(key); },
    };
    const events = new EventTarget();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, dispatchEvent: events.dispatchEvent.bind(events),
        addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
    vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('upgrades the shared API chat catalog and sends each model through the selected gateway', async () => {
    const ids = ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.3-astra', 'gemini-4-hydrogen', 'kimi-k3.1-pro', 'deepseek-v4.1-flash'];
    const hydrogen = DEFAULT_API_CONFIGS.find(c => c.id === 'gemini-4-hydrogen')!;
    store.set('qiaodoumayi_api_configs', JSON.stringify([hydrogen]));
    store.set('qiaodoumayi_api_configs_revision', '20261119-metaso-h3-image-122');
    const { ApiConfigManager } = await import('../api.manager');
    const { postAgentChatRequest } = await import('../../utils/agentChatStream');
    const manager = new ApiConfigManager();
    for (const [endpoint, baseUrl] of [['comfly', 'https://ai.comfly.org'], ['t8star', 'https://ai.t8star.org']]) {
        manager.switchEndpoint(endpoint);
        manager.setGlobalApiKey(endpoint + '-test-key');
        const models = filterModelsBySelectedChatChannel(manager.getConfigsByType('Chat'), 'platform', false);
        for (const id of ids) {
            const matches = models.filter(c => c.id === id);
            expect(matches).toHaveLength(1);
            const [model] = matches;
            expect(legacyDefaults.find(c => c.id === id)?.modelName).toBe(id);
            const effort = resolveReasoningEffortForModel(id, 'high');
            const protocols = id.startsWith('gpt-') ? ['chat', 'responses'] as const : ['chat'] as const;
            for (const apiProtocol of protocols) {
                await postAgentChatRequest({ apiProtocol, format: 'openai', modelId: id, modelName: model.modelName,
                    baseUrl: manager.getResolvedModelBaseUrl(id), apiKey: manager.getEffectiveApiKey(id),
                    messages: [{ role: 'user', content: 'test' }], reasoningEffort: effort });
                const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
                expect(url).toBe(`${baseUrl}/v1/${apiProtocol === 'chat' ? 'chat/completions' : 'responses'}`);
                expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${endpoint}-test-key`);
                const body = JSON.parse(String(init.body));
                expect(body.model).toBe(id);
                if (id.startsWith('gpt-')) {
                    expect(apiProtocol === 'chat' ? body.reasoning_effort : body.reasoning.effort).toBe('high');
                    expect(supportsWebSearchForModel(id)).toBe(true);
                }
            }
        }
    }
});

it('loads direct Soon chat models on upgrade using the saved gateway and key', async () => {
    const baseUrl = 'https://api-hk.soonstudio.ai';
    store.set('qiaodoumayi_global_base_url', baseUrl);
    store.set('qiaodoumayi_active_endpoint', 'soonstudio');
    store.set('qiaodoumayi_global_key', 'soon-fixture');
    const pinned = { ...DEFAULT_API_CONFIGS.find(c => c.id === 'gpt-6.1-sol'), url: 'https://custom.example/v1' };
    store.set('qiaodoumayi_api_configs', JSON.stringify([pinned]));
    const { ApiConfigManager } = await import('../api.manager');
    const { postAgentChatRequest, readAgentChatStream } = await import('../../utils/agentChatStream');
    const manager = new ApiConfigManager();
    expect(manager.getResolvedModelBaseUrl('gpt-6.1-sol')).toBe(pinned.url);
    const catalog = filterModelsBySelectedChatChannel(manager.getConfigsByType('Chat'), 'platform', true);
    for (const id of ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gemini-4-neon', 'kimi-k3.1-pro', 'deepseek-v4.1-flash']) {
        const matches = catalog.filter(c => c.id === id);
        expect(matches).toHaveLength(1);
        const [config] = matches;
        expect(legacyDefaults.find(c => c.id === id)?.modelName).toBe(id);
        const chat = !id.startsWith('gpt-');
        const delta = chat ? { choices: [{ delta: { content: 'ok' } }] } : { type: 'response.output_text.delta', delta: 'ok' };
        vi.mocked(fetchNativeChatOrCompatible).mockResolvedValueOnce(new Response(`data: ${JSON.stringify(delta)}\n\ndata: [DONE]\n\n`, {
            headers: { 'Content-Type': 'text/event-stream' },
        }));
        const response = await postAgentChatRequest({ format: 'openai', modelId: id, modelName: config.modelName,
            apiProtocol: chat ? 'responses' : 'chat',
            baseUrl: manager.getResolvedModelBaseUrl(id), apiKey: manager.getEffectiveApiKey(id),
            messages: [{ role: 'user', content: 'test' }] });
        const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
        expect(url).toBe(`${baseUrl}/v1/${chat ? 'chat/completions' : 'responses'}`);
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject(chat ? { model: id, messages: expect.any(Array) } : { model: id, input: expect.any(Array), store: false });
        if (!chat) expect(body).not.toHaveProperty('temperature');
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer soon-fixture');
        expect(await readAgentChatStream({ response, format: 'openai', onDelta: () => {} })).toBe('ok');
    }
    const { withSoonDirectChatHeaders } = await import('../../utils/soonDirectChat');
    const decorated = withSoonDirectChatHeaders('https://api.soonstudio.ai/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-6.3-astra', input: 'hi', store: false }),
    });
    expect(new Headers(decorated.headers).get('x-studio-request-model')).toBe('gpt-6.3-astra');
});

it('upgrades DeepSeek V4.1 Flash-1214 onto Comfly with declared multimodal capabilities', async () => {
    const id = 'deepseek-v4.1-flash-1214';
    const expectedCapabilities = { contextWindow: 1_000_000, maxOutputTokens: 393_216, tools: true, images: true, videos: false };
    store.set('qiaodoumayi_api_configs', JSON.stringify([DEFAULT_API_CONFIGS.find(c => c.id === 'deepseek-v4.1-flash')!]));
    store.set('qiaodoumayi_api_configs_revision', '20261221-legacy-revision');
    const { ApiConfigManager } = await import('../api.manager');
    const { postAgentChatRequest } = await import('../../utils/agentChatStream');
    const manager = new ApiConfigManager();
    manager.switchEndpoint('comfly');
    manager.setGlobalApiKey('comfly-test-key');
    const models = filterModelsBySelectedChatChannel(manager.getConfigsByType('Chat'), 'platform', false);
    const matches = models.filter(c => c.id === id);
    expect(matches).toHaveLength(1);
    const [model] = matches;
    expect(model).toMatchObject({ provider: 'DeepSeek V4.1 Flash-1214', modelName: id, chatCapabilities: expectedCapabilities });
    expect(legacyDefaults.find(c => c.id === id)).toMatchObject({ modelName: id, chatCapabilities: expectedCapabilities });
    await postAgentChatRequest({
        apiProtocol: 'chat', format: 'openai', modelId: id, modelName: model.modelName,
        baseUrl: manager.getResolvedModelBaseUrl(id), apiKey: manager.getEffectiveApiKey(id),
        messages: [{ role: 'user', content: 'test' }],
    });
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
    expect(url).toBe('https://ai.comfly.org/v1/chat/completions');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer comfly-test-key');
    expect(JSON.parse(String(init.body)).model).toBe(id);
});

it.each(models)('preserves custom model and URL for %s after reload, upgrades and global switches', async (id, modelName) => {
    const { ApiConfigManager } = await import('../api.manager');
    const { postAgentChatRequest } = await import('../../utils/agentChatStream');
    for (const url of ['https://ai.comfly.org', 'https://gateway.example/api/v3', 'http://localhost:8080/v1']) {
        let manager = new ApiConfigManager();
        manager.updateConfig(id, { modelName, url, key: 'test-custom-key', followGlobalBaseUrl: false });
        expect(manager.getEffectiveModelBaseUrl(id)).toBe(url);
        store.set('qiaodoumayi_api_configs_revision', 'old-revision');
        manager = new ApiConfigManager();
        manager.switchEndpoint('t8star');
        manager.applyGlobalBaseUrlFromPicker('https://ai.comfly.org');
        manager = new ApiConfigManager();
        const config = manager.getConfigById(id)!;
        expect(config).toMatchObject({ modelName, url, key: 'test-custom-key', followGlobalBaseUrl: false });
        expect(manager.getResolvedModelBaseUrl(id)).toBe(url);
        for (const apiProtocol of ['chat', 'responses'] as const) {
            await postAgentChatRequest({ apiProtocol, format: 'openai', modelId: id, modelName: config.modelName,
                baseUrl: manager.getResolvedModelBaseUrl(id), apiKey: config.key,
                messages: [{ role: 'user', content: 'test' }], reasoningEffort: 'high' });
            const [sentUrl, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
            const root = url === 'https://ai.comfly.org' ? `${url}/v1` : url;
            expect(sentUrl).toBe(`${root}/${apiProtocol === 'chat' ? 'chat/completions' : 'responses'}`);
            expect(JSON.parse(String(init.body)).model).toBe(modelName);
            expect(new Headers(init.headers).get('authorization')).toBe('Bearer test-custom-key');
        }
    }
});

it.each(models)('keeps a previously saved custom URL for %s without a follow-global flag', async (id, modelName) => {
    const { ApiConfigManager } = await import('../api.manager');
    const url = 'https://ai.t8star.cn/v1';
    store.set('qiaodoumayi_api_configs', JSON.stringify([{ ...DEFAULT_API_CONFIGS.find(c => c.id === id), modelName, url }]));
    const manager = new ApiConfigManager();
    expect(manager.getConfigById(id)).toMatchObject({ modelName, url });
    expect(manager.getResolvedModelBaseUrl(id)).toBe(url);
});

it.each(['chat', 'responses'] as const)('sends an exact custom DeepSeek model and full %s endpoint', async apiProtocol => {
    const { postAgentChatRequest } = await import('../../utils/agentChatStream');
    const baseUrl = `https://gateway.example/custom/${apiProtocol === 'chat' ? 'chat/completions' : 'responses'}`;
    const modelName = 'vendor/DeepSeek-V4-Pro-Custom';
    await postAgentChatRequest({ apiProtocol, format: 'openai', modelId: 'deepseek-v4-pro-official', modelName,
        baseUrl, apiKey: 'test-custom-key', messages: [{ role: 'user', content: 'test' }], reasoningEffort: 'high' });
    const [sentUrl, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls.at(-1)!;
    expect(sentUrl).toBe(baseUrl);
    expect(JSON.parse(String(init.body)).model).toBe(modelName);
});

it.each(['deepseek-v4-flash', 'deepseek-v4-flash-vision-exp'])('upgrades %s only at the official Flash endpoint', async modelName => {
    const { ApiConfigManager } = await import('../api.manager');
    const id = 'deepseek-v4-flash-official';
    const saved = { id, type: 'Chat', modelName, key: 'flash-fixture', url: 'https://api.deepseek.com/v1' };
    for (const url of [saved.url, 'https://gateway.example/v1']) {
        store.set('qiaodoumayi_api_configs', JSON.stringify([{ ...saved, url }]));
        store.set('qiaodoumayi_api_configs_revision', '20261213-metaso-happywan');
        const manager = new ApiConfigManager();
        const expected = { url, key: saved.key, modelName: url === saved.url ? 'deepseek-flash' : modelName };
        expect(manager.getConfigById(id)).toMatchObject(expected);
        expect(manager.getConfigById(id)?.chatCapabilities?.images).toBe(url === saved.url ? true : undefined);
        expect(filterModelsBySelectedChatChannel(manager.getConfigsByType('Chat'), 'official').map(c => c.id)).toContain(id);
        manager.reloadFromStorage();
        expect(manager.getConfigById(id)).toMatchObject(expected);
    }
});

it('removes and restores official capabilities when editing the Pro endpoint or model name', async () => {
    const { ApiConfigManager } = await import('../api.manager');
    const manager = new ApiConfigManager();
    const id = 'deepseek-v4-pro-official';
    manager.updateConfig(id, { url: 'https://gateway.example/v1' });
    expect(manager.getConfigById(id)?.chatCapabilities).toBeUndefined();
    manager.updateConfig(id, { url: 'https://api.deepseek.com', modelName: 'custom' });
    expect(manager.getConfigById(id)?.chatCapabilities).toBeUndefined();
    manager.updateConfig(id, { modelName: 'deepseek-v4-pro' });
    expect(manager.getConfigById(id)?.chatCapabilities?.images).toBe(false);
});

it('keeps the official defaults when the user has not customized them', async () => {
    const { ApiConfigManager } = await import('../api.manager');
    const manager = new ApiConfigManager();
    for (const [id] of models) {
        const defaults = DEFAULT_API_CONFIGS.find(c => c.id === id)!;
        expect(manager.getConfigById(id)).toMatchObject({ modelName: defaults.modelName, url: defaults.url });
        expect(manager.getResolvedModelBaseUrl(id)).toBe(id.startsWith('doubao-') ? 'http://127.0.0.1:9530' : defaults.url);
    }
});

it.each([
    'https://gateway.example/ark.cn-beijing.volces.com/v1',
    'https://ark.cn-beijing.volces.com.gateway.example/v1',
    'https://gateway.example/127.0.0.1:9530/v1',
    'http://localhost:95301/v1',
])('does not redirect a third-party Ark URL to the built-in proxy: %s', async url => {
    const { ApiConfigManager } = await import('../api.manager');
    const manager = new ApiConfigManager();
    const id = 'doubao-seed-2-0-pro-260215';
    manager.updateConfig(id, { url, followGlobalBaseUrl: false });
    expect(manager.getResolvedModelBaseUrl(id)).toBe(url);
    expect(resolveModelRequestBaseUrl(id, url)).toBe(url);
    expect(isSeedanceArkBuiltinProxyUrl(url)).toBe(false);
});

it.each([
    ['https://gateway.example/v1', 'https://gateway.example/v1/models', false],
    ['https://ark.cn-beijing.volces.com', 'http://127.0.0.1:9530/health', true],
] as const)('tests the configured Seed channel: %s', async (url, expectedUrl, needsProxy) => {
    const { apiConfigManager } = await import('../api.manager');
    const proxy = await import('../../utils/tauriProxy');
    const ark = await import('../../utils/seedanceArkUrl');
    const { useApiTesting } = await import('../../hooks/useApiTesting');
    vi.spyOn(proxy, 'isElectronNativeShell').mockReturnValue(true);
    const ensureProxy = vi.spyOn(ark, 'ensureBuiltinArkProxy').mockResolvedValue({ seedance: true });
    const fetch = vi.spyOn(proxy, 'fetchWithTauriProxy').mockResolvedValue(new Response('{"data":[]}'));
    const id = 'doubao-seed-2-0-pro-260215';
    apiConfigManager.reloadFromStorage();
    apiConfigManager.updateConfig(id, { url, key: 'test-custom-key', followGlobalBaseUrl: false });
    const { testApiConnection } = useApiTesting({ apiConfigs: apiConfigManager.getConfigs(), globalApiKey: '' });
    await testApiConnection(id);
    expect(fetch).toHaveBeenCalledWith(expectedUrl, expect.objectContaining({ method: 'GET' }));
    expect(ensureProxy).toHaveBeenCalledTimes(needsProxy ? 1 : 0);
});
