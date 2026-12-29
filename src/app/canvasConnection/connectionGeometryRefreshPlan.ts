import type { CanvasNode, Connection } from '../../types';

type Geometry = Pick<CanvasNode, 'x' | 'y'> & { width: number; height: number };
export interface ConnectionGeometrySnapshot {
    topology: string;
    geometry: ReadonlyMap<string, Geometry>;
}

/** Compare against the last applied frame, not a scheduled (possibly cancelled) one. */
export function planConnectionGeometryRefresh(previous: ConnectionGeometrySnapshot | null,
    nodes: ReadonlyMap<string, CanvasNode>, topology: string, mounted: Connection[]) {
    const geometry = new Map<string, Geometry>();
    for (const [id, n] of nodes) geometry.set(id, { x: n.x, y: n.y, width: n.width ?? 260, height: n.height ?? 200 });
    let onlyConnectionIds: Set<string> | undefined;
    if (previous && previous.topology === topology && nodes.size > 0) {
        const changed = new Set<string>();
        for (const [id, n] of geometry) {
            const before = previous.geometry.get(id);
            if (!before || before.x !== n.x || before.y !== n.y || before.width !== n.width || before.height !== n.height) changed.add(id);
        }
        for (const id of previous.geometry.keys()) if (!nodes.has(id)) changed.add(id);
        if (changed.size > 0 && changed.size * 2 < nodes.size) {
            onlyConnectionIds = new Set(mounted.filter(c => changed.has(c.from) || changed.has(c.to)).map(c => c.id));
        }
    }
    return { snapshot: { topology, geometry }, onlyConnectionIds };
}
