/**
 * 组内运行范围：图片/视频生成，以及文本、Agent。引用仍走全图画布连线。
 */
import type { CanvasNode, Connection } from '../types';
import { topologicalSort } from './groupHelpers';

export const GROUP_RUN_IMAGE_TYPES = new Set([
    'gen-image',
    'generate-character-image',
    'generate-scene-image',
]);

export const GROUP_RUN_VIDEO_TYPES = new Set([
    'gen-video',
    'motion-control',
    'generate-character-video',
    'generate-scene-video',
]);

export const GROUP_RUN_CHAT_TYPES = new Set([
    'text-node',
    'custom-agent',
]);

export function isGroupRunnableNodeType(type: string): boolean {
    return GROUP_RUN_IMAGE_TYPES.has(type) || GROUP_RUN_VIDEO_TYPES.has(type) || GROUP_RUN_CHAT_TYPES.has(type);
}

export function planGroupRun(
    candidateIds: string[],
    nodes: CanvasNode[],
    connections: Connection[],
): { items: string[]; skipped: string[] } {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const items: string[] = [];
    const skipped: string[] = [];
    for (const id of candidateIds) {
        const node = byId.get(id);
        if (!node) {
            skipped.push(id);
            continue;
        }
        if (isGroupRunnableNodeType(node.type)) items.push(id);
        else skipped.push(id);
    }
    if (items.length <= 1) return { items, skipped };
    return { items: topologicalSort(items, connections), skipped };
}

/** 按已排好的顺序提交。单个失败不影响后续；isCancelled 在节点之间生效。 */
export async function runNodeSequence(
    nodeIds: string[],
    executeNode: (nodeId: string) => Promise<void>,
    isCancelled: () => boolean,
    label = 'runNodeSequence',
): Promise<void> {
    for (let i = 0; i < nodeIds.length; i++) {
        if (isCancelled()) return;
        const nodeId = nodeIds[i];
        try {
            await executeNode(nodeId);
        } catch (error) {
            console.error(`[${label}] 节点执行失败:`, nodeId, error);
        }
        if (i < nodeIds.length - 1 && !isCancelled()) {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
    }
}
