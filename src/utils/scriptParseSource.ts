import type { CanvasNode, Connection } from '../types';
import { extractOutputFromAgentNode, extractTextFromTextNode } from './genNodeUpstreamText';

const SCRIPT_SOURCE_TYPES = new Set(['text-node', 'novel-input', 'custom-agent']);

export function findScriptParseTextSource(
    nodeId: string,
    connections: Connection[],
    nodesMap: Map<string, CanvasNode>,
): CanvasNode | null {
    for (const conn of connections) {
        if (conn.to !== nodeId) continue;
        const source = nodesMap.get(conn.from);
        if (source && SCRIPT_SOURCE_TYPES.has(source.type)) return source;
    }
    return null;
}

export function resolveScriptParseText(
    node: CanvasNode,
    source: CanvasNode | null,
): string {
    const local = String((node.settings as Record<string, unknown> | undefined)?.scriptText || '').trim();
    if (local) return local;
    if (!source) return '';
    if (source.type === 'custom-agent') {
        return extractOutputFromAgentNode(source) || extractTextFromTextNode(source);
    }
    return extractTextFromTextNode(source);
}

export function scriptParsePreview(text: string, max = 72): string {
    const compact = text.replace(/\s+/g, ' ').trim();
    if (!compact) return '';
    return compact.length > max ? `${compact.slice(0, max)}…` : compact;
}
