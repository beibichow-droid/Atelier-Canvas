import { useState } from 'react';
import type { CanvasNode, Connection } from '../../types';
import { advanceCanvasDirtySnapshot, createCanvasDirtySnapshot } from './canvasDirtySnapshot';
import type { CanvasNodeIndex } from './canvasNodeIndex';

/** Derive before committing children. Conditional same-component state adjustment
 * retries this render, rather than publishing versions in a second effect commit.
 * The transition is pure, so discarded/StrictMode renders cannot advance shared caches.
 */
export function useCanvasNodeDirtyVersions(nodes: CanvasNode[], connections: Connection[],
    selectedNodeId: string | null, selectedNodeIds: Set<string>, nodeIndex?: CanvasNodeIndex) {
    const inputs = { nodes, connections, selectedNodeId, selectedNodeIds, nodeIndex };
    const [snapshot, setSnapshot] = useState(() => createCanvasDirtySnapshot(inputs));
    const next = advanceCanvasDirtySnapshot(snapshot, inputs);
    if (next !== snapshot) setSnapshot(next);
    return next.versions;
}
