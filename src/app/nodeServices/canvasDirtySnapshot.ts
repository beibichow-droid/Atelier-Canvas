import type { CanvasNode, Connection } from '../../types';
import { isProgressOnlyNodeChange, isPromptOnlyNodeChange } from '../../utils/nodesStructuralVersion';
import { buildOutgoingIndex, propagateWithIndex } from '../../utils/nodeDirtyGraph';
import { advanceNodeDirtyVersions } from './nodeDirtyVersions';
import { resolveCanvasNodeIndex, type CanvasNodeIndex } from './canvasNodeIndex';

export interface CanvasDirtyInputs {
    nodes: CanvasNode[];
    connections: Connection[];
    selectedNodeId: string | null;
    selectedNodeIds: Set<string>;
    nodeIndex?: CanvasNodeIndex;
}
const signature = (c: Connection) => `${c.id}|${c.from}|${c.to}|${c.inputType || 'default'}`;
function topology(connections: Connection[]) {
    const entries = connections.map(c => ({ from: c.from, to: c.to, key: signature(c) }));
    return { entries, signatures: new Set(entries.map(e => e.key)), outgoing: buildOutgoingIndex(connections) };
}
export function createCanvasDirtySnapshot(inputs: CanvasDirtyInputs) {
    const byId = resolveCanvasNodeIndex(inputs.nodes, inputs.nodeIndex);
    return { inputs, byId,
        live: new Set(byId.keys()), topology: topology(inputs.connections),
        selected: new Set(inputs.selectedNodeIds), versions: new Map<string, number>() };
}
export type CanvasDirtySnapshot = ReturnType<typeof createCanvasDirtySnapshot>;

/** Pure transition: never mutate previous caches, versions or input documents.
 * Safe for React render retries, unlike advancing a mutable tracker during render.
 */
export function advanceCanvasDirtySnapshot(previous: CanvasDirtySnapshot, inputs: CanvasDirtyInputs): CanvasDirtySnapshot {
    const old = previous.inputs;
    if (old.nodes === inputs.nodes && old.connections === inputs.connections &&
        old.selectedNodeId === inputs.selectedNodeId && old.selectedNodeIds === inputs.selectedNodeIds) return previous;
    const dirty = new Set<string>(), downstream = new Set<string>();
    let byId = previous.byId, live = previous.live, graph = previous.topology;
    if (old.nodes !== inputs.nodes) {
        byId = resolveCanvasNodeIndex(inputs.nodes, inputs.nodeIndex);
        live = new Set(byId.keys());
        for (const node of inputs.nodes) {
            const before = previous.byId.get(node.id);
            if (before === node || (before && isProgressOnlyNodeChange(before, node))) continue;
            dirty.add(node.id);
            if (!before || !isPromptOnlyNodeChange(before, node)) downstream.add(node.id);
        }
        for (const id of previous.byId.keys()) {
            if (!live.has(id)) { dirty.add(id); downstream.add(id); }
        }
    }
    if (old.connections !== inputs.connections) {
        graph = topology(inputs.connections);
        const mark = (from: string, to: string) => {
            dirty.add(from); dirty.add(to); downstream.add(from); downstream.add(to);
        };
        for (const e of graph.entries) if (!previous.topology.signatures.has(e.key)) mark(e.from, e.to);
        for (const e of previous.topology.entries) if (!graph.signatures.has(e.key)) mark(e.from, e.to);
    }
    propagateWithIndex(downstream, graph.outgoing);
    downstream.forEach(id => dirty.add(id));
    if (old.selectedNodeId !== inputs.selectedNodeId) {
        if (old.selectedNodeId) dirty.add(old.selectedNodeId);
        if (inputs.selectedNodeId) dirty.add(inputs.selectedNodeId);
    }
    previous.selected.forEach(id => { if (!inputs.selectedNodeIds.has(id)) dirty.add(id); });
    inputs.selectedNodeIds.forEach(id => { if (!previous.selected.has(id)) dirty.add(id); });
    return { inputs, byId, live, topology: graph, selected: new Set(inputs.selectedNodeIds),
        versions: dirty.size ? advanceNodeDirtyVersions(previous.versions, live, dirty) : previous.versions };
}
