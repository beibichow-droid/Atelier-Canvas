import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../features/apiAccess/nativeChatTransport', () => ({ fetchNativeChatOrCompatible: vi.fn() }));
import { fetchNativeChatOrCompatible } from '../../features/apiAccess/nativeChatTransport';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';

const base = { baseUrl: 'https://api.openai.com', apiKey: 'official-fixture', modelName: 'gpt-5.5-pro',
    userText: '你好', reasoningEffort: 'max' as const, webSearchEnabled: true };
beforeEach(() => {
    const store = new Map<string, string>();
    const localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key) };
    const events = new EventTarget();
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', { localStorage, setTimeout, clearTimeout, dispatchEvent: events.dispatchEvent.bind(events),
        addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
    vi.mocked(fetchNativeChatOrCompatible).mockReset().mockImplementation(async () => new Response(JSON.stringify({ id: 'resp_fixture', status: 'completed',
        output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '你好' }] }],
        usage: { input_tokens: 100, output_tokens: 20 } }), { headers: { 'Content-Type': 'application/json' } }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each(['harness', 'canvas', 'skill'] as const)('uses official Responses tools and parses the %s reply', async mode => {
    if (mode === 'harness') {
        const { runLocalSkillAgentLoop } = await import('../../services/localSkillAgent.service');
        const result = await runLocalSkillAgentLoop({ ...base, modelId: 'openai:gpt-5.5-pro', apiProtocol: 'chat', coding: true,
            preset: 'minimal', permission: 'full', rootPath: 'C:/fixture', historyMessages: [],
            callbacks: { onStatus: () => {}, onToolStep: () => {}, onTextUpdate: () => {} } });
        expect(result.content).toBe('你好');
    } else if (mode === 'canvas') {
        const { runCanvasChatAgentLoop } = await import('../../services/canvasChatAgent.service');
        const result = await runCanvasChatAgentLoop({ ...base, apiProtocol: 'chat', historyMessages: [], historyLimit: 20,
            genPrefs: { auto: false, mediaType: 'image' }, bridge: { getCapabilities: buildCanvasAgentCapabilities,
                getState: vi.fn().mockReturnValue({ ok: true, version: 1, projectId: 'fixture', projectName: 'Fixture', updatedAt: 1,
                    view: { zoom: 1, centerX: 0, centerY: 0 }, selectedNodeId: null, selectedNodeIds: [], nodes: [], connections: [], visibleModels: [], availableWorkflows: [],
                    projectIntelligence: { projectId: 'fixture', currentPhase: { id: 'intake', label: '', reason: '' }, milestones: [], memories: [], lineage: [], assetAnchors: [], versionGroups: [],
                        integrity: { generatedOutputCount: 0, indexedOutputCount: 0, unindexedOutputNodeIds: [], multipleCanonicalNodeIds: [], genericNameNodeIds: [], orphanReferenceNodeIds: [],
                            technicalIdNameNodeIds: [], namingSuggestions: [], encodingAnomalyNodeIds: [], multiReferenceOutputNodeIds: [] }, qualityChecks: [], nextStep: '', risks: [] } }),
                executeAction: vi.fn() }, callbacks: { onStatus: () => {}, onToolStep: () => {}, onTextUpdate: () => {} } });
        expect(result.content).toBe('你好');
    } else {
        const { runSkillCreatorAgentLoop } = await import('../../services/skillCreatorAgent.service');
        expect((await runSkillCreatorAgentLoop(base)).content).toBe('你好');
    }
    expect(vi.mocked(fetchNativeChatOrCompatible)).toHaveBeenCalled();
    for (const [url, init] of vi.mocked(fetchNativeChatOrCompatible).mock.calls) {
        expect(url).toBe('https://api.openai.com/v1/responses');
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer official-fixture');
        const body = JSON.parse(String(init.body));
        expect(body).toMatchObject({ model: 'gpt-5.5-pro', reasoning: { effort: 'xhigh' } });
        expect(body.temperature).toBeUndefined();
        expect(body.tools.some((tool: { type: string }) => tool.type.startsWith('web_search'))).toBe(true);
        expect(body.tools.filter((tool: { type: string }) => tool.type === 'function').every((tool: { strict: boolean }) => tool.strict === false)).toBe(true);
    }
});
