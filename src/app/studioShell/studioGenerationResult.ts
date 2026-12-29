import type { CanvasNode, HistoryItem } from '../../types';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import { studioGenerationMeta } from './studioGeneration';

const favoriteKey = (entry: CompactGenResultEntry) => entry.assetId || entry.id;

export function isStudioResultFavorite(node: CanvasNode, entry: CompactGenResultEntry): boolean {
    const ids = node.settings?.studioGenerationFavoriteIds;
    return Array.isArray(ids) ? ids.includes(favoriteKey(entry)) : node.settings?.studioGenerationFavorite === true;
}

export function toggleStudioResultFavorite(node: CanvasNode, entry: CompactGenResultEntry, entries: CompactGenResultEntry[]): CanvasNode {
    const stored = node.settings?.studioGenerationFavoriteIds;
    const ids = new Set<string>(Array.isArray(stored) ? stored : node.settings?.studioGenerationFavorite ? entries.map(favoriteKey) : []);
    const key = favoriteKey(entry);
    if (ids.has(key)) ids.delete(key); else ids.add(key);
    return { ...node, settings: { ...node.settings, studioGenerationFavorite: ids.size > 0, studioGenerationFavoriteIds: [...ids] } };
}

/** A single selected result, never the source node's first image or another history slot. */
export function studioResultHistory(node: CanvasNode, entry: CompactGenResultEntry, modelName: string): HistoryItem {
    const meta = studioGenerationMeta(node);
    const audio = node.type === 'gen-music';
    const url = entry.ossRemoteUrl || entry.originalUrl || entry.content;
    return {
        id: entry.assetId || entry.id, type: audio ? 'audio' : entry.mediaType,
        url, originalUrl: url, thumbnailUrl: entry.thumbnailUrl, videoPosterUrl: entry.videoPosterUrl,
        _assetId: entry.assetId, _ossRemoteUrl: entry.ossRemoteUrl, _ossThumbnailUrl: entry.ossThumbnailUrl,
        _globalOssUrlOnly: entry.globalOssUrlOnly,
        ...(audio ? { audioUrl: url } : {}),
        prompt: meta?.prompt || node.prompt, modelName, sourceNodeId: node.id,
        time: new Date(meta?.createdAt || entry.createdAt).toLocaleString('zh-CN'),
        timestamp: meta?.createdAt || entry.createdAt, status: 'completed', progress: 100,
    };
}
