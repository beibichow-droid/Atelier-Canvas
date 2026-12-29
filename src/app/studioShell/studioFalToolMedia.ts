import type { HistoryItem } from '../../types';
import type { CompactGenResultEntry } from '../../utils/compactGenVersions';
import { studioHistoryVideoEntry } from './StudioGenerationMedia';

export function falToolMedia(item: HistoryItem): CompactGenResultEntry {
    if (item.type === 'video') return studioHistoryVideoEntry(item);
    return { id: item.id, createdAt: item.timestamp || item.startTime || 0, mediaType: 'image', content: item.url || '',
        originalUrl: item.originalUrl || item._ossRemoteUrl || item.url || '', thumbnailUrl: item.thumbnailUrl || '',
        assetId: item._globalOssUrlOnly ? undefined : item._assetId, globalOssUrlOnly: item._globalOssUrlOnly,
        ossRemoteUrl: item._ossRemoteUrl, ossThumbnailUrl: item._ossThumbnailUrl, generatedImages: [] };
}
