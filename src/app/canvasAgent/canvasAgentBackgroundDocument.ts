import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { getProjectAutosavePatch, getProjectPayload, listProjects } from '../../utils/projectStore';
import { applyProjectAutosavePatch, parseProjectAutosavePatch, ProjectAutosaveDeltaTracker } from '../../utils/projectAutosavePatch';
import { applyStableLocalPreviewHints, collectLocalCacheAssetIdsFromNodes, remapLocalRefAssetsToCurrentCache } from '../../utils/projectLocalRefPersist';
import { containsBase64Media, hydrateProjectData } from '../../utils/blobSerialization';
import { taskRuntimeStore } from '../../stores/taskRuntimeStore';
import { captureStudioCanvasBackground, establishLegacySnapshot, isStudioCanvasParked, isStudioCanvasProjectLive,
    parkStudioCanvasNode, updateStudioCanvasBackgroundMetadata } from '../generation/canvasGenerationBackground';
import { parseProjectPayloadJson } from '../projectPersistence/prepareProjectOpen';
import { resolveProjectAssetRefs } from '../projectPersistence/resolveProjectAssetRefs';
import { persistProjectDelta } from '../projectPersistence/persistProjectDelta';
import type { ProjectPayload } from '../projectPersistence/projectTypes';
import type { CanvasAgentControllerBindings } from './canvasAgentControllerBindings';
import type { CanvasAgentSnapshotInput } from './canvasAgentSnapshotReader';
import type { ExternalCanvasDocument } from './canvasExternalRuntime';
import { withCanvasAgentProjectWrite } from './canvasAgentProjectActivity';
import { createCanvasAgentController } from './canvasAgentController';
import { prepareCanvasAgentAction } from './canvasAgentActionPreparation';
import { executeCanvasAgentCommand } from './canvasAgentCommandExecutor';
import { createCanvasAgentSession } from './canvasAgentSession';
import { isCanvasAgentRunnableNode } from './canvasAgentRunGenerationPolicy';
import { readCanvasExternalImage } from './canvasExternalImage';

export type BackgroundGeneration = {
    id: string;
    projectId: string;
    nodes: CanvasNode[];
    connections: Connection[];
    sources: CanvasNode[];
};
export type BackgroundSnapshotInput = Pick<CanvasAgentSnapshotInput, 'projectId' | 'projectName' | 'view' | 'nodes' | 'connections'>;

type Options = {
    snapshot: (input: BackgroundSnapshotInput) => ReturnType<ExternalCanvasDocument['state']>;
    start: (run: BackgroundGeneration) => void;
    historyRef: { current: HistoryItem[] };
    platformGroups?: CanvasAgentControllerBindings['session']['platformGroupsRef']['current'];
    assertWritable: () => void;
};

export async function openCanvasAgentBackgroundDocument(projectId: string, options: Options): Promise<ExternalCanvasDocument> {
    const overlay = captureStudioCanvasBackground(projectId);
    const [raw, patch, projects] = await Promise.all([getProjectPayload(projectId), getProjectAutosavePatch(projectId), listProjects()]);
    const project = projects.find(item => item.id === projectId);
    if (!raw || !project) throw new Error('project_not_found: 找不到原画布');
    const projectName = project.name;
    const saved = applyProjectAutosavePatch(await parseProjectPayloadJson(raw) as ProjectPayload, parseProjectAutosavePatch(patch));
    const view = saved.view ?? { x: 0, y: 0, zoom: 1 };
    const hydrate = async (payload: ProjectPayload, createObjectURL?: (blob: Blob) => string): Promise<ProjectPayload> => {
        if (raw.includes('__projectAsset') || patch?.includes('__projectAsset')) {
            await resolveProjectAssetRefs(payload, projectId, () => {}, createObjectURL);
        }
        return containsBase64Media(payload) ? (await hydrateProjectData(payload, 10, createObjectURL)).data : payload;
    };
    return {
        // Revision identity comes from disk/active tasks, before regenerating any blob URLs for media.
        state: () => options.snapshot({ projectId, projectName, view,
            nodes: overlay(saved.nodes || []), connections: saved.connections || [] }),
        image: async (id, maxEdge) => {
            const nodes = structuredClone(overlay(saved.nodes || []).filter(node => node.id === id));
            const assetIds = collectLocalCacheAssetIdsFromNodes(nodes);
            const urls: string[] = [];
            try {
                // Do not hydrate other canvas media or migrate the entire project's asset map for one read.
                const payload = await hydrate({ nodes, connections: [], groups: [], view, cacheDir: saved.cacheDir,
                    assetIdToLocalPath: Object.fromEntries(Object.entries(saved.assetIdToLocalPath || {}).filter(([key]) => assetIds.has(key))),
                }, blob => { const url = URL.createObjectURL(blob); urls.push(url); return url; });
                await remapLocalRefAssetsToCurrentCache(payload);
                return await readCanvasExternalImage(id, await applyStableLocalPreviewHints(payload.nodes), maxEdge);
            } finally { urls.forEach(url => URL.revokeObjectURL(url)); }
        },
        execute: (message, commandOptions) => withCanvasAgentProjectWrite(projectId, async () => {
            const assertCurrent = () => {
                commandOptions.assertCurrent?.();
                options.assertWritable();
                if (isStudioCanvasProjectLive(projectId)) throw new Error('project_busy: 原画布已打开，请重新读取其状态');
            };
            assertCurrent();
            const payload = await hydrate({ ...saved, nodes: overlay(saved.nodes || []) });
            const nodesRef = { current: payload.nodes }, connectionsRef = { current: payload.connections || [] };
            const viewRef = { current: view };
            const agent = createCanvasAgentSession();
            if (options.platformGroups) agent.session.platformGroupsRef.current = options.platformGroups;
            const sources = new Map<string, CanvasNode>();
            const busy = (id: string) => isStudioCanvasParked(id, projectId) || taskRuntimeStore.getNodeGeneratingSnapshot(id);
            const generate = (node: CanvasNode) => {
                assertCurrent();
                if (!isCanvasAgentRunnableNode(node)) throw new Error('foreground_required: 此节点需要前台运行');
                if (busy(node.id) || sources.has(node.id)) throw new Error('node_busy: 此节点已有生成任务');
                sources.set(node.id, node);
                return Promise.resolve();
            };
            const bindings: CanvasAgentControllerBindings = {
                background: true,
                document: { ...agent.flush, nodesRef, connectionsRef,
                    setNodes: action => { nodesRef.current = typeof action === 'function' ? action(nodesRef.current) : action; },
                    setConnections: action => { connectionsRef.current = typeof action === 'function' ? action(connectionsRef.current) : action; },
                    generateId: () => crypto.randomUUID(),
                    deleteNodes: () => false, preserveHistoryBeforeDeletion: () => {},
                },
                viewport: { canvasRef: { current: null }, viewRef, selectedNodeIdRef: { current: null },
                    commitView: () => {}, selectNode: () => {}, selectNodes: () => {} },
                session: agent.session, flushStateRef: agent.flushStateRef,
                production: { dispatchRef: agent.dispatchRef, historyRef: options.historyRef, generate,
                    executeNode: id => { const node = nodesRef.current.find(item => item.id === id); if (node) return generate(node); } },
            };
            const tracker = new ProjectAutosaveDeltaTracker();
            const collections = { groups: payload.groups || [], canvasTextBoxes: payload.canvasTextBoxes || [], canvasDoodleStrokes: payload.canvasDoodleStrokes || [] };
            const capture = () => ({ ...collections, nodes: nodesRef.current, connections: connectionsRef.current, view: viewRef.current });
            // Save the refs before starting any paid generation.
            tracker.reset(capture());
            const execute = createCanvasAgentController({
                background: true, getNodes: () => nodesRef.current, scheduleFlush: () => {},
                prepare: (action, opts) => prepareCanvasAgentAction(action, {
                    nodes: nodesRef.current, connections: connectionsRef.current,
                    preferences: agent.session.preferencesRef.current, platformGroups: agent.session.platformGroupsRef.current,
                    redesignGate: false, warn: console.warn,
                }, opts),
                executeCommand: (action, args, opts) => executeCanvasAgentCommand(action, args, bindings, opts),
            });
            const result = await execute(message, { ...commandOptions, assertCurrent, requireGenerationReceipt: true, preserveGenerationSettings: true });
            assertCurrent();
            const delta = tracker.capture(capture());
            if (delta?.upserts.some(node => busy(node.id)) || delta?.deletedIds.some(busy)) {
                throw new Error('node_busy: 运行中的节点暂不能修改');
            }
            if (!delta && !sources.size) return result;
            const freshProjectName = (await listProjects()).find(item => item.id === projectId)?.name || projectName;
            const snapshotId = payload.__snapshotId || await establishLegacySnapshot({ projectId, projectName: freshProjectName });
            if (delta) await persistProjectDelta({ projectId, projectName: freshProjectName, baseSnapshotId: snapshotId, delta });
            updateStudioCanvasBackgroundMetadata(projectId, freshProjectName, snapshotId, nodesRef.current.length);
            if (sources.size) {
                assertCurrent();
                await remapLocalRefAssetsToCurrentCache(payload);
                const nodes = await applyStableLocalPreviewHints(nodesRef.current);
                assertCurrent();
                for (const node of sources.values()) {
                    parkStudioCanvasNode({ projectId, projectName: freshProjectName, snapshotId, nodeCount: nodes.length, node });
                }
                options.start({ id: crypto.randomUUID(), projectId, nodes, connections: connectionsRef.current, sources: [...sources.values()] });
            }
            return result;
        }),
    };
}
