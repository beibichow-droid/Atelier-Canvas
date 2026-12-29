import type { CanvasNode } from '../../types';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import { isNodeProgressTickOnly } from '../../utils/nodesStructuralVersion';

export interface InputImageNodeMemoProps {
    documentSession?: unknown;
    node: CanvasNode;
    nodeDirtyVersion?: number;
    selectedNodeId?: string | null;
    isDark: boolean;
    renderQuality?: RenderQuality;
    mediaContentInView?: boolean;
    isCompactMode?: boolean;
    isCompactUiMode?: boolean;
    hideAllInputImagePreviews?: boolean;
    apiConfigs?: unknown;
    globalApiKey?: string;
    visibleImageConfigs?: unknown;
    expandImageConfigs?: unknown;
    materialLibraryTree?: unknown;
    activeDropdown?: { nodeId: string; type: string } | null;
    focusEditActiveSourceNodeId?: string | null;
    compactRefCanvasPickTargetId?: string | null;
}

/**
 * InputImageNode 外层 memo：父层偶发重渲染时跳过 8000+ 行子树。
 * 上游/结构变更由 nodeDirtyVersion 驱动；缩放不纳入比较（与绘画节点一致）。
 */
export function areInputImageNodePropsEqual(
    prev: InputImageNodeMemoProps,
    next: InputImageNodeMemoProps,
): boolean {
    if (prev.documentSession !== next.documentSession) return false;
    if (prev.node.id !== next.node.id || prev.node.type !== next.node.type) return false;
    if (prev.node.content !== next.node.content) return false;
    if (prev.node.prompt !== next.node.prompt) return false;
    if (prev.node.nodeName !== next.node.nodeName) return false;
    if (prev.node.isGenerating !== next.node.isGenerating) return false;
    if (
        (prev.node as { _expandPending?: boolean })._expandPending !==
        (next.node as { _expandPending?: boolean })._expandPending
    ) {
        return false;
    }
    if (prev.node.x !== next.node.x || prev.node.y !== next.node.y) return false;
    if (prev.node.width !== next.node.width || prev.node.height !== next.node.height) return false;
    if (prev.node.errorMsg !== next.node.errorMsg) return false;
    if (prev.node.settings !== next.node.settings) {
        if (!isNodeProgressTickOnly(prev.node, next.node)) return false;
    }
    if ((prev.nodeDirtyVersion ?? 0) !== (next.nodeDirtyVersion ?? 0)) return false;

    const prevFocused = prev.selectedNodeId === prev.node.id;
    const nextFocused = next.selectedNodeId === next.node.id;
    if (prevFocused !== nextFocused) return false;

    if (prev.isDark !== next.isDark) return false;
    if (prev.renderQuality !== next.renderQuality) return false;
    if (prev.mediaContentInView !== next.mediaContentInView) return false;
    if (prev.isCompactMode !== next.isCompactMode) return false;
    if (prev.isCompactUiMode !== next.isCompactUiMode) return false;
    if (prev.hideAllInputImagePreviews !== next.hideAllInputImagePreviews) return false;
    if (prev.apiConfigs !== next.apiConfigs) return false;
    if (prev.globalApiKey !== next.globalApiKey) return false;
    if (prev.visibleImageConfigs !== next.visibleImageConfigs) return false;
    if (prev.expandImageConfigs !== next.expandImageConfigs) return false;
    if (prev.materialLibraryTree !== next.materialLibraryTree) return false;
    if (prev.activeDropdown?.nodeId !== next.activeDropdown?.nodeId) return false;
    if (prev.activeDropdown?.type !== next.activeDropdown?.type) return false;
    if (prev.focusEditActiveSourceNodeId !== next.focusEditActiveSourceNodeId) return false;
    if (prev.compactRefCanvasPickTargetId !== next.compactRefCanvasPickTargetId) return false;
    return true;
}
