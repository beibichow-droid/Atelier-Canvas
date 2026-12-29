/**
 * Tauri 分类导出 Hook
 * 支持导出为文件夹结构,包含 JSON 和资源文件
 * 【快路径】对齐项目管理引用式保存：本地缓存命中只传 sourcePath → Rust/Electron fs::copy；
 * 未命中优先二进制落临时盘（不走 Base64）；交互导出默认跳过全量 checksum。
 */

import { useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { CanvasNode, Connection, NodeGroup } from '../types';
import { categorizeExport, type ExportCategoryMode } from '../utils/categorizedExport';
import { localCacheManager } from './useCacheDirectory';
import { assetStore } from '../utils/assetStore';

/** 路径拼接（与 useCacheDirectory 一致，避免循环依赖） */
function joinPath(base: string, ...parts: string[]): string {
    const normalized = base.replace(/\\/g, '/').replace(/\/+$/, '');
    return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

/** 判断是否为绝对路径（含 Windows 盘符） */
function isAbsolutePath(p: string): boolean {
    if (!p || typeof p !== 'string') return false;
    if (p.startsWith('/')) return true;
    if (/^[a-zA-Z]:[\\/]/.test(p)) return true;
    return false;
}

/** 为 URL 生成稳定且较短的 assetId（用于仅存 URL 的视频/图片兜底导出） */
function makeUrlAssetId(prefix: string, url: string): string {
    try {
        const raw = btoa(unescape(encodeURIComponent(url))).replace(/[^a-zA-Z0-9]/g, '_');
        return `${prefix}_${raw.slice(0, 48)}`;
    } catch {
        return `${prefix}_${Date.now()}`;
    }
}

/** 从 content_ref:xxx 提取内容 ID（避免直接依赖 contentStore） */
function extractContentIdFromRef(ref: unknown): string | null {
    if (typeof ref !== 'string') return null;
    const prefix = 'content_ref:';
    if (!ref.startsWith(prefix)) return null;
    const id = ref.slice(prefix.length).trim();
    return id || null;
}

/** false：manifest 无条目或 dev 仅 IDB 时仍可从 assetStore / 内联 URL 导出（与浏览器一致） */
const LOCAL_CACHE_ONLY = false;

type ExportAsset = {
    type: string;
    filename: string;
    /** 仅兼容极端旧路径；优先 sourcePath，避免 Base64 进 WebView 堆。 */
    data?: string;
    /** 本地缓存 / 临时落盘路径，交给原生层直接复制。 */
    sourcePath?: string;
    /** true = 导出临时文件，复制后删除；本地缓存源必须为 false。 */
    deleteAfterCopy?: boolean;
};

function mimeToExportType(mime: string, assetId?: string): string {
    if (assetId?.startsWith('preview_') || assetId?.startsWith('thumb_')) return 'thumbnail';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    return 'image';
}

/** 将 Blob 以二进制写入导出临时目录，返回可 fs::copy 的路径（避免 Base64）。 */
async function writeExportTempFromBlob(assetId: string, blob: Blob, tempDir: string): Promise<string | null> {
    try {
        const { writeBlobToFile } = await import('../utils/tauriBinaryIpc');
        const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, '_');
        const filePath = `${tempDir.replace(/\\/g, '/')}/${safeId}.bin`;
        await writeBlobToFile(filePath, blob);
        return filePath;
    } catch (e) {
        console.warn('[Export] 临时资源写盘失败:', assetId, e);
        return null;
    }
}

/** 轻量剥离 settings 内死链 blob:（structuredClone，避免 JSON.stringify 深拷贝开销） */
function cloneSettingsStripDeadBlobs<T extends Record<string, unknown>>(settings: T): T {
    let cloned: T;
    try {
        cloned = typeof structuredClone === 'function'
            ? structuredClone(settings)
            : (JSON.parse(JSON.stringify(settings)) as T);
    } catch {
        return settings;
    }
    const walk = (o: unknown, depth: number): void => {
        if (depth > 20 || o == null) return;
        if (Array.isArray(o)) {
            for (let i = 0; i < o.length; i++) {
                if (typeof o[i] === 'string' && (o[i] as string).startsWith('blob:')) o[i] = '';
                else if (o[i] && typeof o[i] === 'object') walk(o[i], depth + 1);
            }
            return;
        }
        if (typeof o === 'object') {
            const rec = o as Record<string, unknown>;
            for (const k of Object.keys(rec)) {
                const v = rec[k];
                if (typeof v === 'string' && v.startsWith('blob:')) rec[k] = '';
                else if (v && typeof v === 'object') walk(v, depth + 1);
            }
        }
    };
    walk(cloned, 0);
    return cloned;
}

interface UseTauriCategorizedExportParams {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
}

/**
 * 取消令牌类
 */
class CancellationToken {
    private _cancelled = false;

    cancel() {
        this._cancelled = true;
    }

    get isCancelled() {
        return this._cancelled;
    }

    throwIfCancelled() {
        if (this._cancelled) {
            throw new Error('操作已取消');
        }
    }
}

interface UseTauriCategorizedExportParams {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
    canvasTextBoxes?: any[];
    canvasDoodleStrokes?: any[];
    history?: any[];
    selectedNodeIds?: Set<string>;
    chatSessions?: any[];
}

/**
 * 调试函数：打印所有节点的内容信息
 */
export function debugPrintNodeContents(nodes: CanvasNode[]) {
    console.log('=== Node Contents Debug ===');
    nodes.forEach((node, index) => {
        console.log(`Node ${index} (${node.id}):`, {
            type: node.type,
            nodeName: node.nodeName,
            content: node.content ? `${node.content.substring(0, 100)}...` : 'undefined',
            thumbnailUrl: node.thumbnailUrl ? `${node.thumbnailUrl.substring(0, 100)}...` : 'undefined',
            videoPosterUrl: node.videoPosterUrl ? `${node.videoPosterUrl.substring(0, 100)}...` : 'undefined',
            _localFilePath: node._localFilePath,
        });
    });
    console.log('=== End Debug ===');
}

/** 分块序列化大 payload，避免 JSON.stringify 导致 RangeError: Invalid string length（每个数组元素单独成块，不拼接成大字符串） */
function serializePayloadChunked(data: Record<string, unknown>): string[] {
    const chunks: string[] = [];

    const pushArrayChunked = (arr: unknown[]): void => {
        for (let i = 0; i < arr.length; i++) {
            if (i > 0) chunks.push(',');
            try {
                chunks.push(JSON.stringify(arr[i]));
            } catch (err) {
                console.error(`序列化数组元素 ${i} 失败:`, err);
                chunks.push('null');
            }
        }
    };

    try {
        chunks.push('{"version":');
        chunks.push(JSON.stringify(data.version ?? '3.0-container'));

        chunks.push(',"nodes":[');
        pushArrayChunked(Array.isArray(data.nodes) ? data.nodes : []);
        chunks.push(']');

        chunks.push(',"connections":');
        chunks.push(JSON.stringify(data.connections ?? []));

        chunks.push(',"groups":');
        chunks.push(JSON.stringify(data.groups ?? []));
        
        chunks.push(',"canvasTextBoxes":');
        chunks.push(JSON.stringify((data as any).canvasTextBoxes ?? []));
        
        chunks.push(',"canvasDoodleStrokes":');
        chunks.push(JSON.stringify((data as any).canvasDoodleStrokes ?? []));

        chunks.push(',"view":');
        chunks.push(JSON.stringify(data.view ?? { x: 0, y: 0, zoom: 1 }));

        chunks.push(',"projectName":');
        chunks.push(JSON.stringify(data.projectName ?? ''));

        chunks.push(',"history":[');
        pushArrayChunked(Array.isArray(data.history) ? data.history : []);
        chunks.push(']');

        chunks.push(',"chatSessions":[');
        pushArrayChunked(Array.isArray((data as any).chatSessions) ? (data as any).chatSessions : []);
        chunks.push(']');

        chunks.push(',"timestamp":');
        chunks.push(JSON.stringify(data.timestamp ?? new Date().toISOString()));

        if (data._categorization != null) {
            chunks.push(',"_categorization":');
            chunks.push(JSON.stringify(data._categorization));
        }

        chunks.push('}');
    } catch (err) {
        console.error('分块序列化失败:', err);
        throw new Error('数据序列化失败，请尝试减少画布内容或历史记录');
    }

    return chunks;
}

export const useTauriCategorizedExport = ({
    nodes,
    connections,
    groups,
    canvasTextBoxes = [],
    canvasDoodleStrokes = [],
    history = [],
    selectedNodeIds,
    chatSessions = [],
}: UseTauriCategorizedExportParams) => {
    const cancellationTokenRef = useRef<CancellationToken | null>(null);

    /**
     * 取消当前导出操作
     */
    const cancelExport = useCallback(() => {
        if (cancellationTokenRef.current) {
            cancellationTokenRef.current.cancel();
            console.log('[useTauriCategorizedExport] 用户取消导出');
        }
    }, []);

    /**
     * 导出为 Tauri 容器格式（文件夹结构）
     * @param options.canvasOnly 为 true 时仅导出当前画布（工作流 + 画布上的素材），不包含历史记录
     */
    const exportToTauriContainer = useCallback(
        async (
            mode: ExportCategoryMode,
            projectName: string,
            onProgress?: (progress: number, message: string) => void,
            options?: {
                canvasOnly?: boolean;
                assetsFilter?: 'all' | 'images-only' | 'none';
                exportSelectionOnly?: boolean;
                /** 默认 true：跳过 assets 全量 SHA-256，接近项目管理保存速度 */
                skipChecksum?: boolean;
            }
        ) => {
            // 创建新的取消令牌
            const cancellationToken = new CancellationToken();
            cancellationTokenRef.current = cancellationToken;

            try {
                cancellationToken.throwIfCancelled();
                onProgress?.(10, '准备导出数据...');

                // 若为「仅导出选中」且当前有选中节点，则只导出选中节点及其之间的连线。
                // 兜底：先校验选中 ID 是否仍存在于当前 nodes，避免因失效选中导致导出结果无节点。
                let selectionIds: Set<string> | null = null;
                if (options?.exportSelectionOnly && selectedNodeIds && selectedNodeIds.size > 0) {
                    const validNodeIds = new Set(nodes.map((n) => n.id));
                    const validSelectionIds = new Set<string>();
                    selectedNodeIds.forEach((id) => {
                        if (validNodeIds.has(id)) validSelectionIds.add(id);
                    });
                    if (validSelectionIds.size > 0) {
                        selectionIds = validSelectionIds;
                    } else {
                        console.warn('[Export] 仅导出选中开启，但当前选中节点已失效，自动回退为导出全部画布');
                    }
                }
                const nodesToExport = selectionIds
                    ? nodes.filter(n => selectionIds.has(n.id))
                    : nodes;
                const connectionsToExport = selectionIds
                    ? connections.filter(c => selectionIds.has(c.from) && selectionIds.has(c.to))
                    : connections;
                // 仅导出选中时，只保留「至少包含一个选中节点」的分组
                const groupsToExport = selectionIds && groups.length > 0
                    ? groups.filter(g => g.nodeIds.some(id => selectionIds.has(id)))
                    : groups;

                if (selectionIds && nodesToExport.length === 0) {
                    throw new Error('当前没有选中任何节点，请先框选或点选要导出的节点');
                }

                if (selectionIds) {
                    console.log(`[Export] 导出范围: 选中 ${nodesToExport.length} 个节点, ${connectionsToExport.length} 条连线`);
                } else {
                    console.log(`[Export] 导出范围: 全部画布 (${nodesToExport.length} 个节点, ${connectionsToExport.length} 条连线)`);
                }

                // 分类导出（基于要导出的节点与连线）
                const result = categorizeExport(nodesToExport, connectionsToExport, groupsToExport, {
                    mode,
                    includeAssets: true,
                });

                cancellationToken.throwIfCancelled();
                onProgress?.(30, '正在提取资源文件...');

                // 本地缓存命中时保留源路径，Rust 端直接复制，避免 Base64 编解码和额外 IPC 往返。
                // 缓存缺失的旧数据仍沿用 data URL 兜底，保证既有项目兼容。
                const assets: Record<string, ExportAsset> = {};
                const nodeMap = new Map<string, CanvasNode>();
                const canvasOnly = options?.canvasOnly === true;
                const assetsFilter = options?.assetsFilter ?? 'all';

                const totalNodes = Object.values(result.structure).reduce((s, c) => s + c.nodes.length, 0);
                const totalHistory = (!canvasOnly && history && Array.isArray(history)) ? history.length : 0;
                const totalSteps = Math.max(1, totalHistory + totalNodes);
                let stepIndex = 0;
                const updateExtractProgress = () => {
                    stepIndex += 1;
                    const pct = 30 + Math.floor((20 * stepIndex) / totalSteps);
                    onProgress?.(pct, `正在提取资源文件... (${stepIndex}/${totalSteps})`);
                };

                // 对齐项目管理：先 flush 挂起写入，保证 manifest 路径可直拷
                await localCacheManager.ensureManifestLoaded();
                try {
                    await localCacheManager.flushPendingAssets();
                    await localCacheManager.flushManifest();
                } catch (e) {
                    console.warn('[Export] flush 本地缓存失败（继续导出）:', e);
                }
                const cacheRoot = localCacheManager.getDirectoryPathTauri();
                const manifest = localCacheManager.getManifest();
                const skipChecksum = options?.skipChecksum !== false;
                // 未命中缓存时用于二进制临时落盘（全程避免 Base64）
                let exportTempDir: string | null = null;
                const ensureExportTempDir = async (): Promise<string> => {
                    if (exportTempDir) return exportTempDir;
                    exportTempDir = await invoke<string>('get_export_temp_dir');
                    return exportTempDir;
                };

                // 建立 remoteUrl -> assetId 的索引（用于仅保存 URL 的视频/图片反查到本地缓存文件）
                const remoteUrlToAssetId = new Map<string, string>();
                if (manifest && (manifest as any).assets) {
                    for (const [aid, entry] of Object.entries((manifest as any).assets as Record<string, any>)) {
                        const ru = entry?.remoteUrl;
                        if (typeof ru === 'string' && ru) remoteUrlToAssetId.set(ru, aid);
                    }
                }

                // 1) 收集资源：严格「一张原图 + 一张对应缩略图」，以本地缓存为主，避免错图/重复
                const referencedIds = new Set<string>();
                const addId = (id: unknown) => {
                    if (typeof id === 'string' && id.trim()) referencedIds.add(id);
                };
                const addIdByUrl = (url: unknown) => {
                    if (typeof url !== 'string' || !url) return;
                    if (!(url.startsWith('http://') || url.startsWith('https://'))) return;
                    const aid = remoteUrlToAssetId.get(url);
                    if (aid) addId(aid);
                };
                const resolveCacheAssetIdByUrl = (url: unknown): string | undefined => {
                    if (typeof url !== 'string' || !url) return undefined;
                    if (!(url.startsWith('http://') || url.startsWith('https://'))) return undefined;
                    return remoteUrlToAssetId.get(url);
                };

                // 仅对「主内容」id 添加 preview_<id>，保证每个原图只对应一张缩略图，避免错图
                const contentOnlyIds = new Set<string>();

                for (const node of nodesToExport) {
                    const settings = (node as any).settings || {};
                    const cid = ((node as any)._contentAssetId as string | undefined) || (settings?._assetId as string | undefined);
                    if (cid) contentOnlyIds.add(cid);
                    addId(settings?._assetId);
                    addId((node as any)._contentAssetId);
                    addId((node as any)._selectedImageAssetId);
                    addId((node as any)._selectedVideoAssetId);
                    addId((node as any)._thumbnailAssetId);
                    const mjIds = (node as any)._previewMjAssetIds as (string | undefined)[] | undefined;
                    if (mjIds) mjIds.forEach(addId);

                    // 【分镜图表拼图】收集宫格拼接后的原图/缩略图 content_ref 对应的 assetId，确保导出包含原图 + 缩略图文件
                    if (settings?._isStoryboardMosaic) {
                        const stitchedFullRef = settings._stitchedFullUrl as string | undefined;
                        const stitchedPreviewRef = settings._stitchedPreviewUrl as string | undefined;
                        const fullId = extractContentIdFromRef(stitchedFullRef);
                        const previewId = extractContentIdFromRef(stitchedPreviewRef);
                        if (fullId) {
                            contentOnlyIds.add(fullId);
                            addId(fullId);
                        }
                        if (previewId) {
                            addId(previewId);
                        }
                    }

                    addIdByUrl(node.content);
                    if (typeof (node as any).content === 'string') {
                        const resolved = resolveCacheAssetIdByUrl((node as any).content);
                        if (resolved) contentOnlyIds.add(resolved);
                    }
                    addIdByUrl((node as any).thumbnailUrl);
                    addIdByUrl((node as any).selectedPreviewVideo);
                    const mjVideos = (node as any).previewMjVideos as string[] | undefined;
                    if (Array.isArray(mjVideos)) mjVideos.forEach(addIdByUrl);
                }
                if (!canvasOnly && history && Array.isArray(history)) {
                    for (const item of history) {
                        addId((item as any)._assetId);
                        addId((item as any)._audioAssetId);
                        addId((item as any)._mjOriginalAssetId);
                        addId((item as any)._thumbnailAssetId);
                        const mjIds = (item as any)._mjAssetIds as string[] | undefined;
                        if (mjIds) mjIds.forEach(addId);
                        addIdByUrl((item as any).url);
                        const mainId = (item as any)._assetId || resolveCacheAssetIdByUrl((item as any).url);
                        if (mainId) contentOnlyIds.add(mainId);
                    }
                }
                // 只对「主内容」id 添加对应的 preview_ 缩略图，保证一原图一缩略图
                contentOnlyIds.forEach((id) => {
                    if (!id.startsWith('preview_') && !id.startsWith('thumb_')) referencedIds.add(`preview_${id}`);
                });

                // 2) 通过 manifest 将 assetId 映射到磁盘路径。命中项不读入 JS 堆，交给 Rust 直接复制。
                const localTasks: Array<{ assetId: string; fullPath: string; type: string; filename: string }> = [];
                if (assetsFilter !== 'none' && cacheRoot && manifest) {
                    for (const assetId of referencedIds) {
                        const entry = (manifest as any).assets?.[assetId] as { fileName?: string; mimeType?: string } | undefined;
                        if (!entry?.fileName) continue;
                        const fullPath = isAbsolutePath(entry.fileName) ? entry.fileName : joinPath(cacheRoot, entry.fileName);
                        const mime = entry.mimeType || '';
                        const assetType =
                            assetId.startsWith('preview_') || assetId.startsWith('thumb_')
                                ? 'thumbnail'
                                : mime.startsWith('video/')
                                    ? 'video'
                                    : mime.startsWith('audio/')
                                        ? 'audio'
                                        : 'image';
                        localTasks.push({ assetId, fullPath, type: assetType, filename: assetId });
                    }
                }

                // 2.5) 兼容：节点/历史直接引用本机其他磁盘绝对路径（不一定进入缓存目录）
                // - 例如 InputImageNode / 拖入节点保存了 _localFilePath=D:\\xxx.jpg
                // - 为避免与 assetId 冲突，使用固定前缀构造临时 assetId
                const localPathTasks: Array<{ assetId: string; fullPath: string; type: string; filename: string }> = [];
                if (!LOCAL_CACHE_ONLY && assetsFilter !== 'none') {
                    for (const node of nodesToExport) {
                        const lp = (node as any)._localFilePath as string | undefined;
                        // 去重策略：如果该节点已有缓存 assetId（或可由 URL 反查），优先走缓存，不再额外打包 localpath
                        const cacheId =
                            ((node as any)._contentAssetId as string | undefined) ||
                            ((node.settings as any)?._assetId as string | undefined) ||
                            resolveCacheAssetIdByUrl(node.content);
                        if (!cacheId && lp && typeof lp === 'string' && isAbsolutePath(lp)) {
                            localPathTasks.push({
                                assetId: `localpath_node_${node.id}`,
                                fullPath: lp,
                                type: (node.settings as any)?.mediaType === 'video' ? 'video' : (node.settings as any)?.mediaType === 'audio' ? 'audio' : 'image',
                                filename: `${node.nodeName || node.id}_local`,
                            });
                        }
                    }
                    if (!canvasOnly && history && Array.isArray(history)) {
                        for (const item of history) {
                            const lp = (item as any).localFilePath as string | undefined;
                            const cacheId =
                                ((item as any)._assetId as string | undefined) ||
                                resolveCacheAssetIdByUrl((item as any).url);
                            if (!cacheId && lp && typeof lp === 'string' && isAbsolutePath(lp)) {
                                localPathTasks.push({
                                    assetId: `localpath_hist_${item.id}`,
                                    fullPath: lp,
                                    type: (item as any).type || 'image',
                                    filename: `history_${item.id}_local`,
                                });
                            }
                        }
                    }
                }
                localPathTasks.forEach(t => localTasks.push(t));

                if (!cacheRoot || !manifest) {
                    console.warn(
                        '[Export] 未检测到资源缓存目录或 manifest，将从 IndexedDB(assetStore)、本机绝对路径与内联 blob/data/http 补齐素材'
                    );
                }

                if (localTasks.length > 0) {
                    cancellationToken.throwIfCancelled();
                    // 不将大文件读入 WebView：后端会把这些源文件直接复制到导出 assets/ 目录。
                    for (const task of localTasks) {
                        assets[task.assetId] = {
                            type: task.type,
                            filename: task.filename,
                            sourcePath: task.fullPath,
                        };
                    }
                    onProgress?.(42, `已关联本地缓存 ${localTasks.length} 个文件...`);
                    console.log(`[Export] 本地缓存直拷贝: ${localTasks.length} 个资源`);
                }

                // 2.55) 缓存未命中：IDB blob → 临时二进制落盘 → sourcePath（不走 Base64）
                if (!LOCAL_CACHE_ONLY && assetsFilter !== 'none') {
                    const missingIds = [...referencedIds].filter((id) => !assets[id]);
                    if (missingIds.length > 0) {
                        cancellationToken.throwIfCancelled();
                        const beforeIdb = Object.keys(assets).length;
                        onProgress?.(38, `正在从 IndexedDB 补齐 ${missingIds.length} 个资源...`);
                        const tempDir = await ensureExportTempDir();
                        const IDB_BATCH = 8;
                        for (let i = 0; i < missingIds.length; i += IDB_BATCH) {
                            cancellationToken.throwIfCancelled();
                            const chunk = missingIds.slice(i, i + IDB_BATCH);
                            const results = await Promise.all(chunk.map(async (assetId) => {
                                const blob = await assetStore.getAssetBlob(assetId);
                                if (!blob) return null;
                                const sourcePath = await writeExportTempFromBlob(assetId, blob, tempDir);
                                if (!sourcePath) return null;
                                return {
                                    assetId,
                                    sourcePath,
                                    type: mimeToExportType(blob.type || '', assetId),
                                    filename: assetId,
                                    deleteAfterCopy: true,
                                };
                            }));
                            results.forEach((r) => {
                                if (r) {
                                    assets[r.assetId] = {
                                        sourcePath: r.sourcePath,
                                        type: r.type,
                                        filename: r.filename,
                                        deleteAfterCopy: true,
                                    };
                                }
                            });
                        }
                        const filled = Object.keys(assets).length - beforeIdb;
                        if (filled > 0) console.log(`[Export] IDB→临时直写: ${filled} 个资源（无 Base64）`);
                    }

                    // 2.56) 远程 URL 视频：仅当 assetStore 已有 blob 时临时落盘；不下载远程
                    const addUrlBlob = async (url: string, targetAssetId: string) => {
                        if (!url || !(url.startsWith('http://') || url.startsWith('https://'))) return;
                        if (assets[targetAssetId]) return;
                        const blob = await assetStore.getAssetBlobByRemoteUrl(url);
                        if (!blob) return;
                        const tempDir = await ensureExportTempDir();
                        const sourcePath = await writeExportTempFromBlob(targetAssetId, blob, tempDir);
                        if (!sourcePath) return;
                        assets[targetAssetId] = {
                            sourcePath,
                            type: mimeToExportType(blob.type || '', targetAssetId),
                            filename: targetAssetId,
                            deleteAfterCopy: true,
                        };
                    };
                    for (const node of nodesToExport) {
                        const mt = (node.settings as any)?.mediaType;
                        if (mt === 'video' && typeof node.content === 'string') {
                            await addUrlBlob(node.content, makeUrlAssetId('urlvideo_node', node.content));
                        }
                        if (typeof (node as any).selectedPreviewVideo === 'string') {
                            const u = (node as any).selectedPreviewVideo as string;
                            await addUrlBlob(u, makeUrlAssetId('urlvideo_sel', u));
                        }
                        const mjVideos = (node as any).previewMjVideos as string[] | undefined;
                        if (Array.isArray(mjVideos)) {
                            for (const u of mjVideos) {
                                if (typeof u === 'string') await addUrlBlob(u, makeUrlAssetId('urlvideo_mj', u));
                            }
                        }
                    }
                }

                // 2.6) 内存 data:/blob: → 临时直写（http(s) 保留链接，不对齐远程下载以免拖慢）
                if (!LOCAL_CACHE_ONLY && assetsFilter !== 'none') {
                    const materializeInline = async (
                        assetId: string,
                        url: string,
                        type: string,
                        filename: string
                    ) => {
                        if (!url || assets[assetId]) return;
                        if (url.startsWith('data:') || url.startsWith('blob:')) {
                            try {
                                const res = await fetch(url);
                                const blob = await res.blob();
                                if (!blob || blob.size <= 0) return;
                                const tempDir = await ensureExportTempDir();
                                const sourcePath = await writeExportTempFromBlob(assetId, blob, tempDir);
                                if (sourcePath) {
                                    assets[assetId] = {
                                        sourcePath,
                                        type,
                                        filename,
                                        deleteAfterCopy: true,
                                    };
                                    return;
                                }
                            } catch (e) {
                                console.warn('[Export] 内联媒体临时落盘失败:', assetId, e);
                            }
                            // 极端兜底：仅 data: 仍可走旧 Base64 路径
                            if (url.startsWith('data:')) {
                                assets[assetId] = { data: url, type, filename };
                            }
                        }
                    };

                    for (const node of nodesToExport) {
                        cancellationToken.throwIfCancelled();

                        const mediaType = (node.settings as any)?.mediaType as ('image' | 'video' | 'audio' | undefined);
                        const content = node.content;
                        const inlineId = `inline_node_${node.id}_content`;
                        const inlineType = mediaType === 'video' ? 'video' : mediaType === 'audio' ? 'audio' : 'image';
                        const inlineName = `${node.nodeName || node.id}_content`;
                        const localPath = (node as any)._localFilePath as string | undefined;
                        const cacheId =
                            ((node as any)._contentAssetId as string | undefined) ||
                            ((node.settings as any)?._assetId as string | undefined) ||
                            resolveCacheAssetIdByUrl(content);

                        if (typeof content === 'string') {
                            if (cacheId || (localPath && isAbsolutePath(localPath))) {
                                // skip
                            } else if (content.startsWith('data:') || content.startsWith('blob:')) {
                                await materializeInline(inlineId, content, inlineType, inlineName);
                            }
                            // http(s)：保留远程链接，不在导出热路径下载
                        }

                        const thumbUrl = (node as any).thumbnailUrl as string | undefined;
                        const thumbCacheId = (node as any)._thumbnailAssetId as string | undefined || resolveCacheAssetIdByUrl(thumbUrl);
                        if (!thumbCacheId && typeof thumbUrl === 'string') {
                            const inlineThumbId = `inline_node_${node.id}_thumbnail`;
                            const inlineThumbName = `${node.nodeName || node.id}_thumbnail`;
                            if (thumbUrl.startsWith('data:') || thumbUrl.startsWith('blob:')) {
                                await materializeInline(inlineThumbId, thumbUrl, 'thumbnail', inlineThumbName);
                            }
                        }

                        const selectedVideo = (node as any).selectedPreviewVideo as string | undefined;
                        if (typeof selectedVideo === 'string') {
                            const vidId = `inline_node_${node.id}_selectedVideo`;
                            const vidName = `${node.nodeName || node.id}_selectedVideo`;
                            const selVidAssetId = (node as any)._selectedVideoAssetId as string | undefined;
                            const selCache = selVidAssetId || resolveCacheAssetIdByUrl(selectedVideo);
                            if (!selCache && (selectedVideo.startsWith('data:') || selectedVideo.startsWith('blob:'))) {
                                await materializeInline(vidId, selectedVideo, 'video', vidName);
                            }
                        }
                        const mjVideos = ((node as any).previewMjVideos as string[] | undefined) || [];
                        for (let i = 0; i < mjVideos.length; i++) {
                            const v = mjVideos[i];
                            if (typeof v !== 'string') continue;
                            const vidId = `inline_node_${node.id}_mjVideo_${i}`;
                            const vidName = `${node.nodeName || node.id}_mjVideo_${i}`;
                            const mjCache = resolveCacheAssetIdByUrl(v);
                            if (!mjCache && (v.startsWith('data:') || v.startsWith('blob:'))) {
                                await materializeInline(vidId, v, 'video', vidName);
                            }
                        }
                    }
                }

                // 历史记录：仅使用上面批量得到的资源，不再走 IDB/Blob/远程
                const historyItems: any[] = [];
                if (assetsFilter !== 'none') {
                if (!canvasOnly && history && Array.isArray(history)) {
                    for (const item of history) {
                        cancellationToken.throwIfCancelled();
                        const processedItem = { ...item };
                        const mainId = (processedItem as any)._assetId || processedItem.id;
                        const thumbId = (processedItem as any)._thumbnailAssetId || (mainId ? `preview_${mainId}` : undefined);
                        const localPathId = `localpath_hist_${processedItem.id}`;

                        if (mainId && assets[mainId]) {
                            processedItem.url = `@asset:${mainId}`;
                            if (processedItem.originalUrl) processedItem.originalUrl = `@asset:${mainId}`;
                        }
                        if (thumbId && assets[thumbId]) {
                            processedItem.thumbnailUrl = `@asset:${thumbId}`;
                        }
                        // 本机绝对路径兜底：历史项可能没有 _assetId，但有 localFilePath
                        if ((!processedItem.url || processedItem.url === '') && assets[localPathId]) {
                            processedItem.url = `@asset:${localPathId}`;
                        }
                        // 其他字段（poster/audio等）保持原样或由各自 _audioAssetId 等在导入端解析
                        historyItems.push(processedItem);
                        updateExtractProgress();
                    }
                }

                // 保护：清理 history 里残留的 data:/blob: 内联媒体字段，避免 payload 过大导致导出截断丢节点
                const isInline = (v: unknown) =>
                    typeof v === 'string' && (v.startsWith('data:') || v.startsWith('blob:'));
                const stripInline = <T,>(v: T): T => (isInline(v as any) ? ('' as unknown as T) : v);
                for (const h of historyItems) {
                    if (!h || typeof h !== 'object') continue;
                    if ('url' in h) (h as any).url = stripInline((h as any).url);
                    if ('originalUrl' in h) (h as any).originalUrl = stripInline((h as any).originalUrl);
                    if ('thumbnailUrl' in h) (h as any).thumbnailUrl = stripInline((h as any).thumbnailUrl);
                    if ('videoPosterUrl' in h) (h as any).videoPosterUrl = stripInline((h as any).videoPosterUrl);
                    if ('audioUrl' in h) (h as any).audioUrl = stripInline((h as any).audioUrl);
                    if (Array.isArray((h as any).mjImages)) (h as any).mjImages = (h as any).mjImages.map((x: any) => stripInline(x));
                    if (Array.isArray((h as any).mjThumbnails)) (h as any).mjThumbnails = (h as any).mjThumbnails.map((x: any) => stripInline(x));
                }

                console.log(`[Export] 历史记录项: ${historyItems.length}, 来自历史的资源: ${Object.keys(assets).length}`);

                // 节点：仅依赖上面批量得到的资源，不再逐项走 IDB/Blob/远程
                for (const category of Object.values(result.structure)) {
                    for (const node of category.nodes) {
                        cancellationToken.throwIfCancelled();
                        nodeMap.set(node.id, node);
                        updateExtractProgress();
                    }
                }
                }

                // 按 assetsFilter 过滤：仅工作流节点则不保留资源；仅工作流+图片则去掉视频/音频
                if (assetsFilter === 'none') {
                    for (const key of Object.keys(assets)) delete assets[key];
                } else if (assetsFilter === 'images-only') {
                    for (const [id, a] of Object.entries(assets)) {
                        if (a.type === 'video' || a.type === 'audio') delete assets[id];
                    }
                }

                {
                    const entries = Object.values(assets);
                    const sourcePathCount = entries.filter((a) => !!a.sourcePath).length;
                    const dataUrlCount = entries.filter((a) => !!a.data && !a.sourcePath).length;
                    console.log(
                        `[Export] 本次导出共 ${entries.length} 个资源 (filter: ${assetsFilter}), 节点: ${nodesToExport.length}, sourcePath=${sourcePathCount}, dataUrl=${dataUrlCount}, skipChecksum=${skipChecksum}`
                    );
                }

                cancellationToken.throwIfCancelled();
                onProgress?.(50, `已提取 ${Object.keys(assets).length} 个资源文件...`);

                // 创建导出数据结构 - 使用标准项目格式，兼容 import_project
                const allNodes: CanvasNode[] = [];
                const categoryMetadata: Record<string, any> = {};

                // 处理每个分类，展平节点列表
                Object.entries(result.structure).forEach(([categoryName, categoryData]) => {
                    const categoryNodes = categoryData.nodes.map(node => {
                        const processedNode = { ...node };

                        // 替换 content 为资源引用
                        const contentAssetId = ((node as any)._contentAssetId as string | undefined) || ((node.settings as any)?._assetId as string | undefined);
                        if (contentAssetId && assets[contentAssetId]) {
                            processedNode.content = `@asset:${contentAssetId}`;
                        }
                        // 本机绝对路径兜底：不走缓存/assetId 的素材也能导出
                        const localPathId = `localpath_node_${node.id}`;
                        if ((!processedNode.content || processedNode.content === '' || (typeof processedNode.content === 'string' && (processedNode.content.startsWith('blob:') || processedNode.content.startsWith('data:')))) && assets[localPathId]) {
                            processedNode.content = `@asset:${localPathId}`;
                        }
                        // 内联数据兜底：节点仍持有 data:/blob: 时也要打包，否则换电脑无显示
                        const inlineId = `inline_node_${node.id}_content`;
                        if ((!processedNode.content || processedNode.content === '' || (typeof processedNode.content === 'string' && (processedNode.content.startsWith('blob:') || processedNode.content.startsWith('data:')))) && assets[inlineId]) {
                            processedNode.content = `@asset:${inlineId}`;
                        }
                        // 远程 URL 视频兜底：若仍是 http(s) 且本次导出有 urlvideo_* 资源，则替换
                        if (typeof processedNode.content === 'string' && (processedNode as any).settings?.mediaType === 'video' && (processedNode.content.startsWith('http://') || processedNode.content.startsWith('https://'))) {
                            const id = makeUrlAssetId('urlvideo_node', processedNode.content);
                            if (assets[id]) processedNode.content = `@asset:${id}`;
                        }

                        // 替换 thumbnailUrl 为资源引用（预览窗口需显示缩略图，必须保证每条内容都有 thumbnailUrl）
                        const explicitThumbId =
                            ((node as any)._thumbnailAssetId as string | undefined) ||
                            resolveCacheAssetIdByUrl((node as any).thumbnailUrl);
                        const inlineThumbId = `inline_node_${node.id}_thumbnail`;
                        const fallbackThumbId = contentAssetId && !contentAssetId.startsWith('preview_') && !contentAssetId.startsWith('thumb_')
                            ? `preview_${contentAssetId}` : undefined;
                        if (explicitThumbId && assets[explicitThumbId]) {
                            processedNode.thumbnailUrl = `@asset:${explicitThumbId}`;
                        } else if (assets[inlineThumbId]) {
                            processedNode.thumbnailUrl = `@asset:${inlineThumbId}`;
                        } else if (fallbackThumbId && assets[fallbackThumbId]) {
                            processedNode.thumbnailUrl = `@asset:${fallbackThumbId}`;
                        } else if (contentAssetId && assets[contentAssetId]) {
                            // 生成图等：内容本身就是 preview_xxx 单一资源时，用同一资源作为缩略图供预览窗口显示
                            processedNode.thumbnailUrl = `@asset:${contentAssetId}`;
                        } else if (typeof processedNode.content === 'string' && processedNode.content.startsWith('@asset:')) {
                            // 内联/本地路径等：内容已替换为 @asset:xxx 时，用同一资源作为缩略图供预览窗口显示
                            const refId = processedNode.content.slice(7);
                            if (refId && assets[refId]) processedNode.thumbnailUrl = `@asset:${refId}`;
                        }

                        // 替换 videoPosterUrl 为资源引用
                        if (node.videoPosterUrl && typeof node.videoPosterUrl === 'string') {
                            const assetId = `${node.id}_poster`;
                            if (assets[assetId]) {
                                processedNode.videoPosterUrl = `@asset:${assetId}`;
                            }
                        }

                        // 替换 frames 中的资源引用
                        if (processedNode.frames && Array.isArray(processedNode.frames)) {
                            processedNode.frames = processedNode.frames.map((frame, i) => {
                                const assetId = `${node.id}_frame_${i}`;
                                if (assets[assetId]) {
                                    return { ...frame, url: `@asset:${assetId}` };
                                }
                                return frame;
                            });
                        }

                        // 替换 selectedKeyframes 中的资源引用
                        if (processedNode.selectedKeyframes && Array.isArray(processedNode.selectedKeyframes)) {
                            processedNode.selectedKeyframes = processedNode.selectedKeyframes.map((keyframe, i) => {
                                const assetId = `${node.id}_keyframe_${i}`;
                                if (assets[assetId]) {
                                    return { ...keyframe, url: `@asset:${assetId}` };
                                }
                                return keyframe;
                            });
                        }

                        // 替换 previewMjImages 中的资源引用
                        if (processedNode.previewMjImages && Array.isArray(processedNode.previewMjImages)) {
                            processedNode.previewMjImages = processedNode.previewMjImages.map((imgUrl, i) => {
                                const mjIds = (node as any)._previewMjAssetIds as (string | undefined)[] | undefined;
                                const aid = mjIds?.[i];
                                if (aid && assets[aid]) return `@asset:${aid}`;
                                return imgUrl;
                            });
                        }
                        // 预览节点视频：优先替换为 assetId；否则替换为内联导出的 @asset
                        if ((processedNode as any).previewMjVideos && Array.isArray((processedNode as any).previewMjVideos)) {
                            (processedNode as any).previewMjVideos = (processedNode as any).previewMjVideos.map((v: string, i: number) => {
                                const inlineVidId = `inline_node_${node.id}_mjVideo_${i}`;
                                if (assets[inlineVidId]) return `@asset:${inlineVidId}`;
                                return v;
                            });
                        }
                        // 替换预览节点 selectedPreviewImage / selectedPreviewVideo 为资源引用
                        if (processedNode.type === 'preview') {
                            const selId = (node as any)._selectedImageAssetId as string | undefined;
                            if (selId && assets[selId]) processedNode.selectedPreviewImage = `@asset:${selId}`;
                            const selVidAssetId = (node as any)._selectedVideoAssetId as string | undefined;
                            const selVidInlineId = `inline_node_${node.id}_selectedVideo`;
                            if ((processedNode as any).selectedPreviewVideo) {
                                if (selVidAssetId && assets[selVidAssetId]) {
                                    (processedNode as any).selectedPreviewVideo = `@asset:${selVidAssetId}`;
                                } else if (assets[selVidInlineId]) {
                                    (processedNode as any).selectedPreviewVideo = `@asset:${selVidInlineId}`;
                                }
                            }
                            if (typeof (processedNode as any).selectedPreviewVideo === 'string' && (((processedNode as any).selectedPreviewVideo as string).startsWith('http://') || ((processedNode as any).selectedPreviewVideo as string).startsWith('https://'))) {
                                const u = (processedNode as any).selectedPreviewVideo as string;
                                const id = makeUrlAssetId('urlvideo_sel', u);
                                if (assets[id]) (processedNode as any).selectedPreviewVideo = `@asset:${id}`;
                            }
                        }

                        // 【关键修复】替换分镜表节点的 shots 中的资源引用
                        if (processedNode.type === 'storyboard-node' && processedNode.settings && processedNode.settings.shots && Array.isArray(processedNode.settings.shots)) {
                            const shots = processedNode.settings.shots as Array<Record<string, unknown>>;
                            
                            for (let shotIdx = 0; shotIdx < shots.length; shotIdx++) {
                                const shot = shots[shotIdx];
                                
                                // 替换 image_url
                                if (shot.image_url && typeof shot.image_url === 'string') {
                                    const assetId = `${node.id}_shot_${shotIdx}_image`;
                                    if (assets[assetId]) {
                                        shot.image_url = `@asset:${assetId}`;
                                    }
                                }
                                
                                // 替换 image_urls
                                if (shot.image_urls && Array.isArray(shot.image_urls)) {
                                    shot.image_urls = shot.image_urls.map((url: string, imgIdx: number) => {
                                        const assetId = `${node.id}_shot_${shotIdx}_image_${imgIdx}`;
                                        if (assets[assetId]) {
                                            return `@asset:${assetId}`;
                                        }
                                        return url;
                                    });
                                }
                                
                                // 替换 startFrame 和 endFrame
                                if (shot.startFrame && typeof shot.startFrame === 'string') {
                                    const assetId = `${node.id}_shot_${shotIdx}_startFrame`;
                                    if (assets[assetId]) {
                                        shot.startFrame = `@asset:${assetId}`;
                                    }
                                }
                                
                                if (shot.endFrame && typeof shot.endFrame === 'string') {
                                    const assetId = `${node.id}_shot_${shotIdx}_endFrame`;
                                    if (assets[assetId]) {
                                        shot.endFrame = `@asset:${assetId}`;
                                    }
                                }
                            }
                        }

                        // 替换本地文件引用（与上面批量本地读取使用的 assetId 一致）
                        if ((node as any)._localFilePath) {
                            const fallbackId = `${node.id}_content`;
                            if (assets[fallbackId]) processedNode.content = `@asset:${fallbackId}`;
                        }

                        // 保护：如果节点仍保留 data:/blob: 内联媒体字符串，可能导致 payloadJson 过大，从而“截断导出丢节点”
                        const isInline = (v: unknown) =>
                            typeof v === 'string' && (v.startsWith('data:') || v.startsWith('blob:'));
                        const stripInline = <T,>(v: T): T => (isInline(v as any) ? ('' as unknown as T) : v);

                        processedNode.content = stripInline(processedNode.content);
                        processedNode.thumbnailUrl = stripInline(processedNode.thumbnailUrl);
                        if (typeof (processedNode as any).videoPosterUrl === 'string') (processedNode as any).videoPosterUrl = stripInline((processedNode as any).videoPosterUrl);
                        if (typeof (processedNode as any).selectedPreviewImage === 'string') (processedNode as any).selectedPreviewImage = stripInline((processedNode as any).selectedPreviewImage);
                        if (typeof (processedNode as any).selectedPreviewVideo === 'string') (processedNode as any).selectedPreviewVideo = stripInline((processedNode as any).selectedPreviewVideo);

                        if (Array.isArray((processedNode as any).previewMjImages)) {
                            (processedNode as any).previewMjImages = (processedNode as any).previewMjImages.map((x: any) => stripInline(x));
                        }
                        if (Array.isArray((processedNode as any).previewMjVideos)) {
                            (processedNode as any).previewMjVideos = (processedNode as any).previewMjVideos.map((x: any) => stripInline(x));
                        }
                        if (Array.isArray((processedNode as any).frames)) {
                            (processedNode as any).frames = (processedNode as any).frames.map((f: any) => ({ ...f, url: stripInline(f?.url) }));
                        }
                        if (Array.isArray((processedNode as any).selectedKeyframes)) {
                            (processedNode as any).selectedKeyframes = (processedNode as any).selectedKeyframes.map((k: any) => ({ ...k, url: stripInline(k?.url) }));
                        }
                        if (processedNode.type === 'storyboard-node' && processedNode.settings?.shots && Array.isArray(processedNode.settings.shots)) {
                            (processedNode.settings.shots as Array<Record<string, unknown>>).forEach((shot) => {
                                if (typeof shot.image_url === 'string') shot.image_url = stripInline(shot.image_url) as any;
                                if (Array.isArray(shot.image_urls)) shot.image_urls = (shot.image_urls as any[]).map((x) => stripInline(x)) as any;
                                if (typeof shot.startFrame === 'string') shot.startFrame = stripInline(shot.startFrame) as any;
                                if (typeof shot.endFrame === 'string') shot.endFrame = stripInline(shot.endFrame) as any;
                                if (typeof shot.video_url === 'string') shot.video_url = stripInline(shot.video_url) as any;
                            });
                        }

                        // 导出前清空 settings 里死链 blob:（structuredClone，避免 JSON.stringify 大开销）
                        if (processedNode.settings && typeof processedNode.settings === 'object') {
                            processedNode.settings = cloneSettingsStripDeadBlobs(
                                processedNode.settings as Record<string, unknown>
                            ) as typeof processedNode.settings;
                        }

                        return processedNode;
                    });

                    allNodes.push(...categoryNodes);
                    categoryMetadata[categoryName] = {
                        nodeCount: categoryData.nodes.length,
                        connectionCount: categoryData.connections.length,
                    };
                });

                // 仅导出工作流节点时：清空节点与历史中的媒体字段，避免无效引用且减小体积
                if (assetsFilter === 'none') {
                    allNodes.forEach((n) => {
                        n.content = '';
                        n.thumbnailUrl = '';
                        n.videoPosterUrl = '';
                        if (n.frames && Array.isArray(n.frames)) n.frames = n.frames.map((f) => ({ ...f, url: '' }));
                        if (n.selectedKeyframes && Array.isArray(n.selectedKeyframes)) n.selectedKeyframes = n.selectedKeyframes.map((k) => ({ ...k, url: '' }));
                        if (Array.isArray(n.previewMjImages)) n.previewMjImages = [];
                        if (n.type === 'storyboard-node' && n.settings?.shots && Array.isArray(n.settings.shots)) {
                            (n.settings.shots as Array<Record<string, unknown>>).forEach((shot) => {
                                if (typeof shot.image_url === 'string') shot.image_url = '';
                                if (Array.isArray(shot.image_urls)) shot.image_urls = [];
                                if (typeof shot.startFrame === 'string') shot.startFrame = '';
                                if (typeof shot.endFrame === 'string') shot.endFrame = '';
                            });
                        }
                    });
                    historyItems.forEach((h) => {
                        h.url = '';
                        h.originalUrl = '';
                        h.thumbnailUrl = '';
                        h.videoPosterUrl = '';
                        h.audioUrl = '';
                        h.mjImages = [];
                        h.mjThumbnails = [];
                    });
                }

                // 聊天：仅文本；画布快速模式不回读磁盘，避免拖慢（对齐项目管理「不碰聊天大文件」）
                let effectiveChatSessions: any[] = Array.isArray(chatSessions) ? chatSessions : [];
                if (!canvasOnly && assetsFilter !== 'none' && localCacheManager.isAvailable()) {
                    try {
                        const cached = await localCacheManager.loadChatSessions();
                        if (Array.isArray(cached)) effectiveChatSessions = cached as any[];
                    } catch (e) {
                        console.warn('[useTauriCategorizedExport] loadChatSessions failed:', e);
                    }
                }

                const sanitizedChatSessions: any[] = Array.isArray(effectiveChatSessions)
                    ? effectiveChatSessions.map((s: any) => {
                        if (!s || typeof s !== 'object') return s;
                        return {
                            ...s,
                            mode: s.mode,
                            messages: Array.isArray(s.messages)
                                ? s.messages.map((m: any) => {
                                    if (!m || typeof m !== 'object') return m;
                                    return {
                                        ...m,
                                        files: Array.isArray(m.files)
                                            ? m.files.map((f: any) => ({
                                                ...f,
                                                // 清空媒体内容，避免 payload 过大导致“导出丢节点”
                                                content: '',
                                                url: '',
                                                type: '',
                                                isImage: false,
                                                isVideo: false,
                                                isAudio: false,
                                            }))
                                            : m.files,
                                    };
                                })
                                : s.messages,
                        };
                    })
                    : [];

                // 创建标准项目格式的导出数据
                // 【修复】使用 connectionsToExport/groupsToExport，确保「仅导出选中」时与 nodes 一致
                const exportData = {
                    // 标准项目字段
                    nodes: allNodes,
                    connections: connectionsToExport,
                    groups: groupsToExport,
                    canvasTextBoxes,
                    canvasDoodleStrokes,
                    view: { x: 0, y: 0, zoom: 1 },
                    projectName: projectName,
                    
                    // 【新增】历史记录数据
                    history: historyItems,

                    // 【新增】聊天会话（对话历史）
                    chatSessions: sanitizedChatSessions,
                    
                    // 元数据
                    version: '3.0-container',
                    timestamp: new Date().toISOString(),
                    
                    // 分类信息（用于参考）
                    _categorization: {
                        mode: mode,
                        categories: categoryMetadata,
                        totalNodes: allNodes.length,
                        totalConnections: connectionsToExport.length,
                        totalHistoryItems: historyItems.length,
                        totalCanvasTextBoxes: Array.isArray(canvasTextBoxes) ? canvasTextBoxes.length : 0,
                        totalCanvasDoodleStrokes: Array.isArray(canvasDoodleStrokes) ? canvasDoodleStrokes.length : 0,
                    }
                };

                console.log('[Export] 画布批注/涂鸦导出计数:', {
                    canvasTextBoxes: Array.isArray(canvasTextBoxes) ? canvasTextBoxes.length : 0,
                    canvasDoodleStrokes: Array.isArray(canvasDoodleStrokes) ? canvasDoodleStrokes.length : 0,
                });

                onProgress?.(70, '正在处理敏感数据...');

                cancellationToken.throwIfCancelled();

                const { sanitizeSensitiveData } = await import('../utils/helpers');
                const sanitizedExportData = sanitizeSensitiveData(exportData);

                onProgress?.(75, '正在序列化数据...');

                // 始终使用分块写入 payload，避免 RangeError: Invalid string length（类似 AE 工程：主数据与资源分离）
                let payloadJson: string | null = null;
                let payloadJsonPath: string | null = null;
                const chunks = serializePayloadChunked(sanitizedExportData);
                const tempPath = await invoke<string>('get_export_temp_file_path');
                await invoke('write_file_chunked', { path: tempPath, chunks });
                payloadJsonPath = tempPath;

                // 凡有 sourcePath 的一律走原生 fs::copy；仅残留 data: 才写临时盘
                const assetEntries = Object.entries(assets);
                const directAssetRefs = assetEntries
                    .filter(([, asset]) => !!asset.sourcePath)
                    .map(([id, asset]) => ({
                        id,
                        path: asset.sourcePath!,
                        assetType: asset.type,
                        filename: asset.filename,
                        deleteAfterCopy: !!asset.deleteAfterCopy,
                    }));
                const dataAssetEntries = assetEntries.filter(([, asset]) => !!asset.data && !asset.sourcePath);
                const useStreamAssets = directAssetRefs.length > 0 || dataAssetEntries.length > 0;
                let assetFileRefs: { id: string; path: string; assetType: string; filename: string; deleteAfterCopy: boolean }[] = [...directAssetRefs];
                let assetsPayload: { id: string; data: string; assetType: string; filename: string }[] = [];

                if (dataAssetEntries.length > 0) {
                    onProgress?.(78, `正在整理兼容资源（${dataAssetEntries.length} 个）...`);
                    const tempDir = await ensureExportTempDir();
                    const BATCH_SIZE = 12;
                    const { writeBlobToFile } = await import('../utils/tauriBinaryIpc');
                    const dataUrlToBlob = async (dataUrl: string): Promise<Blob> => (await fetch(dataUrl)).blob();
                    let useBinaryWrite = true;
                    for (let i = 0; i < dataAssetEntries.length; i += BATCH_SIZE) {
                        cancellationToken.throwIfCancelled();
                        const slice = dataAssetEntries.slice(i, i + BATCH_SIZE);
                        const refs = slice.map(([assetId, asset]) => {
                            const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, '_');
                            return { id: assetId, path: `${tempDir}/${safeId}.bin`, assetType: asset.type, filename: asset.filename, deleteAfterCopy: true };
                        });
                        let needBase64Fallback = !useBinaryWrite;
                        if (useBinaryWrite) {
                            try {
                                await Promise.all(slice.map(async ([, asset], index) => {
                                    await writeBlobToFile(refs[index].path, await dataUrlToBlob(asset.data!));
                                }));
                            } catch (e) {
                                console.warn('[Export] 二进制 IPC 写盘失败，回退 base64 批量:', e);
                                useBinaryWrite = false;
                                needBase64Fallback = true;
                            }
                        }
                        if (needBase64Fallback) {
                            await invoke('write_base64_to_files_batch', {
                                items: slice.map(([, asset], index) => ({ path: refs[index].path, base64Data: asset.data! })),
                            });
                        }
                        assetFileRefs.push(...refs);
                        const done = Math.min(i + BATCH_SIZE, dataAssetEntries.length);
                        onProgress?.(78 + Math.floor((done / dataAssetEntries.length) * 15), `已整理 ${done}/${dataAssetEntries.length} 个兼容资源...`);
                    }
                }

                onProgress?.(skipChecksum ? 88 : 82, skipChecksum ? '正在复制资源（跳过校验）...' : '正在复制资源并校验...');

                // Tauri 2 前端 invoke 使用 camelCase 参数名
                await invoke('export_categorized_project', {
                    path: projectName,
                    payloadJson: payloadJson,
                    payloadJsonPath: payloadJsonPath,
                    assets: assetsPayload,
                    assetFileRefs: useStreamAssets ? assetFileRefs : undefined,
                    skipChecksum,
                });

                onProgress?.(100, '导出完成！');

                return {
                    success: true,
                    message: '导出成功',
                    assetCount: Object.keys(assets).length,
                    nodeCount: nodesToExport.length,
                    historyCount: historyItems.length,
                };
            } catch (error) {
                if (error instanceof Error && error.message === '操作已取消') {
                    console.log('[useTauriCategorizedExport] 导出已取消');
                    return {
                        success: false,
                        message: '导出已取消',
                        cancelled: true,
                    };
                }
                console.error('[useTauriCategorizedExport] 导出失败:', error);
                throw error;
            } finally {
                cancellationTokenRef.current = null;
            }
        },
    [nodes, connections, groups, canvasTextBoxes, canvasDoodleStrokes, history, selectedNodeIds, chatSessions]
    );

    return {
        exportToTauriContainer,
        cancelExport,
    };
};
