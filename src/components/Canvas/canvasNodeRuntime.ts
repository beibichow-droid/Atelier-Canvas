import React, { useRef } from 'react';
import type { CanvasNode, HistoryItem } from '../../types';
import type { NodeCallbacks } from '../../hooks/useNodeCallbacks';
import type { CanvasJsSuspendLevel } from '../../utils/canvasJsSuspend';
import type { FocusEditAnalysis } from '../../types/focusEdit';
import type { CanvasNodeWrapperProps } from './CanvasNodeWrapper';
import type { CanvasNodeRenderStage } from './resolveCanvasNodeRenderQuality';
import {
    type CanvasNodeContentServices,
} from '../nodes/CanvasNodeContentServices';

type ConnectionDialState = {
    visible: boolean;
    nodeId: string | null;
    portDirection: 'output' | 'input' | null;
    options: Array<{ type: string; label: string; icon?: string }>;
} | null;

export type CanvasNodeRendererRuntime = {
    modelConfigState?: unknown;
    contentServices: CanvasNodeContentServices;
    getNodeCallbacks: (node: CanvasNode) => NodeCallbacks;
    nodeDirtyVersionMap: ReadonlyMap<string, number>;
    connectionSignatures: ReadonlyMap<string, string>;
    generationHistoryByNodeId: ReadonlyMap<string, HistoryItem[]>;
    connectedNodeIds: ReadonlySet<string>;
    duplicateBlockedNodeIds: ReadonlySet<string>;
    groupOutputNodeToGroupId: ReadonlyMap<string, string>;
    expandedGroupNodeToGroupId: ReadonlyMap<string, string>;
    previewCollapsedNodeIds: ReadonlySet<string>;
    openDropdownNodeIds: ReadonlySet<string>;
    compactRefCanvasPickTargetNode: CanvasNode | null;
    compactRefPickInputType: 'default' | 'oref' | 'sref';
    connectionDial: ConnectionDialState;
    clipboardPromptReplaceTip: { nodeId: string; nonce: number } | null;
    focusEditTargetGenNodeId: string | null;
    focusEditActiveSourceNodeId: string | null;
    focusEditAnalyzingNodeId: string | null;
    focusEditAnalysesByNodeId: Record<string, FocusEditAnalysis[]>;
    showBoxSelectBounds: boolean;
    disableNodeDrag: boolean;
    cropSelectModeNodeId: string | null;
    markerModeNodeId: string | null;
    doodleDrawingNodeId: string | null;
    canvasDoodleBrushOrEraserPassthrough: boolean;
    isCanvasPanningActive: boolean;
    localCacheAnyNodeDragging: boolean;
    isSelecting: boolean;
    localCacheNodeDragActive: boolean;
    canvasProjectBootActive: boolean;
    jsSuspendLevel: CanvasJsSuspendLevel;
    nodeRenderStage: CanvasNodeRenderStage;
    multiConnectingSourceIds: string[] | null;
    multiConnectingTargetIds: string[] | null;
    showNodeDeleteButton: boolean;
    showCanvasGenerationTimer: boolean;
    enableConnectWireTilt: boolean;
    enableConnectWireMarquee: boolean;
    updateNodeSettings: (nodeId: string, settings: Partial<CanvasNode['settings']>) => void;
    toggleFocusEdit: (nodeId: string) => void;
    finalizeCompactRefCanvasPick: NonNullable<CanvasNodeWrapperProps['onCompactRefCanvasPickedNode']>;
    finalizeStoryboardShotCanvasPick: NonNullable<CanvasNodeWrapperProps['onStoryboardCanvasPickPickedNode']>;
    dismissStoryboardShotCanvasPick: NonNullable<CanvasNodeWrapperProps['onStoryboardCanvasPickCancel']>;
    handleShowConnectionDial: NonNullable<CanvasNodeWrapperProps['onShowConnectionDial']>;
    handleHideConnectionDial: NonNullable<CanvasNodeWrapperProps['onHideConnectionDial']>;
    handleConnectionDialSelect: NonNullable<CanvasNodeWrapperProps['onConnectionDialSelect']>;
    handleFocusEditSelectSourceNode: NonNullable<CanvasNodeWrapperProps['onFocusEditSelectSourceNode']>;
    handleFocusEditPointPick: NonNullable<CanvasNodeWrapperProps['onFocusEditPointPick']>;
    handleFocusEditLevelChange: NonNullable<CanvasNodeWrapperProps['onFocusEditLevelChange']>;
    clearFocusEditAnalysis: NonNullable<CanvasNodeWrapperProps['onFocusEditDismissAnalysis']>;
    handleFocusEditOpenTargetPrompt: NonNullable<CanvasNodeWrapperProps['onFocusEditOpenTargetPrompt']>;
};

export type CanvasNodeRendererRuntimeRef = React.MutableRefObject<CanvasNodeRendererRuntime>;

/**
 * Runtime 用稳定 ref 承载：沿用 render 时更新 current，供本轮失效的子节点立即读取。
 * 不通过 Context/props 广播全部节点，也不延迟到 layout effect（那会令子节点读到上一帧）。
 * 哪些节点需要读取新 runtime，仍由 CanvasNodeLayer/CanvasNodeSlot 的显式 epoch 与标量决定。
 */
export function useCanvasNodeRendererRuntime(
    runtime: CanvasNodeRendererRuntime,
): CanvasNodeRendererRuntimeRef {
    const runtimeRef = useRef(runtime);
    runtimeRef.current = runtime;
    return runtimeRef;
}


