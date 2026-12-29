import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { CanvasNode } from '../../types';
import {
    createCanvasNodeDocumentProjection,
    type CanvasNodeDocumentPort,
    type CanvasNodeDocumentProjection,
} from './canvasNodeDocumentProjection';
import type { CanvasNodeIndex } from './canvasNodeIndex';

/** 与 React 文档提交对齐：render 更新指针，layout 再按 nodeId 通知。 */
export function useCanvasNodeDocumentProjection(nodes: CanvasNode[], nodeIndex?: CanvasNodeIndex): CanvasNodeDocumentProjection {
    const [projection] = useState(() => createCanvasNodeDocumentProjection());
    projection.publish(nodes, nodeIndex);
    useLayoutEffect(() => {
        projection.flush();
    });
    return projection;
}

/** 槽位按 ID 读当前文档对象；未变兄弟节点不会被这条订阅唤醒。 */
export function useCanvasDocumentNode(document: CanvasNodeDocumentPort, nodeId: string) {
    return useSyncExternalStore(
        (onStoreChange) => document.subscribeNode(nodeId, onStoreChange),
        () => document.getNode(nodeId),
        () => document.getNode(nodeId),
    );
}
