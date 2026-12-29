import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ELEMENT_X_GAP } from '../../utils/canvasAgentTaskShape';
import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentControllerBindings } from '../canvasAgent/canvasAgentControllerBindings';
import { createCanvasAgentController } from '../canvasAgent/canvasAgentController';
import { executeCanvasAgentCommand } from '../canvasAgent/canvasAgentCommandExecutor';
import { prepareCanvasAgentAction } from '../canvasAgent/canvasAgentActionPreparation';
import { flushCanvasAgentDeferredDocumentCommits } from '../canvasAgent/canvasAgentDocumentFlush';
import { resetCanvasAgentWriteForTests } from '../canvasAgent/canvasAgentWriteLock';
import { createCanvasAgentAutoLayoutState } from '../../utils/canvasAgentAutoLayout';
import { buildCanvasAgentPlatformGroupsCapability } from '../../utils/canvasAgentPlatformGroups';
import { bridgeTestRuntime } from './canvasBridgeTestRuntime';
import { executeCanvasBridgeRequest } from '../canvasAgent/canvasBridgeExecution';
import { createCanvasAgentSnapshotReader } from '../canvasAgent/canvasAgentSnapshotReader';
import { resetProductionRunCheckpointsForTests, saveProductionRunCheckpoint, upsertProductionActionReceipt, lookupSucceededReceiptResult } from '../../utils/productionRunCheckpoint';
import * as imageBridge from '../../utils/codexImageBridge';
import * as proxy from '../../utils/tauriProxy';
import * as visionMedia from '../../utils/agentAliyunOssMedia';
import * as codexCompletion from '../../services/codexAgentCompletion';
import { runCanvasChatAgentLoop } from '../../services/canvasChatAgent.service';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import { createProductionGenerationDispatch } from '../generation/productionGenerationDispatch';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { publishProductionRun } from '../../stores/productionRunStore';
import { registerProductionJobDispatcher, resetProductionQueueForTests, getProductionQueueState, setProductionQueueMaxConcurrent } from '../../stores/productionJobQueueStore';
import { outputTestRuntime } from './productionOutputTestRuntime';
import * as productionPermission from '../../utils/canvasProductionPermission';
import { canvasAgentImageRevision } from '../../utils/canvasAgentImageDesign';
import { buildChatAgentContextLog } from '../../utils/chatAgentContextLog';
import { getProjectMemoryState, resetProjectMemoryStoreForTests } from '../../stores/projectMemoryStore';
import { saveProjectMemoryFeedback } from '../projectMemory/projectMemoryFeedback';

const testRuntime = vi.hoisted(() => ({
    interacting: false,
    dispatcher: false,
    realQueue: false,
    idle: [] as Array<() => void>,
    enqueue: vi.fn(() => ({ status: 'queued' })),
}));
vi.mock('../../utils/canvasDragState', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../utils/canvasDragState')>(),
    isCanvasViewInteracting: () => testRuntime.interacting,
    deferCanvasReactUpdateUntilIdle: (commit: () => void) => { testRuntime.idle.push(commit); },
}));
vi.mock('../../stores/productionJobQueueStore', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../stores/productionJobQueueStore')>();
    return { ...actual,
        tryEnqueueActiveProductionGeneration: (...args: Parameters<typeof actual.tryEnqueueActiveProductionGeneration>) =>
            testRuntime.realQueue ? actual.tryEnqueueActiveProductionGeneration(...args) : testRuntime.enqueue(),
        hasProductionJobDispatcher: () => testRuntime.realQueue ? actual.hasProductionJobDispatcher() : testRuntime.dispatcher,
    };
});

function setup() {
    let renderedNodes: CanvasNode[] = [];
    let renderedConnections: Connection[] = [];
    let sequence = 0;
    const bindings: CanvasAgentControllerBindings = {
        document: {
            nodesRef: { current: [] }, connectionsRef: { current: [] },
            deferredNodeCommitQueuedRef: { current: false }, deferredConnectionCommitQueuedRef: { current: false },
            setNodes: vi.fn((value) => { renderedNodes = typeof value === 'function' ? value(renderedNodes) : value; }),
            setConnections: vi.fn((value) => { renderedConnections = typeof value === 'function' ? value(renderedConnections) : value; }),
            generateId: () => 'id-' + ++sequence,
            deleteNodes: vi.fn(() => true), preserveHistoryBeforeDeletion: vi.fn(),
        },
        viewport: {
            canvasRef: { current: { getBoundingClientRect: () => ({ width: 1000, height: 600 }) } as HTMLDivElement },
            viewRef: { current: { x: 100, y: 50, zoom: 2 } }, selectedNodeIdRef: { current: null },
            commitView: vi.fn(), selectNode: vi.fn(), selectNodes: vi.fn(),
        },
        session: {
            preferencesRef: { current: { auto: true, mediaType: 'image' } },
            platformGroupsRef: { current: buildCanvasAgentPlatformGroupsCapability([], null) },
            redesignGateRef: { current: false }, forceNewRef: { current: false },
            createdNodeIdsRef: { current: new Set() }, layoutRef: { current: createCanvasAgentAutoLayoutState() },
            imageAssetsRef: { current: [] }, imageAssetCursorRef: { current: 0 },
        },
        production: {
            dispatchRef: { current: new Set() }, historyRef: { current: [] },
            generate: vi.fn(() => Promise.resolve()), executeNode: vi.fn(),
        },
        flushStateRef: { current: vi.fn() },
    };
    const latest = { current: bindings };
    const scheduleFlush = vi.fn();
    const flushDocument = () => flushCanvasAgentDeferredDocumentCommits({
        ...latest.current.document,
        isInteracting: () => testRuntime.interacting,
        deferUntilIdle: (commit) => { testRuntime.idle.push(commit); },
    });
    const execute = createCanvasAgentController({
        prepare: (message) => {
            const { document, session } = latest.current;
            return prepareCanvasAgentAction(message, {
                nodes: document.nodesRef.current, connections: document.connectionsRef.current,
                preferences: session.preferencesRef.current, platformGroups: session.platformGroupsRef.current,
                redesignGate: session.redesignGateRef.current, warn: vi.fn(),
            });
        },
        getNodes: () => latest.current.document.nodesRef.current,
        executeCommand: (action, payload, options) => executeCanvasAgentCommand(action, payload, latest.current, options),
        scheduleFlush,
        flushDocument,
    });
    return { bindings, latest, execute, scheduleFlush };
}

const assets = [1, 2, 3, 4].map((i) => ({ assetId: `asset-${i}`, name: `图${i}` }));
const imagePayload = (i: number) => ({
    taskKey: `poster-${i}`, nodeName: '海报1',
    prompt: `参考图1的印刷海报风格，参考图${i}中的精灵独立站在画面中央，标题“这岛有幻兽”，不要混入其他角色。`,
    references: [{ refId: 'R1', use: 'style' }, { refId: `R${i}`, use: 'subject' }],
});

describe('complete image action through real controller and bridge', () => {
    beforeEach(() => {
        resetProjectMemoryStoreForTests();
        resetCanvasAgentWriteForTests();
        resetProductionRunCheckpointsForTests();
        testRuntime.interacting = false;
        testRuntime.dispatcher = false;
        testRuntime.realQueue = false;
        testRuntime.idle.length = 0;
        testRuntime.enqueue.mockClear();
        vi.spyOn(imageBridge, 'resolveCanvasAgentInputImagePayload').mockImplementation(async (payload) => ({
            content: `https://example.com/${payload.assetId}.png`,
            settings: { _assetId: payload.assetId }, _contentAssetId: String(payload.assetId),
        }));
    });
    afterEach(() => { publishProductionRun(null); resetProductionQueueForTests(); resetProjectMemoryStoreForTests(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

    it.each([
        '请给台灯产品摄影方案。只给一段文字，不要生成图片。',
        '请给四种台灯产品摄影方案。只给文字方案，不要生成图片。',
    ])('finishes text-only advice without trying to submit the described images: %s', async (userText) => {
        vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const { bindings, execute } = setup();
        const advice = '可以规划四张产品照片：正面展示整体造型，侧面呈现灯臂结构，特写强调开关细节，夜景展示灯光效果。';
        const fetch = vi.spyOn(proxy, 'fetchWithTauriProxy').mockImplementation(async () => new Response(JSON.stringify({
            choices: [{ message: { role: 'assistant', content: advice }, finish_reason: 'stop' }],
        }), { headers: { 'content-type': 'application/json' } }));
        const executeAction = vi.fn(execute);
        const response = await runCanvasChatAgentLoop({
            bridge: { getState: bridgeTestRuntime(false).runtime.getState, getCapabilities: buildCanvasAgentCapabilities, executeAction },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: 'mock-model',
            userText, historyMessages: [], historyLimit: 10, genPrefs: { auto: true, mediaType: 'image', askMode: 'auto' },
            callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() },
        });
        expect(response.runContext.loopMode).toBe('observe');
        expect(fetch).toHaveBeenCalledOnce();
        expect(executeAction).not.toHaveBeenCalled();
        expect(bindings.production.generate).not.toHaveBeenCalled();
        expect(response.content).toContain(advice);
        expect(response.runContext.completion.status).toBe('verified');
    });

    it.each([true, false])('applies relevant feedback through the planner before single-image dispatch (feedback=%s)', async (hasFeedback) => {
        vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const lesson = '标题放在留白处，保证角色轮廓完整';
        const item = hasFeedback ? saveProjectMemoryFeedback({
            result: { label: '认可的海报', task: '角色海报', projectId: 'loop', signalId: 'result-1', evidence: [] },
            kind: 'approved', task: '角色海报', rule: lesson, reuse: 'project',
        })! : null;
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets.slice(0, 1);
        vi.spyOn(visionMedia, 'resolveAgentImageUrlForApi').mockImplementation(async url => url);
        const reader = createCanvasAgentSnapshotReader();
        const getState = () => reader.read({ projectId: 'loop', projectName: 'Canvas',
            view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        const requests: Array<Record<string, unknown>> = [];
        const prompt = `横版16:9角色海报，蓝色背景，中间一位白衣少女，标题“新旅程”。${lesson}。画面留白充足，柔和光线，完整呈现主体，不添加其他人物。`;
        vi.spyOn(proxy, 'fetchWithTauriProxy').mockImplementation(async (_url, init) => {
            requests.push(JSON.parse(String(init?.body)));
            if (requests.length > 3) throw new Error('unexpected extra model rounds');
            if (requests.length === 1) return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '图1名称：白衣少女\n建议职责：主体\n是否采用：是\n蓝色背景，白色衣裙，黑色长发，柔和光线，全身轮廓完整，画面右侧大面积留白，无可见文字。' }, finish_reason: 'stop' }] }), { headers: { 'content-type': 'application/json' } });
            const calls = requests.length === 2 ? [{ id: 'gen', type: 'function', function: { name: 'execute_canvas_action', arguments: JSON.stringify({
                action: 'gen_image', payload: { taskKey: 'poster', nodeName: '角色海报', prompt, references: [{ refId: 'R1', use: 'subject' }], settings: { ratio: '16:9' }, usedMemoryIds: item ? [item.id] : [] },
            }) } }] : [];
            return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: calls.length ? '' : '已提交生成。', tool_calls: calls }, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }), { headers: { 'content-type': 'application/json' } });
        });
        const response = await runCanvasChatAgentLoop({
            bridge: { getState, getCapabilities: buildCanvasAgentCapabilities, executeAction: execute },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: 'mock-model',
            userText: '生成一张角色海报，蓝色背景，中间放置一位穿白衣的少女，标题是“新旅程”，横版16:9，直接生成',
            chatImageAssets: assets.slice(0, 1), userParts: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }],
            historyMessages: [], historyLimit: 10, genPrefs: { auto: true, mediaType: 'image', askMode: 'auto' },
            callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() },
        });
        expect(response.toolSteps.some(step => step.action === 'gen_image' && step.ok), JSON.stringify(response.toolSteps)).toBe(true);
        expect(bindings.production.generate).toHaveBeenCalledOnce();
        if (hasFeedback) {
            expect(JSON.stringify(requests[1])).toContain(lesson);
            expect(bindings.document.nodesRef.current.find(node => node.type === 'gen-image')?.prompt).toContain(lesson);
            expect(getProjectMemoryState().items[0].useCount).toBe(1);
        } else {
            expect(requests).toHaveLength(1); // Only the existing reference read, no planning round.
        }
    });

    it.each(['image', 'video', 'text'] as const)('creates only the requested downstream %s node from the named output', async (kind) => {
        const { bindings, execute } = setup();
        const source = { id: 'source-5', type: 'gen-image', nodeName: 'Image_5', x: 100, y: 80, width: 444, height: 250,
            content: 'https://example.com/cat.png', prompt: '旧的角色身份板提示词', settings: {} };
        const unrelated = { ...source, id: 'wrong-ref', type: 'input-image', nodeName: '111' };
        bindings.document.nodesRef.current = [unrelated, source];
        bindings.document.setNodes(bindings.document.nodesRef.current);
        const getState = () => ({ ...bridgeTestRuntime(false).runtime.getState(),
            nodes: bindings.document.nodesRef.current.map((node) => ({ ...node, hasOutput: !!node.content })),
            selectedNodeId: unrelated.id, selectedNodeIds: [unrelated.id],
            connections: bindings.document.connectionsRef.current });
        const fetch = vi.spyOn(proxy, 'fetchWithTauriProxy').mockRejectedValue(new Error('unexpected model call'));
        const suffix = kind === 'video' ? '视频' : kind === 'text' ? '文字' : '';
        const executeAction = vi.fn(execute);
        const params = { bridge: { getState, getCapabilities: buildCanvasAgentCapabilities, executeAction },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: 'deepseek-chat',
            userText: `帮我给Image_5 创建一个下游${suffix}节点`,
            historyMessages: [{ id: 'old', role: 'user' as const, content: '你看看我画布上也什么内容' },
                { id: 'old-reply', role: 'assistant' as const, content: '生成电影角色海报，CHARACTER KEY VISUAL' }], historyLimit: 10,
            contextLog: '上一轮任务：生成角色海报',
            genPrefs: { auto: true, mediaType: 'image' as const },
            callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() } };
        const result = await runCanvasChatAgentLoop(params);
        expect(result.runContext.completion.status, JSON.stringify(result)).toBe('verified');
        const created = bindings.document.nodesRef.current.filter((node) => ![source.id, unrelated.id].includes(node.id));
        expect(created).toHaveLength(1);
        expect(created[0].x).toBe(source.x + source.width + ELEMENT_X_GAP);
        expect(created[0].y).toBe(source.y);
        expect(created[0].type).toBe(kind === 'text' ? 'text-node' : `gen-${kind}`);
        expect(created[0].prompt || '').toBe('');
        expect(created[0].content || '').toBe('');
        expect(created[0].nodeName).not.toContain('你看看');
        expect(bindings.document.connectionsRef.current).toEqual([expect.objectContaining({ from: source.id, to: created[0].id })]);
        if (kind !== 'text') expect(created[0].settings?.referenceImages).toContain(source.content);
        expect(bindings.document.nodesRef.current.find((node) => node.id === source.id)).toEqual(source);
        expect(bindings.production.generate).not.toHaveBeenCalled();
        expect(testRuntime.enqueue).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
        expect(result.toolSteps.some((step) => step.submittedNodeIds?.length)).toBe(false);
        // Repeating a new instruction creates a new child; it never reuses an old empty card.
        const second = await runCanvasChatAgentLoop(params);
        expect(second.runContext.completion.status).toBe('verified');
        expect(bindings.document.nodesRef.current).toHaveLength(4);
        expect(bindings.document.connectionsRef.current).toHaveLength(2);
        expect(bindings.document.nodesRef.current.filter((node) => ![source.id, unrelated.id].includes(node.id))
            .every((node) => node.x === source.x + source.width + ELEMENT_X_GAP)).toBe(true);
    });

    it('places a text downstream beside its source when tall agents occupy the nearby canvas', async () => {
        const { bindings, execute } = setup();
        const originals = [
            { id: 'source-5', type: 'gen-image', nodeName: 'Image_5', x: 2419, y: 1067, width: 448, height: 250, settings: {} },
            { id: 'right-agent', type: 'custom-agent', x: 3180, y: 294, width: 620, height: 800, settings: {} },
            { id: 'lower-agent', type: 'custom-agent', x: 2128, y: 1413, width: 620, height: 800, settings: {} },
        ];
        bindings.document.nodesRef.current = originals;
        bindings.document.setNodes(originals);
        const getState = () => ({ ...bridgeTestRuntime(false).runtime.getState(),
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        const result = await runCanvasChatAgentLoop({ bridge: { getState, getCapabilities: buildCanvasAgentCapabilities, executeAction: execute },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: 'deepseek-chat',
            userText: '帮我给 Image_5 创建一个下游文字节点', historyMessages: [], historyLimit: 10,
            genPrefs: { auto: true, mediaType: 'image' }, callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() } });
        expect(result.runContext.completion.status, JSON.stringify(result)).toBe('verified');
        const created = bindings.document.nodesRef.current.find((node) => !originals.some((item) => item.id === node.id))!;
        expect(created).toMatchObject({ type: 'text-node', x: 2419 + 448 + ELEMENT_X_GAP, y: 294 + 800 + ELEMENT_X_GAP + 40 });
        expect(bindings.document.connectionsRef.current).toEqual([expect.objectContaining({ from: 'source-5', to: created.id })]);
        for (const original of originals) expect(bindings.document.nodesRef.current.find((node) => node.id === original.id)).toEqual(original);
        expect(bindings.production.generate).not.toHaveBeenCalled();
    });

    it('keeps an explicitly supplied prompt idle and refuses a missing named source even when another node is selected', async () => {
        const { bindings, execute } = setup();
        bindings.document.nodesRef.current = [
            { id: 'source-5', type: 'gen-image', nodeName: 'Image_5', x: 0, y: 0, width: 444, height: 250, settings: {} },
        ];
        bindings.document.setNodes(bindings.document.nodesRef.current);
        const getState = () => ({ ...bridgeTestRuntime(false).runtime.getState(),
            selectedNodeId: 'source-5', selectedNodeIds: ['source-5'],
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        const params = { bridge: { getState, getCapabilities: buildCanvasAgentCapabilities, executeAction: execute },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: 'deepseek-chat',
            userText: '给 Image_5 创建一个下游节点，提示词为“生成一只猫咪在夕阳下的海报”', historyMessages: [], historyLimit: 10,
            genPrefs: { auto: true, mediaType: 'image' as const }, callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() } };
        const created = await runCanvasChatAgentLoop(params);
        expect(created.runContext.completion.status, JSON.stringify(created)).toBe('verified');
        expect(bindings.document.nodesRef.current[1].prompt).toBe('生成一只猫咪在夕阳下的海报');
        expect(bindings.production.generate).not.toHaveBeenCalled();
        const missing = await runCanvasChatAgentLoop({ ...params, userText: '给 Image_50 创建一个下游节点' });
        expect(missing.runContext.completion.status).toBe('waiting');
        const missingChinese = await runCanvasChatAgentLoop({ ...params, userText: '给不存在的图片创建一个下游节点' });
        expect(missingChinese.runContext.completion.status).toBe('waiting');
        expect(bindings.document.nodesRef.current).toHaveLength(2);
        expect(bindings.document.connectionsRef.current).toHaveLength(1);
        const selected = await runCanvasChatAgentLoop({ ...params, userText: '给 选中的节点 新建两个下游节点，不要生成' });
        expect(selected.runContext.completion.status, JSON.stringify(selected)).toBe('verified');
        expect(bindings.document.nodesRef.current).toHaveLength(4);
        expect(bindings.document.connectionsRef.current).toHaveLength(3);
        expect(bindings.document.connectionsRef.current.every((edge) => edge.from === 'source-5')).toBe(true);
        expect(bindings.production.generate).not.toHaveBeenCalled();
    });

    it.each(['missing-node', 'missing-edge', 'wrong-source'] as const)('does not accept a successful receipt without the requested graph: %s', async (failure) => {
        const { bindings, execute } = setup();
        bindings.document.nodesRef.current = [
            { id: 'source-5', type: 'gen-image', nodeName: 'Image_5', x: 0, y: 0, width: 444, height: 250, settings: {} },
            { id: 'wrong-ref', type: 'input-image', nodeName: '111', x: 0, y: 0, width: 250, height: 250, settings: {} },
        ];
        bindings.document.setNodes(bindings.document.nodesRef.current);
        const getState = () => ({ ...bridgeTestRuntime(false).runtime.getState(),
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        const executeAction = vi.fn(async (message: Parameters<typeof execute>[0]) => {
            const result = await execute(message);
            if (failure === 'missing-node' && message.action === 'create_node') {
                bindings.document.nodesRef.current = bindings.document.nodesRef.current.filter((node) => node.id !== result.nodeId);
            }
            if (message.action === 'connect_nodes') {
                bindings.document.connectionsRef.current = failure === 'wrong-source'
                    ? bindings.document.connectionsRef.current.map((edge) => ({ ...edge, from: 'wrong-ref' })) : [];
            }
            return result;
        });
        const result = await runCanvasChatAgentLoop({ bridge: { getState, getCapabilities: buildCanvasAgentCapabilities, executeAction },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: 'deepseek-chat',
            userText: '帮我给Image_5 创建一个下游节点', historyMessages: [], historyLimit: 10,
            genPrefs: { auto: true, mediaType: 'image' }, callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() } });
        expect(result.runContext.completion.status).toBe('incomplete');
        expect(executeAction.mock.calls.filter(([message]) => message.action === 'create_node')).toHaveLength(1);
        expect(bindings.production.generate).not.toHaveBeenCalled();
    });

    it.each([
        ['api', '感觉差点意思，我想要模拟经营那种的'],
        ['api', '继续'],
        ['codex', '继续'],
        ['api', '分析一下这些图片'],
        ['text-api', '分析一下这些图片'],
    ])('does not mistake reading three old outputs for a generation submission (%s, %s)', async (provider, userText) => {
        const analysisOnly = userText.startsWith('分析');
        const needsDirection = userText.startsWith('感觉');
        const onUserChoice = vi.fn(async () => 'farm');
        vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
        vi.spyOn(visionMedia, 'resolveAgentImageUrlForApi').mockImplementation(async (url) => url);
        const { bindings, execute } = setup();
        bindings.session.preferencesRef.current = { auto: true, mediaType: 'image', ratio: '16:9' };
        const originals = [1, 2, 3].map((i) => ({ id: `old-${i}`, type: 'gen-image', x: i * 300, y: 0, width: 200, height: 300,
            nodeName: `旧成品${i}`, content: `data:image/png;base64,OLD${i}`, prompt: '战斗 HUD 游戏界面', settings: {},
        } as CanvasNode));
        bindings.document.nodesRef.current = originals;
        const reader = createCanvasAgentSnapshotReader();
        const getState = () => reader.read({ projectId: 'followup', projectName: 'Canvas', view: { x: 0, y: 0, zoom: 1 },
            selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        const requests: unknown[] = [];
        const call = (name: string, args: unknown) => ({ id: `${name}-${requests.length}`, type: 'function' as const,
            function: { name, arguments: JSON.stringify(args) } });
        const nextMessage = (request: unknown) => {
            requests.push(request);
            if (requests.length > (needsDirection ? 3 : 2)) throw new Error('unexpected extra model round');
            if (requests.length === 2 && analysisOnly) return { role: 'assistant', content: '这些图片展示了战斗 HUD 游戏界面。', reasoning_content: '', tool_calls: [] };
            if (requests.length === 2 && needsDirection) return { role: 'assistant', content: '', tool_calls: [call('ask_user_choice', {
                question: '把战斗 HUD 改为哪种模拟经营界面？', choiceType: 'design_direction', choices: [
                    { id: 'farm', label: '农场经营', hint: '中央农场与生产建筑，下方建造栏' },
                    { id: 'town', label: '城镇经营', hint: '街区与商业设施的经营布局' },
                    { id: 'shop', label: '店铺经营', hint: '货架与顾客交互的店铺布局' },
                ],
            })] };
            return { role: 'assistant', content: '', reasoning_content: '', tool_calls: requests.length === 1 ? [
                call('load_skill', { skillId: 'game-ui' }),
                call('analyze_canvas_images', { nodeIds: originals.map((n) => n.id) }),
            ] : [call('execute_canvas_action', { action: 'gen_image', payload: {
                taskKey: 'management-ui', prompt: '模拟经营游戏界面，中央农场和生产建筑，下方建造工具栏，清晰的中文资源面板。', references: [],
            } })] };
        };
        vi.spyOn(proxy, 'fetchWithTauriProxy').mockImplementation(async (_url, init) => new Response(JSON.stringify({
            choices: [{ message: nextMessage(JSON.parse(String(init?.body))), finish_reason: 'tool_calls' }],
        }), { headers: { 'content-type': 'application/json' } }));
        vi.spyOn(codexCompletion, 'completeCodexAgentTurn').mockImplementation(async (args) => ({ message: nextMessage(args) }));
        const response = await runCanvasChatAgentLoop({
            bridge: { getState, getCapabilities: buildCanvasAgentCapabilities, executeAction: execute,
                resolveVisionAssets: async () => ({ assets: originals.map((n) => ({ nodeId: n.id, url: n.content! })), unavailableNodeIds: [] }) },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: provider === 'codex' ? 'codex-chat:gpt-5.6-luna' : provider === 'text-api' ? 'text-only-fixture' : 'gemini-3.1-pro',
            userText, historyMessages: [
                { id: 'request', role: 'user', content: '帮我生成一张游戏 UI' },
                { id: 'result', role: 'assistant', content: '战斗 HUD 游戏界面已生成' },
                { id: 'feedback', role: 'user', content: '感觉差点意思，我想要模拟经营那种的' },
                { id: 'empty', role: 'assistant', content: '已提交 0 张生成。' },
            ], historyLimit: 10, availableSkills: [{ id: 'game-ui', name: '游戏UI生成', content: '根据用户最新要求生成游戏 UI。' }],
            genPrefs: bindings.session.preferencesRef.current, callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn(), onUserChoice },
        });
        expect(bindings.production.generate, JSON.stringify(response.toolSteps)).toHaveBeenCalledTimes(analysisOnly ? 0 : 1);
        expect(requests).toHaveLength(needsDirection ? 3 : 2);
        expect(onUserChoice).toHaveBeenCalledTimes(needsDirection ? 1 : 0);
        expect(JSON.stringify(requests[1])).toContain('模拟经营');
        if (provider === 'text-api') expect(JSON.stringify(requests[1])).not.toContain('data:image/png;base64,OLD1');
        else expect(JSON.stringify(requests[1])).toContain('data:image/png;base64,OLD1');
        expect(response.runContext.completion.status).toBe('verified');
        expect(response.content).not.toContain('已提交 0 张');
        expect(response.toolSteps.find((step) => step.tool === 'analyze_canvas_images')).toMatchObject({
            ok: true, analyzedNodeIds: ['old-1', 'old-2', 'old-3'],
        });
        expect(response.toolSteps.find((step) => step.tool === 'analyze_canvas_images')?.submittedNodeIds).toBeUndefined();
        for (const original of originals) expect(bindings.document.nodesRef.current.find((n) => n.id === original.id)).toEqual(original);
    });

    it('persists separate designs and exact reference facts for three deliverables', async () => {
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets;
        for (const i of [4, 2, 3]) {
            const payload = imagePayload(i);
            const result = await execute({ action: 'gen_image', payload: { ...payload,
                design: { subject: `精灵${i}`, texts: ['这岛有幻兽'], mustKeep: ['竖版粗描边'], avoid: ['其他精灵'] },
                references: payload.references.map((ref) => ({ ...ref, facts: `${ref.refId} 的可见特征：粗黑描边、明亮色块。` })),
            } });
            expect(result.ok).toBe(true);
            const node = bindings.document.nodesRef.current.find((node) => node.id === result.nodeId)!;
            expect(node.settings?._agentDesign).toMatchObject({ subject: `精灵${i}`, texts: ['这岛有幻兽'] });
            expect(node.prompt).toContain('准确文案：「这岛有幻兽」');
            expect(result.referenceBindings?.map((ref) => ref.refId)).toEqual(['R1', `R${i}`]);
        }
        const generated = bindings.document.nodesRef.current.filter((node) => node.type === 'gen-image');
        expect(generated).toHaveLength(3);
        expect(generated.some((node) => (node.settings?._agentReferenceFacts as string[] | undefined)?.some((fact) => fact.includes('R4')))).toBe(true);
        expect(bindings.document.nodesRef.current.some((node) => node.type === 'input-image')).toBe(false);
        expect(bindings.document.connectionsRef.current).toEqual([]);
        expect(bindings.production.generate).toHaveBeenCalledTimes(3);
    });

    it('revises only the second result through the chat loop, keeping the original and inherited design', async () => {
        vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const { bindings, execute } = setup();
        bindings.session.preferencesRef.current = { auto: true, mediaType: 'image', ratio: '9:16' };
        const originals = [1, 2, 3].map((i) => ({ id: `poster-${i}`, type: 'gen-image', x: i * 300, y: 0, width: 200, height: 300,
            nodeName: `海报${i}`, content: `data:image/png;base64,IMAGE${i}`, prompt: `原成品 ${i} 的海报`,
            settings: { model: 'qwen-image-edit', ratio: '9:16', batchSize: 3,
                _agentDesign: { subject: `精灵${i}`, style: '粗描边', texts: ['这岛有幻兽'], mustKeep: ['背景黄色'], changes: ['过时的修改'] } },
        } as CanvasNode));
        bindings.document.nodesRef.current = originals;
        bindings.viewport.selectedNodeIdRef.current = 'poster-2';
        const revisionOf = { nodeId: 'poster-2', imageRevision: canvasAgentImageRevision(originals[1])! };
        const reader = createCanvasAgentSnapshotReader();
        const getState = () => reader.read({ projectId: 'edit', projectName: 'Canvas',
            view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: 'poster-2', selectedNodeIds: new Set(['poster-2']), visibleApiConfigs: [],
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        const requests: Array<Record<string, unknown>> = [];
        vi.spyOn(proxy, 'fetchWithTauriProxy').mockImplementation(async (_url, init) => {
            requests.push(JSON.parse(String(init?.body)));
            const calls = requests.length === 1 ? [{ id: 'edit-second', type: 'function', function: { name: 'execute_canvas_action',
                arguments: JSON.stringify({ action: 'gen_image', payload: { taskKey: 'second-edit', revisionOf,
                    prompt: '将 @1 中央的角色放大，保持标题和黄色背景原样。', references: [], design: { changes: ['角色放大'] } } }),
            } }] : [];
            if (requests.length > 3) throw new Error('unexpected extra rounds');
            return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: calls.length ? '' : '已提交第二张的修改。', tool_calls: calls },
                finish_reason: calls.length ? 'tool_calls' : 'stop' }] }), { headers: { 'content-type': 'application/json' } });
        });
        const result = await runCanvasChatAgentLoop({ bridge: { getState, getCapabilities: buildCanvasAgentCapabilities, executeAction: execute },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: 'mock-model',
            userText: '第二张角色放大一点，标题和背景别变。', historyMessages: [], historyLimit: 10,
            genPrefs: bindings.session.preferencesRef.current, callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() } });
        expect(result.toolSteps.filter((step) => step.action === 'gen_image' && step.ok), JSON.stringify(result.toolSteps)).toHaveLength(1);
        expect(bindings.production.generate).toHaveBeenCalledOnce();
        expect(JSON.stringify(requests[0])).toContain(revisionOf.imageRevision);
        expect((requests[0].tools as unknown[]).length).toBeLessThanOrEqual(5);
        for (const original of originals) expect(bindings.document.nodesRef.current.find((node) => node.id === original.id)).toEqual(original);
        const edited = bindings.document.nodesRef.current.find((node) => node.type === 'gen-image' && !node.id.startsWith('poster-'))!;
        expect(edited.settings).toMatchObject({ ratio: '9:16', batchSize: 1, _agentRevisionOf: revisionOf,
            _agentDesign: { subject: '精灵2', texts: ['这岛有幻兽'], mustKeep: ['背景黄色'], changes: ['角色放大'] } });
        expect(edited.prompt).not.toContain('过时的修改');
        expect(bindings.document.connectionsRef.current.filter((edge) => edge.to === edited.id)).toEqual([]);
        expect(edited.settings?.referenceImages).toEqual([originals[1].content]);
        expect(bindings.document.nodesRef.current.some((node) => node.type === 'input-image')).toBe(false);
        expect(buildChatAgentContextLog({ userText: '第二张角色放大一点', toolSteps: result.toolSteps })).toContain(`node ${edited.id}`);
    });

    it('rejects a changed revision before creating nodes or submitting a provider job', async () => {
        const { bindings, execute } = setup();
        const old = { id: 'old', type: 'gen-image', content: 'data:image/png;base64,OLD', settings: {}, x: 0, y: 0, width: 100, height: 100 } as CanvasNode;
        const imageRevision = canvasAgentImageRevision(old)!;
        bindings.document.nodesRef.current = [{ ...old, content: 'data:image/png;base64,NEW' }];
        await expect(execute({ action: 'gen_image', payload: { taskKey: 'revision',
            prompt: '只放大中央角色，保留背景与标题', revisionOf: { nodeId: 'old', imageRevision }, references: [] } })).rejects.toThrow('revision source changed');
        expect(bindings.document.nodesRef.current).toHaveLength(1);
        expect(bindings.production.generate).not.toHaveBeenCalled();
    });

    it('keeps literal copy intact even when it resembles an attachment or slot label', async () => {
        const { bindings, execute } = setup();
        const result = await execute({ action: 'gen_image', payload: { taskKey: 'literal-copy',
            prompt: '一张蓝色的竖版文字海报，以准确文案为中央大标题。', references: [], design: { texts: ['图1 · R4 · @2'] } } });
        expect(result.ok).toBe(true);
        const generated = bindings.document.nodesRef.current.find((node) => node.id === result.nodeId)!;
        expect(generated.prompt).toContain('准确文案：「图1 · R4 · @2」');
        expect(bindings.production.generate).toHaveBeenCalledOnce();
    });

    it('dispatches three unrendered Agent graphs through the real queue once each, preserving references and concurrency', async () => {
        resetProductionQueueForTests();
        testRuntime.realQueue = true;
        testRuntime.interacting = true;
        vi.spyOn(productionPermission, 'loadCanvasProductionPermission').mockReturnValue('preview');
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets;
        const run = outputTestRuntime().run;
        run.executionLimits.maxConcurrentJobs = 1;
        publishProductionRun(run);
        setProductionQueueMaxConcurrent(1);
        const document = createGenerationDocumentSession();
        document.commit(run.projectId, false);
        const release: Array<() => void> = [];
        const generate = vi.fn((node: CanvasNode) => {
            expect(bindings.document.nodesRef.current.some((item) => item.id === node.id)).toBe(true);
            expect(String(node.prompt || '').length).toBeGreaterThan(8);
            expect(node.settings?.referenceImages).toEqual(expect.any(Array));
            expect((node.settings?.referenceImages as string[]).length).toBe(2);
            return new Promise<void>((resolve) => release.push(resolve));
        });
        const dispatch = createProductionGenerationDispatch(() => ({
            document, nodesRef: bindings.document.nodesRef, dispatchRef: bindings.production.dispatchRef,
            preferencesRef: bindings.session.preferencesRef, setNodes: bindings.document.setNodes,
            generate, noteStarted: vi.fn(), visual: vi.fn(), report: vi.fn(),
        }));
        const stop = registerProductionJobDispatcher(dispatch.dispatch);
        try {
            for (const i of [4, 2, 3]) {
                const result = await execute({ action: 'gen_image', payload: { ...imagePayload(i), model: 'third-party-image-model' } });
                expect(result.ok).toBe(true);
            }
            expect(generate.mock.calls.length, JSON.stringify(getProductionQueueState())).toBe(1);
            expect(getProductionQueueState().jobs.map((job) => job.status)).toEqual(['running', 'queued', 'queued']);
            expect(bindings.document.setNodes).not.toHaveBeenCalled();
            for (const [index, i] of [4, 2, 3].entries()) {
                await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(index + 1));
                expect(generate.mock.calls[index][0].settings).toMatchObject({
                    model: 'third-party-image-model',
                    referenceImages: ['local-asset://asset-1', `local-asset://asset-${i}`],
                });
                release[index]();
            }
            await vi.waitFor(() => expect(getProductionQueueState().jobs.every((job) => job.status === 'completed')).toBe(true));
            expect(generate).toHaveBeenCalledTimes(3);
            expect(bindings.production.generate).not.toHaveBeenCalled();
            expect(bindings.document.nodesRef.current.filter((node) => node.type === 'gen-image')).toHaveLength(3);
            expect(bindings.document.nodesRef.current.some((node) => node.type === 'input-image')).toBe(false);
            expect(bindings.document.connectionsRef.current).toEqual([]);
        } finally { release.forEach((resolve) => resolve()); stop(); }
    });

    it('submits three distinct style/subject pairs even when all output names are identical', async () => {
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets;
        bindings.session.preferencesRef.current = { auto: false, mediaType: 'image', ratio: '9:16', resolution: '2K' };
        const results = [];
        for (const i of [4, 2, 3]) results.push(await execute({ action: 'gen_image', payload: imagePayload(i) }));
        expect(results.every((result) => result.ok && result.submittedNodeIds?.length === 1)).toBe(true);
        const generated = bindings.document.nodesRef.current.filter((node) => node.type === 'gen-image');
        expect(generated).toHaveLength(3);
        expect(bindings.production.generate).toHaveBeenCalledTimes(3);
        for (const [index, i] of [4, 2, 3].entries()) {
            const node = generated[index];
            const references = ['local-asset://asset-1', `local-asset://asset-${i}`];
            expect(node.settings).toMatchObject({ referenceImages: references, inputImageOrder: references, ratio: '9:16', resolution: '2K' });
            expect(node.prompt).toContain('@1');
            expect(node.prompt).toContain('@2');
            expect(node.prompt).not.toContain(`图${i}`);
            expect(results[index].referenceBindings?.map((ref) => ref.refId)).toEqual(['R1', `R${i}`]);
            expect(bindings.production.generate).toHaveBeenNthCalledWith(index + 1, expect.objectContaining({
                id: node.id, settings: expect.objectContaining({ referenceImages: references }),
            }));
        }
        expect(imageBridge.resolveCanvasAgentInputImagePayload).not.toHaveBeenCalled();
        expect(bindings.document.connectionsRef.current).toEqual([]);
    });

    it('materializes only chosen assets and sends an explicit empty reference list as text-to-image', async () => {
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets;
        const payload = imagePayload(4);
        payload.prompt += '不要采用图2和图3。';
        expect((await execute({ action: 'gen_image', payload })).ok).toBe(true);
        const first = bindings.document.nodesRef.current.find((node) => node.type === 'gen-image')!;
        expect(first.settings?.referenceImages).toEqual(['local-asset://asset-1', 'local-asset://asset-4']);
        expect(bindings.document.nodesRef.current.filter((node) => node.type === 'input-image')).toEqual([]);
        const plain = await execute({ action: 'gen_image', payload: {
            taskKey: 'plain', nodeName: '海报2', prompt: '纯文字构想的绿色草原插画，天空晴朗明亮。', references: [],
        } });
        expect(plain.ok).toBe(true);
        expect(bindings.document.connectionsRef.current.filter((edge) => edge.to === plain.nodeId)).toEqual([]);
        const reader = createCanvasAgentSnapshotReader();
        const snapshot = reader.read({ projectId: 'p', projectName: 'p', view: { x: 0, y: 0, zoom: 1 },
            selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        expect(snapshot.nodes.find((node) => node.id === plain.nodeId)?.generationReferences).toEqual([]);
    });

    it('sends OSS reference urls without creating input-image nodes or connections', async () => {
        const { bindings, execute } = setup();
        const order: string[] = [];
        bindings.session.imageAssetsRef.current = assets.map((asset) => ({
            ...asset,
            url: `https://cdn.example.com/images/${asset.assetId}.png`,
            displayUrl: `https://cdn.example.com/thumbnails/${asset.assetId}.webp`,
        }));
        vi.spyOn(imageBridge, 'resolveCanvasAgentInputImagePayload').mockImplementation(async (payload) => {
            order.push('resolve-input');
            return {
                content: `https://cdn.example.com/images/${payload.assetId}.png`,
                settings: { _assetId: payload.assetId },
                _contentAssetId: String(payload.assetId),
            };
        });
        bindings.production.generate.mockImplementation((node: CanvasNode) => {
            order.push('generate');
            expect(node.prompt).toContain('@1');
            expect(node.settings?.referenceImages).toEqual([
                'https://cdn.example.com/images/asset-1.png',
                'https://cdn.example.com/images/asset-4.png',
            ]);
            return Promise.resolve();
        });
        const result = await execute({ action: 'gen_image', payload: imagePayload(4) });
        expect(result.ok).toBe(true);
        expect(order).toEqual(['generate']);
        const generated = bindings.document.nodesRef.current.find((node) => node.id === result.nodeId)!;
        expect(generated.prompt).toContain('@1');
        expect(generated.settings?.referenceImages).toEqual([
            'https://cdn.example.com/images/asset-1.png',
            'https://cdn.example.com/images/asset-4.png',
        ]);
        expect(generated.settings?._agentTaskCoverUrl).toBe('https://cdn.example.com/images/asset-1.png');
        expect(bindings.document.connectionsRef.current).toEqual([]);
        expect(bindings.document.nodesRef.current.some((node) => node.type === 'input-image')).toBe(false);
    });

    it('rejects missing references before creating nodes or dispatching', async () => {
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets.slice(0, 2);
        await expect(execute({ action: 'gen_image', payload: imagePayload(4) })).rejects.toThrow('attachment not found');
        expect(bindings.document.nodesRef.current).toEqual([]);
        expect(bindings.production.generate).not.toHaveBeenCalled();
    });

    it('leaves provider dispatch to the configured queue without a second direct call', async () => {
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets;
        testRuntime.dispatcher = true;
        const result = await execute({ action: 'gen_image', payload: imagePayload(4) });
        expect(result).toMatchObject({ ok: true, submittedNodeIds: [result.nodeId] });
        expect(testRuntime.enqueue).toHaveBeenCalledOnce();
        expect(bindings.production.generate).not.toHaveBeenCalled();
        expect(bindings.document.nodesRef.current.find((node) => node.id === result.nodeId)?.settings?.referenceImages)
            .toEqual(['local-asset://asset-1', 'local-asset://asset-4']);
    });

    it('keeps a submitted generation without waiting on input-image materialization', async () => {
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets;
        const result = await execute({ action: 'gen_image', payload: imagePayload(4) });
        expect(result.ok).toBe(true);
        expect(bindings.production.generate).toHaveBeenCalledOnce();
        expect(imageBridge.resolveCanvasAgentInputImagePayload).not.toHaveBeenCalled();
        const generated = bindings.document.nodesRef.current.find((node) => node.type === 'gen-image');
        expect(generated?.prompt).toContain('@1');
        expect(generated?.settings?.referenceImages).toEqual(['local-asset://asset-1', 'local-asset://asset-4']);
        expect(bindings.document.connectionsRef.current).toEqual([]);
    });

    it('uses the persisted task key to avoid duplicate submission after a bridge restart', async () => {
        const { bindings, execute } = setup();
        const s = bridgeTestRuntime();
        const run = s.state.active!;
        saveProductionRunCheckpoint({ run });
        bindings.session.imageAssetsRef.current = assets;
        const reader = createCanvasAgentSnapshotReader();
        s.runtime.getState = () => reader.read({ projectId: 'project-a', projectName: 'Canvas',
            view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        s.runtime.getNodes = () => bindings.document.nodesRef.current;
        s.runtime.getConnections = () => bindings.document.connectionsRef.current;
        s.runtime.executeBuiltin = vi.fn(execute);
        s.runtime.writeReceipt = upsertProductionActionReceipt;
        s.runtime.lookupReceipt = lookupSucceededReceiptResult;
        s.runtime.cliEnabled = () => true;
        const { result: first } = await executeCanvasBridgeRequest({ requestId: 'first', action: 'gen_image', payload: imagePayload(4) }, s.runtime, run);
        expect(first.ok).toBe(true);
        s.runtime.session = {};
        const { result: repeated } = await executeCanvasBridgeRequest({ requestId: 'new-id', action: 'gen_image', payload: {
            ...imagePayload(4), prompt: imagePayload(4).prompt + '再次提交。',
        } }, s.runtime, run);
        expect(repeated.nodeId).toBe(first.nodeId);
        expect(repeated.submittedNodeIds).toEqual(first.submittedNodeIds);
        expect(bindings.production.generate).toHaveBeenCalledOnce();
        expect(s.runtime.executeCli).not.toHaveBeenCalled();
    });

    it('keeps pixels in a stateless second request and submits the screenshot task without planning or memory-report rounds', async () => {
        vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
        const { bindings, execute } = setup();
        bindings.session.imageAssetsRef.current = assets;
        const reader = createCanvasAgentSnapshotReader();
        const getState = () => reader.read({ projectId: 'loop', projectName: 'Canvas',
            view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        const requests: Array<Record<string, unknown>> = [];
        vi.spyOn(proxy, 'fetchWithTauriProxy').mockImplementation(async (_url, init) => {
            requests.push(JSON.parse(String(init?.body)));
            if (requests.length === 1) expect(bindings.document.nodesRef.current).toEqual([]);
            const calls = requests.length === 1
                ? [{ id: 'read', type: 'function', function: { name: 'get_canvas_state', arguments: '{"scope":"overview"}' } }]
                : requests.length === 2
                  ? [2, 3, 4].map((i) => ({ id: `gen-${i}`, type: 'function', function: {
                      name: 'execute_canvas_action', arguments: JSON.stringify({ action: 'gen_image', payload: imagePayload(i) }),
                  } })) : [];
            if (requests.length > 4) throw new Error('unexpected extra model rounds');
            return new Response(JSON.stringify({ choices: [{ message: {
                role: 'assistant', content: calls.length ? '' : '已提交三张海报生成。', tool_calls: calls,
            }, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }), { headers: { 'content-type': 'application/json' } });
        });
        const result = await runCanvasChatAgentLoop({
            bridge: { getState, getCapabilities: buildCanvasAgentCapabilities, executeAction: execute },
            baseUrl: 'https://example.invalid/v1', apiKey: 'test-only', modelName: 'mock-model',
            userText: '参考图一的风格，标题是这岛有幻兽，分别给图二、图三、图四的精灵单独设计一张竖版海报，一共三张，直接生成。',
            userParts: [{ type: 'text', text: '按要求生成三张海报。' }, ...assets.map(() => ({
                type: 'image_url' as const, image_url: { url: 'data:image/png;base64,AAAA' },
            }))], chatImageAssets: assets, historyMessages: [], historyLimit: 10,
            activeSkill: { id: 'direct', name: '海报设计', content: '根据用户指定的标题和参考风格生成海报。' },
            genPrefs: { auto: true, mediaType: 'image' },
            callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() },
        });
        expect(JSON.stringify(requests[1])).toContain('data:image/png;base64,AAAA');
        expect(result.toolSteps.filter((step) => step.action === 'gen_image' && step.ok), JSON.stringify({ content: result.content, steps: result.toolSteps })).toHaveLength(3);
        expect(result.toolSteps.some((step) => ['upsert_creative_project_plan', 'report_memory_usage', 'ask_user_choice'].includes(step.tool))).toBe(false);
        expect(bindings.production.generate).toHaveBeenCalledTimes(3);
        expect(requests.length).toBeLessThanOrEqual(3);
        const nodes = bindings.document.nodesRef.current.filter((node) => node.type === 'gen-image');
        expect(nodes.map((node) => node.settings?.referenceImages)).toEqual([2, 3, 4].map((i) => ['local-asset://asset-1', `local-asset://asset-${i}`]));
    });
});
