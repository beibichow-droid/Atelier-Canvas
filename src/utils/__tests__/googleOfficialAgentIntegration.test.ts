import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import { GOOGLE_OFFICIAL_BASE_URL } from '../../config/googleOfficialModels';
import { postAgentChatRequest, readAgentChatStream } from '../agentChatStream';

const proxyCalls: Array<{ url: string; init: RequestInit; streaming: boolean }> = [];

vi.mock('../tauriProxy', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../tauriProxy')>()),
    fetchWithTauriProxy: vi.fn(async (url: string, init: RequestInit = {}) => {
        proxyCalls.push({ url, init, streaming: false });
        return new Response(
            JSON.stringify({
                candidates: [
                    {
                        content: {
                            parts: [
                                { thought: true, text: '思考过程' },
                                { text: '你好，来自 Google 官方直连' },
                            ],
                        },
                        finishReason: 'STOP',
                    },
                ],
                usageMetadata: {
                    promptTokenCount: 120,
                    candidatesTokenCount: 18,
                    thoughtsTokenCount: 32,
                },
            }),
            { headers: { 'Content-Type': 'application/json' } },
        );
    }),
    fetchStreamingWithTauriProxy: vi.fn(async (url: string, init: RequestInit = {}) => {
        proxyCalls.push({ url, init, streaming: true });
        const events = [
            {
                candidates: [
                    {
                        content: {
                            parts: [{ thought: true, text: '思考过程' }],
                        },
                    },
                ],
            },
            {
                candidates: [
                    {
                        content: {
                            parts: [{ text: '你好，来自 Google 官方直连' }],
                        },
                        finishReason: 'STOP',
                    },
                ],
                usageMetadata: {
                    promptTokenCount: 120,
                    candidatesTokenCount: 18,
                    thoughtsTokenCount: 32,
                },
            },
        ];
        const sse = events.map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join('');
        return new Response(sse, { headers: { 'Content-Type': 'text/event-stream' } });
    }),
}));

beforeEach(() => {
    proxyCalls.length = 0;
    const store = new Map<string, string>();
    const localStorage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
    };
    const events = new EventTarget();
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('window', {
        localStorage,
        setTimeout,
        clearTimeout,
        dispatchEvent: events.dispatchEvent.bind(events),
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
    });
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('streams Google official Chat with x-goog-api-key, native thinkingLevel, Google Search grounding, and JSON mode', async () => {
    const response = await postAgentChatRequest({
        format: 'openai',
        apiProtocol: 'chat',
        baseUrl: GOOGLE_OFFICIAL_BASE_URL,
        apiKey: 'AIzaSyTestOfficialKey',
        modelId: 'google:gemini-4-helium',
        modelName: 'gemini-helium',
        messages: [{ role: 'user', content: '查询最新动态并输出 JSON' }],
        stream: true,
        reasoningEffort: 'minimal',
        webSearchEnabled: true,
        jsonOutput: true,
    });
    const deltas: string[] = [];
    const reasonings: string[] = [];
    const text = await readAgentChatStream({
        response,
        format: 'openai',
        onDelta: (t) => deltas.push(t),
        onReasoningText: (r) => reasonings.push(r),
    });

    expect(text).toBe('你好，来自 Google 官方直连');
    expect(reasonings).toContain('思考过程');
    expect(proxyCalls).toHaveLength(1);
    expect(proxyCalls[0].streaming).toBe(true);
    expect(proxyCalls[0].url).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-helium:streamGenerateContent?alt=sse',
    );
    const headers = new Headers(proxyCalls[0].init.headers);
    expect(headers.get('x-goog-api-key')).toBe('AIzaSyTestOfficialKey');
    expect(headers.get('authorization')).toBeNull();
    const payload = JSON.parse(String(proxyCalls[0].init.body));
    expect(payload.generationConfig).toMatchObject({
        responseMimeType: 'application/json',
        thinkingConfig: {
            thinkingLevel: 'MINIMAL',
            includeThoughts: true,
        },
    });
    expect(payload.tools).toEqual([{ google_search: {} }]);
});

it.each(['harness', 'canvas', 'skill'] as const)(
    'routes %s agent loop directly to Google official v1beta Gemini endpoint with functionDeclarations',
    async (mode) => {
        const base = {
            baseUrl: GOOGLE_OFFICIAL_BASE_URL,
            apiKey: 'AIzaSyAgentOfficialKey',
            modelName: 'gemini-3.8-flash',
            userText: '你好',
            reasoningEffort: 'xhigh' as const,
            webSearchEnabled: true,
        };
        if (mode === 'harness') {
            const { runLocalSkillAgentLoop } = await import('../../services/localSkillAgent.service');
            const result = await runLocalSkillAgentLoop({
                ...base,
                modelId: 'google:gemini-3.8-flash',
                apiProtocol: 'responses',
                coding: true,
                preset: 'minimal',
                permission: 'full',
                rootPath: 'C:/fixture',
                historyMessages: [],
                callbacks: { onStatus: () => {}, onToolStep: () => {}, onTextUpdate: () => {} },
            });
            expect(result.content).toBe('你好，来自 Google 官方直连');
        } else if (mode === 'canvas') {
            const { runCanvasChatAgentLoop } = await import('../../services/canvasChatAgent.service');
            const result = await runCanvasChatAgentLoop({
                ...base,
                apiProtocol: 'responses',
                historyMessages: [],
                historyLimit: 20,
                genPrefs: { auto: false, mediaType: 'image' },
                bridge: {
                    getCapabilities: buildCanvasAgentCapabilities,
                    getState: vi.fn().mockReturnValue({
                        ok: true,
                        version: 1,
                        projectId: 'fixture',
                        projectName: 'Fixture',
                        updatedAt: 1,
                        view: { zoom: 1, centerX: 0, centerY: 0 },
                        selectedNodeId: null,
                        selectedNodeIds: [],
                        nodes: [],
                        connections: [],
                        visibleModels: [],
                        availableWorkflows: [],
                        projectIntelligence: {
                            projectId: 'fixture',
                            currentPhase: { id: 'intake', label: '', reason: '' },
                            milestones: [],
                            memories: [],
                            lineage: [],
                            assetAnchors: [],
                            versionGroups: [],
                            integrity: {
                                generatedOutputCount: 0,
                                indexedOutputCount: 0,
                                unindexedOutputNodeIds: [],
                                multipleCanonicalNodeIds: [],
                                genericNameNodeIds: [],
                                orphanReferenceNodeIds: [],
                                technicalIdNameNodeIds: [],
                                namingSuggestions: [],
                                encodingAnomalyNodeIds: [],
                                multiReferenceOutputNodeIds: [],
                            },
                            qualityChecks: [],
                            nextStep: '',
                            risks: [],
                        },
                    }),
                    executeAction: vi.fn(),
                },
                callbacks: { onStatus: () => {}, onToolStep: () => {}, onTextUpdate: () => {} },
            });
            expect(result.content).toBe('你好，来自 Google 官方直连');
        } else {
            const { runSkillCreatorAgentLoop } = await import('../../services/skillCreatorAgent.service');
            const result = await runSkillCreatorAgentLoop(base);
            expect(result.content).toBe('你好，来自 Google 官方直连');
        }

        expect(proxyCalls.length).toBeGreaterThan(0);
        for (const call of proxyCalls) {
            expect(call.url).toMatch(
                /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.8-flash:(?:streamGenerateContent\?alt=sse|generateContent)$/,
            );
            const headers = new Headers(call.init.headers);
            expect(headers.get('x-goog-api-key')).toBe('AIzaSyAgentOfficialKey');
            expect(headers.get('authorization')).toBeNull();
            const payload = JSON.parse(String(call.init.body));
            expect(payload.generationConfig.thinkingConfig).toEqual({
                thinkingLevel: 'HIGH',
                includeThoughts: true,
            });
            expect(Array.isArray(payload.tools?.[0]?.functionDeclarations)).toBe(true);
        }
    },
);
