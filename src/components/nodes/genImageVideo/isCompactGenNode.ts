import type { CanvasNode } from '../../../types';

/** 绘画/视频节点是否为内嵌紧凑预览形态（与 GenImageVideoNodeInline 内逻辑一致） */
export function isCompactGenNode(node: Pick<CanvasNode, 'type' | 'settings'>): boolean {
    if (node.type !== 'gen-image' && node.type !== 'gen-video') return false;
    return (node.settings?.compactImageWidget as boolean | undefined) !== false;
}

export type GenImageVideoRenderVariant = 'compact' | 'full';

export function resolveGenImageVideoRenderVariant(
    node: Pick<CanvasNode, 'type' | 'settings'>,
    renderVariant?: GenImageVideoRenderVariant,
): GenImageVideoRenderVariant {
    if (renderVariant === 'compact' || renderVariant === 'full') return renderVariant;
    return isCompactGenNode(node) ? 'compact' : 'full';
}
