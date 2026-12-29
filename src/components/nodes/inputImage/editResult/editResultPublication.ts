import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, HistoryItem } from '../../../../types';
import type { EditImageResultResolved } from '../../../../utils/resolveEditImageResult';
import type { EditImageLayerRecord } from '../inputImageEditImagePrimitives';
import { mediaIdentity } from '../media/mediaDocument';
type PendingPreview = CanvasNode & { _expandPending?: boolean; _expandTaskStartTime?: number };

export type EditResultMeta = {
    historyId: string; startedAt: number; source: CanvasNode; previewNodeId: string | null;
    prompt: string; modelName: string; modelId: string; rawPrompt: string; ratio: string; resolution: string;
    bounds: EditImageLayerRecord['bounds'] | null; width?: number; height?: number;
};
export type EditResultPorts = {
    valid: () => boolean; now: () => number; generateId: () => string;
    currentSource: () => CanvasNode;
    setHistory?: Dispatch<SetStateAction<HistoryItem[]>>; setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    beforeAppend?: () => void; selectLayer: (id: string) => void;
    appendLayer?: (source: CanvasNode, layer: EditImageLayerRecord) => void;
    thumbnail: (id: string, url: string, setHistory: Dispatch<SetStateAction<HistoryItem[]>>) => void;
    invalidate: (url: string) => void;
};
export function failEditImageResult(p: Pick<EditResultPorts, 'valid' | 'setHistory' | 'setNodes'>,
    meta: Pick<EditResultMeta, 'historyId' | 'previewNodeId' | 'startedAt'>, message: string) {
    if (!p.valid()) return;
    p.setHistory?.(previous => !p.valid() ? previous : previous.map(item => item.id === meta.historyId
        ? { ...item, status: 'failed', progress: 0, errorMsg: message } : item));
    if (meta.previewNodeId) p.setNodes(previous => !p.valid() ? previous : previous.map(node =>
        node.id === meta.previewNodeId && (node as PendingPreview)._expandPending &&
            (node as PendingPreview)._expandTaskStartTime === meta.startedAt
            ? { ...node, _expandPending: undefined, _expandTaskStartTime: undefined, errorMsg: message } : node));
}
/** History preserves a completed paid result even if its source was replaced. Canvas writes require source/target ownership. */
export function publishEditImageResult(p: EditResultPorts, meta: EditResultMeta, resolved: EditImageResultResolved) {
    if (!p.valid()) return;
    const width = resolved.width ?? meta.width, height = resolved.height ?? meta.height;
    const finishedAt = p.now(), durationMs = finishedAt - meta.startedAt;
    const size = width && height ? `${width} × ${height}` : undefined;
    if (p.setHistory) {
        const guardedHistory: typeof p.setHistory = update => p.setHistory!(previous =>
            p.valid() ? (typeof update === 'function' ? update(previous) : update) : previous);
        const completed: HistoryItem = { id: meta.historyId, type: 'image', url: resolved.displayUrl,
            prompt: meta.prompt, time: new Date(finishedAt).toLocaleTimeString(), timestamp: finishedAt,
            status: 'completed', progress: 100, modelName: meta.modelName, sourceNodeId: meta.source.id,
            startTime: meta.startedAt, width, height, ratio: width && height ? `${width}:${height}` : meta.ratio,
            durationMs, generationTime: durationMs < 1000 ? `${durationMs}ms` : `${(durationMs / 1000).toFixed(1)}s`,
            ...resolved.historyExtras };
        // Do not resurrect a history entry explicitly deleted during generation.
        guardedHistory(previous => previous.some(item => item.id === meta.historyId)
            ? [completed, ...previous.filter(item => item.id !== meta.historyId)] : previous);
        p.thumbnail(meta.historyId, resolved.displayUrl, guardedHistory);
    }
    if (meta.bounds) {
        if (mediaIdentity(p.currentSource()) !== mediaIdentity(meta.source)) return;
        const layer: EditImageLayerRecord = { id: p.generateId(), name: '改图结果', content: resolved.layerContent,
            bounds: meta.bounds, resultWidth: width, resultHeight: height, opacity: 100, visible: true };
        if (p.appendLayer) p.appendLayer(meta.source, layer);
        else {
        p.beforeAppend?.();
        p.setNodes(previous => {
            if (!p.valid()) return previous;
            const index = previous.findIndex(node => node.id === meta.source.id && mediaIdentity(node) === mediaIdentity(meta.source));
            if (index < 0) return previous;
            const node = previous[index], layers = (node.settings?.editImageLayers as EditImageLayerRecord[] | undefined) || [];
            const next = previous.slice(); next[index] = { ...node, settings: { ...node.settings, editImageLayers: [...layers, layer] } };
            return next;
        });
        }
        p.selectLayer(layer.id);
    } else if (meta.previewNodeId) {
        p.setNodes(previous => {
            if (!p.valid()) return previous;
            const index = previous.findIndex(node => node.id === meta.previewNodeId &&
                (node as PendingPreview)._expandPending && (node as PendingPreview)._expandTaskStartTime === meta.startedAt);
            if (index < 0) return previous;
            const node = previous[index], next = previous.slice();
            next[index] = { ...node, content: resolved.layerContent, selectedPreviewImage: resolved.layerContent,
                previewType: 'image', _expandPending: undefined, _expandTaskStartTime: undefined, errorMsg: undefined,
                settings: { ...node.settings, editImageModelId: meta.modelId, editImageModelName: meta.modelName,
                    editImagePrompt: meta.rawPrompt, editImageRatio: meta.ratio, editImageResolution: meta.resolution,
                    previewActualSize: size, previewSize: size, ...resolved.previewSettingsPatch },
                width: Math.max(150, Math.min(width || 300, 420)), height: Math.max(150, Math.min(height || 300, 420)) } as PendingPreview;
            return next;
        });
    }
    p.invalidate(resolved.layerContent);
}
