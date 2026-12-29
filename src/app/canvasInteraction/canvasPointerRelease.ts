/** Node-drag mouseup: drop-into-group is skipped during wire or group-frame drag. */
export function shouldComputeGroupDropOnNodeRelease(p: {
    hasDropHandler: boolean;
    dragNodeId: string | null;
    hasPointer: boolean;
    isDraggingGroup: boolean;
    connectingSource: string | null;
    connectingTarget: string | null;
}): p is typeof p & { dragNodeId: string } {
    return (
        p.hasDropHandler &&
        !!p.dragNodeId &&
        p.hasPointer &&
        !p.isDraggingGroup &&
        !p.connectingSource &&
        !p.connectingTarget
    );
}

/** Multi-select drop uses the whole selection only when the dragged node is in it. */
export function nodeIdsForGroupDrop(
    dragNodeId: string,
    selected: ReadonlySet<string> | null | undefined,
): string[] {
    return selected && selected.size > 1 && selected.has(dragNodeId)
        ? Array.from(selected)
        : [dragNodeId];
}

export function isCanvasNodeDragActiveOnRelease(p: {
    dragNodeIdRef: string | null;
    dragNodeId: string | null;
    pendingUpdateCount: number;
}): boolean {
    return Boolean(p.dragNodeIdRef || p.dragNodeId || p.pendingUpdateCount > 0);
}

export function isBoxSelectGroupDragActiveOnRelease(p: {
    bodyHasBoxSelectGroupDraggingClass: boolean;
    activeNodeDragCount: number;
}): boolean {
    return p.bodyHasBoxSelectGroupDraggingClass || p.activeNodeDragCount > 0;
}

/** Skip stale-transform sync while a node drag, box-select group drag, or marquee is completing. */
export function shouldSyncStaleTransformsOnRelease(p: {
    releasedCount: number;
    boxSelectGroupDragActive: boolean;
    completingBoxSelection: boolean;
}): boolean {
    return p.releasedCount === 0 && !p.boxSelectGroupDragActive && !p.completingBoxSelection;
}

export function resolveMarqueeWorldRect(p: {
    startFromRef: { startX: number; startY: number } | null;
    endFromRef: { endX: number; endY: number } | null;
    selectionBox: { startX: number; startY: number; endX: number; endY: number } | null;
}): { left: number; top: number; right: number; bottom: number } | null {
    const startX = p.startFromRef?.startX ?? p.selectionBox?.startX;
    const startY = p.startFromRef?.startY ?? p.selectionBox?.startY;
    if (startX == null || startY == null) return null;
    const endX = p.endFromRef?.endX ?? p.selectionBox?.endX ?? startX;
    const endY = p.endFromRef?.endY ?? p.selectionBox?.endY ?? startY;
    return {
        left: Math.min(startX, endX),
        top: Math.min(startY, endY),
        right: Math.max(startX, endX),
        bottom: Math.max(startY, endY),
    };
}

export function collectMarqueeSelectedNodeIds<T extends { id: string }>(
    nodes: T[],
    skipIds: ReadonlySet<string>,
    rect: { left: number; top: number; right: number; bottom: number },
    intersects: (node: T, rect: { left: number; top: number; right: number; bottom: number }) => boolean,
): Set<string> {
    const selected = new Set<string>();
    for (const node of nodes) {
        if (skipIds.has(node.id)) continue;
        if (intersects(node, rect)) selected.add(node.id);
    }
    return selected;
}

/** Empty marquee writes the empty Set but must not clear selectedNodeId. */
export function marqueePrimaryNodeIdDecision(
    selected: ReadonlySet<string>,
): { type: 'keep' } | { type: 'set'; nodeId: string | null } {
    if (selected.size === 1) {
        const first = selected.values().next().value;
        return { type: 'set', nodeId: first ?? null };
    }
    if (selected.size > 1) return { type: 'set', nodeId: null };
    return { type: 'keep' };
}

/** Multi-node release only restores wires whose both ends moved. */
export function connectionIdsInternalToReleasedNodes(
    connections: Array<{ id: string; from: string; to: string }>,
    releasedIds: ReadonlySet<string> | null,
): Set<string> | undefined {
    if (!releasedIds || releasedIds.size <= 1) return undefined;
    return new Set(
        connections
            .filter((conn) => releasedIds.has(conn.from) && releasedIds.has(conn.to))
            .map((conn) => conn.id),
    );
}
