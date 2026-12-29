import { useMemo, useRef } from 'react';
import type { CanvasNode, Connection } from '../types';
import { taskRuntimeStore, useGlobalGeneratingVersion } from '../stores/taskRuntimeStore';

const EMPTY_TASK_ACTIVE_CONNECTION_IDS = new Set<string>();
const GENERATION_CONSUMER_TYPES = new Set<string>([
    'gen-image', 'gen-video', 'gen-3d', 'motion-control', 'video-relight', 'virtual-try-on', 'storyboard-chart-node',
    'generate-character-image', 'generate-scene-image', 'generate-character-video',
    'generate-scene-video', 'rh-app', 'rh-comfy', 'custom-agent', 'gen-music', 'gen-speech',
    'shot-breakdown', 'script-parse',
]);
const UPSTREAM_MEDIA_TYPES = new Set<string>([
    'input-image', 'video-input', 'text-node', 'storyboard-node', 'global-perspective',
]);
const VISUAL_REVERSE_UPSTREAM_TYPES = new Set<string>([
    'input-image', 'video-input', 'gen-image', 'gen-video', 'preview', 'storyboard-node',
    'global-perspective', 'motion-control', 'video-relight', 'virtual-try-on', 'jimeng-super-resolution', 'fal-rembg', 'image-wash', 'image-upscale',
    'rh-app', 'rh-comfy',
    // image-compare 无输出口，无法作为视觉反推上游
]);

const isNodeWorking = (node: CanvasNode): boolean => {
    const runtimeNode = node as CanvasNode & {
        isGenerating?: boolean;
        extractingFrames?: boolean;
        isMasking?: boolean;
    };
    const settings = (node.settings || {}) as Record<string, unknown>;
    return (
        taskRuntimeStore.getNodeGeneratingSnapshot(node.id) === true
        || runtimeNode.isGenerating === true
        || runtimeNode.extractingFrames === true
        || runtimeNode.isMasking === true
        || settings.isGenerating === true
        || settings.textNodeIsAnalyzing === true
    );
};

const getTargetPreviewIdForGenNode = (
    fromNode: CanvasNode,
    connections: Connection[],
    nodesMap: Map<string, CanvasNode>,
    previewTargets?: ReadonlyMap<string, string>,
): string | null => {
    const settings = (fromNode.settings || {}) as Record<string, unknown>;
    const selectedId = settings.selectedPreviewId as string | undefined;
    const autoId = settings._autoCreatedPreviewId as string | undefined;
    if (selectedId) return selectedId;
    if (autoId) return autoId;
    if (previewTargets) return previewTargets.get(fromNode.id) ?? null;
    const outgoingPreviewIds = connections
        .filter((connection) => connection.from === fromNode.id)
        .map((connection) => nodesMap.get(connection.to))
        .filter((node): node is CanvasNode => !!node && node.type === 'preview')
        .map((node) => node.id);
    return outgoingPreviewIds.length > 0
        ? outgoingPreviewIds[outgoingPreviewIds.length - 1]
        : null;
};

/** 判断当前连线是否应显示任务能量流。 */
export function isTaskActiveEdge(
    fromNode: CanvasNode,
    toNode: CanvasNode,
    connections: Connection[],
    nodesMap: Map<string, CanvasNode>,
    previewTargets?: ReadonlyMap<string, string>,
): boolean {
    const fromBusy = isNodeWorking(fromNode);
    const toBusy = isNodeWorking(toNode);
    if (fromBusy && toNode.type === 'preview') {
        return getTargetPreviewIdForGenNode(fromNode, connections, nodesMap, previewTargets) === toNode.id;
    }
    if (toBusy && GENERATION_CONSUMER_TYPES.has(toNode.type)) return true;
    if (
        fromBusy
        && UPSTREAM_MEDIA_TYPES.has(fromNode.type)
        && !GENERATION_CONSUMER_TYPES.has(fromNode.type)
        && GENERATION_CONSUMER_TYPES.has(toNode.type)
    ) return true;
    return (
        toNode.type === 'text-node'
        && (toNode.settings as Record<string, unknown> | undefined)?.textNodeIsAnalyzing === true
        && VISUAL_REVERSE_UPSTREAM_TYPES.has(fromNode.type)
    );
}

/** One topology pass retains the original last-connected-preview fallback order. */
export function collectTaskActiveConnectionIds(connections: Connection[], nodesMap: Map<string, CanvasNode>,
    previous: Set<string> = EMPTY_TASK_ACTIVE_CONNECTION_IDS): Set<string> {
    const previewTargets = new Map<string, string>();
    for (const edge of connections) {
        if (nodesMap.get(edge.to)?.type === 'preview') previewTargets.set(edge.from, edge.to);
    }
    const ids = new Set<string>();
    for (const edge of connections) {
        const from = nodesMap.get(edge.from), to = nodesMap.get(edge.to);
        if (from && to && isTaskActiveEdge(from, to, connections, nodesMap, previewTargets)) ids.add(edge.id);
    }
    return ids.size === previous.size && [...ids].every(id => previous.has(id)) ? previous : ids;
}

/** 订阅生成运行时，只在任务状态或拓扑变化时重算流光连线。 */
export function useTaskActiveConnectionIds(
    connections: Connection[],
    nodesMap: Map<string, CanvasNode>,
    enableFlow: boolean,
): Set<string> {
    const generatingVersion = useGlobalGeneratingVersion();
    const previous = useRef(EMPTY_TASK_ACTIVE_CONNECTION_IDS);
    return useMemo(() => {
        if (!enableFlow) return EMPTY_TASK_ACTIVE_CONNECTION_IDS;
        return previous.current = collectTaskActiveConnectionIds(connections, nodesMap, previous.current);
    }, [enableFlow, connections, nodesMap, generatingVersion]);
}
