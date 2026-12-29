/**
 * 预览节点轻壳缩略图 — 本节点无 content 时沿连线读上游 input-image / gen-* 等
 */
import { useMemo } from 'react';
import type { CanvasNode, Connection } from '../types';
import { resolvePreviewLightThumbSourceNode } from '../utils/canvasNodeThumbUrl';
import { type CanvasNodeThumbSrc, useCanvasNodeThumbSrc } from './useCanvasNodeThumbSrc';

export function useCanvasPreviewThumbSrc(
    node: CanvasNode,
    nodes: CanvasNode[],
    connections: Connection[],
): CanvasNodeThumbSrc {
    const sourceNode = useMemo(
        () => resolvePreviewLightThumbSourceNode(node, nodes, connections),
        [node, nodes, connections],
    );
    return useCanvasNodeThumbSrc(sourceNode);
}
