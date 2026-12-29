import type { ViewState } from '../../types';
import type { CanvasNodeLayerProps } from '../../components/Canvas/CanvasNodeLayer';
import type { useCanvasNodeInvalidation } from '../../components/Canvas/useCanvasNodeInvalidation';
import type { useCanvasPromptLibraryServices } from '../nodeServices/useCanvasPromptLibraryServices';

/**
 * 平移/缩放冻结时，裁切与缩略图停在上一份可视相机；世界 transform 仍跟 live view。
 * 变换中或冻结时扩缓冲，避免松手瞬间漏挂近屏媒体。
 */
export function resolveCanvasNodeLayerCamera(params: {
    frozen: boolean;
    visibilityView: ViewState;
    liveView: ViewState;
    transforming?: boolean;
}) {
    return {
        view: params.frozen ? params.visibilityView : params.liveView,
        useExpandedMediaBuffer: Boolean(params.transforming || params.frozen),
    };
}

export type CanvasNodeLayerInvalidation = Pick<
    CanvasNodeLayerProps,
    'modelConfigState' | 'defaultEpoch' | 'downloadAwareEpoch' | 'toolTargets' | 'wireEndpoints'
>;

export type CanvasNodeLayerViewport = Pick<
    CanvasNodeLayerProps,
    'nodeIds' | 'nodeDocument' | 'nodeQualityMap' | 'visibleNodeIds' | 'viewportStates'
>;

export type CanvasNodeLayerPromptLibrary = Pick<
    CanvasNodeLayerProps,
    'promptLibraryState' | 'promptLibraryCollapsedState' | 'promptLibraryFormState'
>;

export type CanvasNodeLayerSession = Pick<
    CanvasNodeLayerProps,
    | 'nodeDirtyVersionMap'
    | 'selectedNodeId'
    | 'selectedNodeIds'
    | 'connectionDial'
    | 'clipboardPromptReplaceTip'
    | 'focusEditAnalysesByNodeId'
>;

/**
 * Slot invalidation epochs from the runtime policy hook.
 * Does not invent canvasNodeSlotEpoch names or leak crop/marker ids.
 */
export function toCanvasNodeLayerInvalidation(
    invalidation: ReturnType<typeof useCanvasNodeInvalidation>,
): CanvasNodeLayerInvalidation {
    return {
        modelConfigState: invalidation.modelConfigState,
        defaultEpoch: invalidation.defaultEpoch,
        downloadAwareEpoch: invalidation.downloadAwareEpoch,
        toolTargets: invalidation.toolTargets,
        wireEndpoints: invalidation.wireEndpoints,
    };
}

/**
 * Culled world slot list: stable IDs + document projection.
 * Payload stays in the React document; this bag does not alias the node array.
 * Does not leak collectedNodeIds or group-visibility internals.
 */
export function toCanvasNodeLayerViewport(params: {
    renderedNodeIds: CanvasNodeLayerViewport['nodeIds'];
    nodeDocument: CanvasNodeLayerViewport['nodeDocument'];
    nodeQualityMap: CanvasNodeLayerViewport['nodeQualityMap'];
    visibleNodeIds: CanvasNodeLayerViewport['visibleNodeIds'];
    canvasNodeViewportStates: CanvasNodeLayerViewport['viewportStates'];
}): CanvasNodeLayerViewport {
    return {
        nodeIds: params.renderedNodeIds,
        nodeDocument: params.nodeDocument,
        nodeQualityMap: params.nodeQualityMap,
        visibleNodeIds: params.visibleNodeIds,
        viewportStates: params.canvasNodeViewportStates,
    };
}

/**
 * Prompt-library snapshot for gen-image slots. Setters stay on content services.
 */
export function toCanvasNodeLayerPromptLibrary(
    prompt: Pick<
        ReturnType<typeof useCanvasPromptLibraryServices>,
        'promptLibrary' | 'promptLibraryCollapsed' | 'promptLibraryForm'
    >,
): CanvasNodeLayerPromptLibrary {
    return {
        promptLibraryState: prompt.promptLibrary,
        promptLibraryCollapsedState: prompt.promptLibraryCollapsed,
        promptLibraryFormState: prompt.promptLibraryForm,
    };
}

/**
 * Slot session: dirty, selection, endpoint dial, clipboard tip, focus analyses.
 * Runtime ref stays on App. Does not leak pick start/cancel or generate().
 */
export function toCanvasNodeLayerSession(params: {
    nodeDirtyVersionMap: CanvasNodeLayerSession['nodeDirtyVersionMap'];
    selectedNodeId: CanvasNodeLayerSession['selectedNodeId'];
    selectedNodeIds: CanvasNodeLayerSession['selectedNodeIds'];
    connectionDial: CanvasNodeLayerSession['connectionDial'];
    clipboardPromptReplaceTip: CanvasNodeLayerSession['clipboardPromptReplaceTip'];
    focusEditAnalysesByNodeId: CanvasNodeLayerSession['focusEditAnalysesByNodeId'];
}): CanvasNodeLayerSession {
    return {
        nodeDirtyVersionMap: params.nodeDirtyVersionMap,
        selectedNodeId: params.selectedNodeId,
        selectedNodeIds: params.selectedNodeIds,
        connectionDial: params.connectionDial,
        clipboardPromptReplaceTip: params.clipboardPromptReplaceTip,
        focusEditAnalysesByNodeId: params.focusEditAnalysesByNodeId,
    };
}
