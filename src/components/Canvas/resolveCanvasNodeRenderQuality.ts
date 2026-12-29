import { nodeNeedsFullToolUi } from '../../utils/canvasNodeToolActivity';
import type { CanvasNode } from '../../types';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import { isFullDetailReadableNodeType } from '../../utils/denseMediaOverview';

export type CanvasNodeRenderQualityInput = {
    node: CanvasNode;
    baseQuality: RenderQuality;
    isVisible: boolean;
    isStableMediaNode: boolean;
    mediaContentInView: boolean;
    boxSelectLightShell: boolean;
    selectedNodeId: string | null;
    selectedNodeIds: ReadonlySet<string>;
    hasOpenGenPromptPanel: boolean;
    jsIdleSuspended: boolean;
    localCacheMode: boolean;
    localPanKeepsMediaTree: boolean;
    localCacheNodeDragActive: boolean;
    localInteractionActive: boolean;
    hasCanvasGenNodeThumb: boolean;
    canvasProjectBootActive: boolean;
    globalOssUploadEnabled: boolean;
    nodeRenderStage: CanvasNodeRenderStage;
};

export type CanvasNodeRenderStage = 'low' | 'medium' | 'high-inview';


export function resolveCanvasNodeRenderQuality(
    input: CanvasNodeRenderQualityInput & { focusEditActiveSourceNodeId?: string | null },
): RenderQuality {
    const {
        node,
        baseQuality,
        isVisible,
        isStableMediaNode,
        mediaContentInView,
        boxSelectLightShell,
        selectedNodeId,
        selectedNodeIds,
        hasOpenGenPromptPanel,
        jsIdleSuspended,
        localCacheMode,
        localPanKeepsMediaTree,
        localCacheNodeDragActive,
        localInteractionActive,
        hasCanvasGenNodeThumb,
        canvasProjectBootActive,
        globalOssUploadEnabled,
        nodeRenderStage,
        focusEditActiveSourceNodeId,
    } = input;

    if (isFullDetailReadableNodeType(node.type)) return 'high';

    if (isStableMediaNode) {
        if (nodeNeedsFullToolUi(node, focusEditActiveSourceNodeId)) return 'high';
        if (jsIdleSuspended) {
            return 'low';
        }
        // 打开项目启动期：OSS / 本地一律强制低质轻壳（工具全开节点已在上方放行）
        if (canvasProjectBootActive) {
            return 'low';
        }

        const inFocus =
            !boxSelectLightShell &&
            (selectedNodeId === node.id || hasOpenGenPromptPanel || selectedNodeIds.has(node.id));

        if (localCacheMode) {
            // localPanKeepsMediaTree 恒 false：平移走降质；节点拖动可经 localCacheNodeDragActive 保树
            if (!localPanKeepsMediaTree && !localCacheNodeDragActive && localInteractionActive) {
                return 'low';
            }
            if (!localPanKeepsMediaTree && !mediaContentInView) return 'low';

            const localGenNeedsFullUntilThumbReady =
                inFocus &&
                (node.type === 'gen-image' || node.type === 'gen-video') &&
                !hasCanvasGenNodeThumb &&
                Boolean(
                    node.content ||
                        (node.settings as Record<string, unknown> | undefined)?.generatedImages ||
                        (node.settings as Record<string, unknown> | undefined)?._contentAssetId ||
                        (node.settings as Record<string, unknown> | undefined)?._pendingRemoteResultUrl ||
                        (node as { _contentAssetId?: string })._contentAssetId,
                );
            if (localGenNeedsFullUntilThumbReady) return 'high';
            if (inFocus) return 'high';
            // 视口内未选中与 OSS 一样走 medium 轻壳：画面、边框和顶栏都留着。
            // 屏外已在上面收成 low。
            return mediaContentInView ? 'medium' : 'low';
        }

        if (inFocus) return 'high';
        if (!mediaContentInView) return 'low';
        // globalOssUploadEnabled 保留入参兼容；boot 低质已在上方统一处理（含本地）
        void globalOssUploadEnabled;
        return 'medium';
    }

    if (nodeRenderStage === 'low') return 'low';
    if (nodeRenderStage === 'medium') {
        return baseQuality === 'high' ? 'medium' : baseQuality;
    }
    if (!isVisible && baseQuality === 'high') return 'low';
    return baseQuality;
}
