/**
 * Tauri 分类导入 Hook
 * 支持从文件夹结构导入项目和资源
 * 【快路径】对齐项目管理引用式打开：导出 assets/ → 本地缓存目录 fs::copy + registerExistingAsset
 * → convertFileSrc；不经 WebView 堆读入全部 Blob / IDB。
 */

import { useCallback, useRef, useMemo, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { CanvasNode, Connection } from '../types';
import { hydrateProjectData, containsBase64Media } from '../utils/blobSerialization';
import { getDisplayProjectName, createThumbnailBlobForPreview } from '../utils/helpers';
import { localCacheManager } from './useCacheDirectory';
import { assetStore } from '../utils/assetStore';
import { inferMimeFromPath } from '../utils/tauriBinaryIpc';
import { prepareFolderImport } from '../app/projectLifecycle/prepareFolderImport';
import { createImportObjectUrlSession, type ImportObjectUrlSession } from '../app/projectLifecycle/importObjectUrlSession';
import { createProjectImportRequests, IMPORT_CANCELLED_MESSAGE, StaleProjectImport, isProjectImportAborted } from '../app/projectLifecycle/projectImportRequest';
import type { UseProjectIOParams } from './useProjectIO';

function joinImportPath(base: string, ...parts: string[]): string {
    const sep = base.includes('\\') ? '\\' : '/';
    const normalized = base.replace(/[\\/]+$/, '');
    return [normalized, ...parts].join(sep);
}

function importSubdirForAsset(assetId: string, fileName: string): string {
    if (assetId.startsWith('preview_') || assetId.startsWith('thumb_')) return 'thumbnails';
    const mime = inferMimeFromPath(fileName);
    if (mime.startsWith('video/')) return 'videos';
    if (mime.startsWith('audio/')) return 'audio';
    return 'images';
}

/** 取消令牌类 */
class CancellationToken {
    private _cancelled = false;
    constructor(private current: () => boolean) {}

    cancel() {
        this._cancelled = true;
    }

    get isCancelled() {
        return this._cancelled;
    }

    throwIfCancelled() {
        if (this._cancelled || !this.current()) {
            throw new Error(IMPORT_CANCELLED_MESSAGE);
        }
    }
}

interface UseTauriCategorizedImportParams {
    importDocument: UseProjectIOParams['importDocument'];
}
export const useTauriCategorizedImport = ({ importDocument }: UseTauriCategorizedImportParams) => {
    const requests = useMemo(() => createProjectImportRequests(importDocument.session), [importDocument.session]);
    const cancellationTokenRef = useRef<CancellationToken | null>(null);
    const objectUrlsRef = useRef<ImportObjectUrlSession | null>(null);
    useEffect(() => () => { requests.cancel(); objectUrlsRef.current?.dispose(); }, [requests]);

    /**
     * 取消当前导入操作
     */
    const cancelImport = useCallback(() => {
        requests.cancel();
        objectUrlsRef.current?.dispose();
        if (cancellationTokenRef.current) {
            cancellationTokenRef.current.cancel();
            console.log('[useTauriCategorizedImport] 用户取消导入');
        }
    }, [requests]);

    /**
     * 从 Tauri 容器格式导入
     */
    const importFromTauriContainer = useCallback(
        async (folderPath: string, reportProgress?: (progress: number, message: string) => void, request = requests.begin()) => {
            const onProgress = (progress: number, message: string) => { if (request.isCurrent()) reportProgress?.(progress, message); };
            // 创建新的取消令牌
            cancellationTokenRef.current?.cancel();
            objectUrlsRef.current?.dispose();
            const cancellationToken = new CancellationToken(request.isCurrent);
            const objectUrls = createImportObjectUrlSession();
            cancellationTokenRef.current = cancellationToken;
            objectUrlsRef.current = objectUrls;

            try {
                cancellationToken.throwIfCancelled();
                onProgress?.(10, '正在读取项目文件...');

                // 使用 stream_assets 避免大 JSON 内联 base64；skipChecksum 对齐导出加速
                const result: any = await invoke('import_categorized_project', {
                    path: folderPath,
                    streamAssets: true,
                    skipChecksum: true,
                });

                cancellationToken.throwIfCancelled();
                onProgress?.(50, '正在处理资源文件...');

                let importedData = result.data || result;
                console.log('[Import] 读取到画布批注/涂鸦计数:', {
                    canvasTextBoxes: Array.isArray((importedData as any).canvasTextBoxes) ? (importedData as any).canvasTextBoxes.length : 0,
                    canvasDoodleStrokes: Array.isArray((importedData as any).canvasDoodleStrokes) ? (importedData as any).canvasDoodleStrokes.length : 0,
                });

                // 资源：优先「导出 assets → 本地缓存直拷 + convertFileSrc」（对齐项目管理打开）
                const assetFiles = result.asset_files as Array<{ id: string; fileName: string }> | undefined;
                const SMALL_PROJECT_THRESHOLD = 16;
                const LARGE_CONCURRENCY = 12;
                if (assetFiles && assetFiles.length > 0) {
                    const assetIdToDisplayUrl: Record<string, string> = {};
                    const assetsPath = joinImportPath(folderPath, 'assets');
                    const cacheAvailable = localCacheManager.isAvailable();
                    const cacheRoot = localCacheManager.getDirectoryPathTauri();
                    if (cacheAvailable) {
                        await localCacheManager.ensureManifestLoaded();
                    }

                    let usedCacheFastPath = false;
                    if (cacheAvailable && cacheRoot) {
                        try {
                            onProgress?.(52, `正在将资源直拷入本地缓存（${assetFiles.length}）...`);
                            const copyItems: Array<{ src: string; dest: string }> = [];
                            const registerMeta: Array<{
                                assetId: string;
                                relativePath: string;
                                mimeType: string;
                                absolutePath: string;
                            }> = [];

                            for (const { id: assetId, fileName } of assetFiles) {
                                cancellationToken.throwIfCancelled();
                                // 缓存已有同 id：直接复用，不重复拷贝
                                if (localCacheManager.hasAsset(assetId)) {
                                    const existing = await localCacheManager.getConvertFileSrcForAsset(assetId);
                                    if (existing) {
                                        assetIdToDisplayUrl[assetId] = existing;
                                        continue;
                                    }
                                }
                                const src = joinImportPath(assetsPath, fileName);
                                const subdir = importSubdirForAsset(assetId, fileName);
                                const relativePath = `${subdir}/${fileName}`.replace(/\\/g, '/');
                                const dest = joinImportPath(cacheRoot, subdir, fileName);
                                copyItems.push({ src, dest });
                                registerMeta.push({
                                    assetId,
                                    relativePath,
                                    mimeType: inferMimeFromPath(fileName),
                                    absolutePath: dest,
                                });
                            }

                            if (copyItems.length > 0) {
                                const COPY_BATCH = 40;
                                for (let i = 0; i < copyItems.length; i += COPY_BATCH) {
                                    cancellationToken.throwIfCancelled();
                                    const slice = copyItems.slice(i, i + COPY_BATCH);
                                    await invoke<{ succeeded: number; failures: string[] }>('copy_local_files_batch', {
                                        items: slice,
                                    });
                                    cancellationToken.throwIfCancelled();
                                    const done = Math.min(i + COPY_BATCH, copyItems.length);
                                    onProgress?.(
                                        52 + Math.floor((done / copyItems.length) * 18),
                                        `已直拷资源 ${done}/${copyItems.length}...`
                                    );
                                }
                            }

                            // size=0：跳过 register 后立刻 readAsset 生成缩略图（避免再把原图读进 JS）
                            for (const meta of registerMeta) {
                                cancellationToken.throwIfCancelled();
                                await localCacheManager.registerExistingAsset({
                                    assetId: meta.assetId,
                                    relativePath: meta.relativePath,
                                    mimeType: meta.mimeType,
                                    size: 0,
                                    absolutePath: meta.absolutePath,
                                    remoteUrl: `file://import/${encodeURIComponent(meta.relativePath)}`,
                                }, { skipFlush: true });
                                const src = await localCacheManager.getConvertFileSrcForAsset(meta.assetId);
                                if (src) assetIdToDisplayUrl[meta.assetId] = src;
                            }

                            await localCacheManager.flushManifest().catch(() => {});
                            usedCacheFastPath = Object.keys(assetIdToDisplayUrl).length > 0;
                            console.log(
                                `[Import] 本地缓存直拷快路径: ${Object.keys(assetIdToDisplayUrl).length}/${assetFiles.length}（跳过 WebView Blob/IDB）`
                            );
                        } catch (e) {
                            if (isProjectImportAborted(e)) throw e;
                            console.warn('[Import] 本地缓存直拷失败，回退 Blob 路径:', e);
                            usedCacheFastPath = false;
                        }
                    }

                    // 回退：无缓存目录或直拷失败时，按旧路径读入 Blob（仅补齐缺失 id）
                    const missingFiles = assetFiles.filter(({ id }) => !assetIdToDisplayUrl[id]);
                    if (missingFiles.length > 0) {
                        onProgress?.(70, `正在回退加载 ${missingFiles.length} 个资源...`);
                        const loadOne = async (assetId: string, fileName: string): Promise<{ assetId: string; blobUrl: string } | null> => {
                            const filePath = joinImportPath(assetsPath, fileName);
                            try {
                                const { readFileAsBlob } = await import('../utils/tauriBinaryIpc');
                                const blob = await readFileAsBlob(filePath);
                                cancellationToken.throwIfCancelled();
                                if (blob && blob.size > 0) {
                                    const subdirOverride =
                                        assetId.startsWith('preview_') || assetId.startsWith('thumb_')
                                            ? 'thumbnails'
                                            : assetId.startsWith('local_')
                                                ? 'local'
                                                : undefined;
                                    const importSource = `file://import/${encodeURIComponent(fileName)}`;
                                    await assetStore.saveBlobAsset(assetId, blob, importSource, subdirOverride, { silent: true });
                                    cancellationToken.throwIfCancelled();
                                    const persistedUrl = await assetStore.getAssetUrl(assetId);
                                    if (persistedUrl) {
                                        return { assetId, blobUrl: persistedUrl };
                                    }
                                    const blobUrl = objectUrls.create(blob);
                                    return { assetId, blobUrl };
                                }
                            } catch (err) {
                                if (isProjectImportAborted(err)) throw err;
                                console.warn(`[useTauriCategorizedImport] 读取资源失败 ${assetId}:`, err);
                            }
                            return null;
                        };

                        if (missingFiles.length <= SMALL_PROJECT_THRESHOLD) {
                            const results = await Promise.all(missingFiles.map(({ id, fileName }) => loadOne(id, fileName)));
                            results.forEach((r) => {
                                if (r) assetIdToDisplayUrl[r.assetId] = r.blobUrl;
                            });
                        } else {
                            for (let i = 0; i < missingFiles.length; i += LARGE_CONCURRENCY) {
                                cancellationToken.throwIfCancelled();
                                const chunk = missingFiles.slice(i, i + LARGE_CONCURRENCY);
                                const results = await Promise.all(chunk.map(({ id, fileName }) => loadOne(id, fileName)));
                                results.forEach((r) => {
                                    if (r) assetIdToDisplayUrl[r.assetId] = r.blobUrl;
                                });
                                const done = Math.min(i + LARGE_CONCURRENCY, missingFiles.length);
                                onProgress?.(70 + Math.floor((done / missingFiles.length) * 5), `已回退加载 ${done}/${missingFiles.length}...`);
                            }
                        }
                    }

                    // 直拷快路径：缩略图交给打开后稳态预览；仅 Blob 回退时才同步生成
                    const assetIdToThumbBlobUrl: Record<string, string> = {};
                    if (!usedCacheFastPath) {
                        const needThumbIds = new Set<string>();
                        const collectNeedThumb = (data: unknown) => {
                            if (!data || typeof data !== 'object') return;
                            if (Array.isArray(data)) {
                                data.forEach(collectNeedThumb);
                                return;
                            }
                            const rec = data as Record<string, unknown>;
                            const contentRef = rec.content ?? rec.url;
                            const thumbRef = rec.thumbnailUrl;
                            if (typeof contentRef === 'string' && contentRef.startsWith('@asset:') && typeof thumbRef === 'string' && thumbRef.startsWith('@asset:')) {
                                const cId = contentRef.slice(7);
                                const tId = thumbRef.slice(7);
                                if (cId === tId && assetIdToDisplayUrl[cId]) needThumbIds.add(cId);
                            }
                            for (const v of Object.values(rec)) collectNeedThumb(v);
                        };
                        if (importedData.nodes) collectNeedThumb(importedData.nodes);
                        if (importedData.history) collectNeedThumb(importedData.history);
                        if (importedData.categories && typeof importedData.categories === 'object') {
                            Object.values(importedData.categories).forEach((cat: any) => cat?.nodes && collectNeedThumb(cat.nodes));
                        }
                        if (needThumbIds.size > 0) {
                            onProgress?.(76, `正在生成缩略图（${needThumbIds.size} 张）...`);
                            const thumbDir = joinImportPath(folderPath, 'thumbnails');
                            for (const assetId of needThumbIds) {
                                cancellationToken.throwIfCancelled();
                                try {
                                    const blobUrl = assetIdToDisplayUrl[assetId];
                                    if (!blobUrl) continue;
                                    const blob = await fetch(blobUrl).then((r) => r.blob());
                                    if (!blob.type.startsWith('image/')) continue;
                                    const thumbBlob = await createThumbnailBlobForPreview(blob);
                                    if (!thumbBlob) continue;
                                    const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, '_');
                                    const thumbPath = joinImportPath(thumbDir, `thumb_${safeId}.jpg`);
                                    const { writeBlobToFile } = await import('../utils/tauriBinaryIpc');
                                    await writeBlobToFile(thumbPath, thumbBlob);
                                    assetIdToThumbBlobUrl[assetId] = objectUrls.create(thumbBlob);
                                } catch (e) {
                                    console.warn('[useTauriCategorizedImport] 生成缩略图失败:', assetId, e);
                                }
                            }
                        }
                    }

                    // 递归替换 @asset:xxx 为 convertFileSrc / blob URL
                    const replaceAssetRefs = (obj: unknown, parentKey?: string): unknown => {
                        if (typeof obj === 'string' && obj.startsWith('@asset:')) {
                            const refId = obj.slice(7);
                            if (parentKey === 'thumbnailUrl' && assetIdToThumbBlobUrl[refId]) {
                                return assetIdToThumbBlobUrl[refId];
                            }
                            return assetIdToDisplayUrl[refId] ?? obj;
                        }
                        if (Array.isArray(obj)) return obj.map((item) => replaceAssetRefs(item, undefined));
                        if (obj && typeof obj === 'object') {
                            const out: Record<string, unknown> = {};
                            for (const [k, v] of Object.entries(obj)) {
                                out[k] = replaceAssetRefs(v, k);
                            }
                            return out;
                        }
                        return obj;
                    };
                    importedData = replaceAssetRefs(importedData, undefined) as typeof importedData;

                    const resolveAssetIdToUrl = (id: string | undefined | null): string | null => {
                        if (!id || typeof id !== 'string') return null;
                        return assetIdToDisplayUrl[id] ?? null;
                    };
                    const stripDeadBlobsInSettings = (n: any) => {
                        if (!n || typeof n !== 'object' || !n.settings || typeof n.settings !== 'object') return;
                        const dataUrlToBlobUrl = (dataUrl: unknown): string | null => {
                            if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
                            try {
                                const comma = dataUrl.indexOf(',');
                                if (comma <= 0) return null;
                                const meta = dataUrl.slice(5, comma);
                                const mime = meta.split(';')[0] || 'application/octet-stream';
                                const isBase64 = meta.includes(';base64');
                                const payload = dataUrl.slice(comma + 1);
                                let bytes: Uint8Array;
                                if (isBase64) {
                                    const bin = atob(payload);
                                    bytes = new Uint8Array(bin.length);
                                    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                                } else {
                                    bytes = new TextEncoder().encode(decodeURIComponent(payload));
                                }
                                return objectUrls.create(new Blob([bytes as unknown as BlobPart], { type: mime }));
                            } catch {
                                return null;
                            }
                        };
                        const tryRebindByAssetId = (rec: Record<string, unknown>): boolean => {
                            const idCandidates = [rec.assetId, rec.id]
                                .map((value) => (typeof value === 'string' ? value.trim() : ''))
                                .filter(Boolean);
                            let fullUrl: string | null = null;
                            let thumbUrl: string | null = null;
                            for (const aid of idCandidates) {
                                fullUrl = assetIdToDisplayUrl[aid] ?? null;
                                if (!fullUrl) continue;
                                thumbUrl = assetIdToThumbBlobUrl[aid] ?? fullUrl;
                                if (typeof rec.assetId !== 'string' || !rec.assetId.trim()) rec.assetId = aid;
                                break;
                            }
                            if (!fullUrl) {
                                fullUrl = dataUrlToBlobUrl(rec.dataUrl) || null;
                                thumbUrl = thumbUrl || fullUrl;
                            }
                            if (!fullUrl) return false;
                            if (typeof rec.url === 'string' && rec.url.startsWith('blob:')) rec.url = fullUrl;
                            if (typeof rec.thumbUrl === 'string' && rec.thumbUrl.startsWith('blob:')) rec.thumbUrl = thumbUrl as string;
                            if (typeof rec.fullUrl === 'string' && rec.fullUrl.startsWith('blob:')) rec.fullUrl = fullUrl;
                            if (typeof rec.content === 'string' && rec.content.startsWith('blob:')) rec.content = fullUrl;
                            return true;
                        };
                        const walk = (o: unknown): unknown => {
                            if (typeof o === 'string') return o.startsWith('blob:') ? '' : o;
                            if (Array.isArray(o)) {
                                for (let i = 0; i < o.length; i++) o[i] = walk(o[i]);
                                return o;
                            }
                            if (o && typeof o === 'object') {
                                const rec = o as Record<string, unknown>;
                                tryRebindByAssetId(rec);
                                for (const k of Object.keys(rec)) rec[k] = walk(rec[k]);
                                return rec;
                            }
                            return o;
                        };
                        n.settings = walk(n.settings);
                        const settings = n.settings as Record<string, unknown>;
                        const cId = settings._contentAssetId;
                        const aId = settings._assetId;
                        const localId = settings._localCacheAssetId;
                        const candidate =
                            resolveAssetIdToUrl(typeof cId === 'string' ? cId : null) ||
                            resolveAssetIdToUrl(typeof aId === 'string' ? aId : null) ||
                            resolveAssetIdToUrl(typeof localId === 'string' ? localId : null);
                        if (candidate) settings._blobUrl = candidate;
                    };
                    if (Array.isArray((importedData as any).nodes)) {
                        for (const n of (importedData as any).nodes) stripDeadBlobsInSettings(n);
                    }
                    if ((importedData as any).categories && typeof (importedData as any).categories === 'object') {
                        for (const cat of Object.values((importedData as any).categories)) {
                            const arr = (cat as any)?.nodes;
                            if (Array.isArray(arr)) for (const n of arr) stripDeadBlobsInSettings(n);
                        }
                    }
                }

                // 提取所有节点
                const allNodes: CanvasNode[] = [];
                const allConnections: Connection[] = [];
                const allHistory: any[] = [];
                const allGroups: any[] = []; // 【新增】提取所有分组

                // 处理 nodes 数组（直接导出格式）
                if (importedData.nodes && Array.isArray(importedData.nodes)) {
                    allNodes.push(...importedData.nodes);
                }

                // 处理 connections 数组（直接导出格式）
                if (importedData.connections && Array.isArray(importedData.connections)) {
                    allConnections.push(...importedData.connections);
                }

                // 处理 allConnections（新格式中的所有连接）
                if (importedData.allConnections && Array.isArray(importedData.allConnections)) {
                    allConnections.push(...importedData.allConnections);
                }

                // 【新增】处理 history 数组
                if (importedData.history && Array.isArray(importedData.history)) {
                    allHistory.push(...importedData.history);
                }

                // 【新增】处理 groups 数组
                if (importedData.groups && Array.isArray(importedData.groups)) {
                    allGroups.push(...importedData.groups);
                }

                // 如果是分类结构，需要展平
                if (importedData.categories && typeof importedData.categories === 'object') {
                    Object.entries(importedData.categories).forEach(([categoryName, categoryData]: [string, any]) => {
                        if (categoryData.nodes && Array.isArray(categoryData.nodes)) {
                            allNodes.push(...categoryData.nodes);
                        }
                        if (categoryData.connections && Array.isArray(categoryData.connections)) {
                            allConnections.push(...categoryData.connections);
                        }
                    });
                }

                onProgress?.(80, `已导入 ${allNodes.length} 个节点...`);

                cancellationToken.throwIfCancelled();

                // 去重
                const nodeMap = new Map<string, CanvasNode>();
                allNodes.forEach(node => {
                    if (!nodeMap.has(node.id)) {
                        nodeMap.set(node.id, node);
                    }
                });

                const connectionSet = new Set<string>();
                const uniqueConnections: Connection[] = [];
                allConnections.forEach(conn => {
                    const key = `${conn.from}-${conn.to}-${conn.inputType || 'default'}`;
                    if (!connectionSet.has(key)) {
                        connectionSet.add(key);
                        uniqueConnections.push(conn);
                    }
                });

                // 【关键修复】检查是否包含 Base64 媒体数据，需要转换为 Blob URL
                const projectDataToHydrate = {
                    nodes: Array.from(nodeMap.values()),
                    connections: uniqueConnections,
                    history: allHistory,
                    groups: allGroups
                };

                const prepared = await prepareFolderImport(projectDataToHydrate, importedData, {
                    assertCurrent: () => cancellationToken.throwIfCancelled(),
                    hasBase64: containsBase64Media, hydrate: (value) => hydrateProjectData(value, 10, objectUrls.create),
                    finalizeNodes: async nodes => {
                        try {
                            const { applyStableLocalPreviewHints } = await import('../utils/projectLocalRefPersist');
                            return await applyStableLocalPreviewHints(nodes, 8);
                        } catch { return nodes; }
                    },
                    progress: onProgress,
                });
                cancellationToken.throwIfCancelled();
                onProgress?.(95, '正在更新项目...');
                importDocument.commit(prepared);
                objectUrls.adopt();
                request.adoptCommittedDocument();

                onProgress?.(100, '导入完成！');

                console.log('[useTauriCategorizedImport] 导入成功:', {
                    nodes: nodeMap.size,
                    connections: uniqueConnections.length,
                    history: allHistory.length,
                    groups: allGroups.length, // 【新增】显示分组数量
                });

                return {
                    success: true,
                    nodeCount: nodeMap.size,
                    connectionCount: uniqueConnections.length,
                    historyCount: allHistory.length,
                    groupCount: allGroups.length, // 【新增】返回分组数量
                };
            } catch (error) {
                if (isProjectImportAborted(error)) {
                    console.log('[useTauriCategorizedImport] 导入已取消');
                    return {
                        success: false,
                        message: '导入已取消',
                        cancelled: true,
                    };
                }
                console.error('[useTauriCategorizedImport] 导入失败:', error);
                throw error;
            } finally {
                objectUrls.dispose();
                if (cancellationTokenRef.current === cancellationToken) cancellationTokenRef.current = null;
                if (objectUrlsRef.current === objectUrls) objectUrlsRef.current = null;
            }
        },
        [importDocument, requests]
    );

    /**
     * 打开文件夹选择器导入
     */
    const importFromTauriFolder = useCallback(async (reportProgress?: (progress: number, message: string) => void) => {
        const request = requests.begin();
        const onProgress = (progress: number, message: string) => { if (request.isCurrent()) reportProgress?.(progress, message); };
        try {
            const { open } = await import('@tauri-apps/plugin-dialog');

            onProgress?.(5, '打开文件夹选择器...');

            const selected = await open({
                directory: true,
                multiple: false,
                title: '选择导出的项目文件夹',
            });

            request.assertCurrent();
            if (!selected) {
                console.log('[useTauriCategorizedImport] 用户取消选择');
                return null;
            }

            const folderPath = Array.isArray(selected) ? selected[0] : selected;

            if (!folderPath) {
                console.log('[useTauriCategorizedImport] 无效的文件夹路径');
                return null;
            }

            console.log('[useTauriCategorizedImport] 选择的文件夹:', folderPath);

            return await importFromTauriContainer(folderPath, onProgress, request);
        } catch (error) {
            if (error instanceof StaleProjectImport || !request.isCurrent()) return null;
            console.error('[useTauriCategorizedImport] 文件夹选择失败:', error);
            throw error;
        }
    }, [importFromTauriContainer, requests]);

    return {
        importFromTauriContainer,
        importFromTauriFolder,
        cancelImport,
    };
};
