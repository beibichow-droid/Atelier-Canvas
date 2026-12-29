import type { CanvasNodeWrapperProps } from './canvasNodeWrapperTypes';
import { isNodeProgressTickOnly } from '../../utils/nodesStructuralVersion';
import { isExpandedCompactResultNode } from '../../utils/compactGenVersions';

function isWrapperWireEndpoint(
    props: CanvasNodeWrapperProps,
    kind: 'source' | 'target',
): boolean {
    const id = props.node.id;
    if (kind === 'source') {
        return props.connectingSource === id || (props.multiConnectingSourceIds?.includes(id) ?? false);
    }
    return props.connectingTarget === id || (props.multiConnectingTargetIds?.includes(id) ?? false);
}

// ============================================
// 自定义比较函数 - 只比较关键属性
// 【Pure Direct Manipulation】忽略 view.x/y，拖拽中仅 DOM 更新不 setState，node.x/y 不变故不触发重渲染
// 【优化】拖动时放宽比较条件，减少重渲染
// ============================================
export const areCanvasNodeWrapperPropsEqual = (
    prevProps: CanvasNodeWrapperProps, 
    nextProps: CanvasNodeWrapperProps
): boolean => {
    if (prevProps.modelConfigState !== nextProps.modelConfigState) return false;
    // 展开归属变化不能被平移/拖动的冻结分支吞掉，否则画布与节点壳标记会不一致。
    if (prevProps.node !== nextProps.node && isExpandedCompactResultNode(prevProps.node) !== isExpandedCompactResultNode(nextProps.node)) return false;
    // Tool ownership changes must pass even the pan/drag fast paths.
    if (prevProps.globalCanvasDoodleBrushOrEraser !== nextProps.globalCanvasDoodleBrushOrEraser) return false;
    if ((prevProps.doodleDrawingNodeId === prevProps.node.id) !== (nextProps.doodleDrawingNodeId === nextProps.node.id)) return false;
    if ((prevProps.focusEditAnalyzingNodeId === prevProps.node.id) !== (nextProps.focusEditAnalyzingNodeId === nextProps.node.id)) return false;
    // ComfyUI 风格：平移中冻结节点壳，轮询/进度不触发重渲染（进度条多为 DOM 直写）
    if (nextProps.isCanvasPanning && prevProps.isCanvasPanning && !nextProps.isNodeDragging) {
        if (prevProps.disableNodeDrag !== nextProps.disableNodeDrag) return false;
        if (prevProps.cropSelectModeActive !== nextProps.cropSelectModeActive) return false;
        if (prevProps.markerModeActive !== nextProps.markerModeActive) return false;
        if (prevProps.canvasStrictInView !== nextProps.canvasStrictInView) return false;
        if (prevProps.panPaintKeep !== nextProps.panPaintKeep) return false;
        if (prevProps.isGenerationTimerActive !== nextProps.isGenerationTimerActive) return false;
        const prevPanGenerating = Boolean((prevProps.node as { isGenerating?: boolean }).isGenerating);
        const nextPanGenerating = Boolean((nextProps.node as { isGenerating?: boolean }).isGenerating);
        const prevPanSettingsGenerating =
            (prevProps.node.settings as Record<string, unknown> | undefined)?.isGenerating === true;
        const nextPanSettingsGenerating =
            (nextProps.node.settings as Record<string, unknown> | undefined)?.isGenerating === true;
        if (
            prevPanGenerating !== nextPanGenerating ||
            prevPanSettingsGenerating !== nextPanSettingsGenerating
        ) {
            return false;
        }
        return (
            prevProps.node.id === nextProps.node.id &&
            prevProps.isSelected === nextProps.isSelected &&
            prevProps.suppressSelectionChrome === nextProps.suppressSelectionChrome &&
            prevProps.disableResizeHandles === nextProps.disableResizeHandles &&
            prevProps.isDark === nextProps.isDark &&
            prevProps.renderQuality === nextProps.renderQuality &&
            prevProps.isCanvasPanning === nextProps.isCanvasPanning &&
            prevProps.showNodeDeleteButton === nextProps.showNodeDeleteButton &&
            prevProps.showCanvasGenerationTimer === nextProps.showCanvasGenerationTimer &&
            prevProps.enableGenerationNodeAnimation === nextProps.enableGenerationNodeAnimation &&
            prevProps.enableConnectWireTilt === nextProps.enableConnectWireTilt &&
            prevProps.enableConnectWireMarquee === nextProps.enableConnectWireMarquee &&
            prevProps.isConnectDuplicateBlocked === nextProps.isConnectDuplicateBlocked
        );
    }

    // 【优化】拖动时只比较最关键的属性
    if (nextProps.isNodeDragging) {
        // 进入/退出拖动都必须放行一次，以便外壳读取 live 坐标或落回正式 x/y
        if (!prevProps.isNodeDragging) return false;
        if (prevProps.disableNodeDrag !== nextProps.disableNodeDrag) return false;
        if (prevProps.cropSelectModeActive !== nextProps.cropSelectModeActive) return false;
        if (prevProps.markerModeActive !== nextProps.markerModeActive) return false;
        if (prevProps.boxSelectLightShell !== nextProps.boxSelectLightShell) return false;
        if (prevProps.boxSelectGroupDragging !== nextProps.boxSelectGroupDragging) return false;
        if (prevProps.disableResizeHandles !== nextProps.disableResizeHandles) return false;
        if (prevProps.suppressSelectionChrome !== nextProps.suppressSelectionChrome) return false;
        // mouseup flushSync 提交的正式坐标、API 回填导致的宽高变化都必须放行，
        // 否则松手后 live 被清掉时外壳仍停留在旧 props，节点相对包围框飘逸。
        if (prevProps.node.x !== nextProps.node.x) return false;
        if (prevProps.node.y !== nextProps.node.y) return false;
        if (prevProps.node.width !== nextProps.node.width) return false;
        if (prevProps.node.height !== nextProps.node.height) return false;
        if (prevProps.node.content !== nextProps.node.content) return false;
        const prevGenerating = Boolean((prevProps.node as { isGenerating?: boolean }).isGenerating);
        const nextGenerating = Boolean((nextProps.node as { isGenerating?: boolean }).isGenerating);
        if (prevGenerating !== nextGenerating) return false;
        return (
            prevProps.node.id === nextProps.node.id &&
            prevProps.isSelected === nextProps.isSelected &&
            prevProps.isDark === nextProps.isDark &&
            prevProps.renderQuality === nextProps.renderQuality &&
            prevProps.clipboardPromptReplaceTipNonce === nextProps.clipboardPromptReplaceTipNonce &&
            prevProps.showConnectionDial === nextProps.showConnectionDial &&
            prevProps.connectionDialDirection === nextProps.connectionDialDirection &&
            prevProps.connectionDialOptions === nextProps.connectionDialOptions &&
            prevProps.hasOpenDropdown === nextProps.hasOpenDropdown &&
            prevProps.canvasStrictInView === nextProps.canvasStrictInView &&
            prevProps.panPaintKeep === nextProps.panPaintKeep &&
            prevProps.isCanvasPanning === nextProps.isCanvasPanning &&
            prevProps.hideAllInputImagePreviews === nextProps.hideAllInputImagePreviews &&
            prevProps.showNodeDeleteButton === nextProps.showNodeDeleteButton &&
            prevProps.showCanvasGenerationTimer === nextProps.showCanvasGenerationTimer &&
            prevProps.enableGenerationNodeAnimation === nextProps.enableGenerationNodeAnimation &&
            prevProps.enableConnectWireTilt === nextProps.enableConnectWireTilt &&
            prevProps.enableConnectWireMarquee === nextProps.enableConnectWireMarquee &&
            prevProps.isConnectDuplicateBlocked === nextProps.isConnectDuplicateBlocked
        );
    }
    
    // 节点位置属性
    if (prevProps.node.id !== nextProps.node.id) return false;
    if (prevProps.node.x !== nextProps.node.x) return false;
    if (prevProps.node.y !== nextProps.node.y) return false;
    if (prevProps.node.width !== nextProps.node.width) return false;
    if (prevProps.node.height !== nextProps.node.height) return false;
    if (prevProps.node.type !== nextProps.node.type) return false;
    if (prevProps.node.nodeName !== nextProps.node.nodeName) return false;
    
    // [CRITICAL FIX] 必须检查内容和设置的变化！
    // 当生成的图片列表(mjImages)更新时，组件必须重新渲染
    if (prevProps.node.content !== nextProps.node.content) return false;
    if (prevProps.node.settings !== nextProps.node.settings) {
        // progress 轮询 tick：紧凑预览进度已 rAF 直写 DOM，跳过重渲染万行 GenImageVideoNodeInline
        if (!isNodeProgressTickOnly(prevProps.node, nextProps.node)) return false;
    }
    if (prevProps.node.prompt !== nextProps.node.prompt) return false;
    const prevGenerating = Boolean(prevProps.node.isGenerating);
    const nextGenerating = Boolean(nextProps.node.isGenerating);
    const prevSettingsGenerating =
        (prevProps.node.settings as Record<string, unknown> | undefined)?.isGenerating === true;
    const nextSettingsGenerating =
        (nextProps.node.settings as Record<string, unknown> | undefined)?.isGenerating === true;
    if (prevGenerating !== nextGenerating) return false;
    if (prevSettingsGenerating !== nextSettingsGenerating) return false;
    if (prevProps.isGenerationTimerActive !== nextProps.isGenerationTimerActive) return false;
    
    // 选中/拖动状态
    if (prevProps.isSelected !== nextProps.isSelected) return false;
    if (prevProps.suppressSelectionChrome !== nextProps.suppressSelectionChrome) return false;
    if (prevProps.disableResizeHandles !== nextProps.disableResizeHandles) return false;
    if (prevProps.boxSelectLightShell !== nextProps.boxSelectLightShell) return false;
    if (prevProps.boxSelectGroupDragging !== nextProps.boxSelectGroupDragging) return false;
    if (prevProps.groupId !== nextProps.groupId) return false;
    if (prevProps.isInGroup !== nextProps.isInGroup) return false;
    if (prevProps.isPreviewCollapsed !== nextProps.isPreviewCollapsed) return false;
    if (prevProps.isNodeDragging !== nextProps.isNodeDragging) return false;
    if (prevProps.isConnected !== nextProps.isConnected) return false;
    
    // 主题
    if (prevProps.isDark !== nextProps.isDark) return false;
    
    // ComfyUI 风格：画布交互期间节点内容冻结，不因 view/viewport 变化触发重渲染
    if (prevProps.canvasStrictInView !== nextProps.canvasStrictInView) return false;
    if (prevProps.panPaintKeep !== nextProps.panPaintKeep) return false;
    if (prevProps.isCanvasPanning !== nextProps.isCanvasPanning) return false;
    
    // 连接状态：只关心「本节点是不是线的端点」。
    // connectingSource 从 null→id 时若按引用比较，33 个可见壳会一起重渲染带图节点，拉线瞬间掉到 20–30 FPS。
    if (isWrapperWireEndpoint(prevProps, 'source') !== isWrapperWireEndpoint(nextProps, 'source')) return false;
    if (isWrapperWireEndpoint(prevProps, 'target') !== isWrapperWireEndpoint(nextProps, 'target')) return false;
    if (prevProps.isConnectDuplicateBlocked !== nextProps.isConnectDuplicateBlocked) return false;
    
    // 渲染质量
    if (prevProps.renderQuality !== nextProps.renderQuality) return false;
    
    // per-node dirty：仅结构/连线/上游变更的节点刷新（见 App nodeDirtyVersionMap）
    if (prevProps.nodeDirtyVersion !== nextProps.nodeDirtyVersion) return false;
    if (prevProps.connectionSignature !== nextProps.connectionSignature) return false;
    // 首尾帧连线：dirty 在 effect 后才 bump，这里用签名穿透保证提示词面板打开时立刻出缩略图
    if (prevProps.framesConnectionSignature !== nextProps.framesConnectionSignature) return false;
    
    // 【修复节点过多时下拉无反应】下拉打开时需重渲染以解除 contain:paint
    if (prevProps.hasOpenDropdown !== nextProps.hasOpenDropdown) return false;
    if (prevProps.showConnectionDial !== nextProps.showConnectionDial) return false;
    if (prevProps.connectionDialDirection !== nextProps.connectionDialDirection) return false;
    if (prevProps.connectionDialOptions !== nextProps.connectionDialOptions) return false;
    if (prevProps.isCompactUiMode !== nextProps.isCompactUiMode) return false;
    if (prevProps.compactRefCanvasPickTargetId !== nextProps.compactRefCanvasPickTargetId) return false;
    if (prevProps.compactRefCanvasPickEligible !== nextProps.compactRefCanvasPickEligible) return false;
    if (prevProps.compactRefCanvasPickSelected !== nextProps.compactRefCanvasPickSelected) return false;
    if (prevProps.storyboardCanvasPickBoardId !== nextProps.storyboardCanvasPickBoardId) return false;
    if (prevProps.focusEditTargetGenNodeId !== nextProps.focusEditTargetGenNodeId) return false;
    if (prevProps.focusEditActiveSourceNodeId !== nextProps.focusEditActiveSourceNodeId) return false;
    if (prevProps.focusEditAnalyzingNodeId !== nextProps.focusEditAnalyzingNodeId) return false;
    if (prevProps.focusEditAnalyses !== nextProps.focusEditAnalyses) return false;

    if (prevProps.clipboardPromptReplaceTipNonce !== nextProps.clipboardPromptReplaceTipNonce) return false;
    if (prevProps.hideAllInputImagePreviews !== nextProps.hideAllInputImagePreviews) return false;
    if (prevProps.showNodeDeleteButton !== nextProps.showNodeDeleteButton) return false;
    if (prevProps.showCanvasGenerationTimer !== nextProps.showCanvasGenerationTimer) return false;
    if (prevProps.enableGenerationNodeAnimation !== nextProps.enableGenerationNodeAnimation) return false;
    if (prevProps.enableConnectWireTilt !== nextProps.enableConnectWireTilt) return false;
    if (prevProps.enableConnectWireMarquee !== nextProps.enableConnectWireMarquee) return false;

    // 【裁剪框选】裁剪模式下禁用拖拽，变化时需重渲染
    if (prevProps.disableNodeDrag !== nextProps.disableNodeDrag) return false;
    if (prevProps.cropSelectModeActive !== nextProps.cropSelectModeActive) return false;
    if (prevProps.markerModeActive !== nextProps.markerModeActive) return false;
    
    // 【涂鸦画板】绘制状态变化时需重渲染以切换边缘 pointer-events
    if (prevProps.doodleDrawingNodeId !== nextProps.doodleDrawingNodeId) return false;

    if (prevProps.promptLibraryState !== nextProps.promptLibraryState) return false;
    if (prevProps.promptLibraryCollapsedState !== nextProps.promptLibraryCollapsedState) return false;
    if (prevProps.promptLibraryFormState !== nextProps.promptLibraryFormState) return false;

    // 不比较 children 引用：父层 map 每次都会重新创建 <NodeContent /> 元素，
    // 若在这里按引用比较，会让 CanvasNodeWrapper 的 memo 在任何 App render 下失效。
    // 节点内容真正需要更新的场景已经由 node / renderQuality / nodeDirtyVersion /
    // hasOpenDropdown / selection 等显式 props 覆盖。
    
    // 函数props不比较（假设通过useCallback保持稳定）
    return true;
};

