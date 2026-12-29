/**
 * 单节点槽：列表层只传 nodeId 与标量；节点对象按文档投影订阅。
 * 质量 / 密集 stub 判定仍在 App 的 render 函数里，逻辑一字不改。
 */
import React, { memo } from 'react';
import type { CanvasNode } from '../../types';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import { useNodeRuntimeGenerating } from '../../stores/taskRuntimeStore';
import type { CanvasNodeDocumentPort } from '../../app/nodeServices/canvasNodeDocumentProjection';
import { useCanvasDocumentNode } from '../../app/nodeServices/useCanvasNodeDocument';
import {
    areCanvasNodeViewportStatesEqual,
    type CanvasNodeViewportState,
} from './useCanvasNodeViewportStates';

export type { CanvasNodeDocumentPort };

export type CanvasNodeSlotRender = (
    node: CanvasNode,
    runtimeGenerating: boolean,
    nodeQuality: RenderQuality,
    isVisible: boolean,
    viewportState: CanvasNodeViewportState,
) => React.ReactNode;

export type CanvasNodeSlotProps = {
    modelConfigState?: unknown;
    nodeId: string;
    nodeDocument: CanvasNodeDocumentPort;
    epoch: unknown;
    nodeDirtyVersion: number;
    /** Primitive signature for this node's crop/marker/drawing/analysis state. */
    toolFlags?: number;
    /** 0 = 非连线端点, 1 = connectingSource, 2 = connectingTarget；按节点标量路由避免拉线扫过唤醒全画布。 */
    wireEndpointRole?: 0 | 1 | 2;
    isSelected: boolean;
    /** 视口分级只通知当前节点，避免 Map 引用变化唤醒全部可见节点。 */
    nodeQuality: RenderQuality;
    isVisible: boolean;
    viewportState: CanvasNodeViewportState;
    /** 高频但仅影响单个节点的信号；不要并入全局 epoch，否则一个节点变化会刷新全部可见节点。 */
    connectionDialState?: unknown;
    connectionSignature?: string;
    isConnected?: boolean;
    isConnectDuplicateBlocked?: boolean;
    groupId?: string | null;
    isInGroup?: boolean;
    isPreviewCollapsed?: boolean;
    hasOpenDropdown?: boolean;
    clipboardPromptReplaceTipNonce?: number;
    /** 只向使用提示词库的节点传引用，避免库内编辑刷新全部画布节点。 */
    promptLibraryState?: unknown;
    promptLibraryCollapsedState?: boolean;
    promptLibraryFormState?: unknown;
    /** 分析只唤醒其源节点；等级切换/删除不能依赖无关全局 epoch。 */
    focusEditAnalysisState?: unknown;
    /** 运行态在槽内按 nodeId 订阅，任务起止只唤醒对应节点。 */
    render: CanvasNodeSlotRender;
};

export function areCanvasNodeSlotPropsEqual(
    prev: CanvasNodeSlotProps,
    next: CanvasNodeSlotProps,
): boolean {
    if (prev.modelConfigState !== next.modelConfigState) return false;
    return (
        prev.nodeId === next.nodeId &&
        prev.nodeDocument === next.nodeDocument &&
        prev.epoch === next.epoch &&
        prev.nodeDirtyVersion === next.nodeDirtyVersion &&
        (prev.toolFlags ?? 0) === (next.toolFlags ?? 0) &&
        (prev.wireEndpointRole ?? 0) === (next.wireEndpointRole ?? 0) &&
        prev.isSelected === next.isSelected &&
        prev.nodeQuality === next.nodeQuality &&
        prev.isVisible === next.isVisible &&
        areCanvasNodeViewportStatesEqual(prev.viewportState, next.viewportState) &&
        prev.connectionDialState === next.connectionDialState &&
        prev.connectionSignature === next.connectionSignature &&
        prev.isConnected === next.isConnected &&
        prev.isConnectDuplicateBlocked === next.isConnectDuplicateBlocked &&
        prev.groupId === next.groupId &&
        prev.isInGroup === next.isInGroup &&
        prev.isPreviewCollapsed === next.isPreviewCollapsed &&
        prev.hasOpenDropdown === next.hasOpenDropdown &&
        prev.clipboardPromptReplaceTipNonce === next.clipboardPromptReplaceTipNonce &&
        prev.promptLibraryState === next.promptLibraryState &&
        prev.promptLibraryCollapsedState === next.promptLibraryCollapsedState &&
        prev.promptLibraryFormState === next.promptLibraryFormState &&
        prev.focusEditAnalysisState === next.focusEditAnalysisState
    );
}

function CanvasNodeSlotComponent({
    nodeId,
    nodeDocument,
    nodeQuality,
    isVisible,
    viewportState,
    render,
}: CanvasNodeSlotProps) {
    const node = useCanvasDocumentNode(nodeDocument, nodeId);
    const runtimeGenerating = useNodeRuntimeGenerating(nodeId);
    if (!node) return null;
    // 组拖会临时借走节点壳。保留 React 自己的父节点，避免其它槽换壳/插入时
    // 把已借走的壳当作 insertBefore 的兄弟锚点；contents 不增加布局或合成层。
    return <div style={{ display: 'contents' }}>{render(node, runtimeGenerating, nodeQuality, isVisible, viewportState)}</div>;
}

export const CanvasNodeSlot = memo(CanvasNodeSlotComponent, areCanvasNodeSlotPropsEqual);
