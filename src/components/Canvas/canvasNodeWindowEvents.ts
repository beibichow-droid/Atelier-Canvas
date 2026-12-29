/**
 * 单一全局 window 事件路由器：
 * 替代每个 CanvasNodeWrapper 各自挂载 3 个 window.addEventListener（200 节点 = 600 个全局监听），
 * 将拉线 hover / flash / 标签重命名事件从 O(N) 全局广播降为 O(1) 按 nodeId 精确分发。
 */

type EditLabelHandler = (event: CustomEvent<{ nodeId?: string }>) => void;
type ConnectionFlashHandler = (
    event: CustomEvent<{ nodeId?: string; mode?: 'hover' | 'commit'; side?: 'left' | 'right' | 'both' }>,
) => void;
type ConnectHoverHandler = (
    event: CustomEvent<{
        nodeId?: string;
        active?: boolean;
        side?: 'left' | 'right';
        tiltX?: number;
        tiltY?: number;
    }>,
) => void;

const editLabelListeners = new Map<string, Set<EditLabelHandler>>();
const connectionFlashListeners = new Map<string, Set<ConnectionFlashHandler>>();
const connectHoverListeners = new Map<string, Set<ConnectHoverHandler>>();

let editLabelInstalled = false;
let connectionFlashInstalled = false;
let connectHoverInstalled = false;

function dispatchToMap<T extends CustomEvent<{ nodeId?: string }>>(
    map: Map<string, Set<(event: T) => void>>,
    event: Event,
): void {
    const ce = event as T;
    const nodeId = String(ce?.detail?.nodeId || '').trim();
    if (!nodeId) return;
    const set = map.get(nodeId);
    if (!set || set.size === 0) return;
    set.forEach((cb) => {
        try {
            cb(ce);
        } catch {
            /* ignore */
        }
    });
}

function addNodeListener<T extends CustomEvent<{ nodeId?: string }>>(
    map: Map<string, Set<(event: T) => void>>,
    nodeId: string,
    handler: (event: T) => void,
): () => void {
    let set = map.get(nodeId);
    if (!set) {
        set = new Set();
        map.set(nodeId, set);
    }
    set.add(handler);
    return () => {
        const current = map.get(nodeId);
        if (!current) return;
        current.delete(handler);
        if (current.size === 0) map.delete(nodeId);
    };
}

export function subscribeCanvasNodeEditLabel(nodeId: string, handler: EditLabelHandler): () => void {
    if (typeof window === 'undefined') return () => {};
    if (!editLabelInstalled) {
        editLabelInstalled = true;
        window.addEventListener('qiaodoumayi-edit-node-label', (e) =>
            dispatchToMap(editLabelListeners, e),
        );
    }
    return addNodeListener(editLabelListeners, nodeId, handler);
}

export function subscribeCanvasNodeConnectionFlash(
    nodeId: string,
    handler: ConnectionFlashHandler,
): () => void {
    if (typeof window === 'undefined') return () => {};
    if (!connectionFlashInstalled) {
        connectionFlashInstalled = true;
        window.addEventListener('nodeConnectionFlash', (e) =>
            dispatchToMap(connectionFlashListeners, e),
        );
    }
    return addNodeListener(connectionFlashListeners, nodeId, handler);
}

export function subscribeCanvasNodeConnectHover(
    nodeId: string,
    handler: ConnectHoverHandler,
): () => void {
    if (typeof window === 'undefined') return () => {};
    if (!connectHoverInstalled) {
        connectHoverInstalled = true;
        window.addEventListener('nodeConnectHover', (e) =>
            dispatchToMap(connectHoverListeners, e),
        );
    }
    return addNodeListener(connectHoverListeners, nodeId, handler);
}
