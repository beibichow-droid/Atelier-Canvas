/**
 * 画布轻量壳 — 异步补齐本地缓存 / content_ref 预览 URL
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeCanvasCardThumbLookup } from '../utils/canvasCardThumbBridge';
import type { CanvasNode } from '../types';
import { contentStore } from '../utils/contentStore';
import { thumbnailStore } from '../utils/thumbnailStore';
import {
    getCanvasNodeThumbSyncUrl,
    resolveCanvasNodeThumbAssetIds,
    isGenNodeFullResolutionThumbUrl,
} from '../utils/canvasNodeThumbUrl';
import { isCanvasLocalCacheMode, isTauriAssetProtocolUrl, isTauriAssetUrlUnderCurrentCacheRoot } from '../utils/canvasStorageMode';
import {
    acceptAnimatedImageCanvasDisplayUrl,
    acceptCanvasLightShellDisplayUrl,
    isUsableLocalCacheContentRefThumb,
    shouldAllowVideoFileOnCanvasLightShell,
} from '../utils/canvasDisplayLoadPolicy';
import { shouldPreserveAnimatedImageDisplay } from '../utils/animatedImageDisplay';
import {
    isCanvasViewInteracting,
    isCanvasGestureReleaseQuiet,
    scheduleCanvasMediaUpdate,
    subscribeCanvasViewInteracting,
} from '../utils/canvasDragState';
import { subscribeMediaBlobInvalidation } from '../utils/mediaBlobInvalidation';
import { isTrustedSessionBlobUrl } from '../utils/helpers';
import {
    forgetRememberedCanvasNodeMediaSrc,
    getRememberedCanvasNodeMediaSrc,
    rememberCanvasNodeMediaSrc,
} from '../utils/canvasNodeMediaMemory';
import { isNodeGeneratingVisualActive } from '../utils/canvasNodeGeneratingVisual';
import { useNodeRuntimeGenerating } from '../stores/taskRuntimeStore';
import { stripOssImageProcessParams } from '../utils/ossThumbLodUrl';
import {
    ensureOssCanvasThumbDisplayUrl,
    hasOssServerThumbProcess,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
} from '../utils/globalOssMaterial';
import { getLatestCanvasView } from '../utils/canvasDragState';
import { getMirroredCanvasSelectedNodeIds } from '../utils/canvasSelectionGuard';

function isDeadLocalThumbUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    if (u.startsWith('blob:')) return true;
    return isTauriAssetProtocolUrl(u);
}
function isAuthoritativeCanvasThumbSyncUrl(url: string): boolean {
    const trimmed = String(url || '').trim();
    if (!trimmed || contentStore.isContentRef(trimmed)) return false;
    if (isCanvasLocalCacheMode()) {
        if (isTauriAssetProtocolUrl(trimmed) && !isTauriAssetUrlUnderCurrentCacheRoot(trimmed)) {
            return false;
        }
        return Boolean(acceptCanvasLightShellDisplayUrl(trimmed));
    }
    if (trimmed.startsWith('data:') || /^https?:\/\//i.test(trimmed)) return true;
    if (trimmed.startsWith('blob:')) {
        return isTrustedSessionBlobUrl(trimmed);
    }
    return false;
}

function isAuthoritativeCanvasThumbSyncUrlForNode(node: CanvasNode, url: string): boolean {
    if (!isAuthoritativeCanvasThumbSyncUrl(url)) return false;
    if (isGenNodeFullResolutionThumbUrl(node, url)) return false;
    return true;
}

const LOCAL_THUMB_RESOLVE_CONCURRENCY = 4;
let activeLocalThumbResolves = 0;

export type LocalThumbResolvePriority = {
    selected: number;
    distance: number;
    displayEdge: number;
};

/** 选中优先，其次离视口中心近，再其次屏幕上更大。并发仍是 4，不取消已在读的。 */
export function compareLocalThumbResolvePriority(
    a: LocalThumbResolvePriority,
    b: LocalThumbResolvePriority,
): number {
    return b.selected - a.selected || a.distance - b.distance || b.displayEdge - a.displayEdge;
}


/** 把视口优先分数压成队列 priority：选中 > 近 > 大。 */
export function localThumbPriorityScore(p: LocalThumbResolvePriority): number {
    // selected*1e9 保证压过距离；距离取负；displayEdge 微调
    return p.selected * 1_000_000_000 - Math.min(p.distance, 1_000_000) * 1_000 + Math.min(p.displayEdge, 999);
}

export function localThumbResolvePriority(node: CanvasNode): LocalThumbResolvePriority {
    const view = getLatestCanvasView();
    const zoom = view.zoom > 0 ? view.zoom : 1;
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
    const centerX = (-view.x + viewportWidth / 2) / zoom;
    const centerY = (-view.y + viewportHeight / 2) / zoom;
    const width = node.width || 0;
    const height = node.height || 0;
    return {
        selected: getMirroredCanvasSelectedNodeIds().has(node.id) ? 1 : 0,
        distance: Math.hypot(node.x + width / 2 - centerX, node.y + height / 2 - centerY),
        displayEdge: Math.max(width, height) * zoom,
    };
}

type LocalThumbWaiter = {
    resolve: () => void;
    reject: (error: Error) => void;
    signal?: AbortSignal;
    onAbort?: () => void;
    priority: LocalThumbResolvePriority;
};
const localThumbResolveWaiters: LocalThumbWaiter[] = [];
const LOCAL_THUMB_PRIORITY_LAST: LocalThumbResolvePriority = {
    selected: 0,
    distance: Number.POSITIVE_INFINITY,
    displayEdge: 0,
};

function releaseNextLocalThumbWaiter(): void {
    while (localThumbResolveWaiters.length > 0) {
        const waiter = localThumbResolveWaiters.shift();
        if (!waiter) return;
        if (waiter.onAbort) waiter.signal?.removeEventListener('abort', waiter.onAbort);
        if (waiter.signal?.aborted) continue;
        activeLocalThumbResolves += 1;
        waiter.resolve();
        return;
    }
}

async function withLocalThumbResolveSlot<T>(
    run: () => Promise<T>,
    signal?: AbortSignal,
    priority: LocalThumbResolvePriority = LOCAL_THUMB_PRIORITY_LAST,
): Promise<T> {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (activeLocalThumbResolves >= LOCAL_THUMB_RESOLVE_CONCURRENCY) {
        await new Promise<void>((resolve, reject) => {
            const waiter: LocalThumbWaiter = { resolve, reject, signal, priority };
            if (signal) {
                waiter.onAbort = () => {
                    const index = localThumbResolveWaiters.indexOf(waiter);
                    if (index >= 0) localThumbResolveWaiters.splice(index, 1);
                    reject(new DOMException('Aborted', 'AbortError'));
                };
                signal.addEventListener('abort', waiter.onAbort, { once: true });
            }
            localThumbResolveWaiters.push(waiter);
            localThumbResolveWaiters.sort((a, b) => compareLocalThumbResolvePriority(a.priority, b.priority));
        });
    } else {
        activeLocalThumbResolves += 1;
    }
    try {
        signal?.throwIfAborted();
        return await run();
    } finally {
        activeLocalThumbResolves -= 1;
        releaseNextLocalThumbWaiter();
    }
}

async function resolveLocalAnimatedOriginal(
    assetIds: string[],
    signal?: AbortSignal,
    priority?: LocalThumbResolvePriority,
): Promise<string | null> {
    const ids = [...new Set(assetIds.map((id) => String(id || '').trim()).filter(Boolean))];
    if (ids.length === 0) return null;
    return withLocalThumbResolveSlot(async () => {
        const { readLocalOriginalAssetAsUrl } = await import('../utils/historyLocalAssetResolve');
        for (const id of ids) {
            if (signal?.aborted) return null;
            try {
                const original = await readLocalOriginalAssetAsUrl(id);
                const safe = acceptAnimatedImageCanvasDisplayUrl(original);
                if (safe) return safe;
            } catch {
                /* ignore */
            }
        }
        return null;
    }, signal, priority);
}

async function resolveLocalCanvasThumb(
    assetIds: string[],
    signal?: AbortSignal,
    priority?: LocalThumbResolvePriority,
): Promise<string | null> {
    const ids = [...new Set(assetIds.map((id) => String(id || '').trim()).filter(Boolean))];
    if (ids.length === 0) return null;

        return withLocalThumbResolveSlot(async () => {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        const hasDiskCacheDir = localCacheManager.isAvailable();
        for (const id of ids) {
            if (signal?.aborted) return null;
            try {
                const { ensureLocalPreviewDisplayUrl } = await import('../utils/historyLocalAssetResolve');
                // 只绑 preview：缺图时落盘 WebP；视频禁止回退原片（对齐生产历史封面策略）
                const preview = await ensureLocalPreviewDisplayUrl(id, {
                    maxDim: 256,
                    allowVideoOriginal: shouldAllowVideoFileOnCanvasLightShell(),
                    signal,
                    priority: priority ? localThumbPriorityScore(priority) : 0,
                });
                if (preview) {
                    const safe = acceptCanvasLightShellDisplayUrl(preview);
                    if (safe) return safe;
                }
            } catch {
                signal?.throwIfAborted();
                /* ignore */
            }
            // 已有磁盘缓存目录时，readLocalPreviewThumbnailAsUrl 已刻意跳过 IDB；
            // 此处不再重复触发两遍无意义的 thumbnailStore 事务。
            if (hasDiskCacheDir) continue;
            signal?.throwIfAborted();
            try {
                const preview = await thumbnailStore.getPreview(id);
                if (preview) {
                    const safe = acceptCanvasLightShellDisplayUrl(preview);
                    if (safe) return safe;
                }
            } catch {
                /* ignore */
            }
            try {
                const thumbnail = await thumbnailStore.getThumbnail(id);
                if (thumbnail) {
                    const safe = acceptCanvasLightShellDisplayUrl(thumbnail);
                    if (safe) return safe;
                }
            } catch {
                /* ignore */
            }
        }
        return null;
    }, signal, priority);
}

function syncThumbUrlForNode(node: CanvasNode): string {
    return getCanvasNodeThumbSyncUrl(node);
}

async function resolveCanvasNodeThumbAsync(
    node: CanvasNode,
    syncUrl: string,
    signal?: AbortSignal,
): Promise<string | null> {
    const assetIds = resolveCanvasNodeThumbAssetIds(node, syncUrl);
    const st = (node.settings || {}) as Record<string, unknown>;
    const mosaicPreviewRef =
        node.type === 'preview' &&
        st._isStoryboardMosaic &&
        typeof st._stitchedPreviewUrl === 'string'
            ? String(st._stitchedPreviewUrl).trim()
            : '';

    const preserveAnimation = shouldPreserveAnimatedImageDisplay(node);
    const refCandidate =
        (contentStore.isContentRef(syncUrl) ? syncUrl : '') ||
        (mosaicPreviewRef && contentStore.isContentRef(mosaicPreviewRef) ? mosaicPreviewRef : '') ||
        (typeof node.content === 'string' && contentStore.isContentRef(node.content)
            ? node.content
            : '');
    if (refCandidate) {
        const id = contentStore.extractId(refCandidate);
        const cached = contentStore.getFromCacheSync(id);
        const cachedLooksLikeImage =
            !!cached && (!preserveAnimation || /data:image\/(gif|webp|svg\+xml)/i.test(cached));
        const cachedUsable =
            cachedLooksLikeImage &&
            (!isCanvasLocalCacheMode() ||
                isUsableLocalCacheContentRefThumb(cached, preserveAnimation));
        if (cachedUsable) return cached;
        try {
            if (preserveAnimation) {
                const original = await contentStore.get(id);
                if (
                    original &&
                    (!isCanvasLocalCacheMode() ||
                        isUsableLocalCacheContentRefThumb(original, true))
                ) {
                    return original;
                }
            } else if (isCanvasLocalCacheMode()) {
                const preview = await thumbnailStore.getThumbnail(id);
                if (preview && isUsableLocalCacheContentRefThumb(preview, false)) return preview;
                // 已有本地 assetId：改走磁盘 preview。getForZoom 会把整张原图 dataURL 交回来，
                // 轻壳拒掉后不再重试，抽帧节点就停在「图片加载中」。
                // 节点 id 会被收进 assetIds，不能把它当成磁盘素材。
                const diskAssetIds = assetIds.filter((assetId) => assetId !== node.id);
                if (diskAssetIds.length === 0) {
                    const loaded = await contentStore.getForZoom(id, 0.25);
                    if (loaded && isUsableLocalCacheContentRefThumb(loaded, false)) return loaded;
                }
            } else {
                const preview = await thumbnailStore.getThumbnail(id);
                if (preview) return preview;
                const loaded = await contentStore.getForZoom(id, 0.25);
                if (loaded) return loaded;
            }
        } catch {
            /* ignore */
        }
    }

    if (preserveAnimation) {
        const remote = String(
            ((node.settings || {}) as Record<string, unknown>)[OSS_REMOTE_URL_SETTING_KEY] || '',
        ).trim();
        const remoteSafe = acceptAnimatedImageCanvasDisplayUrl(remote);
        if (remoteSafe) return remoteSafe;
        if (assetIds.length > 0) {
            const original = await resolveLocalAnimatedOriginal(assetIds, signal, localThumbResolvePriority(node));
            if (original) return original;
        }
    }

    if (assetIds.length === 0) return null;
    if (isCanvasLocalCacheMode()) {
        return resolveLocalCanvasThumb(assetIds, signal, localThumbResolvePriority(node));
    }
    // OSS 模式下，仅当节点显式携带本地 assetId（不含自兜底 node.id）才查本地盘/IDB，
    // 避免空节点或纯 OSS 节点无谓触发本地 I/O 与 IndexedDB 事务。
    const explicitLocalAssetIds = assetIds.filter((id) => id !== node.id);
    const ossRemote = String(st[OSS_REMOTE_URL_SETTING_KEY] || '').trim();
    if (explicitLocalAssetIds.length === 0 || ossRemote) return null;
    for (const assetId of explicitLocalAssetIds) {
        try {
            const { ensureLocalPreviewDisplayUrl } = await import('../utils/historyLocalAssetResolve');
            const preview = await ensureLocalPreviewDisplayUrl(assetId, {
                maxDim: 256,
                allowVideoOriginal: shouldAllowVideoFileOnCanvasLightShell(),
                priority: localThumbPriorityScore(localThumbResolvePriority(node)),
            });
            if (preview) {
                const safe = acceptCanvasLightShellDisplayUrl(preview);
                if (safe) return safe;
            }
        } catch {
            /* ignore */
        }
        try {
            const { assetStore } = await import('../utils/assetStore');
            const url = await assetStore.getAssetUrl(assetId, node.content);
            if (url) {
                const safe = acceptCanvasLightShellDisplayUrl(url);
                if (safe) return safe;
            }
        } catch {
            /* ignore */
        }
    }
    return null;
}

function pickDisplayThumbUrl(
    url: string,
    lastResolved: string,
    preserveAnimation = false,
): string {
    if (preserveAnimation) {
        const next = acceptAnimatedImageCanvasDisplayUrl(url);
        if (next) return next;
        return acceptAnimatedImageCanvasDisplayUrl(lastResolved);
    }
    const trimmed = String(url || '').trim();
    if (trimmed && !contentStore.isContentRef(trimmed)) {
        if (isCanvasLocalCacheMode()) {
            const next = acceptCanvasLightShellDisplayUrl(trimmed);
            if (next && isTauriAssetProtocolUrl(next) && !isTauriAssetUrlUnderCurrentCacheRoot(next)) {
                return acceptCanvasLightShellDisplayUrl(lastResolved);
            }
            return next || acceptCanvasLightShellDisplayUrl(lastResolved);
        }
        // OSS：先 ensure（裸 images/ → 服务端缩放），再统一走轻壳闸门（拒超大 dataURL / 死 blob / 仍裸的原图）
        if (trimmed.startsWith('blob:')) {
            const trusted = acceptCanvasLightShellDisplayUrl(trimmed);
            if (trusted) return trusted;
            const last = String(lastResolved || '').trim();
            if (last && !last.startsWith('blob:')) {
                const fallback = ensureOssCanvasThumbDisplayUrl(last) || last;
                return acceptCanvasLightShellDisplayUrl(fallback);
            }
            return '';
        }
        const ensured = ensureOssCanvasThumbDisplayUrl(trimmed);
        if (ensured) return acceptCanvasLightShellDisplayUrl(ensured);
        if (
            /\/images\//i.test(trimmed) && !/\/thumbnails\//i.test(trimmed)
        ) {
            const last = String(lastResolved || '').trim();
            if (
                !last ||
                (/\/images\//i.test(last) && !/\/thumbnails\//i.test(last)) ||
                (last.startsWith('blob:') && !isTrustedSessionBlobUrl(last))
            ) {
                return '';
            }
            const fallback = ensureOssCanvasThumbDisplayUrl(last) || last;
            return acceptCanvasLightShellDisplayUrl(fallback);
        }
        return acceptCanvasLightShellDisplayUrl(trimmed);
    }
    if (isCanvasLocalCacheMode()) return acceptCanvasLightShellDisplayUrl(lastResolved);
    if (
        !lastResolved ||
        (/\/images\//i.test(lastResolved) && !/\/thumbnails\//i.test(lastResolved)) ||
        (lastResolved.startsWith('blob:') && !isTrustedSessionBlobUrl(lastResolved))
    ) {
        return '';
    }
    const lastEnsured = ensureOssCanvasThumbDisplayUrl(lastResolved) || lastResolved;
    return acceptCanvasLightShellDisplayUrl(lastEnsured);
}

export type CanvasNodeThumbSrc = {
    src: string;
    preferEager: boolean;
    onMediaLoad: () => void;
    onMediaError: () => void;
};

export function useCanvasNodeThumbSrc(node: CanvasNode): CanvasNodeThumbSrc {
    const runtimeGenerating = useNodeRuntimeGenerating(node.id);
    const auxKeepThumbWhileGenerating =
        node.type === 'input-image' &&
        (Boolean((node as { _expandPending?: boolean })._expandPending) ||
            Boolean(
                (node.settings as Record<string, unknown> | undefined)?._expandPending,
            ) ||
            Boolean(
                (node.settings as Record<string, unknown> | undefined)?._eraseResultNode,
            ) ||
            Boolean(
                (node.settings as Record<string, unknown> | undefined)?._expandResultNode,
            ));
    const generating =
        !auxKeepThumbWhileGenerating &&
        (runtimeGenerating ||
            node.isGenerating === true ||
            isNodeGeneratingVisualActive(node.id));
    // 生成中冻结新权威链，但保留已成功展示的轻壳 URL（qiaodomayi：旧图当毛玻璃底）。
    const syncUrl = generating ? '' : syncThumbUrlForNode(node);
    const preserveAnimation = shouldPreserveAnimatedImageDisplay(node);
    const rememberedAtRender = getRememberedCanvasNodeMediaSrc(node.id);
    const lastResolvedRef = useRef(rememberedAtRender);
    const failedLocalSrcRef = useRef('');
    const [localInvalidationEpoch, setLocalInvalidationEpoch] = useState(0);
    const [cardThumbEpoch, setCardThumbEpoch] = useState(0);
    const [src, setSrc] = useState(() =>
        isCanvasLocalCacheMode() && (isCanvasViewInteracting() || isCanvasGestureReleaseQuiet())
            ? pickDisplayThumbUrl('', rememberedAtRender, preserveAnimation)
            : pickDisplayThumbUrl(syncUrl, rememberedAtRender, preserveAnimation),
    );
    const recoveryRef = useRef<{ controller: AbortController; cancelCommit?: () => void } | null>(null);

    useEffect(() => subscribeCanvasCardThumbLookup(() => setCardThumbEpoch(epoch => epoch + 1)), []);

    useEffect(() => {
        if (!isCanvasLocalCacheMode()) return;
        return subscribeMediaBlobInvalidation((detail) => {
            const revoked = detail?.revokedUrls;
            if (revoked && revoked.size > 0) {
                const current = lastResolvedRef.current;
                const hitSync = Boolean(syncUrl && revoked.has(syncUrl));
                const hitResolved = Boolean(current && revoked.has(current));
                if (!hitSync && !hitResolved) {
                    // 定向淘汰未命中本节点（如走 asset.localhost 或仍在用的其他 blob），零重渲染。
                    return;
                }
            }
            failedLocalSrcRef.current = isDeadLocalThumbUrl(syncUrl) ? syncUrl : '';
            lastResolvedRef.current = '';
            setLocalInvalidationEpoch((epoch) => epoch + 1);
        });
    }, [syncUrl]);

    // 收敛依赖签名：避免节点进度/工具开关等无关 settings 字段改动时反复 abort 在途解析。
    const thumbSettings = (node.settings || {}) as Record<string, unknown>;
    const thumbGenList = Array.isArray(thumbSettings.generatedImages)
        ? (thumbSettings.generatedImages as Array<{ thumbUrl?: string; assetId?: string }>)
        : null;
    const thumbSelectedIdx = Math.max(0, Number(thumbSettings.selectedMjImageIndex ?? thumbSettings.selectedPreviewImageIndex ?? 0));
    const thumbSelectedItem = thumbGenList?.[Math.min(thumbSelectedIdx, Math.max(0, thumbGenList.length - 1))];
    const thumbSettingsKey = [
        thumbSelectedIdx,
        thumbSettings._assetId ?? '',
        thumbSettings._contentAssetId ?? '',
        thumbSettings._localCacheAssetId ?? '',
        thumbSettings._thumbnailAssetId ?? '',
        thumbSettings._canvasDisplayPreviewUrl ?? '',
        thumbSettings[OSS_THUMBNAIL_URL_SETTING_KEY] ?? '',
        thumbSettings[OSS_REMOTE_URL_SETTING_KEY] ?? '',
        thumbSettings.videoPosterUrl ?? '',
        thumbSettings.mediaType ?? '',
        thumbSettings.mediaRevision ?? '',
        Array.isArray(thumbSettings._mjPreviewAssetIds) ? (thumbSettings._mjPreviewAssetIds as unknown[]).join(',') : '',
        Array.isArray(thumbSettings._mjAssetIds) ? (thumbSettings._mjAssetIds as unknown[]).join(',') : '',
        thumbGenList?.length ?? '',
        thumbSelectedItem?.assetId ?? '',
        thumbSelectedItem?.thumbUrl ?? '',
    ].join('|');

    useEffect(() => {
        recoveryRef.current?.controller.abort();
        recoveryRef.current?.cancelCommit?.();
        recoveryRef.current = null;
        if (generating) {
            return;
        }
        const skipKnownDeadLocalSrc =
            isCanvasLocalCacheMode() &&
            isDeadLocalThumbUrl(syncUrl) &&
            failedLocalSrcRef.current === syncUrl;
        if (
            failedLocalSrcRef.current &&
            syncUrl &&
            failedLocalSrcRef.current !== syncUrl &&
            !isDeadLocalThumbUrl(syncUrl)
        ) {
            failedLocalSrcRef.current = '';
        }
        const remembered = getRememberedCanvasNodeMediaSrc(node.id);
        const fallback =
            (lastResolvedRef.current && lastResolvedRef.current !== failedLocalSrcRef.current
                ? lastResolvedRef.current
                : '') ||
            (remembered && remembered !== failedLocalSrcRef.current ? remembered : '');
        const immediate = skipKnownDeadLocalSrc
            ? fallback
            : pickDisplayThumbUrl(syncUrl, fallback, preserveAnimation);
        let cancelled = false;
        const controller = new AbortController();
        let cancelCommit: (() => void) | undefined;
        const scheduleCommit = (commit: () => void) => {
            cancelCommit?.();
            cancelCommit = scheduleCanvasMediaUpdate(() => {
                if (!cancelled) commit();
            });
        };
        const cleanup = () => {
            cancelled = true;
            controller.abort();
            cancelCommit?.();
            recoveryRef.current?.controller.abort();
            recoveryRef.current?.cancelCommit?.();
            recoveryRef.current = null;
        };

        /** 权威同步缩略图：直接落地并返回 true；否则先落地占位 URL 并返回 false（需继续异步解析） */
        const commitImmediateSrc = (): boolean => {
            if (cancelled) return true;
            setSrc(immediate);
            if (
                syncUrl &&
                !contentStore.isContentRef(syncUrl) &&
                !skipKnownDeadLocalSrc &&
                isAuthoritativeCanvasThumbSyncUrlForNode(node, syncUrl)
            ) {
                lastResolvedRef.current = syncUrl;
                rememberCanvasNodeMediaSrc(node.id, syncUrl);
                return true;
            }
            return false;
        };

        const runAsyncResolve = () => {
            if (cancelled || controller.signal.aborted) return;
            void (async () => {
                try {
                    const resolved = await resolveCanvasNodeThumbAsync(node, syncUrl, controller.signal);
                    if (cancelled || !resolved || contentStore.isContentRef(resolved)) return;

                    const commit = () => {
                        const latestSync = syncThumbUrlForNode(node);
                        const next = isAuthoritativeCanvasThumbSyncUrlForNode(node, latestSync)
                            ? latestSync : resolved;
                        lastResolvedRef.current = next;
                        rememberCanvasNodeMediaSrc(node.id, next);
                        setSrc(next);
                    };
                    if (isCanvasLocalCacheMode()) scheduleCommit(commit);
                    else commit();
                } catch (error) {
                    if (error instanceof DOMException && error.name === 'AbortError') return;
                    console.warn('[useCanvasNodeThumbSrc] async resolve failed:', error);
                }
            })();
        };

        const finish = () => {
            if (commitImmediateSrc()) return;
            runAsyncResolve();
        };

        if (isCanvasLocalCacheMode()) {
            // 已展示的缓存命中无需重新排队；新 src（含异步完成）统一分帧落地。
            if (!isCanvasViewInteracting() && !isCanvasGestureReleaseQuiet() && immediate === src) finish();
            else scheduleCommit(finish);
            return cleanup;
        }

        // 平移/缩放/拖节点中不立刻挂新图：避免 N 个完成节点同帧 decode + 纹理上传与 transform 抢帧。
        // 松手后也走 scheduleCommit 分帧落地，避免 OSS 模式松手首帧集中触发所有新入屏节点挂载与解码。
        if (isCanvasViewInteracting()) {
            const unsub = subscribeCanvasViewInteracting((active) => {
                if (!active) {
                    unsub();
                    scheduleCommit(finish);
                }
            });
            return () => {
                cleanup();
                unsub();
            };
        }

        if (isCanvasGestureReleaseQuiet() && immediate !== src) {
            scheduleCommit(finish);
            return cleanup;
        }

        finish();
        return cleanup;
    }, [generating, node.id, node.type, node.content, thumbSettingsKey, syncUrl, localInvalidationEpoch, cardThumbEpoch, preserveAnimation]);

    const onMediaLoad = useCallback(() => {
        if (generating) return;
        const loaded = pickDisplayThumbUrl(src, lastResolvedRef.current, preserveAnimation);
        if (!loaded || contentStore.isContentRef(loaded)) return;
        // images/?process 保留缩放参；裸原图禁止写入记忆。动图必须记住原文件。
        const isBareImages =
            /\/images\//i.test(loaded) &&
            !/\/thumbnails\//i.test(loaded) &&
            !hasOssServerThumbProcess(loaded);
        if (isBareImages && !preserveAnimation) return;
        const base =
            /\/images\//i.test(loaded) && hasOssServerThumbProcess(loaded)
                ? loaded
                : stripOssImageProcessParams(loaded) || loaded;
        lastResolvedRef.current = base;
        rememberCanvasNodeMediaSrc(node.id, base);
    }, [generating, node.id, src, preserveAnimation]);

    const onMediaError = useCallback(() => {
        if (generating) return;
        const failed = pickDisplayThumbUrl(src, lastResolvedRef.current, preserveAnimation);
        forgetRememberedCanvasNodeMediaSrc(node.id, failed);

        // 全局 OSS：死 blob 回落 HTTPS 缩略图 / 原图缩放链，避免控制台反复 ERR_FILE_NOT_FOUND
        if (!isCanvasLocalCacheMode() && failed.startsWith('blob:')) {
            failedLocalSrcRef.current = failed;
            const sync = syncThumbUrlForNode(node);
            const httpsFallback =
                (sync && !sync.startsWith('blob:') ? pickDisplayThumbUrl(sync, '', preserveAnimation) : '') ||
                (() => {
                    const st = (node.settings || {}) as Record<string, unknown>;
                    const candidates = [
                        st[OSS_THUMBNAIL_URL_SETTING_KEY],
                        st[OSS_REMOTE_URL_SETTING_KEY],
                        typeof node.content === 'string' ? node.content : '',
                    ];
                    for (const raw of candidates) {
                        const u = String(raw || '').trim();
                        if (!u || u.startsWith('blob:') || contentStore.isContentRef(u)) continue;
                        const next = pickDisplayThumbUrl(u, '', preserveAnimation);
                        if (next) return next;
                    }
                    return '';
                })();
            if (httpsFallback) {
                lastResolvedRef.current = httpsFallback;
                setSrc(httpsFallback);
            }
            return;
        }

        if (!isCanvasLocalCacheMode() || !isDeadLocalThumbUrl(failed)) {
            return;
        }
        if (failedLocalSrcRef.current === failed) {
            // 同一死链已重试过：清掉 src，避免 500 刷屏
            setSrc('');
            return;
        }
        failedLocalSrcRef.current = failed;

        recoveryRef.current?.controller.abort();
        recoveryRef.current?.cancelCommit?.();
        const recovery = { controller: new AbortController(), cancelCommit: undefined as (() => void) | undefined };
        recoveryRef.current = recovery;

        void (async () => {
            const assetIds = resolveCanvasNodeThumbAssetIds(node, failed);
            try {
                const { invalidateLocalPreviewDisplayUrlCache } = await import(
                    '../utils/historyLocalAssetResolve'
                );
                invalidateLocalPreviewDisplayUrlCache({ assetIds, failedUrl: failed });
            } catch {
                /* ignore */
            }
            try {
                const restored = assetIds.length
                    ? await resolveLocalCanvasThumb(assetIds, recovery.controller.signal, localThumbResolvePriority(node))
                    : null;
                if (recovery.controller.signal.aborted) return;
                recovery.cancelCommit = scheduleCanvasMediaUpdate(() => {
                    if (recovery.controller.signal.aborted) return;
                    if (!restored || restored === failed) { setSrc(''); return; }
                    lastResolvedRef.current = restored;
                    rememberCanvasNodeMediaSrc(node.id, restored);
                    setSrc(restored);
                });
            } catch (error) {
                if (!recovery.controller.signal.aborted) console.warn('[useCanvasNodeThumbSrc] recovery failed:', error);
            }
        })();
    }, [generating, node, src, preserveAnimation]);

    return {
        src: pickDisplayThumbUrl(src, lastResolvedRef.current, preserveAnimation),
        preferEager: Boolean(src) && getRememberedCanvasNodeMediaSrc(node.id) === src,
        onMediaLoad,
        onMediaError,
    };
}
