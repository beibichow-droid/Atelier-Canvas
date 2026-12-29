import type { CanvasNode, Connection } from '../../types';
import type { FocusEditAnalysis } from '../../types/focusEdit';
import { buildMagicItemFromAnalysis } from '../../types/focusEdit';
import { applyFocusEditMagicItemToGenNode, removeMagicItemFromPrompt } from '../../utils/focusEditPrompt';

const GEOMETRY_KEYS = new Set(['x', 'y', 'width', 'height', 'nodeName']);
/** 移动/改名不作废识别；素材或设置变化保守作废，避免识别旧图后写回。 */
export function isFocusSourceCurrent(source: CanvasNode, nodes: readonly CanvasNode[]): boolean {
    const current = nodes.find(node => node.id === source.id);
    if (!current) return false;
    return Object.keys({ ...source, ...current }).every(key => GEOMETRY_KEYS.has(key)
        || Object.is(source[key as keyof CanvasNode], current[key as keyof CanvasNode]));
}
export function applyFocusAnalysis(nodes: CanvasNode[], targetId: string, analysis: FocusEditAnalysis, thumb: string, replace = false): CanvasNode[] {
    return nodes.map(node => node.id !== targetId || node.type !== 'gen-image' ? node : {
        ...node, ...applyFocusEditMagicItemToGenNode(node, buildMagicItemFromAnalysis(analysis), thumb, replace ? analysis._markId : undefined),
    });
}
export function removeFocusAnalysis(nodes: CanvasNode[], targetId: string, markId: string): CanvasNode[] {
    return nodes.map(node => {
        if (node.id !== targetId || node.type !== 'gen-image') return node;
        const cache = { ...(node.settings?.focusEditThumbCache as Record<string, string> | undefined) };
        delete cache[markId];
        return { ...node, prompt: removeMagicItemFromPrompt(String(node.prompt || ''), markId),
            settings: { ...node.settings, focusEditThumbCache: cache } };
    });
}
export function connectFocusSource(edges: Connection[], sourceId: string, targetId: string, id: string): Connection[] {
    return edges.some(edge => edge.from === sourceId && edge.to === targetId && (!edge.inputType || edge.inputType === 'default'))
        ? edges : [...edges, { id, from: sourceId, to: targetId }];
}

