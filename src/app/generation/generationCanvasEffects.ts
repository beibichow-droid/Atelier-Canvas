import { setNodeGeneratingVisual } from '../../utils/canvasNodeGeneratingVisual';
import { runGenerationNodeEffect, type GenerationNodeUpdater } from './generationNodeWriteTypes';

export type CanvasPreviewEventType =
    | 'previewGenerationStarted'
    | 'previewGenerationEnded'
    | 'previewGenerateFailed';

export type CanvasDocumentLease = { isCurrent: () => boolean };

function emitPreviewDomEvent(type: CanvasPreviewEventType, targetPreviewId: string): void {
    if (typeof window === 'undefined') return;
    try {
        window.dispatchEvent(new CustomEvent(type, {
            detail: type === 'previewGenerateFailed' ? { previewNodeId: targetPreviewId } : { targetPreviewId },
        }));
    } catch {
        /* 非 DOM 环境忽略 */
    }
}

export function setGenerationNodeVisual(updateNode: GenerationNodeUpdater, nodeId: string, active: boolean): void {
    runGenerationNodeEffect(updateNode, nodeId, () => setNodeGeneratingVisual(nodeId, active));
}

/** 兼容现有预览事件，同时在真正发送时检查来源和目标归属。 */
export function dispatchGenerationPreviewEvent(
    updateNode: GenerationNodeUpdater,
    targetPreviewId: string,
    type: CanvasPreviewEventType,
): void {
    runGenerationNodeEffect(updateNode, targetPreviewId, () => emitPreviewDomEvent(type, targetPreviewId));
}

/** 刷新/主生成失败时清预览「正在生成」。必须带写入身份，切项目后不通知新画布同 ID。 */
export function notifyPreviewGenerateFailed(
    updateNode: GenerationNodeUpdater,
    previewNodeId: string | undefined | null,
): void {
    const id = String(previewNodeId || '').trim();
    if (!id) return;
    dispatchGenerationPreviewEvent(updateNode, id, 'previewGenerateFailed');
}

/**
 * 节点壳在 await / rAF 后通知预览 UI：用点击当时捕获的文档租约，不走未加 scope 的 updateNode。
 * 无租约时保持旧行为（仍派发），避免夹具缺 session 时失败灯不灭。
 */
export function notifyPreviewEventForLease(
    lease: CanvasDocumentLease | null | undefined,
    targetPreviewId: string | undefined | null,
    type: CanvasPreviewEventType,
): void {
    const id = String(targetPreviewId || '').trim();
    if (!id) return;
    if (lease && !lease.isCurrent()) return;
    emitPreviewDomEvent(type, id);
}
