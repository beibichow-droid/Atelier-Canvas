import type { CanvasNode, HistoryItem } from '../../types';
import type { MaterialLibraryAsset } from '../../config/materialLibrary';
import type { InputImageCanvasDropResult } from '../../utils/inputImageCanvasDrop';
import { pickHistoryLayoutSize } from '../../utils/inputImageCanvasDrop';
import { createNode } from '../../utils/nodeFactory';
import { defaultCanvasNodeSizeForMediaDrop } from '../../utils/canvasMediaDropSize';
import { resolveUniqueHistoryItemNodeName } from '../../utils/historyNodeNaming';
import { calcWrappedInputImageNodeSize, parseCanvasSizeLabel } from '../appPureHelpers';
import type { Point, PreparedMaterial, PreparedPose } from './assetDropTypes';
import { INPUT_IMAGE_AUDIO_STRIP_SIZE, clampAudioStripWidth, heightForAudioStripWidth } from '../../utils/inputImageAudioStrip';

export function buildHistoryDropNode(id: string, item: HistoryItem, drop: InputImageCanvasDropResult, world: Point, nodes: CanvasNode[]): CanvasNode {
    const pixels = parseCanvasSizeLabel(drop.settings?.imageSize) || pickHistoryLayoutSize(item);
    const size = (drop.mediaType === 'image' || drop.mediaType === 'video') && pixels
        ? calcWrappedInputImageNodeSize(pixels.w, pixels.h)
        : defaultCanvasNodeSizeForMediaDrop(drop.mediaType);
    const settings: Record<string, unknown> = {
        ...drop.settings,
        mediaType: drop.mediaType,
        ...(pixels && !parseCanvasSizeLabel(drop.settings?.imageSize)
            ? { imageSize: `${pixels.w}×${pixels.h}` }
            : {}),
    };
    const localId = String(settings._localCacheAssetId || settings._assetId || item.id || '').trim();
    const urlOnly = Boolean(settings._ossUrlOnlyMode) || (Boolean(settings._ossRemoteUrl) && /^https?:\/\//i.test(drop.content.trim()));
    const thumbnail = String(drop.videoPosterUrl || settings._canvasDisplayPreviewUrl || settings._ossThumbnailUrl || drop.content || '').trim();
    return {
        id, type: 'input-image', x: world.x - Math.round(size.width / 2), y: world.y - Math.round(size.height / 2), ...size,
        content: drop.content, prompt: item.prompt || '',
        nodeName: resolveUniqueHistoryItemNodeName(item, nodes.filter(node => node.id !== id), nodes), settings,
        ...(thumbnail ? { thumbnailUrl: thumbnail } : {}), ...(drop.videoPosterUrl ? { videoPosterUrl: drop.videoPosterUrl } : {}),
        ...(localId && !urlOnly ? { _contentAssetId: localId } : {}),
    };
}
export function buildMaterialDropNode(id: string, asset: MaterialLibraryAsset, drop: PreparedMaterial, world: Point): CanvasNode {
    const extras = { ...drop.settingsExtras }, pixels = parseCanvasSizeLabel(extras.imageSize);
    const title = asset.name.replace(/\.[^/.]+$/, '');
    if (asset.kind === 'audio') return {
        id, type: 'input-image', x: world.x - 160, y: world.y - 100, width: 320, height: 200,
        content: drop.content, prompt: asset.name, settings: { mediaType: 'audio', musicTitle: title, ...extras },
    };
    const size = asset.kind === 'image' && pixels ? calcWrappedInputImageNodeSize(pixels.w, pixels.h) : { width: 320, height: 280 };
    return {
        id, type: 'input-image', x: world.x - Math.round(size.width / 2), y: world.y - Math.round(size.height / 2), ...size,
        content: drop.content, prompt: '', nodeName: title || '素材',
        settings: { ...extras, ...(pixels ? { imageSize: `${pixels.w}×${pixels.h}` } : {}) },
    };
}
export function buildPoseDropNode(id: string, title: string, prepared: PreparedPose, world: Point, nodes: CanvasNode[]): CanvasNode {
    const node = createNode(id, 'input-image', world.x - 140, world.y - 140, title, undefined, nodes);
    return { ...node, content: prepared.url, width: 280, height: 280,
        settings: { ...node.settings, ...prepared.settingsExtras },
        ...(prepared.contentAssetId ? { _contentAssetId: prepared.contentAssetId } : {}),
    };
}
export function buildLocalSkillDropNode(id: string, drop: InputImageCanvasDropResult, world: Point, nodes: CanvasNode[]): CanvasNode {
    const assetId = String(drop.settings?._localCacheAssetId || drop.settings?._assetId || '').trim();
    if (drop.mediaType === 'audio') {
        const width = clampAudioStripWidth(INPUT_IMAGE_AUDIO_STRIP_SIZE.width);
        const height = heightForAudioStripWidth(width);
        const node = createNode(id, 'input-image', world.x - width / 2, world.y - height / 2, drop.nodeName, undefined, nodes);
        return {
            ...node, width, height,
            content: drop.content,
            prompt: drop.nodeName || '',
            settings: { ...node.settings, ...drop.settings, mediaType: 'audio' },
            ...(drop.nodeName ? { nodeName: drop.nodeName } : {}),
            ...(assetId ? { _contentAssetId: assetId } : {}),
        };
    }
    if (drop.mediaType === 'video') {
        const size = defaultCanvasNodeSizeForMediaDrop('video');
        size.width = 444;
        const node = createNode(id, 'video-input', world.x - size.width / 2, world.y - size.height / 2, drop.nodeName, undefined, nodes);
        const localPath = String(drop.settings?._localSkillPath || '').trim();
        return {
            ...node,
            ...size,
            content: drop.content,
            videoFileName: drop.nodeName,
            settings: { ...node.settings, ...drop.settings, mediaType: 'video' },
            ...(drop.nodeName ? { nodeName: drop.nodeName } : {}),
            ...(assetId ? { _contentAssetId: assetId } : {}),
            ...(localPath && (/^[a-zA-Z]:[\\/]/.test(localPath) || localPath.startsWith('/')) ? { _localFilePath: localPath } : {}),
        };
    }
    const pixels = parseCanvasSizeLabel(drop.settings?.imageSize);
    const size = pixels ? calcWrappedInputImageNodeSize(pixels.w, pixels.h) : { width: 320, height: 280 };
    const node = createNode(id, 'input-image', world.x - size.width / 2, world.y - size.height / 2, drop.nodeName, undefined, nodes);
    return { ...node, ...size, content: drop.content, settings: { ...node.settings, ...drop.settings },
        ...(drop.nodeName ? { nodeName: drop.nodeName } : {}), ...(assetId ? { _contentAssetId: assetId } : {}),
    };
}
