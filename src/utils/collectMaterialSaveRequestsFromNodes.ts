import type { CanvasNode, Connection } from '../types';
import { generateNodeDownloadFileName } from './downloadFileName';
import { getGenImageVideoAllDownloadUrls } from './genNodeOutputUrl';
import {
    findHistoryItemForGenNode,
    getGenNodeOssDisplayUrl,
    getGenNodeOssOriginalUrl,
    getInputImageOssRemoteUrl,
    isOssPublicHttpUrl,
    normalizeOssPublicHttpUrl,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    ossImagesPathFromUrl,
    pickPreviewOssRemoteUrl,
    resolveNodeDownloadUrl,
} from './globalOssMaterial';

function ossThumbPathFromUrl(url: string): string {
    const u = String(url || '').trim();
    if (!u) return u;
    if (/\/thumbnails\//i.test(u)) return u;
    if (/\/images\//i.test(u)) return u.replace(/\/images\//i, '/thumbnails/');
    return u;
}

function resolveNodeOriginalUrl(
    node: CanvasNode,
    _mediaType: 'image' | 'video' | 'audio',
): string | undefined {
    const st = (node.settings || {}) as Record<string, unknown>;
    const fromInputImage = node.type === 'input-image' ? getInputImageOssRemoteUrl(node) : undefined;
    if (fromInputImage && isOssPublicHttpUrl(fromInputImage)) {
        return normalizeOssPublicHttpUrl(ossImagesPathFromUrl(fromInputImage)) || fromInputImage;
    }
    const remote = String(st[OSS_REMOTE_URL_SETTING_KEY] || st._ossRemoteUrl || '').trim();
    if (remote && isOssPublicHttpUrl(remote)) {
        return normalizeOssPublicHttpUrl(ossImagesPathFromUrl(remote)) || remote;
    }
    if (node.type === 'preview') {
        const previewRemote = pickPreviewOssRemoteUrl(node);
        if (previewRemote && isOssPublicHttpUrl(previewRemote)) {
            return normalizeOssPublicHttpUrl(ossImagesPathFromUrl(previewRemote)) || previewRemote;
        }
    }
    const genOss = getGenNodeOssOriginalUrl(node);
    if (genOss && isOssPublicHttpUrl(genOss)) {
        return normalizeOssPublicHttpUrl(ossImagesPathFromUrl(genOss)) || genOss;
    }
    return undefined;
}

function resolveNodeThumbnailUrl(
    node: CanvasNode,
    originalUrl?: string,
    fileIndex?: number,
): string | undefined {
    const st = (node.settings || {}) as Record<string, unknown>;
    const thumbSetting = String(st[OSS_THUMBNAIL_URL_SETTING_KEY] || st._ossThumbnailUrl || '').trim();
    if (thumbSetting && isOssPublicHttpUrl(thumbSetting)) {
        return ossThumbPathFromUrl(thumbSetting);
    }
    if (node.type === 'gen-image' || node.type === 'gen-video') {
        const genDisplay = getGenNodeOssDisplayUrl(node, fileIndex ?? 0);
        if (genDisplay && isOssPublicHttpUrl(genDisplay)) return genDisplay;
    }
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content && isOssPublicHttpUrl(content) && /\/thumbnails\//i.test(content)) {
        return content;
    }
    if (originalUrl && isOssPublicHttpUrl(originalUrl)) {
        return ossThumbPathFromUrl(originalUrl);
    }
    return undefined;
}

export type MaterialSaveRequest = {
    url: string;
    originalUrl?: string;
    thumbnailUrl?: string;
    name: string;
    type?: 'image' | 'video' | 'audio' | 'file';
    assetId?: string;
};

type ProcessItem = {
    url: string;
    node: CanvasNode;
    nodeIndex: number;
    fileIndex?: number;
    extension: string;
    type: 'image' | 'video' | 'audio';
    assetIdHint?: string;
};

const isAudioUrl = (url: string) =>
    /\.(mp3|wav|ogg|m4a|aac|flac)(\?|$)/i.test((url || '').split('?')[0]) ||
    (url || '').startsWith('data:audio');

function resolveNodeAssetId(node: CanvasNode, fileIndex?: number): string | undefined {
    if (typeof fileIndex === 'number' && fileIndex >= 0) {
        const id = node._previewMjAssetIds?.[fileIndex];
        if (id) return id;
    }
    const st = node.settings as { _assetId?: string } | undefined;
    return st?._assetId ?? node._selectedImageAssetId ?? node._contentAssetId;
}

/** 从框选/多选节点收集「保存到素材库」请求（与右上角下载覆盖的节点类型一致） */
export async function collectMaterialSaveRequestsFromNodes(
    selectedNodeIds: Set<string>,
    nodes: CanvasNode[],
    connections: Connection[],
): Promise<MaterialSaveRequest[]> {
    const nodesToSave = nodes.filter((n) => selectedNodeIds.has(n.id));
    if (nodesToSave.length === 0) return [];

    const getPreviewUpstreamNodes = (previewId: string): CanvasNode[] =>
        connections
            .filter((c) => c.to === previewId)
            .map((c) => nodes.find((n) => n.id === c.from))
            .filter((n): n is CanvasNode => n != null);

    const itemsToProcess: ProcessItem[] = [];

    nodesToSave.forEach((node, nodeIndex) => {
        if (node.type === 'preview') {
            const upstream = getPreviewUpstreamNodes(node.id);
            const pushPreviewUrl = (rawUrl: string, fileIndex?: number) => {
                if (!rawUrl) return;
                const isAudio = node.previewType === 'audio' || isAudioUrl(rawUrl);
                const isVideo =
                    node.previewType === 'video' || rawUrl.includes('.mp4') || rawUrl.includes('video');
                const mediaType = isAudio ? 'audio' : isVideo ? 'video' : 'image';
                const url = resolveNodeDownloadUrl(node, rawUrl, {
                    upstreamNodes: upstream,
                    mediaType,
                    imageIndex: fileIndex,
                });
                itemsToProcess.push({
                    url,
                    node,
                    nodeIndex,
                    fileIndex,
                    extension: isAudio ? 'mp3' : isVideo ? 'mp4' : 'png',
                    type: mediaType,
                });
            };

            const previewMjImages = (node.previewMjImages as string[]) || [];
            if (previewMjImages.length > 0) {
                previewMjImages.forEach((url, idx) => pushPreviewUrl(url, idx));
            } else if (node.selectedPreviewImage) {
                pushPreviewUrl(node.selectedPreviewImage as string);
            } else if (node.content) {
                pushPreviewUrl(node.content);
            } else {
                for (const up of upstream) {
                    if (
                        (up.type === 'topaz-upscale' || up.type === 'jimeng-super-resolution' || up.type === 'image-wash' || up.type === 'image-upscale' || up.type === 'fal-rembg' || up.type === 'virtual-try-on') &&
                        typeof up.content === 'string' &&
                        up.content.trim()
                    ) {
                        pushPreviewUrl(up.content);
                        break;
                    }
                }
            }
        } else if (
            (node.type === 'topaz-upscale' || node.type === 'jimeng-super-resolution' || node.type === 'image-wash' || node.type === 'image-upscale' || node.type === 'fal-rembg' || node.type === 'virtual-try-on') &&
            node.content
        ) {
            const isVideo =
                node.previewType === 'video' ||
                String(node.settings?.previewType || '').toLowerCase() === 'video' ||
                node.content.includes('.mp4') ||
                node.content.includes('video');
            const mediaType = isVideo ? 'video' : 'image';
            itemsToProcess.push({
                url: resolveNodeDownloadUrl(node, node.content, { mediaType }),
                node,
                nodeIndex,
                extension: isVideo ? 'mp4' : 'png',
                type: mediaType,
            });
        } else if (node.type === 'input-image' && node.content) {
            const mediaType = node.settings?.mediaType as string | undefined;
            const isAudio = mediaType === 'audio' || isAudioUrl(node.content);
            const isVideo = mediaType === 'video';
            const type = isAudio ? 'audio' : isVideo ? 'video' : 'image';
            const committedEditPreview =
                type === 'image' && typeof node.settings?.editImageCommittedPreview === 'string'
                    ? String(node.settings.editImageCommittedPreview).trim()
                    : '';
            const committedEditOssRemote =
                type === 'image' && typeof node.settings?.editImageCommittedOssRemote === 'string'
                    ? String(node.settings.editImageCommittedOssRemote).trim()
                    : '';
            const url =
                committedEditOssRemote ||
                (committedEditPreview
                    ? committedEditPreview
                    : resolveNodeDownloadUrl(node, node.content, { mediaType: type }));
            itemsToProcess.push({
                url,
                node,
                nodeIndex,
                extension: isAudio ? 'mp3' : isVideo ? 'mp4' : 'png',
                type,
            });
        } else if (node.type === 'video-input' && node.content) {
            itemsToProcess.push({
                url: node.content,
                node,
                nodeIndex,
                extension: 'mp4',
                type: 'video',
            });
        } else if (
            (node.type === 'generate-character-video' || node.type === 'generate-scene-video') &&
            node.content
        ) {
            itemsToProcess.push({
                url: node.content,
                node,
                nodeIndex,
                extension: 'mp4',
                type: 'video',
            });
        } else if (node.type === 'gen-image' || node.type === 'gen-video') {
            const historyItem = findHistoryItemForGenNode(node);
            const genItems = getGenImageVideoAllDownloadUrls(node);
            genItems.forEach((entry, idx) => {
                if (!entry.url) return;
                const pathNoQuery = (entry.url || '').split('?')[0] || '';
                const isVideoUrl =
                    /\.(mp4|webm|mov|m4v)(\?|$)/i.test(pathNoQuery) ||
                    (node.type === 'gen-video' &&
                        !/\.(png|jpe?g|webp|gif|bmp|svg)(\?|$)/i.test(pathNoQuery));
                itemsToProcess.push({
                    url: entry.url,
                    node,
                    nodeIndex,
                    fileIndex: genItems.length > 1 ? idx : undefined,
                    extension: isVideoUrl ? 'mp4' : 'png',
                    type: isVideoUrl ? 'video' : 'image',
                    assetIdHint: entry.assetId || historyItem?.id || historyItem?._assetId,
                });
            });
        } else if (
            (node.type === 'rh-comfy' || node.type === 'rh-app') &&
            node.content &&
            isAudioUrl(node.content)
        ) {
            itemsToProcess.push({
                url: node.content,
                node,
                nodeIndex,
                extension: 'mp3',
                type: 'audio',
            });
        } else if (
            (node.type === 'generate-scene-image' || node.type === 'generate-character-image') &&
            node.settings?.imageUrls
        ) {
            const imageUrls = node.settings.imageUrls as string[];
            imageUrls.forEach((url, idx) => {
                if (url) {
                    itemsToProcess.push({
                        url,
                        node,
                        nodeIndex,
                        fileIndex: idx,
                        extension: 'png',
                        type: 'image',
                    });
                }
            });
        } else if (node.content) {
            const isAudio = isAudioUrl(node.content);
            const isVideo =
                node.content.includes('.mp4') ||
                node.content.includes('video') ||
                node.content.includes('.webm');
            const type = isAudio ? 'audio' : isVideo ? 'video' : 'image';
            itemsToProcess.push({
                url: resolveNodeDownloadUrl(node, node.content, { mediaType: type }),
                node,
                nodeIndex,
                extension: isAudio ? 'mp3' : isVideo ? 'mp4' : 'png',
                type,
            });
        }
    });

    const requests: MaterialSaveRequest[] = [];
    for (const item of itemsToProcess) {
        const name = await generateNodeDownloadFileName(
            item.node,
            item.nodeIndex,
            item.fileIndex,
            item.extension,
            item.url,
        );
        const assetId = item.assetIdHint ?? resolveNodeAssetId(item.node, item.fileIndex);
        const originalUrl = resolveNodeOriginalUrl(item.node, item.type);
        const thumbnailUrl = resolveNodeThumbnailUrl(item.node, originalUrl, item.fileIndex);
        const displayUrl =
            item.node.type === 'input-image' && typeof item.node.content === 'string'
                ? item.node.content
                : item.url;
        requests.push({
            url: displayUrl,
            originalUrl: originalUrl || (item.url !== displayUrl ? item.url : undefined),
            thumbnailUrl,
            name,
            type: item.type,
            assetId,
        });
    }
    return requests;
}
