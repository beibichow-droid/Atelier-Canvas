import { useMemo } from 'react';
import type { CanvasNodeRendererRuntime } from './canvasNodeRuntime';
import { canvasNodeInvalidationSources } from './canvasNodeInvalidationSources';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';

/** Central invalidation policy over the existing runtime, not another props/context broadcast. */
export function useCanvasNodeInvalidation(runtime: CanvasNodeRendererRuntime) {
  const r = runtime;
  const { generation: g, presentation: p, interaction: i, media: m } = canvasNodeInvalidationSources(r);
  const modelConfigState = useMemo(() => ({}), [g.apiConfigs, g.genNodeApiConfigs, g.apiStatus, g.globalApiKey]);
  /**
   * 平移不再唤醒全部节点槽：
   * - 非本地缓存模式下 isCanvasPanning 只影响连接点命中（已由 CSS pointer-events 接管）
   *   与删除按钮可见性（已由 CSS visibility 接管），不需要重建 N 个节点壳；
   * - 本地缓存模式仍需要它驱动「平移期保留媒体树」的轻交互降级，故保留该依赖。
   * 这是「起手第一帧顺带把全部节点槽重渲染一遍」的主要来源。
   */
  const localCacheMode = isCanvasLocalCacheMode();
  const hasMultiSelection = (i.selectedNodeIds?.size ?? 0) >= 2;
  const isConnectingWire = Boolean(i.connectingSource || i.connectingTarget);
  const defaultEpoch = useMemo(() => ({}), [
    localCacheMode && r.isCanvasPanningActive,
    r.localCacheAnyNodeDragging, r.isSelecting, r.showBoxSelectBounds,
    r.jsSuspendLevel, r.nodeRenderStage, p.isDark,
    isConnectingWire, i.connectingInputType,
    i.compactRefCanvasPickTargetId, r.focusEditActiveSourceNodeId, r.focusEditTargetGenNodeId,
    hasMultiSelection, r.localCacheNodeDragActive, r.canvasProjectBootActive,
    i.storyboardCanvasPickTarget, r.canvasDoodleBrushOrEraserPassthrough,
    r.multiConnectingSourceIds, r.multiConnectingTargetIds,
    p.hideAllInputImagePreviews, p.enableGenerationNodeAnimation,
    r.showNodeDeleteButton, r.showCanvasGenerationTimer, r.enableConnectWireTilt, r.enableConnectWireMarquee,
    i.compactCanvasPickResumeSnap, i.focusEditPromptOpenSnap,
  ]);
  const wireEndpoints = useMemo(() => ({
    connectingSource: i.connectingSource ?? null,
    connectingTarget: i.connectingTarget ?? null,
  }), [i.connectingSource, i.connectingTarget]);
  // 分镜表下载按钮要跟着 isDownloading 变。预览节点不挂这个 epoch，否则框选下载一起重绘。
  const downloadAwareEpoch = useMemo(() => ({}), [defaultEpoch, m.isDownloading]);
  const toolTargets = useMemo(() => ({
    cropSelectModeNodeId: r.cropSelectModeNodeId, markerModeNodeId: r.markerModeNodeId,
    doodleDrawingNodeId: r.doodleDrawingNodeId, focusEditAnalyzingNodeId: r.focusEditAnalyzingNodeId,
  }), [r.cropSelectModeNodeId, r.markerModeNodeId, r.doodleDrawingNodeId, r.focusEditAnalyzingNodeId]);
  return { defaultEpoch, downloadAwareEpoch, toolTargets, modelConfigState, wireEndpoints };
}
