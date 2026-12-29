import type { CanvasNode, Connection } from '../../types';
import { prepareNodeForDuplicate, remapDuplicatedGenReferenceBindings } from '../../utils/nodeDuplicate';
import { computeInheritedDuplicateNames } from '../../utils/nodeCopyNaming';
import type { DragPoint } from './selectionDragGeometry';

/** Prepare outside React updaters: replaying an updater must not allocate different IDs. */
export function prepareSelectionDragDuplicate(
    selected: Set<string>, current: CanvasNode[], generateId: () => string,
    resolve: (id: string, fallback: DragPoint) => DragPoint,
    connections: Connection[] = [],
) {
    if (selected.size < 2) return null;
    const originals = current.filter(node => selected.has(node.id));
    if (!originals.length) return null;
    const copies = originals.map(node => {
        const origin = resolve(node.id, { x: node.x, y: node.y });
        return prepareNodeForDuplicate({
            ...node, id: generateId(), x: origin.x, y: origin.y,
            isGenerating: false, extractingFrames: false, isMasking: false, errorMsg: undefined,
            markers: node.markers?.map(marker => ({ ...marker, id: generateId() })),
        }, { connections, nodes: current, sourceId: node.id });
    });
    const names = computeInheritedDuplicateNames(copies, current);
    const idMap = new Map(originals.map((node, i) => [node.id, copies[i].id]));
    const nodes = remapDuplicatedGenReferenceBindings(
        copies.map((node, i) => ({ ...node, nodeName: names[i] })), originals, idMap,
    );
    return {
        nodes, idMap, copyIds: new Set(nodes.map(node => node.id)),
        initialPositions: new Map(nodes.map(node => [node.id, { x: node.x, y: node.y }])),
    };
}

/** Preserve existing semantics: copy internal AND touching external edges. */
export function duplicateSelectionDragConnections(
    connections: Connection[], idMap: Map<string, string>, generateId: () => string,
): Connection[] {
    return connections.filter(edge => idMap.has(edge.from) || idMap.has(edge.to)).map(edge => ({
        ...edge, id: generateId(), from: idMap.get(edge.from) ?? edge.from, to: idMap.get(edge.to) ?? edge.to,
    }));
}
