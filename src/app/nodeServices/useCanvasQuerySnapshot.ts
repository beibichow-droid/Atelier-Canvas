import { useMemo, useRef } from 'react';
import type { CanvasNode, Connection } from '../../types';
import { computeNodesStructuralSignature } from '../../utils/nodesStructuralVersion';
import { createCanvasNodeIndex } from './canvasNodeIndex';
import { useCanvasNodeDocumentProjection } from './useCanvasNodeDocument';

/** Query invalidation is a committed scalar, not an effect-driven broadcast.
 * nodesMap always contains the current objects, including progress-only snapshots.
 * nodeDocument is a pointer/notification projection of this same array, not a second store.
 */
export function useCanvasQuerySnapshot(nodes: CanvasNode[], connections: Connection[]) {
    const signature = useMemo(() => computeNodesStructuralSignature(nodes), [nodes]);
    const nodeIndex = useMemo(() => createCanvasNodeIndex(nodes), [nodes]);
    const nodeDocument = useCanvasNodeDocumentProjection(nodes, nodeIndex);
    // 结构签名或连线变化时换一个新 token。以前在 render 里 setState，会让 App 函数体立即再跑一遍；
    // 消费方（useNodeQueries 的 useCallback 依赖、节点 effect/memo 依赖）只关心「是否变化」，
    // 不依赖具体数值或递增步长，所以用 ref 计数 + useMemo 即可。
    const versionRef = useRef(1);
    const dataVersion = useMemo(() => {
        versionRef.current += 1;
        return versionRef.current;
    }, [signature, connections]);
    return { nodesMap: nodeIndex.byId, nodeIndex, dataVersion, nodeDocument };
}
