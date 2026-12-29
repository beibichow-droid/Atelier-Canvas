/**
 * 节点资源清理工具
 *
 * 用于释放节点占用的 Blob URL 和其他资源
 * 防止 Native Memory 泄漏
 */

import type { CanvasNode } from '../types';
import { isMaterialLibraryBlobUrlProtected } from './materialLibraryBlobRegistry';
import {
    getAssetIdForDisplayBlobUrl,
    releaseTransientBlobUrlIfUnprotected,
    unregisterDisplayUrlMappings,
} from './helpers';
import { isBlobUrlRenderedInDom, releaseLocalObjectUrlByUrl } from './localObjectUrlRegistry';
import { LOCAL_CACHE_ASSET_SETTING_KEY } from './historyLocalAssetResolve';
import { localCacheManager } from '../hooks/useCacheDirectory';

/** 同一会话内已清理过的节点，避免 setState 重入 / 批量删除时重复 revoke */
const cleanedNodeSessionIds = new Set<string>();

function collectLocalCacheAssetIds(node: CanvasNode): Set<string> {
    const ids = new Set<string>();
    const st = (node.settings || {}) as Record<string, unknown>;
    for (const key of ['_localCacheAssetId', '_contentAssetId', '_assetId', LOCAL_CACHE_ASSET_SETTING_KEY]) {
        const v = st[key];
        if (typeof v === 'string' && v.trim()) ids.add(v.trim());
    }
    const contentAssetId = (node as { _contentAssetId?: string })._contentAssetId;
    if (typeof contentAssetId === 'string' && contentAssetId.trim()) {
        ids.add(contentAssetId.trim());
    }
    return ids;
}

function isLocalCacheManagedBlobUrl(url: string): boolean {
    if (!url?.startsWith('blob:')) return false;
    try {
        return localCacheManager.isManagedBlobUrl(url);
    } catch {
        return false;
    }
}

/**
 * 本地缓存 / assetId 映射的 blob 与 OSS 直链一样由磁盘兜底，删除节点时不 revoke，
 * 避免触发 recoverDeadBlobUrl → updateNode 的连锁重绘。
 *
 * 【内存优化】改为引用级判断：只有「仍被其他存活节点引用 / 素材库保护 / 仍渲染在 DOM」的
 * blob 才保留；托管条目交由 registry 释放；已登记显示映射的条目先注销映射再 revoke。
 * 修复：之前 `getAssetIdForDisplayBlobUrl` 非空 / 节点带 assetId 就整体跳过 revoke，
 * 导致删除节点后 blob 永久滞留（两种存储模式都涨的头号来源之一）。
 */
function shouldRevokeBlobUrl(
    url: string,
    node: CanvasNode,
    referencedUrls: Set<string>,
    nodeLocalAssetIds: Set<string>,
): boolean {
    if (!url?.startsWith('blob:')) return false;
    if (isBlobUrlProtected(url, referencedUrls)) return false;
    // 仍在 DOM 中渲染（打开的历史面板/灯箱/其它节点仍在使用该 URL）→ 必须保留
    if (isBlobUrlRenderedInDom(url)) return false;
    // 托管条目：由 registry 负责释放（revoke + 出注册表），调用方不直接 revoke
    if (isLocalCacheManagedBlobUrl(url)) {
        releaseLocalObjectUrlByUrl(url);
        return false;
    }
    // 已登记显示映射：先注销映射，再由下方 revoke 释放 Blob
    if (getAssetIdForDisplayBlobUrl(url)) {
        unregisterDisplayUrlMappings(url);
    }
    return true;
}

function isBlobUrlProtected(url: string, referencedUrls: Set<string>): boolean {
    return referencedUrls.has(url) || isMaterialLibraryBlobUrlProtected(url);
}

/** 收集节点内所有可能持有 blob URL 的字段（删除节点时逐一判断是否释放） */
export function collectNodeBlobUrls(node: CanvasNode): string[] {
    const urls: string[] = [];
    const push = (u: unknown) => {
        const s = String(u || '').trim();
        if (s.startsWith('blob:')) urls.push(s);
    };
    const st = (node.settings || {}) as Record<string, unknown>;

    push(node.content);
    push(st._blobUrl);
    push(st._canvasDisplayPreviewUrl);
    push(st._localOriginalUrlHint);
    push(st._localVideoPlaybackUrl);
    push(st._pendingRemoteResultUrl);
    push(st.videoPosterUrl);
    push(node.selectedPreviewImage);

    for (const listKey of ['previewMjImages', 'mjImages', 'batchImages']) {
        const list = st[listKey];
        if (Array.isArray(list)) list.forEach((u) => push(u));
    }
    const generatedImages = Array.isArray(st.generatedImages) ? st.generatedImages : [];
    for (const gi of generatedImages) {
        const g = (gi || {}) as Record<string, unknown>;
        push(g.thumbUrl);
        push(g.fullUrl);
        push(g.url);
    }
    if (Array.isArray(node.previewMjImages)) node.previewMjImages.forEach(push);

    if (node.selectedKeyframes && Array.isArray(node.selectedKeyframes)) {
        node.selectedKeyframes.forEach((frame) => push(frame?.url));
    }
    if (node.frames && Array.isArray(node.frames)) {
        node.frames.forEach((frame) => push(frame?.url));
    }
    if (node.shots && Array.isArray(node.shots)) {
        node.shots.forEach((shot) => {
            push(shot?.image_url);
            push(shot?.video_url);
        });
    }
    return urls;
}

/** 收集画布上仍存活节点引用的 blob URL */
export function collectReferencedBlobUrls(nodes: CanvasNode[]): Set<string> {
    const referencedBlobUrls = new Set<string>();
    nodes.forEach((node) => {
        collectNodeBlobUrls(node).forEach((url) => referencedBlobUrls.add(url));
    });
    return referencedBlobUrls;
}

function tryRevokeBlobUrl(url: string): boolean {
    try {
        URL.revokeObjectURL(url);
        return true;
    } catch {
        return false;
    }
}

/**
 * 安全清理单个节点的所有资源（跳过被其他节点引用的URL）
 * @param node 要清理的节点
 * @param referencedUrls 被其他节点引用的URL集合
 */
export function cleanupNodeSafe(node: CanvasNode, referencedUrls: Set<string>): void {
    if (cleanedNodeSessionIds.has(node.id)) return;
    cleanedNodeSessionIds.add(node.id);
    if (cleanedNodeSessionIds.size > 4000) {
        cleanedNodeSessionIds.clear();
        cleanedNodeSessionIds.add(node.id);
    }

    const nodeLocalAssetIds = collectLocalCacheAssetIds(node);
    let cleanedCount = 0;
    let skippedCount = 0;

    const revokeOrSkip = (url: string | undefined) => {
        if (!url?.startsWith('blob:')) return;
        if (!shouldRevokeBlobUrl(url, node, referencedUrls, nodeLocalAssetIds)) {
            skippedCount++;
            return;
        }
        if (tryRevokeBlobUrl(url)) cleanedCount++;
    };

    collectNodeBlobUrls(node).forEach((url) => revokeOrSkip(url));

    if (import.meta.env.DEV && (cleanedCount > 0 || skippedCount > 0)) {
        console.debug(
            `[Cleanup] Node ${node.id} (${node.type}): Released ${cleanedCount} Blob URLs, Skipped ${skippedCount} (shared / rendered / disk-backed)`,
        );
    }
}

/**
 * 【内存】节点卸载（视口虚拟化 / 组件卸载）时释放未被任何系统托管的临时 blob URL。
 * 仅释放「非 registry 托管、未登记显示映射、且不在 DOM」的裸 createObjectURL 结果；
 * 托管/登记/渲染中的 URL 一律保留，由各自机制负责。
 * 供 CanvasNodeWrapper 卸载清理调用，不替代删除节点时的 cleanupNodeSafe。
 */
export function releaseNodeTransientBlobUrls(node: CanvasNode): void {
    try {
        collectNodeBlobUrls(node).forEach((url) => releaseTransientBlobUrlIfUnprotected(url));
    } catch {
        /* ignore */
    }
}

/**
 * 清理单个节点的所有资源
 */
export function cleanupNode(node: CanvasNode): void {
    cleanupNodeSafe(node, new Set());
}

/**
 * 批量清理多个节点
 */
export function cleanupNodes(nodes: CanvasNode[]): void {
    const referenced = collectReferencedBlobUrls([]);
    nodes.forEach((node) => cleanupNodeSafe(node, referenced));
}

/**
 * 清理节点数组中的特定节点
 */
export function cleanupNodeById(nodes: CanvasNode[], nodeId: string): void {
    const node = nodes.find((n) => n.id === nodeId);
    if (node) {
        const referenced = collectReferencedBlobUrls(nodes.filter((n) => n.id !== nodeId));
        cleanupNodeSafe(node, referenced);
    } else if (import.meta.env.DEV) {
        console.warn(`[Cleanup] Node not found: ${nodeId}`);
    }
}

/** 批量删除节点时一次性清理，referenced 集只算一次 */
export function cleanupNodesBatch(
    nodesToDelete: CanvasNode[],
    remainingNodes: CanvasNode[],
): void {
    const referenced = collectReferencedBlobUrls(remainingNodes);
    nodesToDelete.forEach((node) => cleanupNodeSafe(node, referenced));
}
