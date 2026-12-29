import type { CanvasNode, Connection, ViewState } from '../../types';
import {
    beginGroupEdgeDrag,
    finalizeGroupEdgeDrag,
    updateEdgesForGroupDrag,
    updateNodePositionCache,
    type CollectionEndpoints,
} from '../../hooks/useEdgeSystem';

type PileEdgeSession = {
    memberIds: string[];
    origin: { x: number; y: number };
    startPositions: Map<string, { x: number; y: number }>;
    lastDelta: { x: number; y: number };
};

let session: PileEdgeSession | null = null;

function memberStartPositions(memberIds: string[], nodes: CanvasNode[]): Map<string, { x: number; y: number }> {
    const positions = new Map<string, { x: number; y: number }>();
    const idSet = new Set(memberIds);
    for (const node of nodes) {
        if (!idSet.has(node.id)) continue;
        positions.set(node.id, { x: node.x, y: node.y });
    }
    return positions;
}

/** 叠卡拖动起手：成员当被拖节点，连线走组拖会话（从静态 Canvas 提升到 SVG 后跟手）。 */
export function beginPileCollectionEdgeDrag(options: {
    memberIds: string[];
    origin: { x: number; y: number };
    nodes: CanvasNode[];
    connections: Connection[];
    view: ViewState;
    svg: SVGSVGElement | null;
    endpoints?: CollectionEndpoints;
    intraGroupIds?: ReadonlySet<string>;
}): void {
    const startPositions = memberStartPositions(options.memberIds, options.nodes);
    for (const [id, pos] of startPositions) updateNodePositionCache(id, pos.x, pos.y);
    session = {
        memberIds: options.memberIds,
        origin: options.origin,
        startPositions,
        lastDelta: { x: 0, y: 0 },
    };
    if (!options.connections.length || !options.svg) return;
    beginGroupEdgeDrag(
        options.memberIds,
        options.connections,
        options.svg,
        options.endpoints,
        options.intraGroupIds,
        { zoom: options.view.zoom, startPositions },
    );
}

export function movePileCollectionEdgeDrag(options: {
    anchorX: number;
    anchorY: number;
    connections: Connection[];
    view: ViewState;
    svg: SVGSVGElement | null;
    endpoints?: CollectionEndpoints;
}): void {
    if (!session || !options.svg) return;
    const delta = {
        x: options.anchorX - session.origin.x,
        y: options.anchorY - session.origin.y,
    };
    session.lastDelta = delta;
    if (!options.connections.length) return;
    updateEdgesForGroupDrag(options.connections, options.view, options.svg, delta, options.endpoints);
}

export function endPileCollectionEdgeDrag(options: {
    connections: Connection[];
    view: ViewState;
    svg: SVGSVGElement | null;
    endpoints?: CollectionEndpoints;
    intraGroupIds?: ReadonlySet<string>;
}): void {
    const current = session;
    session = null;
    if (!current) return;
    for (const [id, start] of current.startPositions) {
        updateNodePositionCache(id, start.x + current.lastDelta.x, start.y + current.lastDelta.y);
    }
    finalizeGroupEdgeDrag(
        options.connections,
        options.view,
        options.svg,
        options.endpoints,
        options.intraGroupIds,
    );
}

export function isPileCollectionEdgeDragActive(): boolean {
    return session != null;
}
