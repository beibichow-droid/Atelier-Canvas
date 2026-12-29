/**
 * 节点布局/工作态签名 — 不含 content / URL，解耦轮询与连线 DOM 刷新
 */
import type { CanvasNode } from '../types';

const layoutParts = new WeakMap<CanvasNode, string>();
const layoutSignatures = new WeakMap<CanvasNode[], string>();

export function getNodesLayoutSignature(nodes: CanvasNode[]): string {
    const cached = layoutSignatures.get(nodes);
    if (cached !== undefined) return cached;
    const parts: string[] = [];
    for (const n of nodes) {
        let part = layoutParts.get(n);
        if (part === undefined) {
            part = `${n.id}:${n.x},${n.y},${n.width ?? 260},${n.height ?? 200}`;
            layoutParts.set(n, part);
        }
        parts.push(part);
    }
    const signature = parts.join('|');
    layoutSignatures.set(nodes, signature);
    return signature;
}

export function getNodeWorkingSignature(nodes: CanvasNode[]): string {
    const parts: string[] = [];
    for (const n of nodes) {
        const settings = (n.settings || {}) as Record<string, unknown>;
        const busy =
            n.isGenerating === true ||
            n.extractingFrames === true ||
            n.isMasking === true ||
            settings.isGenerating === true ||
            settings.textNodeIsAnalyzing === true;
        parts.push(`${n.id}:${busy ? 1 : 0}`);
    }
    return parts.join('|');
}
