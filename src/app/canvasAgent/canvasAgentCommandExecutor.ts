import { executeCanvasAgentGenerateImage } from './canvasAgentGenerateImageAction';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasAgentActionOptions, CanvasAgentPayload } from './canvasAgentActionRuntime';
import type { CanvasAgentControllerBindings } from './canvasAgentControllerBindings';
import { createCanvasAgentCommandContext } from './canvasAgentCommandContext';
import { createCanvasAgentProductionAdapter } from './canvasAgentProductionAdapter';
import { buildCanvasAgentSettings } from './canvasAgentSettings';
import { executeCanvasAgentCreateNode, type CanvasAgentCreateNodeRuntime } from './canvasAgentCreateNodeAction';
import { executeCanvasAgentCreateImageSeries } from './canvasAgentImageSeriesAction';
import { executeCanvasAgentRunGeneration } from './canvasAgentRunGenerationAction';
import { TRACKED_GENERATION_TYPES } from './canvasAgentRunGenerationPolicy';
import { executeCanvasAgentUpdateNode } from './canvasAgentNodeActions';
import { executeCanvasAgentConnectNodes, executeCanvasAgentConnectMultiRefs, moveCanvasAgentTargetDownstream, normalizeCanvasAgentMultiReferenceIds } from './canvasAgentConnectionActions';
import { executeCanvasAgentSelectNode, executeCanvasAgentDeleteNode, executeCanvasAgentCleanupOrphanNodes, executeCanvasAgentHistory, executeCanvasAgentArrangeNodes } from './canvasAgentCoreActions';
import { stabilizeCanvasAgentReferenceUrls } from './canvasAgentReferenceAssets';
import { resolveCanvasAgentInputImagePayload } from '../../utils/codexImageBridge';
import { applyChatAgentGenPrefsToPayload } from '../../utils/chatAgentGenPrefs';
import { executeCanvasAgentDirectorAction } from './canvasAgentDirectorActions';
import { executeCanvasAgentComponentRun, isComponentRunNode } from './canvasAgentComponentRun';

/** Domain command routing; no React subscriptions, batch ordering or transport state. */
export async function executeCanvasAgentCommand(
    action: string,
    payload: CanvasAgentPayload,
    bindings: CanvasAgentControllerBindings,
    options?: CanvasAgentActionOptions,
): Promise<CanvasAgentExecuteResult | null> {
    const { document, viewport, session } = bindings;
    const { mutations, resolveNode, getCanvasSize, getViewportCenter } = createCanvasAgentCommandContext(bindings, action === 'gen_image' ? { ...options, deferFlush: true } : options);
    const production = createCanvasAgentProductionAdapter(bindings, mutations, options?.assertCurrent, options?.preserveGenerationSettings);
    // External agents own their explicit settings; the in-app chat's saved choices belong to that chat.
    if (options?.preserveGenerationSettings) production.mergeGenerationPreferences = settings => settings;
    const assets = session.imageAssetsRef.current.map((asset) => ({ ...asset }));
    const resolveInputImage = (input: CanvasAgentPayload) => resolveCanvasAgentInputImagePayload(
        input, assets, session.imageAssetCursorRef,
    );
    const hasInputImageAssets = () => session.imageAssetsRef.current.length > 0;
    const markSessionCreatedGeneratedNode = (id: string) => { session.createdNodeIdsRef.current.add(id); };
    const hasQueueDispatcher = production.hasQueueDispatcher;

    const createRuntime: CanvasAgentCreateNodeRuntime = {
        mutations,
        sessionCreatedGeneratedNodeIds: session.createdNodeIdsRef.current,
        forceNewGeneratedNode: session.forceNewRef.current,
        layoutState: session.layoutRef.current,
        selectedNodeId: viewport.selectedNodeIdRef.current,
        getViewportCenter,
        buildSettings: buildCanvasAgentSettings,
        mergeGenerationPreferences: production.mergeGenerationPreferences,
        resolveInputImage, hasInputImageAssets,
        reportInputImageError: (error) => console.warn('[CanvasAgent] input-image 归一化失败，回退原 content:', error),
        markSessionCreatedGeneratedNode,
        selectNode: viewport.selectNode,
        generation: {
            ...production,
            tryEnqueue: production.tryEnqueue,
            hasQueueDispatcher,
            scheduleFrame: (callback) => requestAnimationFrame(callback),
        },
    };

    switch (action) {
        case 'gen_image':
            return executeCanvasAgentGenerateImage(payload, createRuntime, production, assets, options?.assertCurrent);
        case 'write_text': {
            const text = String(payload.content || payload.text || payload.prompt || '').trim();
            if (!text) return { ok: false, error: 'write_text requires content' };
            const existingId = String(payload.nodeId || payload.id || '').trim();
            const token = Date.now();
            const stamp = (nodeId: string) => {
                mutations.commitNodes((nodes) => nodes.map((node) => (
                    node.id === nodeId
                        ? {
                            ...node,
                            prompt: text,
                            content: text,
                            settings: { ...(node.settings || {}), text, _agentTypeToken: token },
                        }
                        : node
                )));
            };
            if (existingId) {
                const updated = await executeCanvasAgentUpdateNode({
                    ...payload,
                    nodeId: existingId,
                    content: text,
                    prompt: text,
                }, {
                    mutations,
                    buildSettings: buildCanvasAgentSettings,
                    resolveInputImage,
                    hasInputImageAssets,
                    shouldProtectGeneratedNode: () => false,
                });
                if (!updated?.ok) return updated ?? { ok: false, error: 'write_text failed' };
                stamp(String(updated.nodeId || existingId));
                return { ...updated, nodeId: updated.nodeId || existingId };
            }
            const created = await executeCanvasAgentCreateNode('create_node', {
                ...payload,
                id: undefined,
                nodeId: undefined,
                type: 'text-node',
                content: text,
                prompt: text,
                nodeName: typeof payload.nodeName === 'string' && payload.nodeName.trim()
                    ? payload.nodeName
                    : '文字',
                forceNew: true,
                skipAutoRun: true,
                run: false,
            }, createRuntime);
            if (!created.ok || !created.nodeId) return created;
            stamp(created.nodeId);
            return created;
        }
        case 'create_image_series':
            return executeCanvasAgentCreateImageSeries(payload, {
                ...production,
                getViewportCenter: () => {
                    const center = getViewportCenter();
                    return {
                        x: typeof payload.x === 'number' ? payload.x : center.x,
                        y: typeof payload.y === 'number' ? payload.y : center.y,
                    };
                },
                applyGenerationPreferencesToPayload: (input) => options?.preserveGenerationSettings ? input : applyChatAgentGenPrefsToPayload(
                    'create_node', input, session.preferencesRef.current,
                ),
                buildSettings: buildCanvasAgentSettings,
                stabilizeReferenceUrls: stabilizeCanvasAgentReferenceUrls,
                getTurnImageAssetIds: () => session.imageAssetsRef.current.map((asset) => asset.assetId || ''),
                markSessionCreatedGeneratedNode,
                selectNode: viewport.selectNode,
                tryEnqueue: production.tryEnqueue,
            });
        case 'create_node':
        case 'create_gen_image':
            if (payload.type === 'gen-3d' && payload.run === true && !payload.skipAutoRun) {
                const created = await executeCanvasAgentCreateNode(action, { ...payload, skipAutoRun: true }, createRuntime);
                if (!created.ok || !created.nodeId) return created;
                return executeCanvasAgentRunGeneration({ nodeId: created.nodeId }, production);
            }
            return executeCanvasAgentCreateNode(action, payload, createRuntime);
        case 'update_node':
            return executeCanvasAgentUpdateNode(payload, {
                mutations, buildSettings: buildCanvasAgentSettings, resolveInputImage, hasInputImageAssets,
                shouldProtectGeneratedNode: (node) => session.forceNewRef.current &&
                    !session.createdNodeIdsRef.current.has(node.id) &&
                    (node.type === 'gen-image' || node.type === 'gen-video') &&
                    Boolean(String(node.prompt || '').trim()) && !node.isGenerating,
            });
        case 'connect_nodes':
        case 'connect_multi_refs': {
            const result = action === 'connect_nodes'
                ? executeCanvasAgentConnectNodes(payload, mutations)
                : executeCanvasAgentConnectMultiRefs(payload, mutations);
            if (result?.ok && result.nodeId) {
                const sources = (action === 'connect_nodes'
                    ? [String(payload.from || payload.fromNodeId || '')]
                    : normalizeCanvasAgentMultiReferenceIds(payload.fromNodes ?? payload.refs ?? payload.from))
                    .map((id) => resolveNode(id)?.id || id);
                moveCanvasAgentTargetDownstream(mutations, result.nodeId, sources,
                    (id) => session.createdNodeIdsRef.current.has(id));
            }
            return result;
        }
        case 'select_node':
            return executeCanvasAgentSelectNode(payload, {
                resolveNode, getCanvasSize, getView: () => viewport.viewRef.current,
                commitView: viewport.commitView,
                selectNode: (id) => {
                    viewport.selectNode(id);
                    viewport.selectNodes(new Set([id]));
                },
            });
        case 'run_generation':
        case 'execute_node': {
            if (isComponentRunNode(resolveNode(String(payload.nodeId || payload.id || '')))) {
                return executeCanvasAgentComponentRun(payload, { mutations, buildSettings: buildCanvasAgentSettings });
            }
            if (options?.requireGenerationReceipt) {
                const node = resolveNode(String(payload.nodeId || payload.id || ''));
                if (!node || !TRACKED_GENERATION_TYPES.has(node.type)) return { ok: false, error: 'task_tracking_unavailable: 此节点没有可核验的生成任务，请通过 Recipe 使用' };
                if (production.hasActiveDispatch(node.id) || production.hasActiveHistoryTask(node.id)) return { ok: false, error: 'node_busy: 已有任务，请等待或创建新节点' };
            }
            const result = await executeCanvasAgentRunGeneration(payload, production);
            if (options?.requireGenerationReceipt && (!result || (result.ok && !result.submittedNodeIds?.length))) {
                return { ok: false, nodeId: result?.nodeId, error: 'generation_not_submitted: 未取得生成提交回执，请检查节点状态' };
            }
            return result ?? { ok: true };
        }
        case 'delete_node':
            return executeCanvasAgentDeleteNode(payload, { deleteNodes: document.deleteNodes });
        case 'cleanup_orphan_nodes':
            return executeCanvasAgentCleanupOrphanNodes(payload, {
                ...mutations,
                preserveHistoryBeforeDeletion: document.preserveHistoryBeforeDeletion,
                cleanupNodes: (deleted, remaining) => {
                    void import('../../utils/nodeCleanup')
                        .then((module) => { module.cleanupNodesBatch(deleted, remaining); })
                        .catch(() => undefined);
                },
            });
        case 'arrange_nodes':
            return executeCanvasAgentArrangeNodes(payload, mutations);
        case 'director_create':
        case 'director_get_scene':
        case 'director_edit_scene':
        case 'director_capture':
            if (!bindings.director) return { ok: false, error: '3D 导演台未接入此画布' };
            return executeCanvasAgentDirectorAction(action, payload, {
                ...bindings.director, mutations, getViewportCenter, assertCurrent: options?.assertCurrent,
            });
        case 'undo':
            return executeCanvasAgentHistory('undo', document.undoCanvas);
        case 'redo':
            return executeCanvasAgentHistory('redo', document.redoCanvas);
        default:
            console.warn('[CanvasAgent] unsupported action:', action);
            return { ok: true };
    }
}
