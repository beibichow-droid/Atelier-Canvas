import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CanvasNode, HistoryItem } from '../../types';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import { isCanvasJsIdleSuspended } from '../../utils/canvasJsSuspend';
import { scheduleCanvasNodeEditorMount } from '../../utils/canvasNodeEditorMount';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { isGlobalOssUploadEnabled } from '../../utils/globalOssMaterial';
import { getCanvasGenNodeThumbSyncUrl } from '../../utils/canvasNodeThumbUrl';
import { getIsGenPromptPanelOpen } from '../../utils/genPromptPanelOpenStore';
import { setHoveredGroupId } from '../../utils/hoveredGroupStore';
import { isValidCanvasReferencePickSource } from '../../utils/compactRefCanvasPick';
import { hasSamePortConnection } from '../../utils/connectionDuplicate';
import {
    getGenVideoFramesConnectionSignature,
    isGenVideoFramesMode,
} from '../../utils/genVideoFramesConnection';
import { shouldUseDenseOverviewNodeStub } from '../../utils/denseMediaOverview';
import { isFullMediaEditorShellCandidate, isLightThumbBoxSelectCandidate, resolveFullMediaEditorPresentation, shouldSwapMountedEditorForDragLiteShell } from '../../utils/canvasLightThumbPolicy';
import { EMPTY_CANVAS_NODE_CONNECTION_SIGNATURE } from '../../utils/canvasNodeConnectionSignature';
import CanvasNodeWrapper from './CanvasNodeWrapper';
import { DenseOverviewNodeStub } from './DenseOverviewNodeStub';
import {
    removeDenseOverviewOccluder,
    upsertDenseOverviewOccluder,
} from './denseOverviewLabelRegistry';
import { NodeContent } from '../nodes/NodeContent';
import type { CanvasNodeViewportState } from './useCanvasNodeViewportStates';
import {
    resolveCanvasNodeRenderQuality,
} from './resolveCanvasNodeRenderQuality';

import type { CanvasNodeRendererRuntimeRef } from './canvasNodeRuntime';
import { canvasNodeRendererShellSources } from './canvasNodeRendererShellSources';
import { useStaggeredStubRelease } from '../../utils/staggeredNodeUpgrade';
export type { CanvasNodeRendererRuntimeRef } from './canvasNodeRuntime';

export type CanvasNodeRendererProps = {
    runtimeRef: CanvasNodeRendererRuntimeRef;
    node: CanvasNode;
    runtimeGenerating: boolean;
    nodeQuality: RenderQuality;
    isVisible: boolean;
    viewportState: CanvasNodeViewportState;
};

const EMPTY_NODE_GENERATION_HISTORY: HistoryItem[] = Object.freeze([]) as unknown as HistoryItem[];
const EMPTY_SELECTED_NODE_IDS: ReadonlySet<string> = new Set<string>();
/**
 * 没有焦点编辑分析结果时传同一个空数组：Wrapper 比较器按引用比 focusEditAnalyses
 * （areCanvasNodeWrapperPropsEqual），每次新建 [] 会让所有节点的 Wrapper memo 失效。
 */
const EMPTY_FOCUS_EDIT_ANALYSES = Object.freeze([]) as unknown as NonNullable<
    React.ComponentProps<typeof CanvasNodeWrapper>['focusEditAnalyses']
>;

export function CanvasNodeRenderer({
    runtimeRef,
    node,
    runtimeGenerating,
    nodeQuality,
    isVisible,
    viewportState,
}: CanvasNodeRendererProps) {
    const editorMountedBeforeDragRef = useRef(false);
    const fullEditorLatchedRef = useRef(false);
    const [, setFullEditorLatchEpoch] = useState(0);
    const runtime = runtimeRef.current;
    const { document, libraries, media, presentation, interaction } = canvasNodeRendererShellSources(runtime);
    const selectedNodeId = interaction.selectedNodeId ?? null;
    const selectedNodeIds = interaction.selectedNodeIds ?? EMPTY_SELECTED_NODE_IDS;
    const isBoxSelectMulti = selectedNodeIds.size >= 2;
    const isBoxSelectMode = runtime.showBoxSelectBounds && isBoxSelectMulti;
    const isSelected = selectedNodeId === node.id || selectedNodeIds.has(node.id);
    const suppressSelectionChrome = isBoxSelectMode && selectedNodeIds.has(node.id);
    const isNodeDragging = viewportState.isNodeDragging;
    const callbacks = runtime.getNodeCallbacks(node);
    const compactRefCanvasPickEligible = Boolean(
        runtime.compactRefCanvasPickTargetNode &&
            isValidCanvasReferencePickSource(node, runtime.compactRefCanvasPickTargetNode, {
                connections: runtime.compactRefPickInputType === 'default' ? undefined : document.connections,
                inputType: runtime.compactRefPickInputType,
            }),
    );
    const compactRefCanvasPickSelected = compactRefCanvasPickEligible && runtime.compactRefPickInputType === 'default' &&
        hasSamePortConnection(document.connections, node.id, runtime.compactRefCanvasPickTargetNode!.id);
    const isStableMediaNode =
        !runtime.previewCollapsedNodeIds.has(node.id) &&
        (node.type === 'gen-image' ||
            node.type === 'gen-video' ||
            node.type === 'preview' ||
            node.type === 'video-input' ||
            node.type === 'input-image' ||
            node.type === 'image-wash' || node.type === 'image-upscale' || node.type === 'fal-rembg' ||
            node.type === 'virtual-try-on' ||
            node.type === 'video-relight' ||
            node.type === 'layer-decomposition');
    const localCacheMode = isCanvasLocalCacheMode();
    // P1：本地平移与 OSS 一样卸媒体树；不再因 panning 保质。节点拖动仍走 localCacheNodeDragActive。
    const localPanKeepsMediaTree = false;
    const baseQuality = runtime.previewCollapsedNodeIds.has(node.id) ? 'low' : nodeQuality;
    const jsIdleSuspended =
        isStableMediaNode &&
        (runtime.jsSuspendLevel === 'idle' || isCanvasJsIdleSuspended());
    const hasOpenGenPromptPanel =
        isStableMediaNode && !jsIdleSuspended && getIsGenPromptPanelOpen(node.id);
    const editorInFocus =
        selectedNodeId === node.id || hasOpenGenPromptPanel || selectedNodeIds.has(node.id);
    // 轻壳类型 + video-input：未选中不挂完整壳；点选走 defer；拖动可卸未闩住的完整壳
    const dragLiteShellCandidate = isFullMediaEditorShellCandidate(node);
    const dragSwapsToLightShell = shouldSwapMountedEditorForDragLiteShell(
        isNodeDragging,
        dragLiteShellCandidate,
        editorMountedBeforeDragRef.current,
    );
    const mediaEditorPresentation = dragLiteShellCandidate
        ? resolveFullMediaEditorPresentation({
            editorInFocus,
            isBoxSelectMulti,
            dragSwapsToLightShell,
            latched: fullEditorLatchedRef.current,
        })
        : null;
    if (!isNodeDragging) {
        editorMountedBeforeDragRef.current = mediaEditorPresentation === 'mount';
    }
    if (mediaEditorPresentation === 'light') {
        fullEditorLatchedRef.current = false;
    }
    /**
     * 框选多选仍卸完整壳。单节点拖动只卸「拖动前还没挂上」的媒体壳，
     * 已经打开的编辑器留着，提示词由 .node-dragging-self 藏掉。
     * defer：按压期间先留轻壳，点击松手后下一帧再挂，不与起手拖动叠在一起。
     * 文字 / Agent 没有这层轻壳，不推迟。
     */
    const boxSelectLightShell =
        (isBoxSelectMulti && isLightThumbBoxSelectCandidate(node.type)) ||
        dragSwapsToLightShell ||
        mediaEditorPresentation === 'defer';
    const nodeInFocus = dragLiteShellCandidate
        ? mediaEditorPresentation === 'mount'
        : editorInFocus && !boxSelectLightShell;
    useEffect(() => {
        if (mediaEditorPresentation !== 'defer') return;
        return scheduleCanvasNodeEditorMount(node.id, () => {
            fullEditorLatchedRef.current = true;
            setFullEditorLatchEpoch((epoch) => epoch + 1);
        });
    }, [mediaEditorPresentation, node.id]);
    const shouldReadCanvasThumb =
        localCacheMode &&
        isStableMediaNode &&
        nodeInFocus &&
        (node.type === 'gen-image' || node.type === 'gen-video');

    const canUseDenseStub = shouldUseDenseOverviewNodeStub(undefined, node, {
        overviewActive: true,
        focusEditActiveSourceNodeId: runtime.focusEditActiveSourceNodeId,
        nodeId: node.id,
        historyGenerating: runtimeGenerating,
        isSelected,
        keepGenPromptInteractive:
            !isBoxSelectMulti &&
            (node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'world-3d') &&
            (isSelected || hasOpenGenPromptPanel),
    });
    const wantDenseStub = canUseDenseStub && (viewportState.denseOverviewActive || runtime.canvasProjectBootActive);
    // 选中/打开提示词的节点要立刻可交互，不排队
    const showDenseStub = useStaggeredStubRelease(
        node.id, wantDenseStub, canUseDenseStub && !isSelected && !hasOpenGenPromptPanel,
    );
    const isDenseOccluderActive = !showDenseStub && viewportState.denseOverviewActive;
    useLayoutEffect(() => {
        if (!isDenseOccluderActive) {
            removeDenseOverviewOccluder(node.id);
            return;
        }
        upsertDenseOverviewOccluder({
            id: node.id,
            x: node.x,
            y: node.y,
            width: node.width ?? 260,
            height: node.height ?? 200,
        });
    }, [isDenseOccluderActive, node.id, node.x, node.y, node.width, node.height]);
    useLayoutEffect(() => () => removeDenseOverviewOccluder(node.id), [node.id]);
    if (showDenseStub) {
        const isCollapsedPileMember =
            runtime.groupOutputNodeToGroupId.has(node.id) &&
            !runtime.expandedGroupNodeToGroupId.has(node.id);
        return (
            <DenseOverviewNodeStub
                node={node}
                isDark={presentation.isDark}
                isSelected={isSelected}
                hideHeaderLabel={isCollapsedPileMember}
                onMouseDown={callbacks.onMouseDown}
                onMouseUp={callbacks.onMouseUp}
                connectorCallbacks={
                    suppressSelectionChrome || isCollapsedPileMember ||
                    runtime.expandedGroupNodeToGroupId.has(node.id) || runtime.openDropdownNodeIds.has(node.id)
                        ? undefined : callbacks
                }
                onHideConnectionDial={runtime.handleHideConnectionDial}
                isNodeDragging={isNodeDragging}
            />
        );
    }

    const renderQuality = resolveCanvasNodeRenderQuality({
        node,
        baseQuality,
        isVisible,
        isStableMediaNode,
        mediaContentInView: viewportState.mediaContentInView,
        boxSelectLightShell,
        selectedNodeId,
        selectedNodeIds,
        hasOpenGenPromptPanel,
        jsIdleSuspended,
        localCacheMode,
        localPanKeepsMediaTree,
        localCacheNodeDragActive: runtime.localCacheNodeDragActive,
        localInteractionActive:
            runtime.isCanvasPanningActive ||
            runtime.localCacheAnyNodeDragging ||
            runtime.isSelecting ||
            isBoxSelectMode ||
            isNodeDragging,
        hasCanvasGenNodeThumb:
            !shouldReadCanvasThumb || Boolean(getCanvasGenNodeThumbSyncUrl(node)),
        canvasProjectBootActive: runtime.canvasProjectBootActive,
        globalOssUploadEnabled: isGlobalOssUploadEnabled(),
        nodeRenderStage: runtime.nodeRenderStage,
        focusEditActiveSourceNodeId: runtime.focusEditActiveSourceNodeId,
    });

    const shouldShowDial =
        runtime.connectionDial?.nodeId === node.id && runtime.connectionDial.visible;
    const nodeGroupId = runtime.groupOutputNodeToGroupId.get(node.id) ?? null;
    const connectionSignature =
        runtime.connectionSignatures.get(node.id) ?? EMPTY_CANVAS_NODE_CONNECTION_SIGNATURE;
    const nodeDirtyVersion = runtime.nodeDirtyVersionMap.get(node.id) || 0;

    return (
        <CanvasNodeWrapper
            node={node}
            modelConfigState={node.type === "gen-image" || node.type === "gen-video" ? runtime.modelConfigState : undefined}
            promptLibraryState={
                node.type === 'gen-image' || node.type === 'custom-agent'
                    ? libraries.promptLibrary
                    : null
            }
            promptLibraryCollapsedState={
                node.type === 'gen-image' ? libraries.promptLibraryCollapsed : undefined
            }
            promptLibraryFormState={
                node.type === 'gen-image' && node.settings?.promptLibraryEditorOpen
                    ? libraries.promptLibraryForm
                    : null
            }
            isSelected={isSelected}
            suppressSelectionChrome={suppressSelectionChrome}
            disableResizeHandles={isBoxSelectMulti && selectedNodeIds.has(node.id)}
            boxSelectLightShell={boxSelectLightShell}
            boxSelectGroupDragging={viewportState.boxSelectGroupDragging}
            isNodeDragging={isNodeDragging}
            disableNodeDrag={runtime.disableNodeDrag}
            cropSelectModeActive={runtime.cropSelectModeNodeId === node.id}
            markerModeActive={runtime.markerModeNodeId === node.id}
            globalCanvasDoodleBrushOrEraser={runtime.canvasDoodleBrushOrEraserPassthrough}
            doodleDrawingNodeId={runtime.doodleDrawingNodeId === node.id ? node.id : null}
            isConnected={runtime.connectedNodeIds.has(node.id)}
            isDark={presentation.isDark}
            enableMountFadeIn={false}
            view={presentation.view}
            canvasStrictInView={viewportState.canvasStrictInView}
            panPaintKeep={viewportState.panPaintKeep}
            isCanvasPanning={!localCacheMode && runtime.isCanvasPanningActive}
            connectingSource={interaction.connectingSource}
            connectingTarget={interaction.connectingTarget}
            multiConnectingSourceIds={runtime.multiConnectingSourceIds}
            multiConnectingTargetIds={runtime.multiConnectingTargetIds}
            isConnectDuplicateBlocked={runtime.duplicateBlockedNodeIds.has(node.id)}
            renderQuality={renderQuality}
            nodeDirtyVersion={nodeDirtyVersion}
            connectionSignature={connectionSignature}
            groupId={nodeGroupId}
            framesConnectionSignature={
                isGenVideoFramesMode(node)
                    ? getGenVideoFramesConnectionSignature(document.connections, node.id)
                    : undefined
            }
            isInGroup={runtime.expandedGroupNodeToGroupId.has(node.id)}
            isPreviewCollapsed={runtime.previewCollapsedNodeIds.has(node.id)}
            hasOpenDropdown={runtime.openDropdownNodeIds.has(node.id)}
            onNodeMouseDown={callbacks.onMouseDown}
            onNodeMouseUp={callbacks.onMouseUp}
            onDeleteNode={callbacks.onDelete}
            onStartResize={callbacks.onStartResize}
            onStartConnectFromOutput={callbacks.onStartConnectFromOutput}
            onStartConnectFromInput={callbacks.onStartConnectFromInput}
            onBeginConnectGesture={callbacks.onBeginConnectGesture}
            onConnectToInput={callbacks.onConnectToInput}
            onConnectToOutput={callbacks.onConnectToOutput}
            setLightboxItem={media.setLightboxItem}
            setLightboxOpen={media.setLightboxOpen}
            onMouseEnter={() => {
                if (nodeGroupId) setHoveredGroupId(nodeGroupId);
            }}
            updateNode={document.updateNode}
            onShowConnectionDial={runtime.handleShowConnectionDial}
            onHideConnectionDial={runtime.handleHideConnectionDial}
            showConnectionDial={shouldShowDial}
            connectionDialDirection={
                shouldShowDial ? runtime.connectionDial?.portDirection ?? undefined : undefined
            }
            connectionDialOptions={shouldShowDial ? runtime.connectionDial?.options : undefined}
            onConnectionDialSelect={runtime.handleConnectionDialSelect}
            isCompactUiMode={false}
            hideAllInputImagePreviews={presentation.hideAllInputImagePreviews}
            compactRefCanvasPickTargetId={interaction.compactRefCanvasPickTargetId}
            compactRefCanvasPickEligible={compactRefCanvasPickEligible}
            compactRefCanvasPickSelected={compactRefCanvasPickSelected}
            onCompactRefCanvasPickedNode={runtime.finalizeCompactRefCanvasPick}
            onCompactRefCanvasPickCancel={interaction.onDismissCompactRefCanvasPick}
            storyboardCanvasPickBoardId={interaction.storyboardCanvasPickTarget?.boardNodeId ?? null}
            onStoryboardCanvasPickPickedNode={runtime.finalizeStoryboardShotCanvasPick}
            onStoryboardCanvasPickCancel={runtime.dismissStoryboardShotCanvasPick}
            focusEditTargetGenNodeId={runtime.focusEditTargetGenNodeId}
            focusEditActiveSourceNodeId={runtime.focusEditActiveSourceNodeId}
            focusEditAnalyzingNodeId={runtime.focusEditAnalyzingNodeId === node.id ? node.id : null}
            focusEditAnalyses={runtime.focusEditAnalysesByNodeId[node.id] ?? EMPTY_FOCUS_EDIT_ANALYSES}
            onFocusEditSelectSourceNode={runtime.handleFocusEditSelectSourceNode}
            onFocusEditPointPick={runtime.handleFocusEditPointPick}
            onFocusEditLevelChange={runtime.handleFocusEditLevelChange}
            onFocusEditDismissAnalysis={runtime.clearFocusEditAnalysis}
            onFocusEditOpenTargetPrompt={runtime.handleFocusEditOpenTargetPrompt}
            clipboardPromptReplaceTipNonce={
                runtime.clipboardPromptReplaceTip?.nodeId === node.id
                    ? runtime.clipboardPromptReplaceTip.nonce
                    : 0
            }
            isGenerationTimerActive={runtimeGenerating}
            showNodeDeleteButton={runtime.showNodeDeleteButton}
            showCanvasGenerationTimer={runtime.showCanvasGenerationTimer}
            enableGenerationNodeAnimation={presentation.enableGenerationNodeAnimation}
            enableConnectWireTilt={runtime.enableConnectWireTilt}
            enableConnectWireMarquee={runtime.enableConnectWireMarquee}
        >
            <NodeContent
                contentServices={runtime.contentServices}
                node={node}
                connectionSignature={connectionSignature}
                renderQuality={renderQuality}
                mediaContentInView={viewportState.mediaContentInView}
                generationHistory={
                    runtime.generationHistoryByNodeId.get(node.id) ?? EMPTY_NODE_GENERATION_HISTORY
                }
                promptLibraryEditorOpen={Boolean(node.settings?.promptLibraryEditorOpen)}
                setPromptLibraryEditorOpen={(value) => {
                    const next =
                        typeof value === 'function'
                            ? value(Boolean(node.settings?.promptLibraryEditorOpen))
                            : value;
                    runtime.updateNodeSettings(node.id, { promptLibraryEditorOpen: next });
                }}
                nodeDirtyVersion={nodeDirtyVersion}
                isGenerationTimerActive={runtimeGenerating}
                boxSelectLightShell={boxSelectLightShell}
                focusEditActive={runtime.focusEditTargetGenNodeId === node.id}
                focusEditActiveSourceNodeId={runtime.focusEditActiveSourceNodeId}
                onToggleFocusEdit={() => runtime.toggleFocusEdit(node.id)}
            />
        </CanvasNodeWrapper>
    );
}
