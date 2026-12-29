import { useRef } from 'react';
import { useCanvasNodeRendererRuntime } from '../../components/Canvas/canvasNodeRuntime';
import { useCanvasNodeInvalidation } from '../../components/Canvas/useCanvasNodeInvalidation';
import { useCanvasNodeViewportStates } from '../../components/Canvas/useCanvasNodeViewportStates';
import {
    EMPTY_CANVAS_NODE_IDS,
    retainCanvasNodeIdList,
    type CanvasNodeDocumentPort,
} from '../nodeServices/canvasNodeDocumentProjection';
import { bindCanvasNodeRendererContentServices } from './toCanvasNodeContentBindings';
import { toCanvasNodeRendererHost } from './toCanvasNodeRendererHost';
import {
    toCanvasNodeLayerGraphIndex,
    toCanvasNodeRendererGraphIndex,
} from './toCanvasNodeRendererGraphIndex';
import {
    toCanvasNodeLayerInvalidation,
    toCanvasNodeLayerPromptLibrary,
    toCanvasNodeLayerSession,
    toCanvasNodeLayerViewport,
} from './toCanvasNodeLayerBindings';

type Options = {
    content: Parameters<typeof bindCanvasNodeRendererContentServices>[0];
    graph: Parameters<typeof toCanvasNodeRendererGraphIndex>[0];
    host: Parameters<typeof toCanvasNodeRendererHost>[0];
    layer: {
        viewport: Parameters<typeof useCanvasNodeViewportStates>[0];
        nodeQualityMap: Parameters<typeof toCanvasNodeLayerViewport>[0]['nodeQualityMap'];
        visibleNodeIds: Parameters<typeof toCanvasNodeLayerViewport>[0]['visibleNodeIds'];
        nodeDocument: CanvasNodeDocumentPort;
        promptLibrary: Parameters<typeof toCanvasNodeLayerPromptLibrary>[0];
        session: Parameters<typeof toCanvasNodeLayerSession>[0];
    };
};

/** 将节点内容、外壳和图层装配收敛到唯一运行时发布边界。 */
export function useCanvasNodeRuntimeAssembly({ content, graph, host, layer }: Options) {
    const viewportStates = useCanvasNodeViewportStates(layer.viewport);
    const graphIndex = toCanvasNodeRendererGraphIndex(graph);
    const rendererRuntimeRef = useCanvasNodeRendererRuntime({
        contentServices: bindCanvasNodeRendererContentServices(content),
        ...graphIndex,
        ...toCanvasNodeRendererHost(host),
    });
    const invalidation = useCanvasNodeInvalidation(rendererRuntimeRef.current);
    rendererRuntimeRef.current.modelConfigState = invalidation.modelConfigState;
    const renderedNodeIdsRef = useRef<readonly string[]>(EMPTY_CANVAS_NODE_IDS);
    const renderedNodeIds = retainCanvasNodeIdList(renderedNodeIdsRef.current, layer.viewport.nodes);
    renderedNodeIdsRef.current = renderedNodeIds;
    return {
        canvasNodeRendererRuntimeRef: rendererRuntimeRef,
        canvasNodeLayerGraphIndex: toCanvasNodeLayerGraphIndex(graphIndex),
        canvasNodeLayerInvalidation: toCanvasNodeLayerInvalidation(invalidation),
        canvasNodeLayerViewport: toCanvasNodeLayerViewport({
            renderedNodeIds,
            nodeDocument: layer.nodeDocument,
            nodeQualityMap: layer.nodeQualityMap,
            visibleNodeIds: layer.visibleNodeIds,
            canvasNodeViewportStates: viewportStates,
        }),
        canvasNodeLayerPromptLibrary: toCanvasNodeLayerPromptLibrary(layer.promptLibrary),
        canvasNodeLayerSession: toCanvasNodeLayerSession(layer.session),
    };
}
