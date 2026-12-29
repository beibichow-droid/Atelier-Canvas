import type { CanvasNode } from '../types';

const CANVAS_NODE_GENERATE_EVENT = 'qdm-canvas-node-generate';

/** 请求 App 对指定节点执行 generate（新建节点可直接传内存中的节点对象）。 */
export function requestCanvasNodeGenerate(node: CanvasNode): void {
    if (!node?.id) return;
    window.dispatchEvent(
        new CustomEvent(CANVAS_NODE_GENERATE_EVENT, {
            detail: { node },
        }),
    );
}

export function subscribeCanvasNodeGenerate(
    handler: (node: CanvasNode) => void,
): () => void {
    const onGenerate = (event: Event) => {
        const node = (event as CustomEvent<{ node?: CanvasNode }>).detail?.node;
        if (node && typeof node.id === 'string' && node.id) {
            handler(node);
        }
    };
    window.addEventListener(CANVAS_NODE_GENERATE_EVENT, onGenerate);
    return () => window.removeEventListener(CANVAS_NODE_GENERATE_EVENT, onGenerate);
}
