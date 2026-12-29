import type { CanvasNode } from '../../types';
import { createCanvasNodeIndex, resolveCanvasNodeIndex, type CanvasNodeIndex } from './canvasNodeIndex';

export const EMPTY_CANVAS_NODE_IDS: readonly string[] = Object.freeze([]);

/** 渲染槽只认 ID 列表。载荷变化时复用同一数组引用，避免列表层跟着单节点补丁重建。 */
export function retainCanvasNodeIdList(
    previous: readonly string[] | null | undefined,
    nodes: readonly { id: string }[],
): readonly string[] {
    if (previous && previous.length === nodes.length) {
        let same = true;
        for (let i = 0; i < nodes.length; i++) {
            if (previous[i] !== nodes[i].id) {
                same = false;
                break;
            }
        }
        if (same) return previous;
    }
    if (nodes.length === 0) return EMPTY_CANVAS_NODE_IDS;
    return nodes.map((node) => node.id);
}

export type CanvasNodeDocumentPort = {
    subscribeNode(id: string, listener: () => void): () => void;
    getNode(id: string): CanvasNode | undefined;
};

/**
 * 文档投影：指针指向当前 React 节点数组，不拷贝节点。
 * publish 只改指针；flush 在 layout 提交后再通知，避免渲染期唤醒其它组件。
 */
export function createCanvasNodeDocumentProjection() {
    let nodes: CanvasNode[] = [];
    let byId = new Map<string, CanvasNode>();
    let ids: readonly string[] = EMPTY_CANVAS_NODE_IDS;
    const nodeListeners = new Map<string, Set<() => void>>();
    const listListeners = new Set<() => void>();
    const pendingNodeIds = new Set<string>();
    let pendingList = false;

    const emitNode = (id: string) => {
        nodeListeners.get(id)?.forEach((listener) => listener());
    };

    return {
        publish(next: CanvasNode[], nodeIndex?: CanvasNodeIndex) {
            if (next === nodes) return;
            const nextById = resolveCanvasNodeIndex(next, nodeIndex ?? createCanvasNodeIndex(next));
            const nextIds = retainCanvasNodeIdList(ids, next);
            for (const [id, node] of nextById) {
                if (byId.get(id) !== node) pendingNodeIds.add(id);
            }
            for (const id of byId.keys()) {
                if (!nextById.has(id)) pendingNodeIds.add(id);
            }
            if (nextIds !== ids) pendingList = true;
            nodes = next;
            byId = nextById;
            ids = nextIds;
        },
        flush() {
            if (pendingNodeIds.size === 0 && !pendingList) return;
            const changed = [...pendingNodeIds];
            const listChanged = pendingList;
            pendingNodeIds.clear();
            pendingList = false;
            for (const id of changed) emitNode(id);
            if (listChanged) listListeners.forEach((listener) => listener());
        },
        subscribeNode(id: string, listener: () => void) {
            let set = nodeListeners.get(id);
            if (!set) {
                set = new Set();
                nodeListeners.set(id, set);
            }
            set.add(listener);
            return () => {
                set!.delete(listener);
                if (set!.size === 0) nodeListeners.delete(id);
            };
        },
        subscribeList(listener: () => void) {
            listListeners.add(listener);
            return () => {
                listListeners.delete(listener);
            };
        },
        getNode(id: string) {
            return byId.get(id);
        },
        getIds() {
            return ids;
        },
        getNodes() {
            return nodes;
        },
    };
}

export type CanvasNodeDocumentProjection = ReturnType<typeof createCanvasNodeDocumentProjection>;
