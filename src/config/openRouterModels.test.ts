import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OPENROUTER_BASE_URL, OPENROUTER_GOOGLE_CONFIGS, OPENROUTER_CHAT_CONFIGS, getOpenRouterReasoning, groupOpenRouterModelVariants, getOpenRouterModelInfo, isFreeOpenRouterModel } from './openRouterModels';
import { filterModelsBySelectedChatChannel, parseSelectedChatModelChannel, stripChannelFromModelLabel } from '../utils/genModelChannel';
import { resolveModelConfigApiKey, SAVED_API_KEYS_STORAGE_KEY, DELETED_API_KEY_IDS_STORAGE_KEY } from '../utils/savedApiKeys';
import { resolveNodeApiKey } from '../utils/nodeApiKeyResolver';
import { applyReasoningEffortToChatCompletionsBody, resolveThinkingSendModelName, getReasoningEffortOptionsForModel, usesMimoOfficialThinking } from '../utils/reasoningEffort';
import { buildResponsesBody } from '../utils/webSearchChat';
import { resolveCustomChatProtocol } from './customModelTemplates';
import { isGeminiChatModel } from '../utils/geminiChatApi';
import { resolveModelBrandLogoUrl } from '../utils/resolveModelBrandLogo';

let store: Map<string, string>;
beforeEach(() => {
    store = new Map();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); }, removeItem: (key: string) => { store.delete(key); } };
    const events = new EventTarget();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('window', { localStorage: storage, dispatchEvent: events.dispatchEvent.bind(events),
        addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
    vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('keeps Google LLMs in their own persistent channel with compact labels', () => {
    const models = [{ id: 'gemini-3.8-flash', provider: 'Gemini 3.8 Flash' }, ...OPENROUTER_GOOGLE_CONFIGS];
    expect(filterModelsBySelectedChatChannel(models, 'platform').map(model => model.id)).toEqual(['gemini-3.8-flash']);
    expect(filterModelsBySelectedChatChannel(models, 'openrouter')).toEqual(OPENROUTER_GOOGLE_CONFIGS);
    expect(parseSelectedChatModelChannel('openrouter')).toBe('openrouter');
    expect(OPENROUTER_GOOGLE_CONFIGS).toHaveLength(13);
    for (const model of OPENROUTER_GOOGLE_CONFIGS) {
        expect(model.type).toBe('Chat');
        expect(model.modelName).toMatch(/^google\/gemini-[34]/);
        expect(model.modelName).not.toMatch(/image|video|tts|:batch|2\.5/);
        expect(model.id).toBe(`openrouter:${model.modelName}`);
        expect(stripChannelFromModelLabel(model.provider, 'openrouter')).not.toContain('OpenRouter');
        expect(resolveCustomChatProtocol(model, 'responses')).toBe('chat');
        expect(isGeminiChatModel(model.id, model.modelName)).toBe(false);
    }
});

it('does not use a gateway global key, stale node key or platform token for OpenRouter', () => {
    const config = { ...OPENROUTER_GOOGLE_CONFIGS[0] };
    store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'stale-key', key: 'comfly-key', label: 'Comfly' }, { id: 'or-key', key: 'sk-or-saved', label: 'OpenRouter' }]));
    store.set('qiaodoumayi_platform_group_tokens', JSON.stringify([{ group: 'default', key: 'comfly-group' }]));
    const options = { modelId: config.id, baseUrl: config.url, platformGroup: 'default' };
    expect(resolveModelConfigApiKey(config, 'comfly-global')).toBe('');
    expect(resolveNodeApiKey('', 'comfly-global', 'stale-key', options)).toBe('');
    expect(resolveNodeApiKey('sk-or-own', 'comfly-global', 'stale-key', options)).toBe('sk-or-own');
    expect(resolveNodeApiKey('sk-or-own', 'comfly-global', 'stale-key', { ...options, modelSavedApiKeyId: 'or-key' })).toBe('sk-or-saved');
    store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['or-key']));
    expect(resolveNodeApiKey('sk-or-own', 'comfly-global', undefined, { ...options, modelSavedApiKeyId: 'or-key' })).toBe('');
});

it('shows a vendor logo or monochrome vendor monogram for every OpenRouter LLM while keeping hidden-model rules', () => {
    for (const config of OPENROUTER_CHAT_CONFIGS) {
        const brand = config.modelName.startsWith('google/') ? 'gemini' : config.modelName.startsWith('anthropic/') ? 'claude' : config.modelName.startsWith('openai/') ? 'openai' : 'grok';
        for (const dark of [false, true]) {
            const logo = resolveModelBrandLogoUrl(config.id, 'chat', dark, { config, isHidden: false });
            expect(logo).toBeTruthy();
            if (!getOpenRouterModelInfo(config.id)) expect(logo).toContain(brand);
        }
        expect(resolveModelBrandLogoUrl(config.id, 'chat', true, { config, isHidden: true })).toBeNull();
    }
});

it('shares only OpenRouter keys and preserves them and URLs across gateway switches and reload', async () => {
    const { ApiConfigManager } = await import('./api.manager');
    let manager = new ApiConfigManager();
    manager.setGlobalApiKey('comfly-global');
    manager.updateConfig(OPENROUTER_GOOGLE_CONFIGS[0].id, { key: 'sk-or-own', savedApiKeyId: undefined });
    for (const platform of ['t8star', 'soonstudio', 'comfly']) {
        manager.switchEndpoint(platform);
        manager = new ApiConfigManager();
        for (const model of OPENROUTER_CHAT_CONFIGS) {
            expect(manager.getConfigById(model.id)?.key).toBe('sk-or-own');
            expect(manager.getEffectiveApiKey(model.id)).toBe('sk-or-own');
            expect(manager.getResolvedModelBaseUrl(model.id)).toBe(OPENROUTER_BASE_URL);
            expect(manager.modelFollowsGlobalBaseUrl(model.id)).toBe(false);
        }
        expect(manager.getConfigById('gemini-3.8-flash')?.key).not.toBe('sk-or-own');
    }
});

it('adds recent production Claude/GPT/Grok models with compact version groups and exact provider IDs', () => {
    const additions = OPENROUTER_CHAT_CONFIGS.filter(model => /^(anthropic|openai|x-ai)\//.test(model.modelName) && !getOpenRouterModelInfo(model.id));
    expect(additions).toHaveLength(38);
    expect(additions.filter(model => model.modelName.startsWith('anthropic/'))).toHaveLength(10);
    expect(additions.filter(model => model.modelName.startsWith('openai/'))).toHaveLength(25);
    expect(additions.filter(model => model.modelName.startsWith('x-ai/'))).toHaveLength(3);
    expect(groupOpenRouterModelVariants([...OPENROUTER_GOOGLE_CONFIGS, ...additions])).toHaveLength(21);
    for (const model of additions) {
        expect(model.id).toBe(`openrouter:${model.modelName}`);
        expect(model.modelName).not.toMatch(/preview|experimental|beta|build|:|codex|image|video|latest/i);
        expect(model.url).toBe(OPENROUTER_BASE_URL);
        expect(resolveCustomChatProtocol(model, 'responses')).toBe('chat');
        expect(getReasoningEffortOptionsForModel(model.id).map(option => option.value)).toEqual(getOpenRouterReasoning(model.id)?.efforts);
        const labels = getReasoningEffortOptionsForModel(model.id).map(option => option.label);
        expect(new Set(labels).size).toBe(labels.length);
        expect(groupOpenRouterModelVariants([model])[0].models[0]).toBe(model);
        for (const effort of getOpenRouterReasoning(model.id)!.efforts) {
            const body = applyReasoningEffortToChatCompletionsBody({ model: model.modelName, temperature: 0.7, top_p: 0.9 }, effort,
                { modelId: model.id, baseUrl: model.url, webSearchEnabled: true });
            expect(body).toMatchObject({ model: model.modelName, reasoning: { effort }, plugins: [{ id: 'web' }] });
            expect(body).not.toHaveProperty('thinking');
            expect(body).not.toHaveProperty('output_config');
            expect(resolveThinkingSendModelName(model.id, model.modelName, effort)).toBe(model.modelName);
            if (model.modelName.startsWith('anthropic/') || model.modelName.startsWith('openai/')) {
                expect(body.temperature).toBeUndefined();
                expect(body.top_p).toBeUndefined();
            } else expect(body.temperature).toBe(0.7);
            expect(body.cache_control).toEqual(model.modelName.startsWith('anthropic/') ? { type: 'ephemeral' } : undefined);
        }
    }
});

it('adds the remaining Claude text models with their own limits, groups and supported reasoning controls', () => {
    const expected = [
        ['opus-4.8', 1000000, 128000, ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
        ['opus-4.7', 1000000, 128000, ['none', 'low', 'medium', 'high', 'xhigh', 'max']],
        ['sonnet-4.6', 1000000, 128000, ['none', 'low', 'medium', 'high', 'max']],
        ['opus-4.6', 1000000, 128000, ['none', 'low', 'medium', 'high', 'max']],
        ['haiku-4.5', 200000, 64000, ['none', 'high']],
    ] as const;
    const models = OPENROUTER_CHAT_CONFIGS.filter(model => model.modelName.startsWith('anthropic/') && getOpenRouterModelInfo(model.id));
    expect(models).toHaveLength(expected.length);
    expect(OPENROUTER_CHAT_CONFIGS.filter(model => model.modelName.startsWith('anthropic/'))).toHaveLength(15);
    for (const [slug, contextWindow, maxOutputTokens, efforts] of expected) {
        const model = models.find(item => item.modelName === `anthropic/claude-${slug}`)!;
        expect(model).toMatchObject({ id: `openrouter:anthropic/claude-${slug}`, type: 'Chat', key: '',
            url: OPENROUTER_BASE_URL, followGlobalBaseUrl: false, chatProtocol: 'chat',
            chatCapabilities: { contextWindow, maxOutputTokens, tools: true } });
        expect(getReasoningEffortOptionsForModel(model.id).map(option => option.value)).toEqual(efforts);
        const toggleOnly = /4\.(5|1)$/.test(slug);
        if (toggleOnly) expect(getReasoningEffortOptionsForModel(model.id).map(option => option.label)).toEqual(['关闭', '开启']);
        for (const effort of efforts) {
            const body = applyReasoningEffortToChatCompletionsBody({ model: model.modelName, max_tokens: 999999, max_completion_tokens: 999999,
                temperature: 0.7, top_p: 0.9, parallel_tool_calls: true }, effort,
                { modelId: model.id, baseUrl: model.url, webSearchEnabled: true });
            expect(body).toMatchObject({ model: model.modelName, max_tokens: maxOutputTokens,
                reasoning: toggleOnly ? { enabled: effort !== 'none' } : { effort },
                plugins: [{ id: 'web' }], cache_control: { type: 'ephemeral' } });
            expect(body.max_completion_tokens).toBe(maxOutputTokens);
            for (const key of ['thinking', 'output_config', 'temperature', 'top_p', 'parallel_tool_calls']) expect(body).not.toHaveProperty(key);
            expect(resolveThinkingSendModelName(model.id, model.modelName, effort)).toBe(model.modelName);
        }
    }
    const rows = groupOpenRouterModelVariants(models);
    expect(rows).toHaveLength(4);
    expect(rows.find(row => row.label === 'Claude 4.6')?.models.map(model => model.modelName)).toEqual(['anthropic/claude-sonnet-4.6', 'anthropic/claude-opus-4.6']);
    expect(rows.find(row => row.label === 'Claude 4.5')?.models).toHaveLength(1);
    expect(filterModelsBySelectedChatChannel(models, 'platform')).toEqual([]);
    expect(filterModelsBySelectedChatChannel(models, 'openrouter')).toEqual(models);
});

it('adds stable text LLMs and real free variants without replacing existing channels or duplicating IDs', () => {
    const additions = OPENROUTER_CHAT_CONFIGS.filter(model => getOpenRouterModelInfo(model.id));
    expect(additions.length).toBeGreaterThan(100);
    expect(new Set(OPENROUTER_CHAT_CONFIGS.map(model => model.id)).size).toBe(OPENROUTER_CHAT_CONFIGS.length);
    for (const vendor of ['deepseek', 'qwen', 'z-ai', 'moonshotai', 'minimax', 'mistralai', 'nvidia', 'meta', 'meta-llama', 'xiaomi', 'tencent', 'stepfun', 'cohere', 'amazon']) {
        expect(additions.some(model => model.modelName.startsWith(`${vendor}/`))).toBe(true);
    }
    for (const model of additions) {
        const info = getOpenRouterModelInfo(model.id)!;
        expect(model.modelName).not.toMatch(/preview|experimental|beta|:batch|content-safety|latest|embedding|image|video/i);
        expect(model.type).toBe('Chat');
        expect(model.chatCapabilities?.tools).toBe(info.parameters.includes('tools'));
        expect(model.chatProtocol).toBe('chat');
        expect(model.url).toBe(OPENROUTER_BASE_URL);
        expect(resolveThinkingSendModelName(model.id, model.modelName, 'max')).toBe(model.modelName);
        if (isFreeOpenRouterModel(model.id)) expect(model.provider).toContain('免费');
    }
    const free = additions.filter(model => isFreeOpenRouterModel(model.id));
    expect(free).toHaveLength(5);
    expect(free.every(model => model.modelName.endsWith(':free') || model.modelName === 'openrouter/free')).toBe(true);
    const rows = groupOpenRouterModelVariants(additions);
    expect(rows.length).toBeLessThan(additions.length);
    for (const row of rows) expect(new Set(row.models.map(model => model.provider)).size).toBe(row.models.length);
    expect(rows.find(row => row.label === 'Nemotron 3 Ultra')?.models.map(model => model.modelName)).toEqual(['nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3-ultra-550b-a55b:free']);
});

it('uses only catalog reasoning controls and supported parameters, including free models with smaller limits', () => {
    const cases = [
        ['deepseek/deepseek-v4.1-flash', 'max', { effort: 'max' }],
        ['qwen/qwen3.8-flash', 'high', { enabled: true }],
        ['qwen/qwen3.8-flash', 'none', { enabled: false }],
        ['nvidia/nemotron-3-ultra-550b-a55b:free', 'max', { effort: 'high' }],
        ['liquid/lfm-2.5-24b-a2b', 'none', undefined],
        ['microsoft/phi-4', 'max', undefined],
        ['openrouter/free', 'max', undefined],
        ['sakana/fugu-max', 'max', { effort: 'max' }],
    ] as const;
    for (const [modelName, effort, reasoning] of cases) {
        const body = applyReasoningEffortToChatCompletionsBody({ model: modelName, temperature: 0.7, top_p: 0.9, max_tokens: 999999, parallel_tool_calls: true }, effort,
            { modelId: `openrouter:${modelName}`, baseUrl: OPENROUTER_BASE_URL, webSearchEnabled: false });
        expect(body.model).toBe(modelName);
        expect(body.reasoning).toEqual(reasoning);
        expect(body.plugins).toBeUndefined();
        expect(body.parallel_tool_calls).toBeUndefined();
        const info = getOpenRouterModelInfo(modelName)!;
        if (!info.parameters.includes('max_tokens')) expect(body.max_tokens).toBeUndefined();
        else if (info.maxOutputTokens) expect(body.max_tokens).toBeLessThanOrEqual(info.maxOutputTokens);
        if (!info.parameters.includes('top_p')) expect(body.top_p).toBeUndefined();
    }
    expect(getReasoningEffortOptionsForModel('openrouter:qwen/qwen3.8-flash').map(option => option.label)).toEqual(['关闭', '开启']);
    expect(getReasoningEffortOptionsForModel('openrouter:liquid/lfm-2.5-24b-a2b')).toEqual([]);
    expect(getReasoningEffortOptionsForModel('openrouter:microsoft/phi-4')).toEqual([]);
    expect(usesMimoOfficialThinking('openrouter:xiaomi/mimo-v2.6-pro', 'xiaomi/mimo-v2.6-pro', OPENROUTER_BASE_URL)).toBe(false);
    expect(usesMimoOfficialThinking(undefined, 'xiaomi/mimo-v2.6-pro', OPENROUTER_BASE_URL)).toBe(false);
});

it.each([false, true])('new models inherit only the saved OpenRouter connection during upgrade (deleted=%s)', async deleted => {
    const { ApiConfigManager } = await import('./api.manager');
    store.set(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify([{ id: 'or-key', key: 'sk-or-saved', label: 'OpenRouter' }]));
    store.set('qiaodoumayi_api_configs', JSON.stringify(OPENROUTER_GOOGLE_CONFIGS.map(model => ({ ...model, key: 'stale-inline', savedApiKeyId: 'or-key' }))));
    if (deleted) store.set(DELETED_API_KEY_IDS_STORAGE_KEY, JSON.stringify(['or-key']));
    let manager = new ApiConfigManager();
    manager.setGlobalApiKey('comfly-global');
    manager.switchEndpoint('t8star');
    manager = new ApiConfigManager();
    for (const model of OPENROUTER_CHAT_CONFIGS.filter(model => !model.modelName.startsWith('google/'))) {
        expect(manager.getEffectiveApiKey(model.id)).toBe(deleted ? '' : 'sk-or-saved');
        expect(manager.getResolvedModelBaseUrl(model.id)).toBe(OPENROUTER_BASE_URL);
    }
});

it.each(OPENROUTER_GOOGLE_CONFIGS)('sends the exact OpenRouter slug for $modelName at every effort', model => {
    const options = getReasoningEffortOptionsForModel(model.id, model.modelName);
    const canDisable = /gemini-3\.1-flash-lite|gemini-3-flash-preview$/.test(model.modelName);
    const hasMinimal = canDisable || /gemini-3\.[56]-/.test(model.modelName);
    expect(options.map(option => option.value)).toEqual([...(canDisable ? ['none'] : []), ...(hasMinimal ? ['minimal'] : []), 'low', 'medium', 'high']);
    for (const { value: effort } of options) {
        const reasoning = { reasoning: { effort } };
        expect(resolveThinkingSendModelName(model.id, model.modelName, effort)).toBe(model.modelName);
        expect(applyReasoningEffortToChatCompletionsBody({ model: model.modelName }, effort, { baseUrl: model.url, modelId: model.id }))
            .toEqual({ model: model.modelName, stream: true, ...reasoning });
        expect(buildResponsesBody({ modelName: model.modelName, baseUrl: model.url, input: [], reasoningEffort: effort }))
            .toEqual({ model: model.modelName, input: [], ...reasoning });
    }
});

it('normalizes unsupported reasoning levels without rewriting the provider model', () => {
    const model = 'google/gemini-3.8-flash';
    for (const [input, expected] of [['none', 'medium'], ['minimal', 'medium'], ['max', 'high'], ['ultra', 'high']] as const) {
        expect(applyReasoningEffortToChatCompletionsBody({ model }, input, { baseUrl: OPENROUTER_BASE_URL }))
            .toEqual({ model, stream: true, reasoning: { effort: expected } });
    }
});

it('groups only known OpenRouter variants of the same version without changing IDs, order or configurations', () => {
    const unrelated = [{ id: 'gemini-3.1-pro-preview' }, { id: 'custom:gemini-3.1-pro-preview' }];
    const rows = groupOpenRouterModelVariants([...OPENROUTER_GOOGLE_CONFIGS, ...unrelated]);
    expect(rows).toHaveLength(9);
    expect(rows.find(row => row.label === 'Gemini 3.1')?.models.map(model => model.id)).toEqual([
        'openrouter:google/gemini-3.1-pro-preview', 'openrouter:google/gemini-3.1-pro-preview-customtools',
        'openrouter:google/gemini-3.1-flash-lite', 'openrouter:google/gemini-3.1-flash-lite-preview',
    ]);
    expect(rows.find(row => row.label === 'Gemini 3.5')?.models).toHaveLength(2);
    expect(rows.find(row => row.label === 'Gemini 3')?.models).toHaveLength(1);
    expect(rows.flatMap(row => row.models)).toEqual([...OPENROUTER_GOOGLE_CONFIGS, ...unrelated]);
    const filtered = groupOpenRouterModelVariants(OPENROUTER_GOOGLE_CONFIGS.filter(model => model.id.endsWith('/gemini-3.1-flash-lite')));
    expect(filtered).toHaveLength(1);
    expect(filtered[0].models).toHaveLength(1);
});

it('adds Claude Opus 5.6 and Sonnet 5.6 under the Claude 5.6 OpenRouter group with mandatory adaptive reasoning', () => {
    const models = [
        OPENROUTER_CHAT_CONFIGS.find(item => item.id === 'openrouter:anthropic/claude-opus-5.6')!,
        OPENROUTER_CHAT_CONFIGS.find(item => item.id === 'openrouter:anthropic/claude-sonnet-5.6')!,
    ];
    for (const model of models) {
        expect(model).toMatchObject({
            type: 'Chat',
            url: OPENROUTER_BASE_URL,
            followGlobalBaseUrl: false,
            chatProtocol: 'chat',
            chatCapabilities: { contextWindow: 1000000, maxOutputTokens: 128000, tools: true },
        });
        expect(getOpenRouterReasoning(model.id)).toEqual({
            efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
            defaultEffort: 'medium',
            mandatory: true,
        });
        expect(applyReasoningEffortToChatCompletionsBody(
            { model: model.modelName, temperature: 0.7, top_p: 0.9 },
            'none',
            { modelId: model.id, baseUrl: model.url },
        )).toEqual({
            model: model.modelName,
            stream: true,
            reasoning: { effort: 'medium' },
            cache_control: { type: 'ephemeral' },
        });
    }
    const grouped = groupOpenRouterModelVariants(models);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].label).toBe('Claude 5.6');
    expect(grouped[0].models.map(item => item.modelName)).toEqual([
        'anthropic/claude-opus-5.6',
        'anthropic/claude-sonnet-5.6',
    ]);
});
