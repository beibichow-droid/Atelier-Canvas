import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, ViewState } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { resolveUrlForInputImageCanvas } from '../../utils/inputImageCanvasDrop';
import { createNode } from '../../utils/nodeFactory';

export type ExtensionImagePayload = {
    zh?: string; en?: string; json?: string; nodePrompt?: string; activeFormat?: string;
    referenceImages?: string[]; referenceImageNames?: string[];
};
export type ExtensionImagePorts = {
    document: GenerationDocumentSession;
    active: () => boolean;
    viewport: () => { view: ViewState; size: { width: number; height: number } | null };
    defaultSettings: () => Record<string, unknown>;
    resolve: typeof resolveUrlForInputImageCanvas;
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    select: Dispatch<SetStateAction<string | null>>;
};
/** External input adaptation, not a generation executor. No API generation is started here. */
export function createExtensionImageCommand(get: () => ExtensionImagePorts) {
    return async (detail: ExtensionImagePayload) => {
        const p = get(), lease = p.document.lease();
        const valid = () => p.active() && lease.isCurrent();
        const prompt = String(detail?.nodePrompt ?? '').trim() || String(detail?.zh ?? '').trim();
        if (!prompt || !valid()) return;
        const { view, size } = p.viewport();
        const worldX = size ? (size.width / 2 - view.x) / view.zoom : 200;
        const worldY = size ? (size.height / 2 - view.y) / view.zoom : 200;
        const genId = p.generateId();
        let defaults: Record<string, unknown> = {};
        try { defaults = p.defaultSettings(); } catch { /* preserve default fallback */ }
        const refs = (Array.isArray(detail.referenceImages) ? detail.referenceImages : [])
            .map((url, index) => ({ url, label: String(detail.referenceImageNames?.[index] ?? '').trim() || `参考图${index + 1}` }))
            .filter(({ url }) => typeof url === 'string' && url.trim());
        const resolved = await Promise.all(refs.map(async ({ url, label }) => {
            const drop = await p.resolve(url, { nodeName: label });
            return drop ? { drop, label, id: p.generateId() } : null;
        }));
        if (!valid()) return;
        const ready = resolved.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
        const edges = ready.map(({ id }) => ({ id: p.generateId(), from: id, to: genId }));
        p.setNodes(previous => {
            if (!valid()) return previous;
            const added: CanvasNode[] = [];
            ready.forEach(({ id, label, drop }, i) => {
                const n = createNode(id, 'input-image', worldX - 160 - 332 - (i % 3) * 28,
                    worldY - 160 + Math.floor(i / 3) * 98, label, undefined, [...previous, ...added]);
                n.content = drop.content; n.settings = { ...n.settings, ...drop.settings };
                const assetId = String(drop.settings?._localCacheAssetId || drop.settings?._assetId || '').trim();
                if (assetId) n._contentAssetId = assetId;
                n.width = 260; n.height = 280; added.push(n);
            });
            const generated = createNode(genId, 'gen-image', worldX - 160, worldY - 160,
                '生成图片', defaults, [...previous, ...added]);
            generated.width = 320; generated.height = 320; generated.prompt = prompt;
            generated.settings = { ...generated.settings, compactImageWidget: true, isCollapsed: false };
            return [...previous, ...added, generated];
        });
        if (edges.length) p.setConnections(previous => valid() ? [...previous, ...edges] : previous);
        p.select(previous => valid() ? genId : previous);
    };
}

