import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../features/apiAccess/nativeChatTransport', () => ({ fetchNativeChatOrCompatible: vi.fn() }));
import { fetchNativeChatOrCompatible } from '../../features/apiAccess/nativeChatTransport';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';

const detail = { type: 'reasoning.encrypted', id: 'r1', index: 0, data: 'provider-signature', format: 'google-gemini-v1' };
const usage = { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 100 }, cost: 0.001 };
const base = { baseUrl: 'https://openrouter.ai/api', apiKey: 'sk-or-fixture', modelName: 'google/gemini-3.1-flash-lite',
    userText: '你好', reasoningEffort: 'none' as const, webSearchEnabled: true };
const claudeCases = [
    ['anthropic/claude-opus-4.8', 'xhigh', { effort: 'xhigh' }],
    ['anthropic/claude-opus-4.7', 'max', { effort: 'max' }],
    ['anthropic/claude-sonnet-4.6', 'max', { effort: 'max' }],
    ['anthropic/claude-opus-4.6', 'high', { effort: 'high' }],
    ['anthropic/claude-haiku-4.5', 'none', { enabled: false }],
] as const;
const response = (message: object) => new Response(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }], usage }), { headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
    const store = new Map<string, string>();
    const localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) };
    const events = new EventTarget();
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', { localStorage, setTimeout, clearTimeout, dispatchEvent: events.dispatchEvent.bind(events),
        addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
    vi.mocked(fetchNativeChatOrCompatible).mockReset();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('keeps OpenRouter reasoning blocks during Skill tool repair and reports actual platform usage', async () => {
    const { runSkillCreatorAgentLoop } = await import('../../services/skillCreatorAgent.service');
    vi.mocked(fetchNativeChatOrCompatible)
        .mockResolvedValueOnce(response({ content: null, reasoning_details: [detail], tool_calls: [{ id: 'write1', type: 'function', function: { name: 'write_skill', arguments: '{}' } }] }))
        .mockResolvedValueOnce(response({ content: '你好' }));
    const onOpenRouterInfo = vi.fn();
    expect((await runSkillCreatorAgentLoop({ ...base, onOpenRouterInfo })).content).toBe('你好');
    const requests = vi.mocked(fetchNativeChatOrCompatible).mock.calls;
    expect(requests).toHaveLength(2);
    const body = JSON.parse(String(requests[1][1].body));
    expect(body.messages.find((message: any) => message.role === 'assistant').reasoning_details).toEqual([detail]);
    expect(body.reasoning).toEqual({ effort: 'none' });
    expect(body.plugins).toEqual([{ id: 'web' }]);
    expect(onOpenRouterInfo).toHaveBeenLastCalledWith(expect.objectContaining({ usage: expect.objectContaining({ cachedInputTokens: 800, cacheWriteTokens: 100, cost: 0.001 }) }));
});

it.each([
    ['google/gemini-3.1-flash-lite', 'none', { effort: 'none' }], ['anthropic/claude-opus-5.5', 'max', { effort: 'max' }],
    ['openai/gpt-6.1-sol-pro', 'max', { effort: 'max' }], ['x-ai/grok-4.7', 'xhigh', { effort: 'xhigh' }],
    ...claudeCases,
] as const)('Harness preserves opaque context, reasoning and web plugin for %s', async (modelName, effort, reasoning) => {
    const { runLocalSkillAgentLoop } = await import('../../services/localSkillAgent.service');
    vi.mocked(fetchNativeChatOrCompatible).mockResolvedValueOnce(response({ content: '你好' }));
    const onOpenRouterInfo = vi.fn();
    const result = await runLocalSkillAgentLoop({ ...base, modelName, reasoningEffort: effort, coding: true, preset: 'minimal', permission: 'full', rootPath: 'C:/fixture', historyMessages: [],
        apiProtocol: 'responses', apiHistory: [
            { role: 'assistant', content: null, reasoning_details: [detail], tool_calls: [{ id: 'read1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }] },
            { role: 'tool', tool_call_id: 'read1', content: 'fixture text' },
        ], callbacks: { onStatus: () => {}, onToolStep: () => {}, onTextUpdate: () => {}, onOpenRouterInfo } });
    expect(result.content).toBe('你好');
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const body = JSON.parse(String(init.body));
    expect(body.messages.find((message: any) => message.role === 'assistant').reasoning_details).toEqual([detail]);
    expect(body.model).toBe(modelName);
    expect(body.reasoning).toEqual(reasoning);
    expect(body.plugins).toEqual([{ id: 'web' }]);
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer sk-or-fixture');
    if (modelName.startsWith('anthropic/')) expect(body.cache_control).toEqual({ type: 'ephemeral' });
    expect(body.thinking).toBeUndefined();
    expect(onOpenRouterInfo).toHaveBeenCalledWith(expect.objectContaining({ usage: expect.objectContaining({ cachedInputTokens: 800, cacheWriteTokens: 100 }) }));
});

it.each([
    ['xiaomi/mimo-v2.6-pro', { enabled: true }],
    ['nvidia/nemotron-3.5-super-vl:free', { enabled: true }],
    ['nvidia/nemotron-3-ultra-550b-a55b:free', { effort: 'high' }],
    ['liquid/lfm-2.5-24b-a2b', undefined],
    ['openrouter/free', undefined],
] as const)('Harness sends %s with OpenRouter auth and capability-specific options', async (modelName, reasoning) => {
    const { runLocalSkillAgentLoop } = await import('../../services/localSkillAgent.service');
    const { OPENROUTER_CHAT_CONFIGS } = await import('../../config/openRouterModels');
    const config = OPENROUTER_CHAT_CONFIGS.find(model => model.modelName === modelName)!;
    vi.mocked(fetchNativeChatOrCompatible).mockResolvedValueOnce(response({ content: '你好' }));
    await runLocalSkillAgentLoop({ ...base, modelName, modelCapabilities: config.chatCapabilities, reasoningEffort: 'max', coding: true, preset: 'minimal', permission: 'full', rootPath: 'C:/fixture', historyMessages: [], apiProtocol: 'responses',
        callbacks: { onStatus: () => {}, onToolStep: () => {}, onTextUpdate: () => {} } });
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer sk-or-fixture');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(modelName);
    expect(body.reasoning).toEqual(reasoning);
    expect(body.thinking).toBeUndefined();
    expect(body.plugins).toEqual([{ id: 'web' }]);
    expect(body.tools.some((tool: any) => tool.type === 'function')).toBe(true);
    expect(body.tools.some((tool: any) => tool.type === 'web_search')).toBe(false);
});

it.each([
    [base.modelName, 'none', { effort: 'none' }], ...claudeCases,
] as const)('canvas Chat Agent uses OpenRouter reasoning, web and cache usage with a stale Responses preference for %s', async (modelName, reasoningEffort, reasoning) => {
    const { runCanvasChatAgentLoop } = await import('../../services/canvasChatAgent.service');
    vi.mocked(fetchNativeChatOrCompatible).mockResolvedValueOnce(response({ content: '你好' }));
    const onOpenRouterInfo = vi.fn();
    await runCanvasChatAgentLoop({ ...base, modelName, reasoningEffort, apiProtocol: 'responses', historyMessages: [], historyLimit: 20,
        genPrefs: { auto: false, mediaType: 'image' }, bridge: {
            getCapabilities: buildCanvasAgentCapabilities,
            getState: () => ({ ok: true, version: 1, projectId: 'fixture', projectName: 'Fixture', updatedAt: 1, view: { zoom: 1, centerX: 0, centerY: 0 },
                selectedNodeId: null, selectedNodeIds: [], nodes: [], connections: [], visibleModels: [], availableWorkflows: [],
                projectIntelligence: { projectId: 'fixture', currentPhase: { id: 'intake', label: '', reason: '' }, milestones: [], memories: [], lineage: [], assetAnchors: [], versionGroups: [],
                    integrity: { generatedOutputCount: 0, indexedOutputCount: 0, unindexedOutputNodeIds: [], multipleCanonicalNodeIds: [], genericNameNodeIds: [], orphanReferenceNodeIds: [],
                        technicalIdNameNodeIds: [], namingSuggestions: [], encodingAnomalyNodeIds: [], multiReferenceOutputNodeIds: [] }, qualityChecks: [], nextStep: '', risks: [] } }),
            executeAction: vi.fn(),
        }, callbacks: { onStatus: () => {}, onToolStep: () => {}, onTextUpdate: () => {}, onOpenRouterInfo } });
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ model: modelName, reasoning, plugins: [{ id: 'web' }] });
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer sk-or-fixture');
    if (modelName.startsWith('anthropic/')) expect(body.cache_control).toEqual({ type: 'ephemeral' });
    expect(body.thinking).toBeUndefined();
    expect(onOpenRouterInfo).toHaveBeenCalledWith(expect.objectContaining({ usage: expect.objectContaining({ cachedInputTokens: 800, cacheWriteTokens: 100 }) }));
});

it('Harness Soon OpenRouter uses the documented chat completions request', async () => {
    const { setOpenRouterSendPlatform } = await import('../openRouterSoon');
    const { runLocalSkillAgentLoop } = await import('../../services/localSkillAgent.service');
    setOpenRouterSendPlatform('soon');
    vi.mocked(fetchNativeChatOrCompatible).mockResolvedValueOnce(response({ content: '你好' }));
    await runLocalSkillAgentLoop({
        ...base,
        baseUrl: 'https://api.soonstudio.ai',
        apiKey: 'sk-soon_fixture',
        modelId: 'openrouter:anthropic/claude-opus-5.5',
        modelName: 'anthropic/claude-opus-5.5',
        apiProtocol: 'responses',
        coding: true,
        preset: 'minimal',
        permission: 'full',
        rootPath: 'C:/fixture',
        historyMessages: [],
        callbacks: { onStatus: () => {}, onToolStep: () => {}, onTextUpdate: () => {} },
    });
    const [url, init] = vi.mocked(fetchNativeChatOrCompatible).mock.calls[0];
    expect(url).toBe('https://api.soonstudio.ai/openrouter/v1/chat/completions');
    const headers = new Headers(init.headers);
    expect(headers.get('x-studio-channel-group')).toBe('openrouter');
    expect(headers.get('x-studio-request-model')).toBe('anthropic/claude-opus-5.5');
    expect(headers.get('authorization')).toBe('Bearer sk-soon_fixture');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('anthropic/claude-opus-5.5');
    expect(body.stream).toBe(true);
    expect(body.group).toBeUndefined();
    expect(body.plugins).toBeUndefined();
    expect(body.tools.some((tool: { type?: string }) => tool.type === 'function')).toBe(true);
});
