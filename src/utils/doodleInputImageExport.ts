import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../types';
import { calcInputImageNodeDisplaySize } from './imageOptimizer';
import {
    buildUrlOnlyNodePatch,
    uploadBlobUrlToGlobalMaterialImage,
    OSS_UPLOADING_SETTING_KEY,
} from './globalOssMaterial';
import { isGlobalOssUploadEnabled } from './mediaHostingOss';
import { patchInputImageAssetSettings } from './editImageHistoryLocalCache';
import { assetStore } from './assetStore';
import {
    registerDisplayUrlAssetId,
    unregisterDisplayUrlMappings,
    resizeBlobForDisplay,
    PREVIEW_CALLBACK_MAX_DIM,
    PREVIEW_CALLBACK_QUALITY,
} from './helpers';

function assertDoodleExportCurrent(current?: () => boolean) {
    if (current && !current()) throw new DOMException('涂鸦导出已取消', 'AbortError');
}

export function buildDoodleInputImageBaseSettings(
    blob: Blob,
    wPx: number,
    hPx: number,
): Record<string, unknown> {
    return {
        mediaType: 'image',
        imageSize: `${wPx}×${hPx}`,
        disableThumbnailCreationOnImport: true,
        _originalSize: blob.size,
        hasCustomSize: true,
    };
}

/** 本地缓存：IndexedDB + 磁盘目录 + 展示用预览 blob（正式包不再覆盖成 content_ref） */
export async function applyLocalDoodleBlobToInputImageNode(options: {
    blob: Blob;
    targetNodeId: string;
    displaySize: { width: number; height: number };
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    baseSettings: Record<string, unknown>;
    assetId: string;
    sourceLabel?: string;
    isCurrent?: () => boolean;
}): Promise<void> {
    const {
        blob,
        targetNodeId,
        displaySize,
        setNodes,
        baseSettings,
        assetId,
        sourceLabel = 'file://doodle-board',
    } = options;

    const check = () => assertDoodleExportCurrent(options.isCurrent);
    check();
    await assetStore.init();
    check();
    // dev 与打包后一致：不再在 tauri dev 下强制 idbOnly
    const persistOpts = undefined;
    const saved = await assetStore.saveBlobAsset(assetId, blob, sourceLabel, 'local', persistOpts);
    check();
    let savedToDisk = false;
    try {
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import('../hooks/useCacheDirectory');
        check();
        await ensureCacheRootReadyForWrite();
        check();
        if (localCacheManager.isAvailable()) {
            savedToDisk = await localCacheManager.saveAsset(
                assetId,
                blob,
                blob.type || 'image/png',
                sourceLabel,
                'local',
            );
        }
    } catch {
        /* 落盘失败仍可用 IDB */
    }
    check();
    if (!saved && !savedToDisk) throw new Error('涂鸦图片本地缓存写入失败');
    const displayBlob = await resizeBlobForDisplay(blob, PREVIEW_CALLBACK_MAX_DIM, PREVIEW_CALLBACK_QUALITY);
    check();
    const content = URL.createObjectURL(displayBlob);
    try {
        registerDisplayUrlAssetId(content, assetId);
        const settings = patchInputImageAssetSettings({ ...baseSettings, _blobUrl: content }, assetId, content);
        setNodes((prev) =>
            !options.isCurrent || options.isCurrent() ? prev.map((n) =>
                n.id === targetNodeId
                    ? {
                          ...n,
                          content,
                          width: displaySize.width,
                          height: displaySize.height,
                          settings: { ...settings, [OSS_UPLOADING_SETTING_KEY]: false },
                          _contentAssetId: assetId,
                      }
                    : n,
            ) : prev,
        );
    } catch (error) {
        unregisterDisplayUrlMappings(content); URL.revokeObjectURL(content); throw error;
    }
}

/**
 * 涂鸦导出 PNG → 图片输入节点：全局 OSS URL-only 与本地缓存双路径。
 * 调用方需先将占位节点写入 nodes，再调用本函数完成持久化。
 */
export async function persistDoodleBlobToInputImageNode(options: {
    blob: Blob;
    nodeId: string;
    wPx: number;
    hPx: number;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    baseSettings?: Record<string, unknown>;
    assetId?: string;
    ossFileName?: string;
    sourceLabel?: string;
    isCurrent?: () => boolean;
    ossEnabled?: boolean;
}): Promise<'oss' | 'local'> {
    const { setNodes } = options;
    const check = () => assertDoodleExportCurrent(options.isCurrent);
    check();
    const displaySize = calcInputImageNodeDisplaySize(options.wPx, options.hPx);
    const baseSettings =
        options.baseSettings ?? buildDoodleInputImageBaseSettings(options.blob, options.wPx, options.hPx);
    const assetId = options.assetId ?? `doodle_board_${options.nodeId}`;
    const ossFileName = options.ossFileName ?? `${assetId}.png`;

    if (options.ossEnabled ?? isGlobalOssUploadEnabled()) {
        setNodes((prev) =>
            !options.isCurrent || options.isCurrent() ? prev.map((n) =>
                n.id === options.nodeId
                    ? {
                          ...n,
                          settings: { ...n.settings, [OSS_UPLOADING_SETTING_KEY]: true },
                      }
                    : n,
            ) : prev,
        );

        const tempBlobUrl = URL.createObjectURL(options.blob);
        try {
            const uploaded = await uploadBlobUrlToGlobalMaterialImage(tempBlobUrl, ossFileName);
            check();
            if (uploaded) {
                const patch = buildUrlOnlyNodePatch(uploaded, baseSettings);
                setNodes((prev) =>
                    !options.isCurrent || options.isCurrent() ? prev.map((n) =>
                        n.id === options.nodeId
                            ? {
                                  ...n,
                                  content: patch.content || n.content,
                                  width: displaySize.width,
                                  height: displaySize.height,
                                  settings: {
                                      ...n.settings,
                                      ...(patch.settings as Record<string, unknown>),
                                  },
                                  _contentAssetId: undefined,
                              }
                            : n,
                    ) : prev,
                );
                return 'oss';
            }
        } catch (e) {
            check();
            console.warn('[doodleInputImageExport] OSS 上传失败，回退本地缓存:', e);
        } finally {
            try {
                URL.revokeObjectURL(tempBlobUrl);
            } catch {
                /* ignore */
            }
        }
    }

    check();

    await applyLocalDoodleBlobToInputImageNode({
        blob: options.blob,
        targetNodeId: options.nodeId,
        displaySize,
        setNodes: options.setNodes,
        baseSettings,
        assetId,
        sourceLabel: options.sourceLabel,
        isCurrent: options.isCurrent,
    });
    return 'local';
}
