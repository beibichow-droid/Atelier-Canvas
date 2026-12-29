import type { CanvasNode, Connection } from '../../types';
import { withWireFingerWorldOffset } from '../../utils/connectingWireFingerOffset';
import { collectDuplicateBlockedNodeIds } from '../../utils/connectionDuplicate';
import {
    buildConnectWireDragState,
    type ConnectWireDragState,
} from '../../utils/connectWireTargetHover';

/**
 * 只做「便宜」的部分：指尖偏移 + 重复连线阻挡集合 + 拉线状态。
 * 命中目标（O(N) 几何）与倾斜 DOM 写入交给每帧一次的 hover 调度器，
 * 避免高刷鼠标下每个 mousemove 都跑一遍 O(N) 并扇出全局事件。
 */
let blockedIdsCache: {
    connections: Connection[];
    sourceId: string | null;
    targetId: string | null;
    inputType: string | null;
    multiSource: string;
    multiTarget: string;
    blockedIds: Set<string>;
} | null = null;

function cachedDuplicateBlockedIds(params: {
    connections: Connection[];
    sourceId: string | null;
    targetId: string | null;
    inputType: string | null;
    multiSourceIds?: string[] | null;
    multiTargetIds?: string[] | null;
}): Set<string> {
    const multiSource = params.multiSourceIds?.join(',') ?? '';
    const multiTarget = params.multiTargetIds?.join(',') ?? '';
    if (
        blockedIdsCache &&
        blockedIdsCache.connections === params.connections &&
        blockedIdsCache.sourceId === params.sourceId &&
        blockedIdsCache.targetId === params.targetId &&
        blockedIdsCache.inputType === params.inputType &&
        blockedIdsCache.multiSource === multiSource &&
        blockedIdsCache.multiTarget === multiTarget
    ) {
        return blockedIdsCache.blockedIds;
    }
    const blockedIds = collectDuplicateBlockedNodeIds({
        connections: params.connections || [],
        connectingSource: params.sourceId,
        connectingTarget: params.targetId,
        connectingInputType: params.inputType,
        multiConnectingSourceIds: params.multiSourceIds,
        multiConnectingTargetIds: params.multiTargetIds,
    });
    blockedIdsCache = {
        connections: params.connections,
        sourceId: params.sourceId,
        targetId: params.targetId,
        inputType: params.inputType,
        multiSource,
        multiTarget,
        blockedIds,
    };
    return blockedIds;
}

export function applyConnectingWireTargetHover(params: {
    worldX: number;
    worldY: number;
    zoom: number;
    canvasEl: HTMLElement | null;
    nodes: CanvasNode[];
    connections: Connection[];
    sourceId: string | null;
    targetId: string | null;
    inputType: string | null;
    multiSourceIds?: string[] | null;
    multiTargetIds?: string[] | null;
    lastHoverNodeIdRef: { current: string | null };
}): {
    worldX: number;
    worldY: number;
    blockedIds: Set<string>;
    wireState: ConnectWireDragState | null;
} {
    const adj = withWireFingerWorldOffset(
        params.worldX,
        params.worldY,
        params.zoom,
        params.canvasEl,
    );
    const blockedIds = cachedDuplicateBlockedIds(params);
    const wireState = buildConnectWireDragState(
        params.sourceId,
        params.targetId,
        params.multiSourceIds,
        params.multiTargetIds,
        blockedIds,
    );
    return { worldX: adj.x, worldY: adj.y, blockedIds, wireState };
}
