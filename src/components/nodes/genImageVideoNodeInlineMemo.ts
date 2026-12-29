import { haveSameCanvasIncomingConnections } from '../../app/nodeServices/canvasConnectionIndex';
import type { CanvasNode, Connection, HistoryItem } from '../../types';
import { getGenVideoFramesConnectionSignature } from '../../utils/genVideoFramesConnection';
import { historyGeneratingSignatureForNode } from '../../utils/historyTaskLifecycle';
import { isNodeProgressTickOnly } from '../../utils/nodesStructuralVersion';
import type { RenderQuality } from '../../hooks/useVisibleNodes';
import type { GenImageVideoRenderVariant } from './genImageVideo/isCompactGenNode';

/** memo 比较用：与 GenImageVideoNodeInlineProps 中影响渲染的字段对齐 */
export interface GenImageVideoNodeInlineMemoProps {
    documentSession?: import('../../app/generation/generationDocumentSession').GenerationDocumentSession;
    node: CanvasNode;
    nodeDirtyVersion?: number;
    renderQuality?: RenderQuality;
    renderVariant?: GenImageVideoRenderVariant;
    isDark: boolean;
    selectedNodeId?: string | null;
    isCompactUiMode?: boolean;
    activeDropdown?: { nodeId: string; type: string } | null;
    compactRefCanvasPickTargetId?: string | null;
    storyboardCanvasPickTarget?: {
        boardNodeId: string;
        shotId: string;
        pickKind: 'ref' | 'startFrame' | 'endFrame';
    } | null;
    focusEditActive?: boolean;
    connections: Connection[];
    nodes: CanvasNode[];
    /** 紧凑悬浮提示词展开（父 entry 注入，供 memo 穿透） */
    compactWidgetPromptOpen?: boolean;
    /** Wan/Kling 弹层打开（父 entry 注入，供 memo 穿透） */
    genOverlayUiOpen?: boolean;
    /** 常用提示词库（增删改需即时刷新列表） */
    promptLibrary?: Array<{ id: string; name: string; prompt: string }>;
    promptLibraryCollapsed?: boolean;
    promptLibraryEditorOpen?: boolean;
    promptLibraryForm?: { name: string; prompt: string };
    generationHistory?: HistoryItem[];
    isGenerationTimerActive?: boolean;
    enableGenerationNodeAnimation?: boolean;
    /** API 测试状态（getModelStatusColor 读取；state 稳定引用，变化需穿透 memo 刷新状态点） */
    apiStatus?: Record<string, string>;
    globalApiKey?: string;
    apiConfigs?: unknown;
    expandImageConfigs?: unknown;
}

/**
 * GenImageVideoNodeInline 外层 memo：在 NodeContent 偶发重渲染时跳过万行子树。
 * 上游连线/内容变更由 nodeDirtyVersion 驱动；不再依赖全局 dataVersion。
 */
export function areGenImageVideoNodeInlinePropsEqual(
    prev: GenImageVideoNodeInlineMemoProps,
    next: GenImageVideoNodeInlineMemoProps,
): boolean {
    if (prev.documentSession !== next.documentSession) return false;
    if (prev.node.id !== next.node.id || prev.node.type !== next.node.type) return false;
    if (!haveSameCanvasIncomingConnections(prev.connections, next.connections, next.node.id)) return false;
    if (prev.node.content !== next.node.content) return false;
    if (prev.node.prompt !== next.node.prompt) return false;
    if (prev.node.isGenerating !== next.node.isGenerating) return false;
    if (prev.node.x !== next.node.x || prev.node.y !== next.node.y) return false;
    if (prev.node.width !== next.node.width || prev.node.height !== next.node.height) return false;
    if (prev.node.settings !== next.node.settings) {
        if (!isNodeProgressTickOnly(prev.node, next.node)) return false;
    }
    if ((prev.nodeDirtyVersion ?? 0) !== (next.nodeDirtyVersion ?? 0)) return false;
    if (prev.renderQuality !== next.renderQuality) return false;
    if (prev.renderVariant !== next.renderVariant) return false;
    if (prev.isDark !== next.isDark) return false;
    if ((prev.selectedNodeId === prev.node.id) !== (next.selectedNodeId === next.node.id) || (prev.selectedNodeId == null) !== (next.selectedNodeId == null)) return false; // 只关心自身选中与否，避免点击任一节点时所有绘画/视频节点重渲染
    if (prev.isCompactUiMode !== next.isCompactUiMode) return false;
    if (prev.compactRefCanvasPickTargetId !== next.compactRefCanvasPickTargetId) return false;
    if (prev.storyboardCanvasPickTarget !== next.storyboardCanvasPickTarget) return false;
    if (prev.focusEditActive !== next.focusEditActive) return false;
    if (prev.activeDropdown?.nodeId !== next.activeDropdown?.nodeId) return false;
    if (prev.activeDropdown?.type !== next.activeDropdown?.type) return false;
    if ((prev.compactWidgetPromptOpen ?? false) !== (next.compactWidgetPromptOpen ?? false)) return false;
    if ((prev.genOverlayUiOpen ?? false) !== (next.genOverlayUiOpen ?? false)) return false;
    if (prev.promptLibrary !== next.promptLibrary) return false;
    if (prev.promptLibraryCollapsed !== next.promptLibraryCollapsed) return false;
    if (prev.promptLibraryEditorOpen !== next.promptLibraryEditorOpen) return false;
    if (prev.promptLibraryForm !== next.promptLibraryForm) return false;
    if ((prev.isGenerationTimerActive ?? false) !== (next.isGenerationTimerActive ?? false)) return false;
    if ((prev.enableGenerationNodeAnimation ?? true) !== (next.enableGenerationNodeAnimation ?? true)) return false;
    if (prev.apiConfigs !== next.apiConfigs) return false;
    if (prev.expandImageConfigs !== next.expandImageConfigs) return false;
    if (prev.apiStatus !== next.apiStatus) return false;
    if (prev.globalApiKey !== next.globalApiKey) return false;
    if (
        historyGeneratingSignatureForNode(prev.generationHistory, prev.node.id) !==
        historyGeneratingSignatureForNode(next.generationHistory, next.node.id)
    ) {
        return false;
    }
    // 首尾帧连线 / 模式有效性：不依赖 dirty 延迟
    if (
        (prev.node.type === 'gen-video' || next.node.type === 'gen-video') &&
        (getGenVideoFramesConnectionSignature(prev.connections, prev.node.id) !==
            getGenVideoFramesConnectionSignature(next.connections, next.node.id) ||
            !!prev.node.settings?.veoFramesMode !== !!next.node.settings?.veoFramesMode ||
            String(prev.node.settings?.grok15WorkflowMode || '') !==
                String(next.node.settings?.grok15WorkflowMode || '') ||
            String(prev.node.settings?.geminiOmniFlashWorkflowMode || '') !==
                String(next.node.settings?.geminiOmniFlashWorkflowMode || '') ||
            String(prev.node.settings?.klingNative4kWorkflowMode || '') !==
                String(next.node.settings?.klingNative4kWorkflowMode || '') ||
            String(prev.node.settings?.happyHorseWorkflowMode || '') !==
                String(next.node.settings?.happyHorseWorkflowMode || '') ||
            prev.node.settings?.kling45FalDraftMode !== next.node.settings?.kling45FalDraftMode ||
            prev.node.settings?.kling45FalDraftInput !== next.node.settings?.kling45FalDraftInput ||
            String(prev.node.settings?.klingV4FalWorkflowMode || '') !==
                String(next.node.settings?.klingV4FalWorkflowMode || '') ||
            String(prev.node.settings?.model || '') !== String(next.node.settings?.model || ''))
    ) {
        return false;
    }
    return true;
}
