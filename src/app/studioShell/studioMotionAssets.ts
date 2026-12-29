import type { CanvasNode, HistoryItem } from '../../types';
import { listVideoTimelineCanvasAssets } from '../../components/nodes/videoTimeline/VideoTimelineCanvasPicker';
import { resolveNodeReferenceAssetId, resolveNodeReferenceUrl } from '../../utils/resolveNodeReferenceUrl';
import { resolveReferenceStripVideoPlayUrl } from '../../utils/connectedReferenceStripUtils';
import { pickHistoryOssOriginalUrl } from '../../utils/globalOssMaterial';
import { pickHistoryPrimaryAssetId } from '../../utils/historyLocalAssetResolve';
import { getFullBlobForDisplayUrl } from '../../utils/helpers';
import { resolveContentRefsForGeneration } from '../../utils/agentAliyunOssMedia';
import { fetchMediaUrlAsBlobForChat } from '../../utils/chatLocalMedia';

export type MotionAsset = {
    id: string; name: string; kind: 'image' | 'video'; thumbnail?: string; assetId?: string;
    node?: CanvasNode; history?: HistoryItem;
};

export function motionCanvasAssets(nodes: CanvasNode[], kind: MotionAsset['kind']): MotionAsset[] {
    const byId = new Map(nodes.map(node => [node.id, node]));
    return listVideoTimelineCanvasAssets(nodes.filter(node => node.settings?.mediaType !== 'audio' && node.previewType !== 'audio'), '').filter(item => item.kind === kind).map(item => {
        const node = byId.get(item.nodeId)!;
        return { id: node.id, name: item.name, kind, thumbnail: item.posterUrl, assetId: (kind === 'video' ? node._selectedVideoAssetId : undefined) || resolveNodeReferenceAssetId(node), node };
    });
}

export function motionHistoryAsset(item: HistoryItem): MotionAsset {
    return { id: item.id, name: item.prompt || '未命名素材', kind: item.type === 'video' ? 'video' : 'image',
        thumbnail: item.type === 'video' ? item.videoPosterUrl || item.thumbnailUrl : item.thumbnailUrl || item.url,
        assetId: item._globalOssUrlOnly ? undefined : pickHistoryPrimaryAssetId(item), history: item };
}

/** Read original media into a tool-owned File; never write nodes or history. */
export async function readMotionAssetFile(asset: MotionAsset): Promise<File> {
    const item = asset.history, node = asset.node;
    let url = item
        ? pickHistoryOssOriginalUrl(item) || item.originalUrl || item.mjImages?.[item.selectedMjImageIndex || 0] || item.url || ''
        : resolveNodeReferenceUrl(node) || '';
    if (node && asset.kind === 'video') url = resolveReferenceStripVideoPlayUrl(node.selectedPreviewVideo || url, url, node);
    const local = await getFullBlobForDisplayUrl(url, asset.assetId);
    if (!local && !url) throw new Error('原始素材不可用，请检查本地缓存或重新上传。');
    const [resolved] = local ? [url] : await resolveContentRefsForGeneration([url]);
    const blob = local || await fetchMediaUrlAsBlobForChat(resolved || url);
    if (!blob.size) throw new Error('原始素材为空，请检查存储位置。');
    const extension = asset.kind === 'video' ? (blob.type.includes('quicktime') ? 'mov' : blob.type.includes('webm') ? 'webm' : 'mp4')
        : blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : blob.type.includes('svg') ? 'svg' : 'png';
    const type = blob.type && blob.type !== 'application/octet-stream' ? blob.type : asset.kind === 'video' ? 'video/mp4' : 'image/png';
    return new File([blob], `${asset.name.slice(0, 60).replace(/[\\/:*?"<>|\r\n]/g, '_')}.${extension}`, { type });
}
