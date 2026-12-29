import type { CanvasNode } from '../types';
import { collectReferenceUrlsFromSourceNode, resolveNodeReferenceAssetId } from './resolveNodeReferenceUrl';

/** Per-deliverable facts, persisted with the node rather than in another planning round. */
export type CanvasAgentImageDesign = {
    subject?: string;
    style?: string;
    texts?: string[];
    mustKeep?: string[];
    avoid?: string[];
    changes?: string[];
};
export type CanvasAgentImageRevision = { nodeId: string; imageRevision: string };

export function normalizeCanvasAgentImageDesign(value: unknown, inherited?: CanvasAgentImageDesign): CanvasAgentImageDesign | undefined {
    const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
    const result: CanvasAgentImageDesign = { ...inherited };
    delete result.changes;
    for (const key of ['subject', 'style'] as const) {
        if (typeof raw[key] === 'string') result[key] = raw[key].trim().slice(0, 600);
    }
    for (const key of ['texts', 'mustKeep', 'avoid', 'changes'] as const) {
        if (Array.isArray(raw[key])) result[key] = [...new Set(raw[key].filter((item): item is string =>
            typeof item === 'string').map((item) => item.trim().slice(0, 240)).filter(Boolean))].slice(0, 8);
    }
    return Object.keys(result).length ? result : undefined;
}

export function compileCanvasAgentImageDesign(prompt: string, design?: CanvasAgentImageDesign): string {
    if (!design) return prompt;
    return [prompt, design.subject && `主体：${design.subject}`, design.style && `视觉风格：${design.style}`,
        design.texts?.length && `准确文案：${design.texts.map((text) => `「${text}」`).join('；')}`,
        design.mustKeep?.length && `必须保留：${design.mustKeep.join('；')}`,
        design.avoid?.length && `排除：${design.avoid.join('；')}`,
        design.changes?.length && `本次修改：${design.changes.join('；')}`,
    ].filter(Boolean).join('\n');
}

export function readCanvasAgentImageRevision(value: unknown): CanvasAgentImageRevision | undefined {
    if (value === undefined) return undefined;
    const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    if (typeof raw.nodeId !== 'string' || !raw.nodeId.trim() || typeof raw.imageRevision !== 'string' || !raw.imageRevision.trim()) {
        throw new Error('revisionOf requires the real nodeId and imageRevision from current canvas state');
    }
    return { nodeId: raw.nodeId.trim(), imageRevision: raw.imageRevision.trim() };
}

const revisionCache = new WeakMap<CanvasNode, { settings: CanvasNode['settings']; content: CanvasNode['content']; assetId?: string; revision?: string }>();

/** Opaque change token, never a media URL. Recomputed when the node's media/settings change. */
export function canvasAgentImageRevision(node: CanvasNode): string | undefined {
    if (!['gen-image', 'input-image', 'preview'].includes(node.type)) return undefined;
    const cached = revisionCache.get(node);
    if (cached && cached.settings === node.settings && cached.content === node.content && cached.assetId === node._contentAssetId) return cached.revision;
    const urls = collectReferenceUrlsFromSourceNode(node);
    const assetId = resolveNodeReferenceAssetId(node);
    const identity = urls.length || assetId ? JSON.stringify([assetId, urls, node.content, node.settings?.selectedMjImageIndex]) : '';
    let hash = 2166136261;
    for (let index = 0; index < identity.length; index++) hash = Math.imul(hash ^ identity.charCodeAt(index), 16777619);
    const revision = identity ? `image-${identity.length}-${(hash >>> 0).toString(36)}` : undefined;
    revisionCache.set(node, { settings: node.settings, content: node.content, assetId: node._contentAssetId, revision });
    return revision;
}

export function readCanvasAgentVisualFacts(node: CanvasNode): string | undefined {
    const cached = node.settings?._agentVisualFacts as { imageRevision?: string; facts?: unknown } | undefined;
    return cached?.imageRevision && cached.imageRevision === canvasAgentImageRevision(node) && typeof cached.facts === 'string'
        ? cached.facts.slice(0, 600) : undefined;
}
