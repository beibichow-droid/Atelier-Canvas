/**
 * MJ 2x2 图片刷新（重新裁切）Hook
 *
 * 这一段原本写在 src/App.tsx 顶部主组件内，约占 155 行的 useCallback。
 * 完全是异步流程 + setState，不依赖主组件其他局部状态，可以干净抽出，
 * 与原实现 1:1 等价。
 */

import { useCallback } from 'react';
import type { CanvasNode, Connection, HistoryItem } from '../types';
import type { ToastItem } from '../components/UI/Toast';
import { captureRefreshCanvasWrites } from './generation/generationDocumentCanvasWrites';
import type { GenerationDocumentSession } from './generation/generationDocumentSession';
import {
    applyMjSplitSideOutput,
    shouldUseMjSplitSideOutput,
} from '../utils/genBatchOutputInputImages';

export interface UseRefreshMjImageParams {
    nodes: CanvasNode[];
    connections: Connection[];
    setHistory: React.Dispatch<React.SetStateAction<HistoryItem[]>>;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    toastError: (message: string, duration?: number) => void;
    toastLoading: (message: string, progress?: number) => string;
    updateToast: (id: string, updates: Partial<Omit<ToastItem, 'id'>>) => void;
    documentSession?: GenerationDocumentSession;
}

export function useRefreshMjImage({
    nodes,
    connections,
    setHistory,
    setNodes: commitSetNodes,
    generateId,
    toastError,
    toastLoading,
    updateToast,
    documentSession,
}: UseRefreshMjImageParams) {
    return useCallback(async (item: HistoryItem) => {
        // 刷新是当前画布上的用户操作：按次捕获文档租约，不 bump 节点 epoch。历史仍更新。
        const { setNodes } = captureRefreshCanvasWrites(commitSetNodes, documentSession);
        const updateNode = (id: string, updates: Partial<CanvasNode>) => {
            setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, ...updates } : n)));
        };
        if (item.apiConfig?.modelId?.startsWith('jimeng-cli-') && item.remoteTaskId) {
            try {
                const { refreshJimengCliHistory } = await import('../services/jimengCliHistory');
                await refreshJimengCliHistory(item, setHistory, setNodes, connections);
            } catch (error) { toastError(error instanceof Error ? error.message : String(error)); }
            return;
        }
        // 【增强验证】检查必要的字段
        const hasValidUrl = item.url && typeof item.url === 'string' && item.url.length > 0;
        const hasValidMjImages = item.mjImages && Array.isArray(item.mjImages) && item.mjImages.length > 0;
        const hasOriginalUrl = item.mjOriginalUrl && typeof item.mjOriginalUrl === 'string';

        // 原图解析优先级（对齐历史右键菜单 resolveHistoryItemUrl）：
        // 1) OSS 原图（_ossRemoteUrl / originalUrl，跳过列表缩略图） 2) mjOriginalUrl（未裁切的原图）
        // 3) 本地缓存磁盘原图（_assetId / taskId，避免用 preview 缩略图降质切图）
        // 4) item.url / originalUrl 兜底
        let sourceUrl: string | null = null;
        try {
            const { pickHistoryOssOriginalUrl } = await import('../utils/globalOssMaterial');
            const ossOriginal = pickHistoryOssOriginalUrl(item);
            if (ossOriginal) {
                sourceUrl = ossOriginal;
            }
        } catch {
            /* 忽略解析失败，继续按后续优先级 */
        }
        if (!sourceUrl) {
            sourceUrl = hasOriginalUrl && item.mjOriginalUrl ? item.mjOriginalUrl : null;
        }
        if (!sourceUrl) {
            try {
                const { isCanvasLocalCacheMode } = await import('../utils/canvasStorageMode');
                if (isCanvasLocalCacheMode()) {
                    const { assetStore } = await import('../utils/assetStore');
                    await assetStore.init();
                    const candidates = [
                        String(item._assetId || '').trim(),
                        String(item.id || '').trim(),
                    ].filter(Boolean);
                    for (const cid of candidates) {
                        try {
                            const localUrl = await assetStore.getAssetUrl(cid);
                            if (localUrl) {
                                sourceUrl = localUrl;
                                break;
                            }
                        } catch {
                            /* 尝试下一个 */
                        }
                    }
                }
            } catch {
                /* 忽略 */
            }
        }
        if (!sourceUrl) {
            sourceUrl = hasValidUrl ? item.url : null;
        }
        if (!sourceUrl) {
            const originalUrl = String(item.originalUrl || '').trim();
            if (originalUrl) sourceUrl = originalUrl;
        }

        if (!sourceUrl) {
            console.warn('[handleRefreshMjImage] 无效的MJ图片项：缺少有效的URL', {
                id: item.id,
                hasUrl: hasValidUrl,
                hasMjImages: hasValidMjImages,
                hasOriginalUrl: hasOriginalUrl,
                url: item.url?.substring(0, 50),
                mjOriginalUrl: item.mjOriginalUrl?.substring(0, 50),
            });
            toastError('无法刷新：缺少原始图片URL');
            return;
        }

        // 显示加载提示
        const loadingToastId = toastLoading('正在重新裁切MJ图片...');

        try {
            console.log('[handleRefreshMjImage] 开始重新裁切MJ图片:', {
                id: item.id,
                sourceUrl: sourceUrl.substring(0, 50),
                existingMjImages: hasValidMjImages ? item.mjImages!.length : 0,
            });

            let urlToSplit = sourceUrl;
            let revokeBlob = false;
            let splitImages: { url: string; width?: number; height?: number }[] | null = null;
            let mjSplitBatchId = `mj_${item.id}_${Date.now()}`;
            let historySplitUrls: string[] = [];
            let mjSplitAssetIds: string[] = [];

            // 本地缓存：优先 Rust/ffmpeg 磁盘直切，避免整图进 JS
            try {
                const { isCanvasLocalCacheMode } = await import('../utils/canvasStorageMode');
                const { isGlobalOssUploadEnabled } = await import('../utils/globalOssMaterial');
                if (isCanvasLocalCacheMode() && !isGlobalOssUploadEnabled()) {
                    const { trySplitMj2x2ViaLocalNative } = await import(
                        '../utils/genBatchOutputInputImages'
                    );
                    const native = await trySplitMj2x2ViaLocalNative({
                        compositeAssetId: String(item.id || '').trim(),
                        compositeRemoteUrl: sourceUrl,
                        mjSplitBatchId,
                        preferFfmpeg: true,
                    });
                    if (native) {
                        historySplitUrls = native.historySplitUrls;
                        mjSplitAssetIds = native.mjSplitAssetIds;
                        splitImages = historySplitUrls.map((url) => ({ url }));
                    }
                }
            } catch (e) {
                console.warn('[handleRefreshMjImage] native split 跳过:', e);
            }

            if (!splitImages) {
            if (
                typeof window !== 'undefined' &&
                ('__TAURI__' in window || '__TAURI_INTERNALS__' in window) &&
                (sourceUrl.startsWith('http://') || sourceUrl.startsWith('https://'))
            ) {
                try {
                    const { downloadWithFallback } = await import('../utils/tauriDownloader');
                    const blob = await downloadWithFallback(sourceUrl, 60000);
                    urlToSplit = URL.createObjectURL(blob);
                    revokeBlob = true;
                } catch (e) {
                    console.warn('[handleRefreshMjImage] Tauri 下载原图失败，使用原 URL:', e);
                }
            }
            try {
                const { split2x2Image } = await import('../utils/helpers');
                splitImages = await split2x2Image(urlToSplit);
            } finally {
                if (revokeBlob && urlToSplit.startsWith('blob:')) URL.revokeObjectURL(urlToSplit);
                revokeBlob = false;
            }
            }

            try {
                if (!splitImages || splitImages.length === 0) {
                    throw new Error('裁切失败：未生成任何图片');
                }

                console.log('[handleRefreshMjImage] 裁切成功，共', splitImages.length, '张图片');

                const { assetStore } = await import('../utils/assetStore');
                await assetStore.init();

                let persistedUrls: string[] = historySplitUrls;
                let mjAssetIds: string[] = mjSplitAssetIds;

                if (
                    !(
                        persistedUrls.length === splitImages.length &&
                        mjAssetIds.length === splitImages.length
                    )
                ) {
                    mjSplitBatchId = `mj_${item.id}_${Date.now()}`;
                    persistedUrls = await Promise.all(
                        splitImages.map(async (img, index) => {
                            const assetId = `${mjSplitBatchId}_split_${index}`;
                            try {
                                if (img.url && img.url.startsWith('blob:')) {
                                    const resp = await fetch(img.url);
                                    if (resp.ok) {
                                        const blob = await resp.blob();
                                        await assetStore.saveBlobAsset(assetId, blob, sourceUrl);
                                        try {
                                            const { persistHistoryListThumbnailLocal } = await import(
                                                '../utils/globalOssMaterial'
                                            );
                                            await persistHistoryListThumbnailLocal(assetId, blob, {
                                                forceReplace: true,
                                            });
                                        } catch (thumbErr) {
                                            console.warn(
                                                `[handleRefreshMjImage] ⚠️ 保存切片缩略图失败 ${assetId}:`,
                                                thumbErr,
                                            );
                                        }
                                        console.log(
                                            `[handleRefreshMjImage] ✅ 切片 ${index} 已保存到 assetStore: ${assetId}`,
                                        );
                                        const cachedUrl = await assetStore.getAssetUrl(assetId);
                                        if (cachedUrl) return cachedUrl;
                                    }
                                }
                            } catch (err) {
                                console.warn(`[handleRefreshMjImage] ⚠️ 保存切片 ${index} 失败:`, err);
                            }
                            return img.url;
                        }),
                    );
                    mjAssetIds = splitImages.map((_, i) => `${mjSplitBatchId}_split_${i}`);
                }

                // 更新历史记录（使用持久化 URL 和 assetId），并强制写入 SQLite
                setHistory((prev) => {
                    const next = prev.map((h) =>
                        h.id === item.id
                            ? {
                                  ...h,
                                  url: persistedUrls[0],
                                  mjImages: persistedUrls,
                                  mjThumbnails: persistedUrls,
                                  _mjAssetIds: mjAssetIds,
                                  _assetId: mjAssetIds[0] || h._assetId,
                                  selectedMjImageIndex: 0,
                                  mjNeedsSplit: false, // 标记已完成裁切
                                  mjOriginalUrl: sourceUrl, // 保存原始URL以便再次刷新
                              }
                            : h,
                    );
                    void import('../utils/historyPersistence')
                        .then(({ persistHistoryToStorage }) =>
                            persistHistoryToStorage(next, { force: true }),
                        )
                        .catch((err) => {
                            console.warn('[handleRefreshMjImage] 写入 SQLite 失败:', err);
                        });
                    return next;
                });

                // 查找连接的源绘画节点 / 预览节点并更新
                const sourceNodeId = item.sourceNodeId;
                const sourceNode = sourceNodeId
                    ? nodes.find((n) => n.id === sourceNodeId)
                    : undefined;

                if (
                    sourceNode &&
                    shouldUseMjSplitSideOutput(sourceNode) &&
                    (await applyMjSplitSideOutput({
                        sourceNode,
                        splitDisplayUrls: persistedUrls,
                        splitAssetIds: mjAssetIds,
                        ossIdPrefix: mjSplitBatchId,
                        nodes,
                        setNodes,
                        updateNode,
                        generateId,
                    }))
                ) {
                    /* 右侧 4 张 input-image 已同步 */
                } else {
                    const connectedPreviewNodes = sourceNodeId
                        ? nodes.filter(
                              (node) =>
                                  node.type === 'preview' &&
                                  connections.some(
                                      (conn) => conn.from === sourceNodeId && conn.to === node.id,
                                  ),
                          )
                        : [];

                    if (connectedPreviewNodes.length > 0) {
                        console.log('[handleRefreshMjImage] 找到', connectedPreviewNodes.length, '个连接的预览节点');
                        console.log(
                            '[handleRefreshMjImage] 预览节点IDs:',
                            connectedPreviewNodes.map((n) => n.id),
                        );
                        setNodes((prev) =>
                            prev.map((node) => {
                                if (connectedPreviewNodes.some((pn) => pn.id === node.id)) {
                                    console.log('[handleRefreshMjImage] 更新预览节点:', node.id);
                                    return {
                                        ...node,
                                        content: persistedUrls[0],
                                        previewMjImages: persistedUrls,
                                        selectedPreviewImage: persistedUrls[0],
                                    };
                                }
                                return node;
                            }),
                        );
                    } else {
                        console.log('[handleRefreshMjImage] 未找到连接的预览节点', {
                            sourceNodeId,
                            hasSourceNodeId: !!sourceNodeId,
                            totalNodes: nodes.length,
                            previewNodes: nodes.filter((n) => n.type === 'preview').length,
                            connections: connections.length,
                        });
                    }
                }

                console.log('[handleRefreshMjImage] MJ图片刷新完成');
                updateToast(loadingToastId, { type: 'success', message: '刷新成功' });
            } finally {
                if (revokeBlob && urlToSplit.startsWith('blob:')) URL.revokeObjectURL(urlToSplit);
            }
        } catch (error) {
            console.error('[handleRefreshMjImage] 刷新失败:', error);
            const errorMsg = error instanceof Error ? error.message : '未知错误';
            updateToast(loadingToastId, { type: 'error', message: `刷新失败: ${errorMsg}` });
        }
    }, [setHistory, nodes, connections, commitSetNodes, generateId, toastError, toastLoading, updateToast, documentSession]);
}
