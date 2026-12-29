import type { CanvasNode, HistoryItem } from '../../types';
import {
    HISTORY_SOURCE_TASK_ID_SETTING_KEY,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    isOssPublicHttpUrl,
} from '../../utils/globalOssMaterial';
import { OSS_URL_ONLY_MODE_KEY } from '../../utils/ossNodeSettingsKeys';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { getHistoryItemNodeNameBase } from '../../utils/historyNodeNaming';
import type { InputImageCanvasDropResult } from '../../utils/inputImageCanvasDrop';
import { detectFormat, isThreedMeta, type ThreedMeta } from './threeDModel';
import { makeEntryFromMeta, openThreeDOverlay } from './threeDOverlayStore';

export function isThreeDInputImageNode(node?: CanvasNode | null): boolean {
    if (!node || node.type !== 'input-image') return false;
    const settings = (node.settings || {}) as Record<string, unknown>;
    if (String(settings.mediaType || '').toLowerCase() === '3d') return true;
    return isThreedMeta(settings.threedMeta);
}

export function readThreeDInputNodeMeta(node?: CanvasNode | null): ThreedMeta | null {
    if (!node) return null;
    const settings = (node.settings || {}) as Record<string, unknown>;
    if (isThreedMeta(settings.threedMeta)) return settings.threedMeta;
    const modelUrl = String(settings._ossModelUrl || settings[OSS_REMOTE_URL_SETTING_KEY] || '').trim();
    const thumb = String(
        settings[OSS_THUMBNAIL_URL_SETTING_KEY] || node.thumbnailUrl || node.content || '',
    ).trim();
    if (!modelUrl && !thumb) return null;
    return {
        asset_source: 'imported',
        imported_asset_kind: 'object',
        source_url: modelUrl || undefined,
        source_format: modelUrl ? detectFormat(modelUrl) || 'glb' : 'glb',
        rendered_image_url: thumb || undefined,
        src_thumbnail_url: thumb || undefined,
        display_name: node.nodeName || node.prompt || '3D',
    };
}

export function buildHistoryThreeDInputDrop(item: HistoryItem): InputImageCanvasDropResult | null {
    if (item.type !== '3d') return null;
    const thumb = String(item._ossThumbnailUrl || item.thumbnailUrl || '').trim();
    const model = String(item.url || item.originalUrl || '').trim();
    if (!thumb && !model && !item._assetId) return null;
    const meta: ThreedMeta = {
        asset_source: 'generated',
        imported_asset_kind: 'object',
        display_name: item.prompt || item.modelName || '3D',
        source_url: model || undefined,
        source_asset_id: item._assetId,
        source_format: item.threeDFormat || (model ? detectFormat(model) : undefined) || (model ? 'glb' : undefined),
        rendered_image_url: thumb || undefined,
        src_thumbnail_url: thumb || undefined,
        lod_assets: item.threeDFiles?.map((file) => ({
            format: file.format,
            level: file.fileName || file.format,
            url: file.url,
        })),
    };
    const ossThumb = isOssPublicHttpUrl(thumb);
    const ossModel = isOssPublicHttpUrl(model);
    const ossMode = isGlobalOssUploadEnabled();
    const urlOnly = Boolean(
        ossMode && (ossThumb || ossModel || item._globalOssUrlOnly || item.ossUploaded),
    );
    return {
        content: thumb || model,
        mediaType: '3d',
        nodeName: getHistoryItemNodeNameBase(item),
        settings: {
            mediaType: '3d',
            threedMeta: meta,
            [HISTORY_SOURCE_TASK_ID_SETTING_KEY]: String(item.id),
            ...(ossThumb || item._ossThumbnailUrl
                ? { [OSS_THUMBNAIL_URL_SETTING_KEY]: ossThumb ? thumb : item._ossThumbnailUrl }
                : {}),
            ...(ossModel
                ? { [OSS_REMOTE_URL_SETTING_KEY]: model, _ossModelUrl: model }
                : item._ossRemoteUrl
                  ? { [OSS_REMOTE_URL_SETTING_KEY]: item._ossRemoteUrl }
                  : {}),
            ...(urlOnly ? { [OSS_URL_ONLY_MODE_KEY]: true, _globalOssUrlOnly: true } : {}),
        },
    };
}

export async function resolveHistoryThreeDInputDrop(item: HistoryItem): Promise<InputImageCanvasDropResult | null> {
    if (item.type === '3d' && item._assetId) {
        const { assetStore } = await import('../../utils/assetStore');
        const url = await assetStore.getAssetUrl(item._assetId);
        if (!url) throw new Error('模型原始数据不可用，请检查当前缓存目录。');
        item = { ...item, url, originalUrl: url };
    }
    const base = buildHistoryThreeDInputDrop(item);
    if (!base) return null;
    if (!isGlobalOssUploadEnabled()) return base;
    const meta = isThreedMeta(base.settings.threedMeta) ? base.settings.threedMeta : null;
    if (!meta) return base;
    const alreadyOss =
        isOssPublicHttpUrl(base.content) &&
        (isOssPublicHttpUrl(String(meta.source_url || '')) || !meta.source_url);
    if (alreadyOss) {
        return {
            ...base,
            settings: {
                ...base.settings,
                [OSS_URL_ONLY_MODE_KEY]: true,
                _globalOssUrlOnly: true,
                ...(isOssPublicHttpUrl(base.content)
                    ? { [OSS_THUMBNAIL_URL_SETTING_KEY]: base.content }
                    : {}),
                ...(isOssPublicHttpUrl(String(meta.source_url || ''))
                    ? {
                          [OSS_REMOTE_URL_SETTING_KEY]: meta.source_url,
                          _ossModelUrl: meta.source_url,
                      }
                    : {}),
            },
        };
    }
    const { persistThreeDAssetsToOss } = await import('./threeDOss');
    const oss = await persistThreeDAssetsToOss(meta, `3d-${item.id || 'drop'}`);
    if (!oss) return base;
    return {
        content: oss.displayUrl || base.content,
        mediaType: '3d',
        nodeName: base.nodeName,
        settings: {
            ...base.settings,
            threedMeta: oss.meta,
            [OSS_URL_ONLY_MODE_KEY]: true,
            _globalOssUrlOnly: true,
            [OSS_THUMBNAIL_URL_SETTING_KEY]: oss.displayUrl,
            [OSS_REMOTE_URL_SETTING_KEY]: oss.modelUrl || oss.remoteThumbUrl || oss.displayUrl,
            _ossModelUrl: oss.modelUrl,
        },
    };
}

export function openThreeDInputNodePreview(node: CanvasNode): boolean {
    const meta = readThreeDInputNodeMeta(node);
    if (!meta) return false;
    const entry = makeEntryFromMeta({
        sourceKind: 'world-object',
        sourceMeta: meta,
        sourceNodeId: node.id,
        title: node.nodeName || node.prompt || meta.display_name || '3D',
        canCreateStudio: Boolean(meta.source_url),
    });
    if (!entry) return false;
    openThreeDOverlay(entry);
    return true;
}
