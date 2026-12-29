import React, { memo, useCallback } from 'react';
import { nodeToolFlags, type CanvasNodeToolTargets } from './nodeToolInvalidation';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import { EMPTY_CANVAS_NODE_CONNECTION_SIGNATURE } from '../../utils/canvasNodeConnectionSignature';
import {
    CanvasNodeSlot,
    type CanvasNodeDocumentPort,
    type CanvasNodeSlotRender,
} from './CanvasNodeSlot';
import {
    CanvasNodeRenderer,
    type CanvasNodeRendererRuntimeRef,
} from './CanvasNodeRenderer';
import {
    EMPTY_CANVAS_NODE_VIEWPORT_STATE,
    type CanvasNodeViewportState,
} from './useCanvasNodeViewportStates';

type ConnectionDialLike = { nodeId: string | null } | null;
type ClipboardPromptReplaceTipLike = { nodeId: string; nonce: number } | null;

export type CanvasNodeWireEndpoints = {
    connectingSource: string | null;
    connectingTarget: string | null;
};

export type CanvasNodeLayerProps = {
    modelConfigState?: unknown;
    nodeIds: readonly string[];
    nodeDocument: CanvasNodeDocumentPort;
    defaultEpoch: unknown;
    downloadAwareEpoch: unknown;
    toolTargets?: CanvasNodeToolTargets;
    wireEndpoints?: CanvasNodeWireEndpoints;
    nodeDirtyVersionMap: ReadonlyMap<string, number>;
    selectedNodeId: string | null;
    selectedNodeIds: ReadonlySet<string>;
    nodeQualityMap: ReadonlyMap<string, RenderQuality>;
    visibleNodeIds: ReadonlySet<string>;
    viewportStates: ReadonlyMap<string, CanvasNodeViewportState>;
    connectionDial: ConnectionDialLike;
    connectionSignatures: ReadonlyMap<string, string>;
    connectedNodeIds: ReadonlySet<string>;
    duplicateBlockedNodeIds: ReadonlySet<string>;
    groupOutputNodeToGroupId: ReadonlyMap<string, string>;
    expandedGroupNodeToGroupId: ReadonlyMap<string, string>;
    previewCollapsedNodeIds: ReadonlySet<string>;
    openDropdownNodeIds: ReadonlySet<string>;
    clipboardPromptReplaceTip: ClipboardPromptReplaceTipLike;
    promptLibraryState: unknown;
    promptLibraryCollapsedState: boolean;
    promptLibraryFormState: unknown;
    rendererRuntimeRef: CanvasNodeRendererRuntimeRef;
    focusEditAnalysesByNodeId?: CanvasNodeRendererRuntimeRef['current']['focusEditAnalysesByNodeId'];
};

/** 独立节点列表边界：只认稳定 ID 列表；单节点载荷走文档投影，不再因 nodes 数组换引用而重建全部槽。 */
export function CanvasNodeLayerComponent({
    nodeIds,
    nodeDocument,
    defaultEpoch,
    downloadAwareEpoch,
    toolTargets,
    wireEndpoints,
    nodeDirtyVersionMap,
    selectedNodeId,
    selectedNodeIds,
    nodeQualityMap,
    visibleNodeIds,
    viewportStates,
    connectionDial,
    connectionSignatures,
    connectedNodeIds,
    duplicateBlockedNodeIds,
    groupOutputNodeToGroupId,
    expandedGroupNodeToGroupId,
    previewCollapsedNodeIds,
    openDropdownNodeIds,
    clipboardPromptReplaceTip,
    modelConfigState,
    promptLibraryState,
    promptLibraryCollapsedState,
    promptLibraryFormState,
    rendererRuntimeRef,
    focusEditAnalysesByNodeId,
}: CanvasNodeLayerProps) {
    const renderNode = useCallback<CanvasNodeSlotRender>(
        (node, runtimeGenerating, nodeQuality, isVisible, viewportState) => (
            <CanvasNodeRenderer
                runtimeRef={rendererRuntimeRef}
                node={node}
                runtimeGenerating={runtimeGenerating}
                nodeQuality={nodeQuality}
                isVisible={isVisible}
                viewportState={viewportState}
            />
        ),
        [rendererRuntimeRef],
    );

    return (
        <>
            {nodeIds.map((id) => {
                const node = nodeDocument.getNode(id);
                if (!node) return null;
                return (
                    <CanvasNodeSlot
                        modelConfigState={node.type === "gen-image" || node.type === "gen-video" ? modelConfigState : undefined}
                        key={id}
                        nodeId={id}
                        nodeDocument={nodeDocument}
                        epoch={
                            node.type === 'storyboard-node'
                                ? downloadAwareEpoch
                                : defaultEpoch
                        }
                        nodeDirtyVersion={nodeDirtyVersionMap.get(id) || 0}
                        toolFlags={nodeToolFlags(id, toolTargets)}
                        wireEndpointRole={
                            wireEndpoints?.connectingSource === id
                                ? 1
                                : wireEndpoints?.connectingTarget === id
                                  ? 2
                                  : 0
                        }
                        isSelected={selectedNodeId === id || selectedNodeIds.has(id)}
                        nodeQuality={nodeQualityMap.get(id) || 'low'}
                        isVisible={visibleNodeIds.has(id)}
                        viewportState={viewportStates.get(id) ?? EMPTY_CANVAS_NODE_VIEWPORT_STATE}
                        connectionDialState={connectionDial?.nodeId === id ? connectionDial : null}
                        connectionSignature={
                            connectionSignatures.get(id) ?? EMPTY_CANVAS_NODE_CONNECTION_SIGNATURE
                        }
                        isConnected={connectedNodeIds.has(id)}
                        isConnectDuplicateBlocked={duplicateBlockedNodeIds.has(id)}
                        groupId={groupOutputNodeToGroupId.get(id) ?? null}
                        isInGroup={expandedGroupNodeToGroupId.has(id)}
                        isPreviewCollapsed={previewCollapsedNodeIds.has(id)}
                        hasOpenDropdown={openDropdownNodeIds.has(id)}
                        clipboardPromptReplaceTipNonce={
                            clipboardPromptReplaceTip?.nodeId === id
                                ? clipboardPromptReplaceTip.nonce
                                : 0
                        }
                        promptLibraryState={
                            node.type === 'gen-image' || node.type === 'custom-agent'
                                ? promptLibraryState
                                : null
                        }
                        promptLibraryCollapsedState={
                            node.type === 'gen-image' ? promptLibraryCollapsedState : undefined
                        }
                        promptLibraryFormState={
                            node.type === 'gen-image' && node.settings?.promptLibraryEditorOpen
                                ? promptLibraryFormState
                                : null
                        }
                        render={renderNode}
                        focusEditAnalysisState={focusEditAnalysesByNodeId?.[id]}
                    />
                );
            })}
        </>
    );
}

export function areCanvasNodeLayerPropsEqual(
    previous: CanvasNodeLayerProps,
    next: CanvasNodeLayerProps,
): boolean {
    return (
        previous.nodeIds === next.nodeIds &&
        previous.nodeDocument === next.nodeDocument &&
        previous.focusEditAnalysesByNodeId === next.focusEditAnalysesByNodeId &&
        previous.defaultEpoch === next.defaultEpoch &&
        previous.downloadAwareEpoch === next.downloadAwareEpoch &&
        previous.toolTargets === next.toolTargets &&
        previous.wireEndpoints === next.wireEndpoints &&
        previous.nodeDirtyVersionMap === next.nodeDirtyVersionMap &&
        previous.selectedNodeId === next.selectedNodeId &&
        previous.selectedNodeIds === next.selectedNodeIds &&
        previous.nodeQualityMap === next.nodeQualityMap &&
        previous.visibleNodeIds === next.visibleNodeIds &&
        previous.viewportStates === next.viewportStates &&
        previous.connectionDial === next.connectionDial &&
        previous.connectionSignatures === next.connectionSignatures &&
        previous.connectedNodeIds === next.connectedNodeIds &&
        previous.duplicateBlockedNodeIds === next.duplicateBlockedNodeIds &&
        previous.groupOutputNodeToGroupId === next.groupOutputNodeToGroupId &&
        previous.expandedGroupNodeToGroupId === next.expandedGroupNodeToGroupId &&
        previous.previewCollapsedNodeIds === next.previewCollapsedNodeIds &&
        previous.openDropdownNodeIds === next.openDropdownNodeIds &&
        previous.clipboardPromptReplaceTip === next.clipboardPromptReplaceTip &&
        previous.modelConfigState === next.modelConfigState &&
        previous.promptLibraryState === next.promptLibraryState &&
        previous.promptLibraryCollapsedState === next.promptLibraryCollapsedState &&
        previous.promptLibraryFormState === next.promptLibraryFormState &&
        previous.rendererRuntimeRef === next.rendererRuntimeRef
    );
}

export const CanvasNodeLayer = memo(CanvasNodeLayerComponent, areCanvasNodeLayerPropsEqual);
