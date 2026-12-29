import type { HistoryItem } from '../../types';
import type { AssetDropPayload } from './assetDropTypes';

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const nonempty = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
function historyRecord(value: unknown): value is Record<string, unknown> {
    if (!record(value)) return false;
    if (value.type != null && !['image', 'video', 'audio', '3d'].includes(String(value.type))) return false;
    // Naming runs inside a React updater: reject malformed scalar fields before claiming the event.
    return ['prompt', 'url', 'originalUrl', 'sourceNodeId', 'musicTitle', 'localFilePath'].every(
        key => value[key] == null || typeof value[key] === 'string',
    );
}
export function parseAssetDropPayload(raw: string): AssetDropPayload | null {
    try {
        const data: unknown = JSON.parse(raw);
        if (!record(data)) return null;
        switch (data.type) {
            case 'history-item':
                return historyRecord(data.item) ? { type: data.type, item: data.item as unknown as HistoryItem } : null;
            case 'material-library-asset':
                return nonempty(data.assetPath) && typeof data.parentPath === 'string'
                    ? { type: data.type, assetPath: data.assetPath, parentPath: data.parentPath } : null;
            case 'local-skill-image':
                return nonempty(data.rootPath) && nonempty(data.relPath)
                    ? { type: data.type, rootPath: data.rootPath.trim(), relPath: data.relPath.trim() } : null;
            case 'pose-reference':
                return (typeof data.itemId === 'string' || typeof data.itemId === 'number') && data.title != null
                    ? { type: data.type, itemId: String(data.itemId), title: String(data.title),
                        filePath: typeof data.filePath === 'string' ? data.filePath : undefined,
                        imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
                        mediaType: data.mediaType === 'video' || data.mediaType === 'audio' || data.mediaType === 'image' ? data.mediaType : undefined } : null;
            default: return null;
        }
    } catch { return null; }
}
