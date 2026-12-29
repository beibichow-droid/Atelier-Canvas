import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { hasSamePortConnection } from '../../utils/connectionDuplicate';
import { createNode } from '../../utils/nodeFactory';
import type {
    CanvasAgentMutationRuntime,
    CanvasAgentPayload,
} from './canvasAgentActionRuntime';
import {
    prepareCanvasAgentImageSeries,
    type CanvasAgentImageSeriesPlanItem,
} from './canvasAgentImageSeriesPolicy';
import { readUsableCanvasAgentPrompt } from './canvasAgentRunGenerationPolicy';

export interface CanvasAgentImageSeriesRuntime {
    mutations: CanvasAgentMutationRuntime;
    getViewportCenter: () => { x: number; y: number };
    applyGenerationPreferencesToPayload: (
        payload: CanvasAgentPayload,
    ) => CanvasAgentPayload;
    buildSettings: (payload: CanvasAgentPayload) => Record<string, unknown>;
    mergeGenerationPreferences: (
        settings: Record<string, unknown>,
    ) => Record<string, unknown>;
    stabilizeReferenceUrls: (
        node: CanvasNode | null | undefined,
        fallback: readonly string[],
    ) => Promise<string[]>;
    getTurnImageAssetIds: () => readonly string[];
    markSessionCreatedGeneratedNode: (nodeId: string) => void;
    selectNode: (nodeId: string) => void;
    tryEnqueue: (nodeId: string) => { status?: string } | boolean | null;
    hasQueueDispatcher?: () => boolean;
    addActiveDispatch: (nodeId: string) => void;
    removeActiveDispatch: (nodeId: string) => void;
    noteGenerationStarted: (nodeId: string) => void;
    setGeneratingVisual: (nodeId: string, generating: boolean) => void;
    generate: (node: CanvasNode) => unknown;
    error: (...args: unknown[]) => void;
}

interface PreparedCanvasAgentSeriesNode {
    item: CanvasAgentImageSeriesPlanItem;
    settings: Record<string, unknown>;
    sourceNode?: CanvasNode;
}

function createSeriesNodes(
    prepared: readonly PreparedCanvasAgentSeriesNode[],
    runtime: CanvasAgentImageSeriesRuntime,
): CanvasNode[] {
    const reservedIds = new Set(prepared.map(({ item }) => item.id));
    const merged = runtime.mutations.commitNodes((previous) => {
        let next = previous.filter((node) => !reservedIds.has(node.id));
        for (const { item, settings } of prepared) {
            const created = createNode(
                item.id,
                'gen-image',
                item.x,
                item.y,
                item.nodeName,
                settings,
                next,
            );
            created.width = item.width;
            created.height = item.height;
            created.prompt = item.prompt;
            created.settings = runtime.mergeGenerationPreferences({
                ...(created.settings || {}),
                ...settings,
            });
            next = [...next, created];
        }
        return next;
    });
    const nodesById = new Map(merged.map((node) => [node.id, node]));
    return prepared
        .map(({ item }) => nodesById.get(item.id))
        .filter((node): node is CanvasNode => Boolean(node));
}

function connectSeriesReferences(
    prepared: readonly PreparedCanvasAgentSeriesNode[],
    createdNodeIds: ReadonlySet<string>,
    runtime: CanvasAgentImageSeriesRuntime,
): void {
    const turnAssetIds = new Set(
        runtime.getTurnImageAssetIds().map((id) => String(id || '').trim()).filter(Boolean),
    );
    const sharedSourceIds = new Set<string>();
    if (turnAssetIds.size >= 1) {
        for (const node of runtime.mutations.getNodes()) {
            if (node.type !== 'input-image') continue;
            const settings = (node.settings || {}) as Record<string, unknown>;
            const assetId = String(
                settings._localCacheAssetId || settings._assetId || '',
            ).trim();
            if (assetId && turnAssetIds.has(assetId)) sharedSourceIds.add(node.id);
        }
    }
    const links: Array<{ from: string; to: string }> = [];
    for (const { item, sourceNode } of prepared) {
        if (!createdNodeIds.has(item.id)) continue;
        const sourceIds = new Set(sharedSourceIds);
        if (sourceNode?.id) sourceIds.add(sourceNode.id);
        for (const sourceId of sourceIds) links.push({ from: sourceId, to: item.id });
    }
    if (links.length === 0) return;
    runtime.mutations.commitConnections((previous) => {
        let next = previous;
        for (const { from, to } of links) {
            if (hasSamePortConnection(next, from, to, 'default')) continue;
            if (next === previous) next = [...previous];
            next.push({ id: runtime.mutations.generateId(), from, to });
        }
        return next;
    });
}

function setSeriesNodesGenerating(
    nodeIds: ReadonlySet<string>,
    generating: boolean,
    runtime: CanvasAgentImageSeriesRuntime,
): void {
    if (nodeIds.size === 0) return;
    runtime.mutations.commitNodes((previous) =>
        previous.map((node) => {
            if (!nodeIds.has(node.id)) return node;
            const settings = { ...(node.settings || {}) } as Record<string, unknown>;
            return {
                ...node,
                isGenerating: generating,
                ...(generating ? { errorMsg: undefined } : {}),
                settings: generating
                    ? {
                          ...settings,
                          isGenerating: true,
                          progress: Math.max(5, Number(settings.progress) || 0),
                          error: null,
                      }
                    : { ...settings, isGenerating: false },
            };
        }),
    );
}

function dispatchSeriesGenerations(
    nodes: readonly CanvasNode[],
    runtime: CanvasAgentImageSeriesRuntime,
): string[] {
    const submittedNodeIds: string[] = [];
    const directNodes: CanvasNode[] = [];
    for (const node of nodes) {
        if (!readUsableCanvasAgentPrompt(node, undefined, 1)) continue;
        runtime.noteGenerationStarted(node.id);
        runtime.setGeneratingVisual(node.id, true);
        if (runtime.hasQueueDispatcher?.() && runtime.tryEnqueue(node.id)) submittedNodeIds.push(node.id);
        else directNodes.push(node);
    }
    for (const node of directNodes) runtime.addActiveDispatch(node.id);
    setSeriesNodesGenerating(new Set(nodes.map((node) => node.id)), true, runtime);

    const failedIds = new Set<string>();
    for (const node of directNodes) {
        runtime.noteGenerationStarted(node.id);
        runtime.setGeneratingVisual(node.id, true);
        try {
            const generationRun = runtime.generate(node);
            submittedNodeIds.push(node.id);
            void Promise.resolve(generationRun)
                .catch((error) => {
                    runtime.error(
                        '[CanvasAgent] create_image_series generation failed:',
                        node.id,
                        error,
                    );
                })
                .finally(() => runtime.removeActiveDispatch(node.id));
        } catch (error) {
            failedIds.add(node.id);
            runtime.removeActiveDispatch(node.id);
            runtime.setGeneratingVisual(node.id, false);
            runtime.error(
                '[CanvasAgent] create_image_series generation dispatch failed:',
                node.id,
                error,
            );
        }
    }
    setSeriesNodesGenerating(failedIds, false, runtime);
    return submittedNodeIds;
}

export async function executeCanvasAgentCreateImageSeries(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentImageSeriesRuntime,
): Promise<CanvasAgentExecuteResult | null> {
    const plan = prepareCanvasAgentImageSeries(payload, {
        nodes: runtime.mutations.getNodes(),
        generateId: runtime.mutations.generateId,
        resolveNode: runtime.mutations.resolveNode,
        getViewportCenter: runtime.getViewportCenter,
    });
    if (!plan) return null;

    const baseReferenceUrls = await runtime.stabilizeReferenceUrls(plan.sourceNode, []);
    const prepared: PreparedCanvasAgentSeriesNode[] = [];
    for (const item of plan.items) {
        const itemSourceNode = runtime.mutations.resolveNode(item.referenceNodeId);
        const referenceUrls = await runtime.stabilizeReferenceUrls(
            itemSourceNode,
            baseReferenceUrls,
        );
        const itemPayload = runtime.applyGenerationPreferencesToPayload({
            ...payload,
            ...item.raw,
            id: item.id,
            nodeId: item.id,
            type: 'gen-image',
            prompt: item.prompt,
            x: item.x,
            y: item.y,
            width: item.width,
            height: item.height,
        });
        const settings = runtime.mergeGenerationPreferences({
            ...runtime.buildSettings(itemPayload),
            referenceImages: referenceUrls,
            inputImageOrder: referenceUrls,
        });
        prepared.push({
            item,
            settings,
            sourceNode: itemSourceNode || plan.sourceNode,
        });
    }

    const createdNodes = createSeriesNodes(prepared, runtime);
    const createdNodeIds = createdNodes.map((node) => node.id);
    const createdNodeIdSet = new Set(createdNodeIds);
    for (const nodeId of createdNodeIds) {
        runtime.markSessionCreatedGeneratedNode(nodeId);
    }
    connectSeriesReferences(prepared, createdNodeIdSet, runtime);
    if (payload.select === true && createdNodeIds.length > 0) {
        runtime.selectNode(createdNodeIds[createdNodeIds.length - 1]);
    }
    const submittedNodeIds = dispatchSeriesGenerations(createdNodes, runtime);

    const failedCount = createdNodeIds.length - submittedNodeIds.length;
    return {
        ok: submittedNodeIds.length > 0,
        nodeId: createdNodeIds[0],
        nodeIds: createdNodeIds,
        count: createdNodeIds.length,
        submittedNodeIds,
        workflowComplete: failedCount === 0,
        ...(failedCount > 0
            ? {
                  partial: submittedNodeIds.length > 0,
                  error: `${failedCount} 个系列节点未能启动生成`,
              }
            : {}),
        hint: `已提交 ${submittedNodeIds.length} 张图生图到生产队列；超并发上限的会排队，勿重复 create_image_series`,
    };
}
