import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import type { GenerationDocumentSession } from './generationDocumentSession';
import { mergeGenerationTerminalNode } from './generationNodePatch';
import {
    guardGenerationNodeSetter,
    type ScopedGenerationNodeUpdater,
} from './generationNodeWriteTypes';

export type DocumentCanvasWrites = {
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    updateNode: ScopedGenerationNodeUpdater;
    isCurrent: () => boolean;
};

/**
 * 文档租约下的画布写回。不新建队列，也不 bump 节点 epoch。
 * 历史刷新等旁路用这份闸门，避免切项目后按同 ID 改新画布。
 */
export function bindDocumentCanvasWrites(
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>,
    isCurrent: () => boolean,
): DocumentCanvasWrites {
    const gated = guardGenerationNodeSetter(setNodes, () => isCurrent());
    const updateNode = Object.assign(
        (id: string, patch: Partial<CanvasNode>, accept?: (node: CanvasNode) => boolean) => {
            gated((previous) => previous.map((node) => {
                if (node.id !== id) return node;
                if (accept && !accept(node)) return node;
                return mergeGenerationTerminalNode(node, patch);
            }));
        },
        {
            generationEffect(id: string, effect: () => void) {
                if (!isCurrent()) return false;
                effect();
                return true;
            },
        },
    ) as ScopedGenerationNodeUpdater;
    return { setNodes: gated, updateNode, isCurrent };
}

/** 捕获本次刷新开始时的文档租约；未传入会话时保持兼容放行。 */
export function captureRefreshCanvasWrites(
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>,
    documentSession?: GenerationDocumentSession,
): DocumentCanvasWrites {
    const lease = documentSession?.lease();
    return bindDocumentCanvasWrites(setNodes, () => !lease || lease.isCurrent());
}
