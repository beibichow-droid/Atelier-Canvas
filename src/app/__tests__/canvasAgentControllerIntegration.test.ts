import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import type { CanvasAgentControllerBindings } from '../canvasAgent/canvasAgentControllerBindings';
import { createCanvasAgentController } from '../canvasAgent/canvasAgentController';
import { executeCanvasAgentCommand } from '../canvasAgent/canvasAgentCommandExecutor';
import { prepareCanvasAgentAction } from '../canvasAgent/canvasAgentActionPreparation';
import { flushCanvasAgentDeferredDocumentCommits } from '../canvasAgent/canvasAgentDocumentFlush';
import { resetCanvasAgentWriteForTests } from '../canvasAgent/canvasAgentWriteLock';
import { createCanvasAgentAutoLayoutState } from '../../utils/canvasAgentAutoLayout';
import { buildCanvasAgentPlatformGroupsCapability } from '../../utils/canvasAgentPlatformGroups';
import { recipeTestRuntime } from './recipeExecutionTestRuntime';
import { executeProductionRecipe } from '../productionRecipe/recipeExecutionController';
import { compileProductionRecipeExecution } from '../../utils/productionRecipeExecution';
import { validateCanvasAgentAction } from '../../utils/canvasAgentActionValidation';
import { bridgeTestRuntime } from './canvasBridgeTestRuntime';
import { executeCanvasBridgeRequest } from '../canvasAgent/canvasBridgeExecution';
import { createCanvasBridgeRequestRegistry } from '../canvasAgent/canvasBridgeRequestRegistry';
import { createCanvasAgentSnapshotReader } from '../canvasAgent/canvasAgentSnapshotReader';
import { createCanvasExternalRuntime } from '../canvasAgent/canvasExternalRuntime';
import { resetProductionRunCheckpointsForTests, saveProductionRunCheckpoint, upsertProductionActionReceipt, lookupSucceededReceiptResult, loadProductionRunCheckpoint } from '../../utils/productionRunCheckpoint';
import { prepareProductionRunUndo } from '../../utils/productionRunUndo';
import { canvasAgentModelCapabilities } from '../../utils/canvasAgentModelCapabilities';
import { createProductionGenerationDispatch } from '../generation/productionGenerationDispatch';
import { generationDispatchRuntime } from './generationDispatchTestRuntime';
import { enqueueProductionJob, restoreProductionQueueState, serializeProductionQueueState } from '../../utils/productionJobQueue';

const testRuntime = vi.hoisted(() => ({
    interacting: false,
    idle: [] as Array<() => void>,
    enqueue: vi.fn((_input: { nodeId: string; preserveGenerationSettings?: boolean }) => ({ status: 'queued' })),
    registerSketchImage: vi.fn(async (_id: string, _title: string, _layer: string) => {}),
}));
vi.mock('../../features/sketchUi/sketchHistory', () => ({ registerSketchImageSource: testRuntime.registerSketchImage }));
vi.mock('../../utils/canvasDragState', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../utils/canvasDragState')>(),
    isCanvasViewInteracting: () => testRuntime.interacting,
    deferCanvasReactUpdateUntilIdle: (commit: () => void) => { testRuntime.idle.push(commit); },
}));
vi.mock('../../stores/productionJobQueueStore', async (importOriginal) => ({
    ...await importOriginal<typeof import('../../stores/productionJobQueueStore')>(),
    tryEnqueueActiveProductionGeneration: testRuntime.enqueue,
    hasProductionJobDispatcher: () => true,
}));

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
            generate: vi.fn(), executeNode: vi.fn(),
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
        prepare: (message, options) => {
            const { document, session } = latest.current;
            return prepareCanvasAgentAction(message, {
                nodes: document.nodesRef.current, connections: document.connectionsRef.current,
                preferences: session.preferencesRef.current, platformGroups: session.platformGroupsRef.current,
                redesignGate: session.redesignGateRef.current, warn: vi.fn(),
            }, options);
        },
        getNodes: () => latest.current.document.nodesRef.current,
        executeCommand: (action, payload, options) => executeCanvasAgentCommand(action, payload, latest.current, options),
        scheduleFlush,
        flushDocument,
    });
    return { bindings, latest, execute, scheduleFlush };
}

describe('controller with real application command adapters', () => {
    beforeEach(() => {
        testRuntime.interacting = false;
        testRuntime.idle.length = 0;
        testRuntime.enqueue.mockClear();
        resetCanvasAgentWriteForTests();
    });
    it('submits a connected image to a 3D node without requiring a text prompt', async () => {
        testRuntime.interacting = true;
        const { execute, bindings } = setup();
        const options = { preserveGenerationSettings: true, requireGenerationReceipt: true };
        const model = 'hunyuan-3d-pro-fal';
        bindings.document.nodesRef.current = [{ id: 'ref', type: 'gen-image', content: 'https://example.org/ref.png' } as CanvasNode];
        expect(await execute({ action: 'create_node', payload: { id: 'mesh', type: 'gen-3d', model } }, options)).toMatchObject({ ok: true });
        const run = () => execute({ action: 'run_generation', payload: { nodeId: 'mesh', threeDMaterial: 'pbr' } }, options);
        expect(await run()).toMatchObject({ ok: false, error: expect.stringContaining('参考图') });
        expect(testRuntime.enqueue).not.toHaveBeenCalled();
        expect(await execute({ action: 'connect_nodes', payload: { from: 'ref', to: 'mesh' } }, options)).toMatchObject({ ok: true });
        expect(await run()).toMatchObject({ ok: true, submittedNodeIds: ['mesh'] });
        const mesh = bindings.document.nodesRef.current.find(node => node.id === 'mesh')!;
        expect(mesh.settings).toMatchObject({ model, threeDMaterial: 'pbr' });
        expect(await run()).toMatchObject({ ok: false, error: expect.stringContaining('node_busy') });
        expect(testRuntime.enqueue).toHaveBeenCalledOnce();
        const snapshot = createCanvasAgentSnapshotReader().read({ projectId: 'p', projectName: 'Canvas',
            view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
            nodes: [{ ...mesh, isGenerating: false, settings: { ...mesh.settings, isGenerating: false,
                threedMeta: { source_url: 'https://example.org/private.glb' } } }], connections: [] });
        expect(snapshot.nodes[0]).toMatchObject({ hasOutput: true, threeDMaterial: 'pbr', model });
        expect(snapshot.generationTasks).toContainEqual(expect.objectContaining({ mediaType: '3d', status: 'completed' }));
        expect(JSON.stringify(snapshot)).not.toContain('private.glb');
    });
    it('runs a short 3D prompt in a batch and preserves the selected model and material', async () => {
        const { execute, bindings } = setup();
        const model = 'hunyuan-3d-pro-fal';
        const result = await execute({ action: 'batch_actions', payload: { actions: [
            { action: 'create_node', payload: { id: 'mesh', type: 'gen-3d', model } },
            { action: 'update_node', payload: { nodeId: 'NEW_NODE_1', settings: { threeDMaterial: 'geometry' } } },
            { action: 'run_generation', payload: { nodeId: 'NEW_NODE_1', prompt: '青瓷花瓶' } },
        ] } }, { preserveGenerationSettings: true, requireGenerationReceipt: true });
        expect(result).toMatchObject({ ok: true, submittedNodeIds: ['mesh'] });
        expect(bindings.document.nodesRef.current[0]).toMatchObject({ prompt: '青瓷花瓶', settings: { model, threeDMaterial: 'geometry' } });
        expect(testRuntime.enqueue).toHaveBeenCalledWith({ nodeId: 'mesh', preserveGenerationSettings: true });
    });
    it('rejects unsupported 3D models without sending the request to the default provider', async () => {
        const { execute } = setup();
        const result = await execute({ action: 'create_node', payload: {
            type: 'gen-3d', model: 'not-a-3d-model', prompt: '茶杯', run: true,
        } }, { preserveGenerationSettings: true, requireGenerationReceipt: true });
        expect(result).toMatchObject({ ok: false, error: expect.stringContaining('unsupported_3d_model') });
        expect(testRuntime.enqueue).not.toHaveBeenCalled();
    });
    it.each([false, true])('keeps GPT Image 2.5 ratio and size aligned across create/update/run (nested=%s)', async (nested) => {
        const { execute, bindings } = setup();
        const parameters = (ratio: string, resolution?: string) => nested
            ? { settings: { ratio, ...(resolution ? { resolution } : {}) } }
            : { ratio, ...(resolution ? { resolution } : {}) };
        expect(canvasAgentModelCapabilities('gpt-image-2.5-flare').ratios).toContain('16:9');
        expect((await execute({ action: 'create_node', payload: { id: 'ratio-gen', type: 'gen-image',
            model: 'gpt-image-2.5-flare', prompt: 'A cinematic landscape for ratio verification',
            ...parameters('16:9', '2K') } })).ok).toBe(true);
        const settings = () => bindings.document.nodesRef.current.find(node => node.id === 'ratio-gen')!.settings;
        expect(settings()).toMatchObject({ gptImage2AspectRatio: '16:9', gptImage2Resolution: '2k', ratio: '2560x1440' });
        expect((await execute({ action: 'update_node', payload: { nodeId: 'ratio-gen', ...parameters('9:16') } })).ok).toBe(true);
        expect(settings()).toMatchObject({ gptImage2AspectRatio: '9:16', gptImage2Resolution: '2k', ratio: '1440x2560' });
        testRuntime.enqueue.mockImplementationOnce(() => {
            expect(settings()).toMatchObject({ gptImage2AspectRatio: '16:9', gptImage2Resolution: '4k', ratio: '3840x2160' });
            return { status: 'queued' };
        });
        expect((await execute({ action: 'run_generation', payload: { nodeId: 'ratio-gen', ...parameters('16:9', '4K') } })).ok).toBe(true);
        expect(testRuntime.enqueue).toHaveBeenCalledOnce();
        const snapshot = createCanvasAgentSnapshotReader().read({ projectId: 'p', projectName: 'Canvas',
            view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
            nodes: bindings.document.nodesRef.current, connections: [] });
        expect(snapshot.nodes.find(node => node.id === 'ratio-gen')).toMatchObject({ aspectRatio: '16:9', ratio: '3840x2160' });
    });

    it('rejects an unsupported explicit ratio before changing settings or submitting generation', async () => {
        const { execute, bindings } = setup();
        await execute({ action: 'create_node', payload: { id: 'ratio-gen', type: 'gen-image',
            model: 'gpt-image-2.5-flare', prompt: 'A cinematic landscape for ratio verification', ratio: '16:9', resolution: '2K' } });
        const before = bindings.document.nodesRef.current[0].settings;
        await expect(execute({ action: 'run_generation', payload: { nodeId: 'ratio-gen', ratio: '99:1' } }))
            .rejects.toThrow('unsupported_ratio');
        expect(bindings.document.nodesRef.current[0].settings).toEqual(before);
        expect(testRuntime.enqueue).not.toHaveBeenCalled();
        expect(validateCanvasAgentAction('run_generation', { payload: { nodeId: 'ratio-gen', settings: { _recipeExactSettings: true } } }).ok).toBe(false);
    });

    it('keeps external ratios independent from the in-app chat preferences, including batch children', async () => {
        const { execute, bindings } = setup();
        bindings.session.preferencesRef.current = { auto: false, mediaType: 'image', modelId: 'nano-banana-2', ratio: '4:3', resolution: '1K' };
        const bridge = bridgeTestRuntime();
        bridge.runtime.executeBuiltin = (message) => execute(message, { preserveGenerationSettings: true, requireGenerationReceipt: true });
        const result = await executeCanvasBridgeRequest({ action: 'batch_actions', requestId: 'ratio-batch', payload: { actions: [
            { action: 'create_node', payload: { id: 'external-ratio', type: 'gen-image', model: 'gpt-image-2.5-flare', ratio: '16:9', resolution: '2K', prompt: 'A cinematic landscape for ratio verification' } },
            { action: 'run_generation', payload: { nodeId: 'external-ratio' } },
        ] } }, bridge.runtime, bridge.state.active!);
        expect(result.result.ok).toBe(true);
        expect(bindings.document.nodesRef.current.find(node => node.id === 'external-ratio')?.settings)
            .toMatchObject({ model: 'gpt-image-2.5-flare', gptImage2AspectRatio: '16:9', gptImage2Resolution: '2k' });
        expect(bindings.session.preferencesRef.current.ratio).toBe('4:3');
        const enqueued = vi.mocked(testRuntime.enqueue).mock.calls[0][0];
        expect(enqueued).toMatchObject({ preserveGenerationSettings: true });
        const queue = enqueueProductionJob({ jobs: [], maxConcurrent: 1 }, {
            ...enqueued, runId: 'run', projectId: 'project-a', nodeId: 'external-ratio',
        }).state;
        const restored = restoreProductionQueueState(serializeProductionQueueState(queue), 1);
        const { b } = generationDispatchRuntime();
        b.nodesRef = bindings.document.nodesRef;
        b.preferencesRef = bindings.session.preferencesRef;
        await createProductionGenerationDispatch(() => b).dispatch(restored.jobs[0]);
        expect(b.generate).toHaveBeenCalledWith(expect.objectContaining({ settings: expect.objectContaining({
            model: 'gpt-image-2.5-flare', ratio: '2560x1440', gptImage2AspectRatio: '16:9', gptImage2Resolution: '2k',
        }) }));
    });

    it('uses the same ratio mapping for the single-step gen_image workflow', async () => {
        const { execute, bindings } = setup();
        const result = await execute({ action: 'gen_image', payload: { taskKey: 'ratio-image', references: [],
            model: 'gpt-image-2.5-flare', ratio: '16:9', resolution: '2K', prompt: 'A cinematic landscape for ratio verification' } },
        { preserveGenerationSettings: true });
        expect(result.ok).toBe(true);
        expect(bindings.document.nodesRef.current.find(node => node.id === result.nodeId)?.settings)
            .toMatchObject({ gptImage2AspectRatio: '16:9', gptImage2Resolution: '2k', ratio: '2560x1440' });
        expect(testRuntime.enqueue).toHaveBeenCalledOnce();
    });

    it('registers the actual sketch source before dispatch and stops on a SQL error', async () => {
        const { execute } = setup();
        const payload = { taskKey: 'layer-v1', references: [], model: 'gpt-image-2.5-flare', ratio: '1:1', resolution: '2K',
            prompt: 'An isolated blue button with a short outline', sketchUi: { title: '副本', layerName: '按钮' } };
        const run = () => execute({ action: 'gen_image', payload }, { preserveGenerationSettings: true });
        testRuntime.registerSketchImage.mockClear();
        const result = await run();
        expect(result.ok).toBe(true);
        expect(testRuntime.registerSketchImage).toHaveBeenCalledWith(result.nodeId, '副本', '按钮');
        expect(testRuntime.registerSketchImage.mock.invocationCallOrder[0]).toBeLessThan(testRuntime.enqueue.mock.invocationCallOrder[0]);
        testRuntime.registerSketchImage.mockRejectedValueOnce(new Error('SQL unavailable'));
        await expect(run()).rejects.toThrow('SQL unavailable');
        expect(testRuntime.enqueue).toHaveBeenCalledOnce();
    });

    it('external requests use the real dispatcher once and report committed text nodes', async () => {
        const { execute, bindings } = setup();
        const handler = createCanvasExternalRuntime({
            context: () => ({ projectId: 'p', documentSessionId: 's', ready: true }),
            state: () => ({ nodes: bindings.document.nodesRef.current, projectId: 'p', stateVersion: 1 } as ReturnType<ReturnType<typeof createCanvasAgentSnapshotReader>['read']>),
            capabilities: () => ({}), execute,
            task: () => ({ taskId: null, status: 'idle', progress: 0, activeCount: 0 }),
            hasOutput: () => false,
            image: async () => { throw new Error('no image'); },
        });
        const request = { operation: 'action' as const, projectId: 'p', documentSessionId: 's', requestId: 'external-text',
            action: 'write_text', payload: { text: '真实执行器写入的中文大纲' } };
        await handler(request); await handler(request);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(await handler({ ...request, operation: 'task', taskId: request.requestId })).toMatchObject({ completed: true });
        expect(bindings.document.nodesRef.current).toHaveLength(1);
        expect(bindings.document.nodesRef.current[0]).toMatchObject({ type: 'text-node', content: request.payload.text });
    });

    it('integrates bridge deduplication with real commands, snapshots, persistent receipts and production undo', async () => {
        resetProductionRunCheckpointsForTests();
        const { execute, bindings } = setup();
        const s = bridgeTestRuntime();
        const run = s.state.active!;
        saveProductionRunCheckpoint({ run });
        const reader = createCanvasAgentSnapshotReader();
        s.runtime.getState = () => reader.read({ projectId: 'project-a', projectName: 'Canvas',
            view: { x: 0, y: 0, zoom: 1 }, selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [],
            nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        s.runtime.getNodes = () => bindings.document.nodesRef.current;
        s.runtime.getConnections = () => bindings.document.connectionsRef.current;
        s.runtime.executeBuiltin = vi.fn(execute);
        s.runtime.writeReceipt = upsertProductionActionReceipt;
        s.runtime.lookupReceipt = lookupSucceededReceiptResult;
        const registry = createCanvasBridgeRequestRegistry();
        const send = (requestId: string, action: string, payload: Record<string, unknown>) => registry(
            s.runtime.session, 'project-a', JSON.stringify([run.id, requestId]), s.runtime.isCurrent,
            () => executeCanvasBridgeRequest({ requestId, action, payload }, s.runtime, run));
        expect((await send('create-ref', 'create_node', { id: 'ref', type: 'text-node', content: 'reference' })).ok).toBe(true);
        expect((await send('create-gen', 'create_node', { id: 'gen', type: 'gen-image', prompt: 'initial' })).ok).toBe(true);
        expect((await send('connect', 'connect_nodes', { from: 'ref', to: 'gen' })).ok).toBe(true);
        expect((await send('update', 'update_node', { nodeId: 'gen', prompt: 'final image prompt', resolution: '4K' })).ok).toBe(true);
        const [first, duplicate] = await Promise.all([
            send('generate-once', 'run_generation', { nodeId: 'gen' }),
            send('generate-once', 'run_generation', { nodeId: 'gen' }),
        ]);
        expect(first).toMatchObject({ ok: true, submittedNodeIds: ['gen'] });
        expect(duplicate).toEqual(first);
        expect(testRuntime.enqueue).toHaveBeenCalledOnce();
        expect(bindings.production.generate).not.toHaveBeenCalled();
        expect(bindings.document.nodesRef.current.find((n) => n.id === 'gen')).toMatchObject({ prompt: 'final image prompt', settings: { resolution: '4K' } });
        const receipt = loadProductionRunCheckpoint('project-a')?.receipts.find((r) => r.requestId === 'generate-once');
        expect(receipt).toMatchObject({ status: 'succeeded', projectId: 'project-a', submittedNodeIds: ['gen'] });
        const calls = vi.mocked(s.runtime.executeBuiltin).mock.calls.length;
        const reused = await executeCanvasBridgeRequest({ requestId: 'generate-once', action: 'run_generation', payload: { nodeId: 'gen' } }, s.runtime, run);
        expect(reused.result.reused).toBe(true);
        expect(s.runtime.executeBuiltin).toHaveBeenCalledTimes(calls);
        const undo = prepareProductionRunUndo({ runId: run.id,
            currentNodes: bindings.document.nodesRef.current, currentConnections: bindings.document.connectionsRef.current,
            currentRevision: s.runtime.getState().stateVersion! });
        expect(undo).toMatchObject({ ok: true, nodes: [], connections: [] });
        if (undo.ok) expect(undo.removedNodeIds).toEqual(expect.arrayContaining(['ref', 'gen']));
    });
    it.each([false, true])('executes exact Recipe settings through compilation, validation and real commands (bound=%s)', async (bound) => {
        const { execute, bindings } = setup();
        const s = recipeTestRuntime();
        if (bound) {
            await execute({ action: 'create_node', payload: { id: 'existing', type: 'gen-image', prompt: 'old' } });
            s.recipe.slots[0].boundNodeId = 'existing';
        }
        bindings.session.preferencesRef.current = { auto: false, mediaType: 'image', modelId: 'qwen-image-edit', ratio: '16:9', resolution: '2K' };
        s.runtime.getDocument = () => ({ nodes: bindings.document.nodesRef.current, connections: bindings.document.connectionsRef.current });
        const readState = s.runtime.getState;
        s.runtime.getState = () => { s.state.nodes = bindings.document.nodesRef.current; return readState(); };
        s.runtime.getBridge = () => ({ executeAction: execute });
        const plan = compileProductionRecipeExecution({ recipe: s.recipe, projectId: 'project-a', ...s.runtime.getDocument(), now: 20 });
        if (bound) {
            // Reproduce the historical failure, then exercise the legacy-plan adapter.
            plan.actions[0].payload.settings = { _recipeExactSettings: true };
            expect(validateCanvasAgentAction('update_node', { payload: plan.actions[0].payload }, { skipNodeExistenceCheck: true }))
                .toEqual({ ok: false, error: 'settings key not allowed on update: _recipeExactSettings' });
        }
        const result = await executeProductionRecipe({ plan }, s.runtime);
        expect(result.ok).toBe(true);
        const output = bindings.document.nodesRef.current.find((n) => n.id === plan.outputNodeIds[0])!;
        expect(output.settings).toMatchObject({ model: 'gemini-3.1-flash-image-preview', resolution: '4K', ratio: '1:1', batchCount: 1, _recipeExactSettings: true });
        expect(output).not.toHaveProperty('_recipeExactSettings');
        expect(output.prompt).toContain('生成测试素材');
        expect(testRuntime.enqueue).toHaveBeenCalledWith({ nodeId: output.id });
        expect(s.state.active?.status).toBe('waiting_generation');
        expect(bindings.production.generate).not.toHaveBeenCalled();
    });
    it('does not let Recipe metadata bypass forbidden settings or submit generation after a failed update', async () => {
        const { execute, bindings } = setup();
        const s = recipeTestRuntime();
        s.runtime.getBridge = () => ({ executeAction: execute });
        const plan = s.plan();
        plan.actions[0].payload.settings = { _recipeExactSettings: true, apiKey: 'not-a-real-key' };
        const result = await executeProductionRecipe({ plan }, s.runtime);
        expect(result).toMatchObject({ ok: false, completedActionIds: [], error: expect.stringContaining('forbidden field') });
        expect(bindings.document.nodesRef.current).toEqual([]);
        expect(testRuntime.enqueue).not.toHaveBeenCalled();
    });
    it('creates, connects, updates 4K settings, focuses and queues against fresh refs during interaction', async () => {
        testRuntime.interacting = true;
        const { execute, bindings, scheduleFlush } = setup();
        const result = await execute({ action: 'batch_actions', payload: { actions: [
            { action: 'create_node', payload: { id: 'text', type: 'text-node', content: 'test reference' } },
            { action: 'create_node', payload: { id: 'gen', type: 'gen-image', prompt: 'initial' } },
            { action: 'connect_nodes', payload: { from: 'NEW_NODE_1', to: 'NEW_NODE_2' } },
            { action: 'update_node', payload: { nodeId: 'NEW_NODE_2', prompt: 'final image prompt', resolution: '4K' } },
            { action: 'select_node', payload: { nodeId: 'gen' } },
            { action: 'run_generation', payload: { nodeId: 'gen' } },
        ] } });
        expect(result).toMatchObject({ ok: true, submittedNodeIds: ['gen'] });
        expect(bindings.document.connectionsRef.current).toEqual([expect.objectContaining({ from: 'text', to: 'gen' })]);
        expect(bindings.document.nodesRef.current.find((node) => node.id === 'gen'))
            .toMatchObject({ prompt: 'final image prompt', settings: { resolution: '4K' } });
        expect(bindings.viewport.selectNodes).toHaveBeenCalledWith(new Set(['gen']));
        const node = bindings.document.nodesRef.current.find((item) => item.id === 'gen')!;
        expect(bindings.viewport.commitView).toHaveBeenCalledWith({
            zoom: 2, x: 500 - (node.x + node.width / 2) * 2, y: 300 - (node.y + node.height / 2) * 2,
        });
        expect(testRuntime.enqueue).toHaveBeenCalledWith({ nodeId: 'gen' });
        expect(bindings.production.generate).not.toHaveBeenCalled();
        expect(bindings.document.setNodes).not.toHaveBeenCalled();
        expect(testRuntime.idle.length).toBeGreaterThanOrEqual(2);
        testRuntime.idle.forEach((commit) => commit());
        expect(bindings.document.setNodes).toHaveBeenCalledOnce();
        expect(bindings.document.setConnections).toHaveBeenCalledOnce();
        expect(scheduleFlush).toHaveBeenCalledOnce();
    });
    it('does not report completion when an external batch generation waits for a manual video click', async () => {
        const { execute, bindings } = setup();
        await execute({ action: 'create_node', payload: { id: 'video', type: 'gen-video', prompt: 'a detailed video prompt' } });
        const node = bindings.document.nodesRef.current.find(node => node.id === 'video')!;
        node.settings = { ...node.settings, _agentAwaitUserPlay: true };
        const result = await execute({ action: 'batch_actions', payload: { actions: [
            { action: 'run_generation', payload: { nodeId: 'video' } },
        ] } }, { requireGenerationReceipt: true });
        expect(result).toMatchObject({ ok: false, submittedNodeIds: [], error: expect.stringContaining('generation_not_submitted') });
        expect(testRuntime.enqueue).not.toHaveBeenCalled();
    });
    it('publishes idle batch node and edge writes once after the parent flush', async () => {
        const { execute, bindings } = setup();
        const result = await execute({ action: 'batch_actions', payload: { actions: [
            { action: 'create_node', payload: { id: 'text', type: 'text-node', content: 'test reference' } },
            { action: 'create_node', payload: { id: 'gen', type: 'gen-image', prompt: 'initial' } },
            { action: 'connect_nodes', payload: { from: 'NEW_NODE_1', to: 'NEW_NODE_2' } },
            { action: 'update_node', payload: { nodeId: 'NEW_NODE_2', prompt: 'final', resolution: '4K' } },
        ] } });
        expect(result).toMatchObject({ ok: true });
        expect(bindings.document.nodesRef.current.map((node) => node.id)).toEqual(['text', 'gen']);
        expect(bindings.document.setNodes).toHaveBeenCalledOnce();
        expect(bindings.document.setConnections).toHaveBeenCalledOnce();
    });
    it('reads replacement project refs and callbacks without recreating the dispatcher', async () => {
        const first = setup();
        const replacement = setup();
        first.latest.current = replacement.bindings;
        await first.execute({ action: 'create_node', payload: { id: 'new-project', type: 'text-node', content: 'kept' } }, { deferFlush: true });
        expect(first.bindings.document.nodesRef.current).toEqual([]);
        expect(replacement.bindings.document.nodesRef.current).toEqual([expect.objectContaining({ id: 'new-project' })]);
        await first.execute({ action: 'select_node', payload: { nodeId: 'new-project' } }, { deferFlush: true });
        expect(replacement.bindings.viewport.selectNode).toHaveBeenCalledWith('new-project');
        expect(first.bindings.viewport.selectNode).not.toHaveBeenCalled();
    });
    it('retains redesign and generation-protection gates through the new adapters', async () => {
        const { execute, bindings } = setup();
        await execute({ action: 'create_node', payload: { id: 'gen', type: 'gen-image', prompt: 'original' } }, { deferFlush: true });
        bindings.session.forceNewRef.current = true;
        bindings.session.createdNodeIdsRef.current.clear();
        const update = await execute({ action: 'update_node', payload: { nodeId: 'gen', prompt: 'overwrite' } }, { deferFlush: true });
        expect(update.ok).toBe(false);
        expect(bindings.document.nodesRef.current[0].prompt).toBe('original');
        bindings.session.redesignGateRef.current = true;
        expect(await execute({ action: 'run_generation', payload: { nodeId: 'gen' } })).toMatchObject({ ok: false });
        expect(testRuntime.enqueue).not.toHaveBeenCalled();
    });
});
