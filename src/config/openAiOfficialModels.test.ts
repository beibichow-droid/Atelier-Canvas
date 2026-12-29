import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OPENAI_OFFICIAL_BASE_URL, OPENAI_OFFICIAL_CHAT_CONFIGS, getOpenAiOfficialEfforts } from './openAiOfficialModels';
import { DEFAULT_API_CONFIGS } from './api.constants';
import { OFFICIAL_IMAGE_CONFIGS, isOpenAiImageOfficialModel } from './officialImageModels';
import { CHAT_MODEL_CHANNEL_TABS, filterModelsBySelectedChatChannel, parseSelectedChatModelChannel, stripChannelFromModelLabel } from '../utils/genModelChannel';
import { resolveModelConfigApiKey, SAVED_API_KEYS_STORAGE_KEY, DELETED_API_KEY_IDS_STORAGE_KEY } from '../utils/savedApiKeys';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { resolveCustomChatProtocol } from './customModelTemplates';
import { getReasoningEffortOptionsForModel, normalizeReasoningEffortForModel } from '../utils/reasoningEffort';
import { buildResponsesBody, buildSidebarFollowedResponsesBody, shouldUseResponsesApiProtocol } from '../utils/webSearchChat';
import { resolveModelBrandLogoUrl } from '../utils/resolveModelBrandLogo';

let store: Map<string, string>;
beforeEach(() => {
    store = new Map();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); } };
    const events = new EventTarget();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, dispatchEvent: events.dispatchEvent.bind(events) });
    vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('exposes official LLMs in their own channel across existing model menus and settings', () => {
    expect(CHAT_MODEL_CHANNEL_TABS).toContainEqual({ id: 'openai', label: 'OpenAI' });
    expect(parseSelectedChatModelChannel('openai')).toBe('openai');
    expect(filterModelsBySelectedChatChannel(DEFAULT_API_CONFIGS.filter(c => c.type === 'Chat'), 'openai')).toEqual(OPENAI_OFFICIAL_CHAT_CONFIGS);
    for (const model of OPENAI_OFFICIAL_CHAT_CONFIGS) {
        expect(filterModelsBySelectedChatChannel([model], 'platform')).toEqual([]);
        expect(filterModelsBySelectedChatChannel([model], 'openrouter')).toEqual([]);
        expect(resolveCustomChatProtocol(model, 'chat')).toBe('responses');
        expect(shouldUseResponsesApiProtocol({ modelId: model.id, protocol: 'chat', hasMedia: true })).toBe(true);
        expect(stripChannelFromModelLabel(model.provider, 'openai')).not.toContain('OpenAI');
        expect(resolveModelBrandLogoUrl(model.id, 'chat', true, { config: model, isHidden: false })).toContain('openai');
    }
});

it('uses only the OpenAI model key, respecting saved and deleted keys over stale node and gateway credentials', () => {
    const model = OPENAI_OFFICIAL_CHAT_CONFIGS[0];
    store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'stale', key: 'gateway-key' }, { id: 'official', key: 'official-key' }]));
    const options = { modelId: model.id, baseUrl: model.url, platformGroup: '__saved_key__:stale' };
    expect(resolveModelConfigApiKey(model, 'gateway-global')).toBe('');
    expect(resolveNodeApiKey('', 'gateway-global', 'stale', options)).toBe('');
    expect(resolveNodeApiKey('own-key', 'gateway-global', 'stale', options)).toBe('own-key');
    expect(resolveNodeApiKey('own-key', 'gateway-global', 'stale', { ...options, modelSavedApiKeyId: 'official' })).toBe('official-key');
    store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['official']));
    expect(resolveNodeApiKey('own-key', 'gateway-global', undefined, { ...options, modelSavedApiKeyId: 'official' })).toBe('');
});

it('persists the shared official key and independent endpoint through gateway switches and reloads', async () => {
    const { ApiConfigManager } = await import('./api.manager');
    let manager = new ApiConfigManager();
    manager.setGlobalApiKey('gateway-global');
    manager.updateConfig(OPENAI_OFFICIAL_CHAT_CONFIGS[0].id, { key: 'official-key' });
    for (const platform of ['soonstudio', 't8star', 'comfly']) {
        manager.switchEndpoint(platform);
        manager = new ApiConfigManager();
        for (const model of [...OPENAI_OFFICIAL_CHAT_CONFIGS, ...OFFICIAL_IMAGE_CONFIGS.filter(c => isOpenAiImageOfficialModel(c.id))]) {
            expect(manager.getEffectiveApiKey(model.id)).toBe('official-key');
            expect(manager.getResolvedModelBaseUrl(model.id)).toBe(OPENAI_OFFICIAL_BASE_URL);
            expect(manager.modelFollowsGlobalBaseUrl(model.id)).toBe(false);
        }
        for (const id of ['gpt-5.5', 'openrouter:openai/gpt-5.5']) expect(manager.getConfigById(id)?.key).not.toBe('official-key');
    }
    manager.updateConfig(OPENAI_OFFICIAL_CHAT_CONFIGS[0].id, { key: '', savedApiKeyId: undefined });
    for (const model of [...OPENAI_OFFICIAL_CHAT_CONFIGS, ...OFFICIAL_IMAGE_CONFIGS.filter(c => isOpenAiImageOfficialModel(c.id))]) expect(manager.getEffectiveApiKey(model.id)).toBe('');
});

it('fills existing empty official image keys from the official chat key while preserving configured image keys', async () => {
    store.set('qiaodoumayi_api_configs', JSON.stringify([
        { ...OPENAI_OFFICIAL_CHAT_CONFIGS[0], key: 'official-chat-fixture' },
        { ...OFFICIAL_IMAGE_CONFIGS.find(c => c.id === 'gpt-image-2-official'), key: '' },
        { ...OFFICIAL_IMAGE_CONFIGS.find(c => c.id === 'gpt-image-1.5-official'), key: 'existing-image-fixture' },
    ]));
    const { ApiConfigManager } = await import('./api.manager');
    const manager = new ApiConfigManager();
    expect(manager.getEffectiveApiKey('gpt-image-2-official')).toBe('official-chat-fixture');
    expect(manager.getEffectiveApiKey('gpt-image-1.5-official')).toBe('existing-image-fixture');
    expect(manager.getConfigById('gpt-image-2')?.key).not.toBe('official-chat-fixture');
});

it('adds GPT 6.2 and GPT 6.3 models to an existing OpenAI setup with its saved key and supported efforts', async () => {
    store.set('qiaodoumayi_api_configs', JSON.stringify([
        { ...OPENAI_OFFICIAL_CHAT_CONFIGS.find(c => c.id === 'openai:gpt-6.1-sol'), key: 'official-fixture' },
    ]));
    const { ApiConfigManager } = await import('./api.manager');
    const manager = new ApiConfigManager();
    for (const modelName of ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra']) {
        const id = `openai:${modelName}`;
        expect(manager.getConfigById(id)).toMatchObject({ modelName, url: OPENAI_OFFICIAL_BASE_URL, chatProtocol: 'responses' });
        expect(manager.getEffectiveApiKey(id)).toBe('official-fixture');
        expect(getOpenAiOfficialEfforts(id)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
        expect(normalizeReasoningEffortForModel(id, 'none')).toBe('low');
        expect(normalizeReasoningEffortForModel(id, 'ultra')).toBe('max');
        expect(normalizeReasoningEffortForModel(id, 'persistent')).toBe('high');
    }
});

it('sends supported official reasoning parameters from text nodes, chat and agents', () => {
    expect(getOpenAiOfficialEfforts('openai:gpt-5.4-pro')).toEqual(['medium', 'high', 'xhigh']);
    expect(normalizeReasoningEffortForModel('openai:gpt-5.5', 'max')).toBe('xhigh');
    expect(normalizeReasoningEffortForModel('openai:gpt-6.1-sol', 'none')).toBe('low');
    for (const model of OPENAI_OFFICIAL_CHAT_CONFIGS) {
        expect(getReasoningEffortOptionsForModel(model.id).map(option => option.value)).toEqual(getOpenAiOfficialEfforts(model.id));
        const args = { modelName: model.modelName, modelId: model.id, baseUrl: model.url, reasoningEffort: 'max' as const };
        const expected = normalizeReasoningEffortForModel(model.id, 'max');
        for (const body of [buildResponsesBody({ ...args, input: [], temperature: .7 }),
            buildSidebarFollowedResponsesBody({ ...args, messages: [{ role: 'user', content: '检查图片' }], stream: true })]) {
            expect(body).toMatchObject({ model: model.modelName, reasoning: { effort: expected } });
            expect(body).not.toHaveProperty('temperature');
        }
        expect(buildResponsesBody({ ...args, modelId: undefined, input: [] })).toHaveProperty('reasoning.effort', expected);
    }
});
