import { historyGeneratingSignatureForNode } from '../../utils/historyTaskLifecycle';
import {
    flattenCanvasNodeContentServices,
    type CanvasNodeContentServices,
    type NodeScopedContentProp,
} from './CanvasNodeContentServices';
import type { NodeContentProps } from './NodeContent';

export type NodeContentViewProps = {
    contentServices: CanvasNodeContentServices;
} & Pick<NodeContentProps, NodeScopedContentProp>;

type NodeDropdown = NodeContentProps['activeDropdown'];
type SetNodeDropdown = NonNullable<NodeContentProps['setActiveDropdown']>;

const NODE_TYPES_SYNC_UI_ON_SELECTION = new Set([
    'input-image',
    'text-node',
    'video-input',
    'custom-agent',
    'gen-image',
    'gen-video',
    'gen-music',
    'gen-speech',
    'script-parse',
    'image-compare',
    'image-tile',
]);

/** 轻量浅/有限深度结构比较，替代全量 JSON.stringify 避免大 settings/frames 数组阻塞主线程 */
const shallowEqualIfRefChanged = (a: unknown, b: unknown, depth = 1): boolean => {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a)) {
        if (!Array.isArray(b) || a.length !== b.length) return false;
        // 超长数组（如大量视频帧/历史版本）直接按引用判断，避免 O(N) 扫描
        if (a.length > 64) return false;
        for (let i = 0; i < a.length; i++) {
            if (depth > 0 ? !shallowEqualIfRefChanged(a[i], b[i], depth - 1) : !Object.is(a[i], b[i])) {
                return false;
            }
        }
        return true;
    }
    if (Array.isArray(b)) return false;
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA);
    const keysB = Object.keys(objB);
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
        const key = keysA[i]!;
        if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
        if (!Object.is(objA[key], objB[key])) return false;
    }
    return true;
};

const deepEqualIfRefChanged = (a: unknown, b: unknown): boolean => shallowEqualIfRefChanged(a, b, 1);

/** 分组正文仍吃扁平袋；五组展示/选中、核心/媒体分组文档域改读 contentServices。 */
export function toNodeContentGroupProps(
    view: NodeContentViewProps,
    storeDropdown: NodeDropdown,
    setStoreActiveDropdown: SetNodeDropdown,
): NodeContentProps {
    const flat = flattenCanvasNodeContentServices(view.contentServices);
    const scoped: Pick<NodeContentProps, NodeScopedContentProp> = {
        node: view.node,
        connectionSignature: view.connectionSignature,
        renderQuality: view.renderQuality,
        mediaContentInView: view.mediaContentInView,
        generationHistory: view.generationHistory,
        promptLibraryEditorOpen: view.promptLibraryEditorOpen,
        setPromptLibraryEditorOpen: view.setPromptLibraryEditorOpen,
        nodeDirtyVersion: view.nodeDirtyVersion,
        isGenerationTimerActive: view.isGenerationTimerActive,
        boxSelectLightShell: view.boxSelectLightShell,
        focusEditActive: view.focusEditActive,
        focusEditActiveSourceNodeId: view.focusEditActiveSourceNodeId,
        onToggleFocusEdit: view.onToggleFocusEdit,
    };
    if (flat.activeDropdown !== undefined && flat.setActiveDropdown) {
        return { ...flat, ...scoped };
    }
    return {
        ...flat,
        ...scoped,
        activeDropdown: storeDropdown,
        setActiveDropdown: setStoreActiveDropdown,
    };
}

/** 与旧扁平 memo 同一组字段；源改读 contentServices 域。 */
export function areNodeContentViewPropsEqual(
    prev: NodeContentViewProps,
    next: NodeContentViewProps,
): boolean {
    const prevG = prev.contentServices.generation;
    const nextG = next.contentServices.generation;
    const prevP = prev.contentServices.presentation;
    const nextP = next.contentServices.presentation;
    const prevI = prev.contentServices.interaction;
    const nextI = next.contentServices.interaction;
    const prevL = prev.contentServices.libraries;
    const nextL = next.contentServices.libraries;
    const prevD = prev.contentServices.document;
    const nextD = next.contentServices.document;

    if (prev.node.type === 'gen-image' || prev.node.type === 'gen-video') {
        if (
            prevG.apiConfigs !== nextG.apiConfigs ||
            prevG.genNodeApiConfigs !== nextG.genNodeApiConfigs ||
            prevG.apiStatus !== nextG.apiStatus ||
            prevG.globalApiKey !== nextG.globalApiKey
        ) {
            return false;
        }
    }
    if (prev.nodeDirtyVersion !== next.nodeDirtyVersion) return false;

    if (
        NODE_TYPES_SYNC_UI_ON_SELECTION.has(prev.node.type) ||
        NODE_TYPES_SYNC_UI_ON_SELECTION.has(next.node.type)
    ) {
        const prevFocused = prevI.selectedNodeId === prev.node.id;
        const nextFocused = nextI.selectedNodeId === next.node.id;
        if (prevFocused !== nextFocused) return false;
    }

    if (prev.node.id !== next.node.id) return false;
    if (prev.node.type !== next.node.type) return false;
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
    if (prev.node.errorMsg !== next.node.errorMsg) return false;
    if (prevD.documentSession !== nextD.documentSession) return false;

    const isTextNodePair = prev.node.type === 'text-node' && next.node.type === 'text-node';
    if (!isTextNodePair) {
        if (prev.node.x !== next.node.x) return false;
        if (prev.node.y !== next.node.y) return false;
    }
    if (prev.node.width !== next.node.width) return false;
    if (prev.node.height !== next.node.height) return false;
    if (prev.node.selectedPreviewImage !== next.node.selectedPreviewImage) return false;
    if (!deepEqualIfRefChanged(prev.node.previewMjImages, next.node.previewMjImages)) return false;
    if (!deepEqualIfRefChanged(prev.node.settings, next.node.settings)) return false;

    if (prevP.isDark !== nextP.isDark) return false;
    if (prevP.isCompactMode !== nextP.isCompactMode) return false;
    if (prevP.isCompactUiMode !== nextP.isCompactUiMode) return false;
    if (prevP.hideAllInputImagePreviews !== nextP.hideAllInputImagePreviews) return false;
    if (prevP.enableGenerationNodeAnimation !== nextP.enableGenerationNodeAnimation) return false;
    if (prev.renderQuality !== next.renderQuality) return false;
    if (prev.boxSelectLightShell !== next.boxSelectLightShell) return false;
    if (prev.mediaContentInView !== next.mediaContentInView) return false;
    if (prev.isGenerationTimerActive !== next.isGenerationTimerActive) return false;

    if (
        prev.node.type === 'gen-image' ||
        prev.node.type === 'gen-video' ||
        next.node.type === 'gen-image' ||
        next.node.type === 'gen-video'
    ) {
        if (
            historyGeneratingSignatureForNode(prev.generationHistory, prev.node.id) !==
            historyGeneratingSignatureForNode(next.generationHistory, next.node.id)
        ) {
            return false;
        }
    }

    if (prevI.storyboardCanvasPickTarget !== nextI.storyboardCanvasPickTarget) return false;
    if (prevI.compactRefCanvasPickTargetId !== nextI.compactRefCanvasPickTargetId) return false;
    if (prev.focusEditActive !== next.focusEditActive) return false;
    if (prev.focusEditActiveSourceNodeId !== next.focusEditActiveSourceNodeId) return false;
    if (prevP.notifyCanvas !== nextP.notifyCanvas) return false;

    if (prevI.activeDropdown !== undefined || nextI.activeDropdown !== undefined) {
        if (prevI.activeDropdown?.nodeId !== nextI.activeDropdown?.nodeId) return false;
        if (prevI.activeDropdown?.type !== nextI.activeDropdown?.type) return false;
    }

    if (prevL.promptLibraryCollapsed !== nextL.promptLibraryCollapsed) return false;
    if (prev.promptLibraryEditorOpen !== next.promptLibraryEditorOpen) return false;
    if (prevL.promptLibrary !== nextL.promptLibrary) return false;
    if (prevL.promptLibraryForm !== nextL.promptLibraryForm) return false;
    if (prevG.expandImageConfigs !== nextG.expandImageConfigs) return false;

    if (prev.node.type === 'video-input' || next.node.type === 'video-input') {
        if (!deepEqualIfRefChanged(prev.node.frames, next.node.frames)) return false;
        if (!deepEqualIfRefChanged(prev.node.selectedKeyframes, next.node.selectedKeyframes)) return false;
        if (prev.node.extractingFrames !== next.node.extractingFrames) return false;
    }

    if (prev.connectionSignature !== next.connectionSignature) return false;
    return true;
}
