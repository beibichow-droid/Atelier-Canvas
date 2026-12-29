export interface CanvasCreateAnchor {
    x: number;
    y: number;
    worldX?: number;
    worldY?: number;
}

/**
 * 创建节点必须锚定菜单打开时的鼠标世界坐标。
 * 菜单本身可能因避让、夹边或展开方向移动，不能拿渲染位置反推创建点。
 */
export function resolveCanvasCreateWorldPosition(
    anchor: CanvasCreateAnchor,
    clientToWorld: (clientX: number, clientY: number) => { x: number; y: number } | null,
): { x: number; y: number } | null {
    if (
        typeof anchor.worldX === 'number' &&
        Number.isFinite(anchor.worldX) &&
        typeof anchor.worldY === 'number' &&
        Number.isFinite(anchor.worldY)
    ) {
        return { x: anchor.worldX, y: anchor.worldY };
    }
    return clientToWorld(anchor.x, anchor.y);
}

export type ConnectionDropPort = 'input' | 'output';

/**
 * 拉线松手后的新节点：连接口落在松手点上，线不用再跳一次。
 * 从上游拖出时，新节点左侧输入对齐落点；从下游反拖时，右侧输出对齐落点。
 * 垂直方向减去半高，让端口中心对齐落点。
 */
export function resolveConnectionDropNodePosition(
    anchor: { x: number; y: number },
    size: { w: number; h: number },
    port: ConnectionDropPort,
): { x: number; y: number } {
    const width = Number.isFinite(size.w) ? size.w : 0;
    const height = Number.isFinite(size.h) ? size.h : 0;
    return {
        x: port === 'output' ? anchor.x - width : anchor.x,
        y: anchor.y - height / 2,
    };
}

export function resolveConnectionDropPort(options: {
    sourceNodeId?: string;
    sourceNodeIds?: string[];
    targetNodeId?: string;
}): ConnectionDropPort | null {
    const hasIncoming = Boolean(
        options.sourceNodeId || (options.sourceNodeIds && options.sourceNodeIds.length > 0),
    );
    const hasOutgoing = Boolean(options.targetNodeId);
    if (!hasIncoming && !hasOutgoing) return null;
    return hasIncoming ? 'input' : 'output';
}
