import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { commitCanvasNodes } from '../nodeCommands/useCanvasDocumentState';

/** 分镜图片解析结束后，仍由原节点 writer 在实际求值时校验来源与目标。 */
export function commitStoryboardSplit(setNodes: Dispatch<SetStateAction<CanvasNode[]>>, source: CanvasNode,
    current: () => boolean, build: (node: CanvasNode) => Partial<CanvasNode['settings']>, settled: () => void = () => {}) {
    if (!current()) return false;
    const apply = (previous: CanvasNode[]) => {
        if (!current()) return previous;
        const index = previous.findIndex(node => node.id === source.id && node.type === 'storyboard-node' && node.content === source.content);
        if (index < 0) return previous;
        const next = previous.slice(), node = previous[index];
        next[index] = { ...node, settings: { ...node.settings, ...build(node) } };
        return next;
    };
    if (commitCanvasNodes(setNodes, nodes => ({ nodes: apply(nodes), result: undefined }), settled)) return true;
    setNodes(apply);
    return false;
}
