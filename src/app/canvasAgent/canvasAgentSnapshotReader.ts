import { buildSafeCanvasAgentStateSnapshot } from '../../utils/canvasAgentBridgeState';
import { buildCanvasAgentVisibleModels } from '../../utils/canvasAgentVisibleModels';
import { captureCanvasAgentRevision, createCanvasAgentRevisionTracker } from '../../utils/canvasAgentStateRevision';

export type CanvasAgentSnapshotInput = Omit<Parameters<typeof buildSafeCanvasAgentStateSnapshot>[0], 'stateVersion' | 'recentChanges'>;

/**
 * The memoized visibleModels array doubles as the model part of the cache identity: it keeps
 * the same reference until a model field or send platform changes, so comparing it is O(1)
 * instead of serializing 1000+ configs on every read.
 */
function modelMetadataKey(configs: CanvasAgentSnapshotInput['visibleApiConfigs']): object {
    return buildCanvasAgentVisibleModels(configs);
}

/** Cache identity contains only public metadata, never API keys or raw node settings. */
function docMetadataKey(input: CanvasAgentSnapshotInput): string {
    // The model key is kept separate: nesting it here would re-escape ~160KB on every read.
    return JSON.stringify([
        input.projectId ?? null, input.projectName, input.selectedNodeId, [...input.selectedNodeIds],
        input.capabilities?.workflows.map(({ id, name, summary }) => [id, name, summary]) ?? [],
    ]);
}

function viewMetadataKey(input: CanvasAgentSnapshotInput): string {
    return `${input.view.x}|${input.view.y}|${input.view.zoom}|${input.canvasSize?.width ?? ''}|${input.canvasSize?.height ?? ''}`;
}

function applyViewportToCachedSnapshot(
    base: ReturnType<typeof buildSafeCanvasAgentStateSnapshot>,
    input: CanvasAgentSnapshotInput,
): ReturnType<typeof buildSafeCanvasAgentStateSnapshot> {
    const zoom = Number.isFinite(input.view.zoom) && input.view.zoom > 0 ? input.view.zoom : 1;
    const canvasW = input.canvasSize?.width ?? 1200;
    const canvasH = input.canvasSize?.height ?? 800;
    const centerX = Math.round((canvasW / 2 - input.view.x) / zoom);
    const centerY = Math.round((canvasH / 2 - input.view.y) / zoom);
    const halfViewportW = canvasW / zoom / 2;
    const halfViewportH = canvasH / zoom / 2;
    let viewportChanged = false;
    const nextNodes = base.nodes.map((node) => {
        const isInViewport =
            node.x + node.width >= centerX - halfViewportW &&
            node.x <= centerX + halfViewportW &&
            node.y + node.height >= centerY - halfViewportH &&
            node.y <= centerY + halfViewportH;
        if (isInViewport === node.isInViewport) return node;
        viewportChanged = true;
        return { ...node, isInViewport };
    });
    return {
        ...base,
        updatedAt: Date.now(),
        view: { zoom, centerX, centerY },
        nodes: viewportChanged ? nextNodes : base.nodes,
    };
}

export function createCanvasAgentSnapshotReader(
    buildSnapshot: typeof buildSafeCanvasAgentStateSnapshot = buildSafeCanvasAgentStateSnapshot,
) {
    const trackers = new Map<string | null, ReturnType<typeof createCanvasAgentRevisionTracker>>();
    let cache: {
        docKey: string;
        modelKey: object;
        viewKey: string;
        version: number;
        nodes: CanvasAgentSnapshotInput['nodes'];
        connections: CanvasAgentSnapshotInput['connections'];
        snapshot: ReturnType<typeof buildSnapshot>;
    } | null = null;
    return {
        read(input: CanvasAgentSnapshotInput, cacheResult = true) {
            const projectId = input.projectId ?? null;
            let tracker = trackers.get(projectId);
            if (!tracker) {
                tracker = createCanvasAgentRevisionTracker();
                trackers.set(projectId, tracker);
            }
            // Keep revision checks until ALL document writers share an immutable/versioned store.
            const revision = captureCanvasAgentRevision(tracker, input.nodes, input.connections);
            const docKey = docMetadataKey(input);
            const modelKey = modelMetadataKey(input.visibleApiConfigs);
            const viewKey = viewMetadataKey(input);
            if (cache && cache.docKey === docKey && cache.modelKey === modelKey && cache.version === revision.stateVersion &&
                cache.nodes === input.nodes && cache.connections === input.connections) {
                if (cache.viewKey === viewKey) return cache.snapshot;
                // Pure pan/zoom only changes viewport bounds; avoid rebuilding full snapshot and project intelligence.
                const patched = applyViewportToCachedSnapshot(cache.snapshot, input) as ReturnType<typeof buildSnapshot>;
                if (cacheResult) cache = { ...cache, viewKey, snapshot: patched };
                return patched;
            }
            const snapshot = buildSnapshot({ ...input, ...revision });
            if (cacheResult) cache = { docKey, modelKey, viewKey, version: revision.stateVersion, nodes: input.nodes, connections: input.connections, snapshot };
            return snapshot;
        },
        invalidate() { cache = null; },
    };
}
