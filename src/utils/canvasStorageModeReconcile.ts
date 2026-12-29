/**
 * 全局素材上传开关切换时，同步画布节点展示链与素材 URL。
 * 本地缓存 → OSS：将磁盘/IndexedDB 素材上传图床并改写为 HTTPS URL-only。
 * OSS → 本地缓存：清 OSS 展示字段，回退本地 assetId 解析链。
 */

import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../types';
import { isCanvasLocalCacheMode } from './canvasStorageMode';
import {
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_UPLOADING_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    buildUrlOnlyNodePatch,
    getInputImagePrimaryAssetId,
    invalidateInputImageDownstreamUrlCache,
    isGlobalOssUrlOnlyNode,
    isOssPublicHttpUrl,
    resolveImageSourceToBlob,
    tryResolveGenResultForGlobalOss,
    uploadGlobalMaterialFile,
} from './globalOssMaterial';
import {
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    isGlobalOssUploadEnabled,
} from './mediaHostingOss';
import { beginStorageTransaction, endStorageTransaction, isStorageTransactionActive, STORAGE_TRANSACTION_EVENT } from './cacheStorageGuard';

const MEDIA_NODE_TYPES = new Set([
    'input-image',
    'gen-image',
    'gen-video',
    'video-input',
    'preview',
]);

export const CANVAS_STORAGE_MIGRATION_PENDING_KEY = '_migrationPending';

export type CanvasStorageMigrationPending = {
    direction: 'to-oss' | 'to-local';
    reason: 'source-unavailable' | 'local-copy-unavailable';
};

function nodeSettings(node: CanvasNode): Record<string, unknown> {
    return (node.settings || {}) as Record<string, unknown>;
}

function withMigrationPending(
    node: CanvasNode,
    pending: CanvasStorageMigrationPending,
): CanvasNode {
    return {
        ...node,
        settings: {
            ...nodeSettings(node),
            [CANVAS_STORAGE_MIGRATION_PENDING_KEY]: pending,
        },
    };
}

function clearMigrationPending(node: CanvasNode): CanvasNode {
    const settings = nodeSettings(node);
    if (settings[CANVAS_STORAGE_MIGRATION_PENDING_KEY] === undefined) return node;
    return {
        ...node,
        settings: {
            ...settings,
            [CANVAS_STORAGE_MIGRATION_PENDING_KEY]: undefined,
        },
    };
}

function hasLocalCacheMarkers(node: CanvasNode): boolean {
    const st = nodeSettings(node);
    const topAsset = String((node as { _contentAssetId?: string })._contentAssetId || '').trim();
    return Boolean(
        (typeof st._localCacheAssetId === 'string' && st._localCacheAssetId.trim()) ||
            (typeof st._assetId === 'string' && st._assetId.trim()) ||
            (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) ||
            topAsset ||
            (typeof st._blobUrl === 'string' && st._blobUrl.trim().startsWith('blob:')) ||
            (typeof st._canvasDisplayPreviewUrl === 'string' &&
                st._canvasDisplayPreviewUrl.trim().startsWith('blob:')),
    );
}

function contentLooksLocal(node: CanvasNode): boolean {
    const c = String(node.content || '').trim();
    return (
        c.startsWith('blob:') ||
        c.startsWith('data:') ||
        c.startsWith('content_ref:') ||
        c.startsWith('local-asset://')
    );
}

function nodeNeedsOssMigration(node: CanvasNode): boolean {
    if (!MEDIA_NODE_TYPES.has(node.type)) return false;
    if (isGlobalOssUrlOnlyNode(node) && !hasLocalCacheMarkers(node) && !contentLooksLocal(node)) {
        return false;
    }
    if (hasLocalCacheMarkers(node) || contentLooksLocal(node)) return true;
    const c = String(node.content || '').trim();
    if (!c) return false;
    if (isOssPublicHttpUrl(c)) {
        const st = nodeSettings(node);
        return !st[OSS_URL_ONLY_MODE_KEY] && hasLocalCacheMarkers(node);
    }
    return false;
}

async function readLocalAssetBlob(assetId: string): Promise<Blob | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    try {
        const { readLocalOriginalAssetBlob } = await import('./historyLocalAssetResolve');
        const fromDisk = await readLocalOriginalAssetBlob(id);
        if (fromDisk && fromDisk.size > 0) return fromDisk;
    } catch {
        /* ignore */
    }
    try {
        const { assetStore } = await import('./assetStore');
        await assetStore.init();
        const fromStore = await assetStore.getAssetBlob(id);
        if (fromStore && fromStore.size > 0) return fromStore;
    } catch {
        /* ignore */
    }
    return null;
}

async function blobToUploadFile(blob: Blob, baseName: string): Promise<File> {
    const mime = blob.type || 'application/octet-stream';
    let ext = 'bin';
    if (mime.startsWith('image/')) {
        ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpg';
    } else if (mime.startsWith('video/')) {
        ext = mime.includes('webm') ? 'webm' : 'mp4';
    } else if (mime.startsWith('audio/')) {
        ext = mime.includes('wav') ? 'wav' : 'mp3';
    }
    const safe = baseName.replace(/[^\w.\-]+/g, '_').slice(0, 64);
    return new File([blob], `${safe}.${ext}`, { type: mime });
}

async function resolveNodeUploadBlob(node: CanvasNode, assetIdHint?: string): Promise<Blob | null> {
    const assetId =
        String(assetIdHint || '').trim() ||
        getInputImagePrimaryAssetId(node) ||
        String(nodeSettings(node)._assetId || '').trim() ||
        String((node as { _contentAssetId?: string })._contentAssetId || '').trim();
    if (assetId) {
        const local = await readLocalAssetBlob(assetId);
        if (local) return local;
    }
    const st = nodeSettings(node);
    for (const raw of [st._blobUrl, st._canvasDisplayPreviewUrl, node.content]) {
        const src = String(raw || '').trim();
        if (!src) continue;
        if (src.startsWith('blob:') || src.startsWith('data:') || src.startsWith('http')) {
            const blob = await resolveImageSourceToBlob(src);
            if (blob && blob.size > 0) return blob;
        }
    }
    return null;
}

function collectGenResultUrls(node: CanvasNode): string[] {
    const st = nodeSettings(node);
    const urls: string[] = [];
    const pending = String(st._pendingRemoteResultUrl || '').trim();
    if (pending) urls.push(pending);
    const generated = Array.isArray(st.generatedImages)
        ? (st.generatedImages as Array<{ fullUrl?: string; thumbUrl?: string }>)
        : [];
    for (const gi of generated) {
        const full = String(gi?.fullUrl || '').trim();
        const thumb = String(gi?.thumbUrl || '').trim();
        if (full) urls.push(full);
        else if (thumb) urls.push(thumb);
    }
    const mj = Array.isArray(st.mjImages) ? (st.mjImages as unknown[]) : [];
    for (const u of mj) {
        const s = String(u || '').trim();
        if (s) urls.push(s);
    }
    const c = String(node.content || '').trim();
    if (c && !c.startsWith('blob:') && !c.startsWith('data:')) urls.push(c);
    return Array.from(new Set(urls.filter(Boolean)));
}

async function migrateInputLikeNodeToOss(node: CanvasNode): Promise<CanvasNode | null> {
    const blob = await resolveNodeUploadBlob(node);
    if (!blob) return null;
    const file = await blobToUploadFile(blob, node.id);
    const uploaded = await uploadGlobalMaterialFile(file);
    const patch = buildUrlOnlyNodePatch(uploaded);
    const prevSt = nodeSettings(node);
    return {
        ...node,
        ...patch,
        content: patch.content ?? uploaded.displayUrl,
        _contentAssetId: undefined,
        errorMsg: undefined,
        settings: {
            ...prevSt,
            ...(patch.settings as Record<string, unknown>),
            _localCacheAssetId: undefined,
            _assetId: undefined,
            _contentAssetId: undefined,
            _blobUrl: undefined,
            _canvasDisplayPreviewUrl: undefined,
            _pendingRemoteResultUrl: undefined,
        },
    };
}

async function migrateGenNodeToOss(node: CanvasNode): Promise<CanvasNode | null> {
    const isVideo = node.type === 'gen-video';
    const taskId =
        String(nodeSettings(node)._localCacheAssetId || '').trim() ||
        String(nodeSettings(node)._assetId || '').trim() ||
        String((node as { _contentAssetId?: string })._contentAssetId || '').trim() ||
        node.id;

    if (hasLocalCacheMarkers(node)) {
        const localBlob = await resolveNodeUploadBlob(node, taskId);
        if (localBlob) {
            const file = await blobToUploadFile(localBlob, taskId);
            const uploaded = await uploadGlobalMaterialFile(file);
            const patch = buildUrlOnlyNodePatch(uploaded);
            const prevSt = nodeSettings(node);
            const generatedImages = [
                {
                    id: taskId,
                    thumbUrl: uploaded.displayUrl,
                    fullUrl: uploaded.remoteUrl,
                    createdAt: Date.now(),
                },
            ];
            return {
                ...node,
                ...patch,
                content: uploaded.displayUrl,
                _contentAssetId: undefined,
                isGenerating: false,
                errorMsg: undefined,
                settings: {
                    ...prevSt,
                    ...(patch.settings as Record<string, unknown>),
                    generatedImages,
                    _localCacheAssetId: undefined,
                    _assetId: undefined,
                    _contentAssetId: undefined,
                    _mjPreviewAssetIds: undefined,
                    _pendingRemoteResultUrl: undefined,
                    isGenerating: false,
                    progress: 100,
                    error: null,
                },
            };
        }
    }

    const remoteUrls = collectGenResultUrls(node).filter(
        (u) => u.startsWith('http://') || u.startsWith('https://'),
    );

    if (remoteUrls.length > 0) {
        const pack = await tryResolveGenResultForGlobalOss(remoteUrls, taskId, isVideo);
        if (pack) {
            const prevSt = nodeSettings(node);
            return {
                ...node,
                content: pack.displayUrls[0] || node.content,
                _contentAssetId: undefined,
                isGenerating: false,
                errorMsg: undefined,
                settings: {
                    ...prevSt,
                    ...pack.ossSettings,
                    generatedImages: pack.generatedImages,
                    isGenerating: false,
                    progress: 100,
                    error: null,
                    _localCacheAssetId: undefined,
                    _assetId: undefined,
                    _contentAssetId: undefined,
                    _mjPreviewAssetIds: undefined,
                    _pendingRemoteResultUrl: undefined,
                    ...(pack.remoteUrls.length > 1 ? { mjImages: pack.remoteUrls } : {}),
                },
            };
        }
    }

    const blob = await resolveNodeUploadBlob(node, taskId);
    if (!blob) return null;
    const file = await blobToUploadFile(blob, taskId);
    const uploaded = await uploadGlobalMaterialFile(file);
    const patch = buildUrlOnlyNodePatch(uploaded);
    const prevSt = nodeSettings(node);
    const generatedImages = [
        {
            id: taskId,
            thumbUrl: uploaded.displayUrl,
            fullUrl: uploaded.remoteUrl,
            createdAt: Date.now(),
        },
    ];
    return {
        ...node,
        ...patch,
        content: uploaded.displayUrl,
        _contentAssetId: undefined,
        isGenerating: false,
        errorMsg: undefined,
        settings: {
            ...prevSt,
            ...(patch.settings as Record<string, unknown>),
            generatedImages,
            _localCacheAssetId: undefined,
            _assetId: undefined,
            _contentAssetId: undefined,
            _mjPreviewAssetIds: undefined,
            _pendingRemoteResultUrl: undefined,
            isGenerating: false,
            progress: 100,
            error: null,
        },
    };
}

async function migrateNodeToOss(node: CanvasNode): Promise<CanvasNode | null> {
    if (!nodeNeedsOssMigration(node)) return null;
    try {
        if (node.type === 'gen-image' || node.type === 'gen-video') {
            return await migrateGenNodeToOss(node);
        }
        if (node.type === 'input-image' || node.type === 'video-input' || node.type === 'preview') {
            return await migrateInputLikeNodeToOss(node);
        }
    } catch (e) {
        console.warn('[canvasStorageModeReconcile] 节点 OSS 迁移失败:', node.id, e);
    }
    return null;
}

function refreshNodeForLocalCache(node: CanvasNode): CanvasNode | null {
    if (!MEDIA_NODE_TYPES.has(node.type)) return null;
    const st = nodeSettings(node);
    const localAssetId =
        String(st._localCacheAssetId || '').trim() ||
        String(st._assetId || '').trim() ||
        String(st._contentAssetId || '').trim() ||
        String((node as { _contentAssetId?: string })._contentAssetId || '').trim();
    const content = String(node.content || '').trim();
    const ossContent = isOssPublicHttpUrl(content);
    const ossMode = Boolean(st[OSS_URL_ONLY_MODE_KEY]);

    if (!localAssetId && !ossContent && !ossMode) return null;
    // 两阶段提交：没有本地副本时不能先清掉仍可用的 OSS 原引用。
    if (!localAssetId && (ossContent || ossMode)) return null;

    const nextSettings: Record<string, unknown> = {
        ...st,
        [OSS_URL_ONLY_MODE_KEY]: undefined,
        [OSS_UPLOADING_SETTING_KEY]: undefined,
    };

    if (localAssetId) {
        nextSettings._localCacheAssetId = localAssetId;
        nextSettings._assetId = localAssetId;
        nextSettings._contentAssetId = localAssetId;
    }

    return {
        ...node,
        content: ossContent || content.startsWith('blob:') ? '' : content,
        _contentAssetId: localAssetId || (node as { _contentAssetId?: string })._contentAssetId,
        errorMsg: node.errorMsg && ossContent ? undefined : node.errorMsg,
        settings: nextSettings,
    };
}

export type CanvasStorageModeReconcileResult = {
    nodes: CanvasNode[];
    changed: boolean;
    migratedCount: number;
    /** 阶段一只准备替换节点，不改传入数组。 */
    prepare: {
        attemptedCount: number;
        preparedCount: number;
        failedCount: number;
    };
    /** 阶段二一次性提交成功项，并给失败项保留原引用和 pending 标识。 */
    commit: {
        committedCount: number;
        pendingCount: number;
    };
    failedCount: number;
    pendingNodeIds: string[];
};

/** 按当前存储模式批量调和画布节点 */
export async function reconcileCanvasNodesOnStorageModeChange(
    nodes: CanvasNode[],
    direction: 'to-oss' | 'to-local',
): Promise<CanvasStorageModeReconcileResult> {
    const emptyPhase = {
        prepare: { attemptedCount: 0, preparedCount: 0, failedCount: 0 },
        commit: { committedCount: 0, pendingCount: 0 },
        failedCount: 0,
        pendingNodeIds: [] as string[],
    };
    if (nodes.length === 0) {
        return { nodes, changed: false, migratedCount: 0, ...emptyPhase };
    }

    type PreparedNode =
        | { kind: 'unchanged'; original: CanvasNode }
        | { kind: 'prepared'; original: CanvasNode; next: CanvasNode }
        | {
              kind: 'failed';
              original: CanvasNode;
              pending: CanvasStorageMigrationPending;
          };

    // 阶段一：完成所有 I/O 和可迁移性判断，但不清理任何旧引用。
    const prepared: PreparedNode[] = [];
    let attemptedCount = 0;
    for (const node of nodes) {
        if (direction === 'to-oss') {
            if (!isGlobalOssUploadEnabled() || !nodeNeedsOssMigration(node)) {
                prepared.push({ kind: 'unchanged', original: node });
                continue;
            }
            attemptedCount += 1;
            const migrated = await migrateNodeToOss(node);
            if (migrated) {
                prepared.push({
                    kind: 'prepared',
                    original: node,
                    next: clearMigrationPending(migrated),
                });
            } else {
                prepared.push({
                    kind: 'failed',
                    original: node,
                    pending: { direction, reason: 'source-unavailable' },
                });
            }
            continue;
        }

        const st = nodeSettings(node);
        const hasOssState =
            MEDIA_NODE_TYPES.has(node.type) &&
            (isOssPublicHttpUrl(String(node.content || '').trim()) ||
                Boolean(st[OSS_URL_ONLY_MODE_KEY]));
        if (!hasOssState) {
            prepared.push({ kind: 'unchanged', original: node });
            continue;
        }
        attemptedCount += 1;
        const refreshed = refreshNodeForLocalCache(node);
        if (refreshed) {
            prepared.push({
                kind: 'prepared',
                original: node,
                next: clearMigrationPending(refreshed),
            });
        } else {
            prepared.push({
                kind: 'failed',
                original: node,
                pending: { direction, reason: 'local-copy-unavailable' },
            });
        }
    }

    // 阶段二：只提交已准备成功的节点；失败节点仅追加 pending，原媒体引用原样保留。
    let migratedCount = 0;
    const pendingNodeIds: string[] = [];
    const next = prepared.map((item) => {
        if (item.kind === 'prepared') {
            invalidateInputImageDownstreamUrlCache(item.original);
            migratedCount += 1;
            return item.next;
        }
        if (item.kind === 'failed') {
            pendingNodeIds.push(item.original.id);
            return withMigrationPending(item.original, item.pending);
        }
        return item.original;
    });

    const failedCount = pendingNodeIds.length;
    const changed = next.some((n, i) => n !== nodes[i]);
    return {
        nodes: changed ? next : nodes,
        changed,
        migratedCount,
        prepare: {
            attemptedCount,
            preparedCount: migratedCount,
            failedCount,
        },
        commit: {
            committedCount: migratedCount,
            pendingCount: failedCount,
        },
        failedCount,
        pendingNodeIds,
    };
}

export function attachCanvasStorageModeReconcileListener(options: {
    /** Independent documents wait for the active canvas migration to release the shared lock. */
    deferIfBusy?: boolean;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    getNodes: () => CanvasNode[];
    toast?: {
        loading?: (message: string) => string;
        success?: (message: string, durationMs?: number) => void;
        error?: (message: string, durationMs?: number) => void;
        remove?: (id: string) => void;
    };
}): () => void {
    let wasLocalCache = isCanvasLocalCacheMode();
    let running = false;

    const handler = () => {
        const nowLocal = isCanvasLocalCacheMode();
        if (nowLocal === wasLocalCache || running) return;
        const direction: 'to-oss' | 'to-local' = nowLocal ? 'to-local' : 'to-oss';
        wasLocalCache = nowLocal;

        if (direction === 'to-oss' && !isGlobalOssUploadEnabled()) return;
        if (isStorageTransactionActive() || !beginStorageTransaction('oss')) {
            if (!options.deferIfBusy) options.toast?.error?.('存储位置变更进行中，请稍后再切换素材存放方式', 4000);
            wasLocalCache = !nowLocal;
            return;
        }

        running = true;
        const loadingId = options.toast?.loading?.(
            direction === 'to-oss' ? '正在将画布素材同步至图床…' : '正在切换为本地缓存展示…',
        );

        void reconcileCanvasNodesOnStorageModeChange(options.getNodes(), direction)
            .then(({ nodes, changed, migratedCount, failedCount }) => {
                if (changed) {
                    options.setNodes(nodes);
                }
                if (direction === 'to-oss') {
                    if (migratedCount > 0) {
                        options.toast?.success?.(`已同步 ${migratedCount} 个节点至全局 OSS`, 4000);
                    } else if (changed) {
                        options.toast?.success?.('画布已切换至全局 OSS 模式', 3000);
                    }
                } else if (migratedCount > 0) {
                    options.toast?.success?.(`已恢复 ${migratedCount} 个节点为本地缓存展示`, 4000);
                }
                if (failedCount > 0) {
                    options.toast?.error?.(
                        `${failedCount} 个节点暂未完成迁移，已保留原素材引用`,
                        5000,
                    );
                }
            })
            .catch((e) => {
                console.warn('[canvasStorageModeReconcile] 画布模式同步失败:', e);
                options.toast?.error?.('画布模式切换同步未完成，请稍后重试', 5000);
            })
            .finally(() => {
                if (loadingId && options.toast?.remove) {
                    options.toast.remove(loadingId);
                }
                running = false;
                endStorageTransaction();
            });
    };

    window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, handler);
    if (options.deferIfBusy) window.addEventListener(STORAGE_TRANSACTION_EVENT, handler);
    return () => {
        window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, handler);
        if (options.deferIfBusy) window.removeEventListener(STORAGE_TRANSACTION_EVENT, handler);
    };
}
