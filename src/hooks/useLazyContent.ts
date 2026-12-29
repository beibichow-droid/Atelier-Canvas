/**
 * useLazyContent - 懒加载节点内容 Hook
 * 
 * 当节点内容是引用（content_ref:xxx）时，从 IndexedDB 加载实际内容
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { contentStore } from '../utils/contentStore';
import { thumbnailStore } from '../utils/thumbnailStore';  // 【打包修复】静态导入，避免打包后动态 import 失败
import { localCacheManager } from './useCacheDirectory';   // 【资源缓存】优先从本地读取缩略图，减少 IDB 依赖
import { subscribeCanvasViewInteracting, isCanvasViewInteracting } from '../utils/canvasDragState';
import { getDeviceTierConfig } from '../utils/deviceTier';
import { isMediaUnavailablePlaceholderUrl } from '../utils/urlConverter';
import { shouldMapOssUrlForDisplay } from '../utils/ossUrlLocalCache';
import { isOssPublicHttpUrl } from '../utils/globalOssMaterial';
import { coerceCanvasMediaUrl } from '../utils/image';
import { enqueueOssUrlMapping, type UrlPriority } from '../utils/ossUrlPriorityQueue';
import { isCanvasProjectBootOssDeferred } from '../utils/canvasProjectBoot';
import { isTrustedSessionBlobUrl, releaseTransientBlobUrlIfUnprotected } from '../utils/helpers';
import {
    clearInternedLazyDisplayUrls,
    internLazyDisplayUrl,
    isOversizedLazyInlineString,
    rejectOversizedLazyInline,
} from '../utils/lazyContentHeapPolicy';
import {
    isCanvasLocalCacheMode,
    isCanvasOssDisplayMode,
    resolveCanvasLocalModeDisplayUrl,
} from '../utils/canvasStorageMode';

/**
 * 距离阈值，【恢复 1-99 节点行为】不再按节点数区分
 */
const getDistanceThreshold = (_nodeCount: number): number => {
    return 1500;
};

/**
 * 【第三阶段优化】节点类型加载优先级
 */
const getLoadPriority = (nodeType: string): 'high' | 'medium' | 'low' => {
    // 文字、预览、图片输入：优先加载，常态显示
    if (nodeType === 'text-node' || nodeType === 'preview' || nodeType === 'input-image') return 'high';
    // 视频节点延迟加载
    if (nodeType === 'video-input' || nodeType === 'gen-video' || nodeType === 'motion-control') return 'low';
    return 'medium';
};

const isStickyMediaNodeType = (nodeType: string): boolean =>
    nodeType === 'input-image' ||
    nodeType === 'preview' ||
    nodeType === 'video-input' ||
    nodeType === 'gen-image' ||
    nodeType === 'gen-video';

function loadedOrUndef(value: string | null | undefined): string | undefined {
    return value ?? undefined;
}

/** OSS 视频常态播放应直接交给 <video>，不能因 useOriginal=true 被误判为原像素图片工具链。 */
function isOssVideoPlaybackUrl(url: string | undefined): boolean {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u)) return false;
    const path = u.split(/[?#]/, 1)[0] || '';
    return /\/videos\//i.test(path) || /\.(mp4|webm|mov|m4v)$/i.test(path);
}

/** 平移/缩放结束统一广播，替代每个 hook 实例 100ms 轮询 */
const panResumeListeners = new Set<() => void>();
let canvasLazyResumeBroadcastReady = false;

function isCanvasLazyLoadPaused(): boolean {
    return isCanvasViewInteracting();
}

function ensureCanvasLazyResumeBroadcast(): void {
    if (canvasLazyResumeBroadcastReady) return;
    canvasLazyResumeBroadcastReady = true;
    const notifyIfIdle = () => {
        if (isCanvasViewInteracting()) return;
        panResumeListeners.forEach((fn) => {
            try {
                fn();
            } catch (e) {
                console.error('[useLazyContent] canvas lazy resume listener error:', e);
            }
        });
    };
    subscribeCanvasViewInteracting((active) => {
        if (!active) notifyIfIdle();
    });
}

function subscribePanResume(listener: () => void): () => void {
    ensureCanvasLazyResumeBroadcast();
    panResumeListeners.add(listener);
    return () => {
        panResumeListeners.delete(listener);
    };
}

interface UseLazyContentOptions {
    /** 是否启用懒加载 */
    enabled?: boolean;
    /** 加载失败时的占位符 */
    placeholder?: string;
    /** 是否加载缩略图而不是原图（64px 小图） */
    useThumbnail?: boolean;
    /** 是否加载预览图（400px，用于节点内展示，缩略不过度） */
    usePreview?: boolean;
    /** 强制加载原图（如 Lightbox 全屏查看），默认 false 为省内存用预览图 */
    useOriginal?: boolean;
    /** 【性能优化】渲染质量等级，用于决定是否加载内容 */
    renderQuality?: 'low' | 'medium' | 'high';
    /** 【性能优化】节点到视口中心的距离（世界坐标），用于决定是否加载内容 */
    distanceToViewportCenter?: number;
    /** 【性能优化】是否应该加载内容（由外部计算） */
    shouldLoadContent?: boolean;
    /** 【第三阶段优化】节点类型，用于优先级判断 */
    nodeType?: string;
    /** 【第三阶段优化】总节点数量，用于动态调整阈值 */
    totalNodeCount?: number;
    /** 预览窗口缩略图：为 true 时不移出视窗暂停加载，优先缓存常态显示，避免移回时重复加载 */
    preferConstantDisplay?: boolean;
    /**
     * 禁用自动写入缩略图/预览图到 ThumbnailStore。
     * 用于“桌面拖入/系统复制/本地文件导入”等场景：只显示原图内容，不生成 thumbnail。
     */
    disableThumbnailStoreWrites?: boolean;
    /** blob: 失效时按 assetId 从 assetStore 重建 URL（需与节点 settings._assetId 等一致） */
    blobRecoveryAssetIds?: string[];
    /** 批量懒加载：与 rawContents 下标对齐的 assetId 列表，用于逐槽 blob 恢复 */
    blobRecoveryAssetIdsPerIndex?: (string[] | undefined)[];
    /** 重建成功后回调，便于 updateNode 把新 URL 写回节点，避免仅本地 state 有效 */
    onBlobUrlRecovered?: (newUrl: string) => void;
    /** 灯箱等：OSS HTTPS 直链展示，不 fetch 映射（避免 localhost CORS） */
    allowDirectOssUrl?: boolean;
    /** 允许无 assetId 的 blob: 会话 URL 直接展示（素材库/导入等），不视为失效 blob */
    allowSessionBlob?: boolean;
    /** 批量懒加载时仅加载这些下标（其余跳过 IDB/OSS 解码）；不传则全部加载 */
    loadOnlyIndices?: number[];
    /** 画布节点 id：OSS 映射队列用于视口提优（对齐 visibleNodeIds） */
    canvasNodeId?: string;
    /** 内部 / 批量路径：OSS 映射队列 key（单内容 hook 由 canvasNodeId 推导） */
    ossQueueNodeId?: string;
    /** OSS URL 映射优先级（默认 medium） */
    ossMapPriority?: UrlPriority;
}

interface UseLazyContentResult {
    /** 实际内容（加载后）或原始内容 */
    content: string | undefined;
    /** 是否正在加载 */
    isLoading: boolean;
    /** 是否加载失败 */
    hasError: boolean;
    /** 是否是从 IndexedDB 加载的 */
    isFromStore: boolean;
}

// Mac WKWebView 堆紧张；Win WebView2 亦需保守 LRU — 按 deviceTier 分档
const isMacPlatform = typeof navigator !== 'undefined' && (
    navigator.platform.toLowerCase().includes('mac') || navigator.userAgent.toLowerCase().includes('mac')
);

function resolveLazyContentCacheLimits(): { maxBytes: number; maxItems: number } {
    const tierCfg = getDeviceTierConfig();
    let maxBytes = tierCfg.lazyContentCacheMaxBytes;
    let maxItems = tierCfg.lazyContentCacheMaxItems;
    if (isMacPlatform) {
        maxBytes = Math.min(maxBytes, 32 * 1024 * 1024);
        maxItems = Math.min(maxItems, 128);
    }
    return { maxBytes, maxItems };
}

const lazyCacheLimits = resolveLazyContentCacheLimits();
let MAX_CACHE_SIZE = lazyCacheLimits.maxBytes;
let MAX_CACHE_ITEMS = lazyCacheLimits.maxItems;
const globalContentCache = new Map<string, string>();
let currentCacheSize = 0;
const cacheAccessOrder: string[] = []; // LRU 访问顺序

/** 内存压力释放：清掉各 hook 内 useState 持有的 base64/blob，真正降低 JS 堆（仅清 Map 不够） */
let memoryReleasedEpoch = 0;
export type ReleaseLazyContentMemoryOptions = {
    /**
     * 闲置/会话回收：清掉后不要立刻按 assetId 回填（否则 sticky 节点瞬间把堆顶回去）。
     * 等 canvasActivity 再按需重载。一键清理可视情况传 false。
     */
    deferRestore?: boolean;
};
export function releaseLazyContentMemory(options?: ReleaseLazyContentMemoryOptions): void {
    memoryReleasedEpoch += 1;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(
            new CustomEvent('lazyContentMemoryRelease', {
                detail: {
                    epoch: memoryReleasedEpoch,
                    deferRestore: options?.deferRestore === true,
                },
            }),
        );
    }
}

/**
 * 更新缓存（带 LRU 淘汰）
 * 巨型 data URL 一律拒绝；更新已有 key 时也按字节/条数预算淘汰。
 */
function evictOldestCacheEntry(): boolean {
    const oldestId = cacheAccessOrder.shift();
    if (!oldestId) return false;
    if (!globalContentCache.has(oldestId)) return true;
    const oldContent = globalContentCache.get(oldestId);
    if (oldContent) {
        currentCacheSize -= oldContent.length * 2;
        if (oldContent.startsWith('blob:')) {
            releaseTransientBlobUrlIfUnprotected(oldContent);
        }
    }
    globalContentCache.delete(oldestId);
    return true;
}

function updateCache(id: string, content: string): void {
    if (!content || isOversizedLazyInlineString(content)) return;

    const contentSize = content.length * 2; // JS 字符串每个字符 2 字节
    if (contentSize > MAX_CACHE_SIZE / 2) return;

    if (globalContentCache.has(id)) {
        const previous = globalContentCache.get(id);
        if (previous === content) {
            const existingIndex = cacheAccessOrder.indexOf(id);
            if (existingIndex > -1) cacheAccessOrder.splice(existingIndex, 1);
            cacheAccessOrder.push(id);
            return;
        }
        currentCacheSize -= previous ? previous.length * 2 : 0;
        globalContentCache.delete(id);
        const existingIndex = cacheAccessOrder.indexOf(id);
        if (existingIndex > -1) cacheAccessOrder.splice(existingIndex, 1);
        if (previous?.startsWith('blob:') && previous !== content) {
            releaseTransientBlobUrlIfUnprotected(previous);
        }
    }

    while (
        (currentCacheSize + contentSize > MAX_CACHE_SIZE || globalContentCache.size >= MAX_CACHE_ITEMS) &&
        cacheAccessOrder.length > 0
    ) {
        if (!evictOldestCacheEntry()) break;
    }
    currentCacheSize = Math.max(0, currentCacheSize);
    if (currentCacheSize + contentSize > MAX_CACHE_SIZE) return;

    globalContentCache.set(id, content);
    cacheAccessOrder.push(id);
    currentCacheSize += contentSize;
}

async function internAndCache(cacheKey: string, loadedContent: string): Promise<string | undefined> {
    const display = await internLazyDisplayUrl(loadedContent);
    if (!display || isOversizedLazyInlineString(display)) return undefined;
    updateCache(cacheKey, display);
    return display;
}

/**
 * 【粘贴无延迟】粘贴前预热内容缓存：粘贴后节点仍用 content_ref，挂载时从缓存同步取内容，直接显示
 */
export function warmContentCacheForPaste(contentId: string, content: string): void {
    updateCache(contentId, content);
}

/**
 * 【资源缓存】优先从本地缓存读取缩略图，减少 IDB 依赖；本地无则走 thumbnailStore
 */
async function getThumbnailWithLocalFirst(contentId: string, size: 'thumb' | 'preview'): Promise<string | null> {
    if (localCacheManager.isAvailable() && localCacheManager.hasThumbnail(contentId, size)) {
        const fromLocal = await localCacheManager.readThumbnail(contentId, size);
        if (fromLocal) return fromLocal;
    }
    return size === 'thumb' ? thumbnailStore.getThumbnail(contentId) : thumbnailStore.getPreview(contentId);
}

/**
 * 懒加载节点内容
 * @param rawContent 原始内容（可能是引用或实际内容）
 * @param options 选项
 */
export function useLazyContent(
    rawContentInput: string | undefined,
    options: UseLazyContentOptions = {}
): UseLazyContentResult {
    // 导入/反序列化后 content 偶发非 string；统一为可安全 startsWith 的 URL
    const rawContent =
        coerceCanvasMediaUrl(rawContentInput) ??
        (typeof rawContentInput === 'string' ? rawContentInput : undefined);
    const { 
        enabled = true, 
        placeholder, 
        useThumbnail = false, 
        usePreview = false,
        useOriginal = false,
        renderQuality = 'high',
        distanceToViewportCenter = 0,
        shouldLoadContent = true,
        nodeType = 'unknown',
        totalNodeCount = 0,
        preferConstantDisplay = false,
        disableThumbnailStoreWrites = false,
        blobRecoveryAssetIds,
        onBlobUrlRecovered,
        allowSessionBlob = false,
        allowDirectOssUrl = false,
        canvasNodeId,
        ossMapPriority,
    } = options;

    const ossQueueNodeId = canvasNodeId?.trim() || `${nodeType}:${rawContent?.substring(0, 48) ?? ''}`;
    const resolvedOssMapPriority: UrlPriority =
        ossMapPriority ??
        (renderQuality === 'low' ? 'low' : renderQuality === 'high' ? 'high' : 'medium');

    const onBlobUrlRecoveredRef = useRef(onBlobUrlRecovered);
    onBlobUrlRecoveredRef.current = onBlobUrlRecovered;

    const blobRecoveryKey = useMemo(
        () => (blobRecoveryAssetIds?.filter(Boolean) ?? []).join('\0'),
        [blobRecoveryAssetIds]
    );
    
    // 检查是否是引用
    const isRef = useMemo(() => rawContent ? contentStore.isContentRef(rawContent) : false, [rawContent]);
    
    const cacheKeySuffix = useOriginal ? '' : (usePreview ? '_preview' : (useThumbnail ? '_thumb' : '_preview'));
    
    // 如果是引用，先检查全局缓存
    const cachedContent = useMemo(() => {
        if (isRef && rawContent) {
            const contentId = contentStore.extractId(rawContent);
            const cacheKey = contentId + cacheKeySuffix || contentId;
            return rejectOversizedLazyInline(globalContentCache.get(cacheKey));
        }
        return undefined;
    }, [isRef, rawContent, cacheKeySuffix]);
    
    // 初始内容：优先全局缓存，再查 ContentStore 同步缓存（节点重挂时立即恢复，不闪 loading）
    // 【优化】如果请求的是原图但缓存未命中，尝试先加载缩略图作为占位符，避免黑屏
    const [content, setContent] = useState<string | undefined>(() => {
        if (cachedContent) return cachedContent;
        if (isRef && rawContent) {
            const cid = contentStore.extractId(rawContent);
            const sync = rejectOversizedLazyInline(contentStore.getFromCacheSync(cid) ?? undefined);
            if (sync) return sync;
            
            if (!useOriginal) {
                const thumbCacheKey = cid + '_thumb';
                const thumbCached = rejectOversizedLazyInline(globalContentCache.get(thumbCacheKey));
                if (thumbCached) return thumbCached;
                
                const previewCacheKey = cid + '_preview';
                const previewCached = rejectOversizedLazyInline(globalContentCache.get(previewCacheKey));
                if (previewCached) return previewCached;
            }
        }
        if (isRef) return undefined;
        if (
            typeof rawContent === 'string' &&
            (rawContent.startsWith('blob:') || rawContent.startsWith('data:'))
        ) {
            return rejectOversizedLazyInline(rawContent);
        }
        return rawContent;
    });
    const [isLoading, setIsLoading] = useState(() => {
        if (
            !isRef &&
            typeof rawContent === 'string' &&
            shouldMapOssUrlForDisplay(rawContent)
        ) {
            return true;
        }
        if (!isRef) return false;
        if (cachedContent) return false;
        if (rawContent && contentStore.getFromCacheSync(contentStore.extractId(rawContent))) return false;
        return true;
    });
    const [hasError, setHasError] = useState(false);
    const [isFromStore, setIsFromStore] = useState(() => !!cachedContent || !!(isRef && rawContent && contentStore.getFromCacheSync(contentStore.extractId(rawContent))));
    
    const loadingRef = useRef(false);
    /** 与 blobRecoveryKey 一起标识「当前展示的是哪一版媒体」，避免仅 raw 字符串不变（同 content_ref/blob）时误用缓存、不刷新 */
    const lastCommittedLoadIdentityRef = useRef<string | undefined>(undefined);
    const mountedRef = useRef(true);
    const pendingRestoreRef = useRef(false);
    /** 当前 content 的快照：卸载/内存释放时用于 revoke 未托管的临时 blob URL */
    const contentRef = useRef<string | undefined>(undefined);
    useEffect(() => {
        contentRef.current = content;
    }, [content]);
    const [retryTrigger, setRetryTrigger] = useState(0); // 【性能优化】拖动结束后重新触发加载

    // 平移结束统一重试，避免 N 个实例各自 setInterval(100ms)
    useEffect(() => {
        if (preferConstantDisplay) return;
        return subscribePanResume(() => {
            if (mountedRef.current) setRetryTrigger((t) => t + 1);
        });
    }, [preferConstantDisplay]);

    // 组件卸载时标记 + 释放本实例持有的未托管临时 blob URL
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            const c = contentRef.current;
            if (c && c.startsWith('blob:')) {
                releaseTransientBlobUrlIfUnprotected(c);
            }
        };
    }, []);

    // 闲置/内存压力：释放组件内媒体字符串；用户再操作画布时按需重载
    useEffect(() => {
        const onRelease = (ev: Event) => {
            const isHeavyMedia =
                (isRef && !!rawContent) ||
                (typeof rawContent === 'string' &&
                    (rawContent.startsWith('data:') || rawContent.startsWith('blob:')));
            if (!isHeavyMedia) return;
            // 【内存】释放前先 revoke 本实例持有的未托管临时 blob（托管/登记/渲染中的会自动跳过）
            const c = contentRef.current;
            if (c && c.startsWith('blob:')) {
                releaseTransientBlobUrlIfUnprotected(c);
            }
            pendingRestoreRef.current = true;
            setContent(undefined);
            setIsLoading(false);
            setHasError(false);
            lastCommittedLoadIdentityRef.current = undefined;
            const deferRestore =
                (ev as CustomEvent<{ deferRestore?: boolean }>).detail?.deferRestore === true;
            // 会话闲置回收必须 defer：否则 preferConstantDisplay + assetId 会立刻回填，堆掉不下去
            if (
                !deferRestore &&
                mountedRef.current &&
                (blobRecoveryAssetIds?.length || isRef)
            ) {
                pendingRestoreRef.current = false;
                setRetryTrigger((t) => t + 1);
            }
        };
        const onActivity = () => {
            if (!pendingRestoreRef.current || !mountedRef.current) return;
            pendingRestoreRef.current = false;
            setRetryTrigger((t) => t + 1);
        };
        window.addEventListener('lazyContentMemoryRelease', onRelease);
        window.addEventListener('canvasActivity', onActivity);
        return () => {
            window.removeEventListener('lazyContentMemoryRelease', onRelease);
            window.removeEventListener('canvasActivity', onActivity);
        };
    }, [isRef, rawContent, blobRecoveryKey, blobRecoveryAssetIds]);

    // blob: 失效时从 assetStore 按 assetId 重建（导入/内存清理后常见）
    useEffect(() => {
        if (!blobRecoveryAssetIds?.length) return;
        const raw = rawContent;
        if (!raw?.startsWith('blob:')) return;

        let cancelled = false;

        const run = async () => {
            let dead = false;
            // 未登记的跨会话 blob 直接当死链，禁止 fetch 探测刷 ERR_FILE_NOT_FOUND
            if (!isTrustedSessionBlobUrl(raw)) {
                dead = true;
            } else {
                try {
                    const r = await fetch(raw, { cache: 'no-store' });
                    if (!r.ok) dead = true;
                } catch {
                    dead = true;
                }
            }
            if (!dead || cancelled || !mountedRef.current) return;

            const { recoverDeadBlobUrl } = await import('../utils/helpers');
            const recovered = await recoverDeadBlobUrl(raw, blobRecoveryAssetIds);
            if (!recovered || cancelled || !mountedRef.current) return;

            setContent(recovered);
            setHasError(false);
            setIsFromStore(false);
            onBlobUrlRecoveredRef.current?.(recovered);
        };

        void run();
        return () => {
            cancelled = true;
        };
    }, [rawContent, blobRecoveryKey]);

    useEffect(() => {
        const loadIdentity = `${rawContent ?? ''}\0${blobRecoveryKey}`;
        const committedMatch = lastCommittedLoadIdentityRef.current === loadIdentity;
        // 换图/切换多结果时旧异步加载须作废：否则慢速旧图晚于新图落地会覆盖预览（stale thumb）。
        let cancelled = false;

        // 若有全局缓存且与上次已提交的媒体身份一致，直接复用（换图后身份变，不可走此短路）
        if (cachedContent && committedMatch) {
            setContent(cachedContent);
            setIsLoading(false);
            setIsFromStore(true);
            setHasError(false);
            return;
        }

        // 【重要】节点离开视窗再回来会重挂，这里同步查缓存，避免闪 loading、避免重新请求导致卡顿
        // 仅在与上次提交身份一致时信任 globalContentCache；否则须重新走 store 以拿到替换后的像素
        if (committedMatch && isRef && rawContent) {
            const contentId = contentStore.extractId(rawContent);
            const cacheKey = contentId + cacheKeySuffix || contentId;
            const again = rejectOversizedLazyInline(
                globalContentCache.get(cacheKey) ?? (useOriginal ? contentStore.getFromCacheSync(contentId) : undefined) ?? undefined,
            );
            if (again) {
                setContent(again);
                setIsLoading(false);
                setIsFromStore(true);
                setHasError(false);
                return;
            }
            
            if (!useOriginal && !content) {
                const thumbCacheKey = contentId + '_thumb';
                const thumbCached = rejectOversizedLazyInline(globalContentCache.get(thumbCacheKey));
                if (thumbCached) {
                    setContent(thumbCached);
                    setIsLoading(false);
                    setIsFromStore(true);
                    setHasError(false);
                    return;
                }
                
                const previewCacheKey = contentId + '_preview';
                const previewCached = rejectOversizedLazyInline(globalContentCache.get(previewCacheKey));
                if (previewCached) {
                    setContent(previewCached);
                    setIsLoading(false);
                    setIsFromStore(true);
                    setHasError(false);
                    return;
                }
            }
        }
        
        // 与上次提交的媒体身份一致且已有内容，不重复加载
        if (committedMatch && content && !isLoading) {
            if (isOversizedLazyInlineString(content)) {
                setContent(undefined);
            } else {
                return;
            }
        }

        // 如果不是引用：OSS 直链走 URL 映射，避免 <img src=aliyuncs> 重复出网
        if (!rawContent || !contentStore.isContentRef(rawContent)) {
            const isPlaceholder = isMediaUnavailablePlaceholderUrl(rawContent);
            const isDeadSessionBlob =
                typeof rawContent === 'string' &&
                rawContent.startsWith('blob:') &&
                !isTrustedSessionBlobUrl(rawContent) &&
                !blobRecoveryAssetIds?.length &&
                !allowSessionBlob;
            const isAlreadyLocalBlob =
                typeof rawContent === 'string' &&
                (rawContent.startsWith('blob:') || rawContent.startsWith('data:'));
            const isOssDirect =
                isCanvasOssDisplayMode() &&
                !isAlreadyLocalBlob &&
                typeof rawContent === 'string' &&
                (shouldMapOssUrlForDisplay(rawContent) || isOssPublicHttpUrl(rawContent));

            if (
                isCanvasLocalCacheMode() &&
                typeof rawContent === 'string' &&
                isOssPublicHttpUrl(rawContent) &&
                enabled &&
                shouldLoadContent &&
                !isPlaceholder
            ) {
                setIsLoading(true);
                setHasError(false);
                setIsFromStore(false);
                lastCommittedLoadIdentityRef.current = loadIdentity;

                let cancelled = false;
                void (async () => {
                    try {
                        const resolved = await resolveCanvasLocalModeDisplayUrl(
                            rawContent,
                            blobRecoveryAssetIds,
                        );
                        if (!mountedRef.current || cancelled) return;
                        setContent(resolved ?? undefined);
                        setHasError(!resolved);
                        setIsFromStore(Boolean(resolved?.startsWith('blob:')));
                        lastCommittedLoadIdentityRef.current = loadIdentity;
                    } finally {
                        if (mountedRef.current && !cancelled) {
                            setIsLoading(false);
                        }
                    }
                })();

                return () => {
                    cancelled = true;
                };
            }

            if (isOssDirect && enabled && shouldLoadContent && !isPlaceholder) {
                if (useOriginal && /\/thumbnails\//i.test(rawContent)) {
                    setContent(undefined);
                    setIsLoading(false);
                    setHasError(false);
                    setIsFromStore(false);
                    lastCommittedLoadIdentityRef.current = loadIdentity;
                    return;
                }
                // OSS URL-only 常态展示直接交给 <img>/<video> 与浏览器 HTTP 缓存。
                // 旧逻辑会把每张 OSS 图下载为 Blob 并长期放进 session Map，
                // 大画布会按原图体积持续抬高 JS 堆。只有明确请求原像素的编辑链路才映射 Blob。
                if (
                    allowDirectOssUrl ||
                    ((!useOriginal || isOssVideoPlaybackUrl(rawContent)) &&
                        isCanvasOssDisplayMode()) ||
                    isCanvasProjectBootOssDeferred()
                ) {
                    void (async () => {
                        const { normalizeOssPublicHttpUrl } = await import('../utils/globalOssMaterial');
                        const direct = normalizeOssPublicHttpUrl(rawContent) || rawContent;
                        if (!mountedRef.current) return;
                        setContent(direct);
                        setHasError(false);
                        setIsFromStore(false);
                        setIsLoading(false);
                        lastCommittedLoadIdentityRef.current = loadIdentity;
                    })();
                    return;
                }
                setIsLoading(true);
                setHasError(false);
                setIsFromStore(false);
                lastCommittedLoadIdentityRef.current = loadIdentity;

                let cancelled = false;
                void (async () => {
                    try {
                        const { normalizeOssPublicHttpUrl } = await import('../utils/globalOssMaterial');
                        const resolved = await enqueueOssUrlMapping(
                            rawContent,
                            ossQueueNodeId,
                            resolvedOssMapPriority,
                            blobRecoveryAssetIds?.[0],
                            useOriginal
                        );
                        if (!mountedRef.current || cancelled) return;
                        const display =
                            resolved ||
                            normalizeOssPublicHttpUrl(rawContent) ||
                            rawContent;
                        setContent(display);
                        setHasError(false);
                        setIsFromStore(
                            display.startsWith('blob:') || display.startsWith('data:'),
                        );
                        lastCommittedLoadIdentityRef.current = loadIdentity;
                    } catch {
                        if (mountedRef.current && !cancelled) {
                            const { normalizeOssPublicHttpUrl } = await import(
                                '../utils/globalOssMaterial'
                            );
                            setContent(normalizeOssPublicHttpUrl(rawContent) || rawContent);
                            setHasError(false);
                        }
                    } finally {
                        if (mountedRef.current && !cancelled) {
                            setIsLoading(false);
                        }
                    }
                })();

                return () => {
                    cancelled = true;
                };
            }

            if (
                typeof rawContent === 'string' &&
                rawContent.startsWith('blob:') &&
                blobRecoveryAssetIds?.length &&
                shouldLoadContent &&
                enabled &&
                !isPlaceholder
            ) {
                setIsLoading(true);
                setHasError(false);
                setIsFromStore(false);
                lastCommittedLoadIdentityRef.current = loadIdentity;

                let cancelled = false;
                void (async () => {
                    try {
                        let alive = false;
                        try {
                            const r = await fetch(rawContent, { cache: 'no-store' });
                            alive = r.ok;
                        } catch {
                            alive = false;
                        }
                        if (alive && !cancelled && mountedRef.current) {
                            setContent(rawContent);
                            setHasError(false);
                            setIsFromStore(false);
                            return;
                        }

                        const { recoverDeadBlobUrl } = await import('../utils/helpers');
                        const recovered = await recoverDeadBlobUrl(rawContent, blobRecoveryAssetIds);
                        if (recovered && !cancelled && mountedRef.current) {
                            setContent(recovered);
                            setHasError(false);
                            setIsFromStore(false);
                            onBlobUrlRecoveredRef.current?.(recovered);
                            return;
                        }

                        const { resolveLocalCachedDisplayUrls } = await import(
                            '../utils/historyLocalAssetResolve'
                        );
                        for (const assetId of blobRecoveryAssetIds) {
                            const resolved = await resolveLocalCachedDisplayUrls(assetId);
                            if (resolved?.displayUrl && !cancelled && mountedRef.current) {
                                setContent(resolved.displayUrl);
                                setHasError(false);
                                setIsFromStore(resolved.displayUrl.startsWith('blob:'));
                                return;
                            }
                        }

                        if (!cancelled && mountedRef.current) {
                            setContent(undefined);
                            setHasError(true);
                        }
                    } finally {
                        if (!cancelled && mountedRef.current) {
                            setIsLoading(false);
                        }
                    }
                })();

                return () => {
                    cancelled = true;
                };
            }

            const blockedOssInLocal =
                isCanvasLocalCacheMode() &&
                typeof rawContent === 'string' &&
                isOssPublicHttpUrl(rawContent);
            const directContent =
                isPlaceholder || isDeadSessionBlob || blockedOssInLocal ? undefined : rawContent;
            if (directContent && isOversizedLazyInlineString(directContent)) {
                lastCommittedLoadIdentityRef.current = loadIdentity;
                setIsLoading(true);
                setHasError(false);
                void internLazyDisplayUrl(directContent).then((display) => {
                    if (!mountedRef.current || cancelled) return;
                    setContent(display);
                    setIsLoading(false);
                    setHasError(!display);
                    setIsFromStore(Boolean(display?.startsWith('blob:')));
                });
                return () => {
                    cancelled = true;
                };
            }
            setContent(directContent);
            setIsLoading(false);
            setHasError(isPlaceholder || isDeadSessionBlob || blockedOssInLocal);
            setIsFromStore(false);
            lastCommittedLoadIdentityRef.current = loadIdentity;
            return;
        }

        // 【第三阶段优化】根据节点类型、数量和距离决定是否加载
        const loadPriority = getLoadPriority(nodeType);
        const dynamicThreshold = getDistanceThreshold(totalNodeCount);
        
        // 高优先级节点（文字、预览）：始终加载
        // 中优先级节点：根据质量和距离判断
        // 低优先级节点（视频）：更严格的限制
        const shouldSkipLoading = !shouldLoadContent || 
            (loadPriority === 'low' && renderQuality === 'low' && distanceToViewportCenter > dynamicThreshold * 0.6) ||
            (loadPriority === 'medium' && renderQuality === 'low' && distanceToViewportCenter > dynamicThreshold) ||
            (loadPriority === 'high' ? false : (renderQuality === 'low' && distanceToViewportCenter > dynamicThreshold * 1.5));
        
        if (shouldSkipLoading) {
            const shouldKeepExisting =
                (preferConstantDisplay || isStickyMediaNodeType(nodeType)) &&
                !!content &&
                !isOversizedLazyInlineString(content);
            if (!shouldKeepExisting) {
                setContent(placeholder);
            }
            setIsLoading(false);
            setIsFromStore(true);
            setHasError(false);
            lastCommittedLoadIdentityRef.current = loadIdentity;
            return;
        }
        
        // 如果禁用懒加载，显示占位符
        if (!enabled) {
            const shouldKeepExisting =
                (preferConstantDisplay || isStickyMediaNodeType(nodeType)) &&
                !!content &&
                !isOversizedLazyInlineString(content);
            if (!shouldKeepExisting) {
                setContent(placeholder);
            }
            setIsLoading(false);
            setIsFromStore(true);
            lastCommittedLoadIdentityRef.current = loadIdentity;
            return;
        }

        // 防止重复加载
        if (loadingRef.current) return;

        // 发起加载前再查一次缓存（含 ContentStore 内存/大内容缓存），命中则直接展示，不转圈
        if (committedMatch && isRef && rawContent) {
            const contentId = contentStore.extractId(rawContent);
            const cacheKey = contentId + cacheKeySuffix || contentId;
            const beforeLoad = rejectOversizedLazyInline(
                globalContentCache.get(cacheKey) ?? (useOriginal ? contentStore.getFromCacheSync(contentId) : undefined) ?? undefined,
            );
            if (beforeLoad) {
                setContent(beforeLoad);
                setIsLoading(false);
                setIsFromStore(true);
                return;
            }
        }
        
        // 【性能优化】拖动画布时暂停图片加载；平移结束由 subscribePanResume 统一 retryTrigger
        if (!preferConstantDisplay && isCanvasLazyLoadPaused()) {
            return;
        }

        const loadContent = async () => {
            loadingRef.current = true;
            setIsLoading(true);
            setHasError(false);
            
            // 【性能优化】加载前再次检查平移/缩放状态（预览缩略图不暂停）
            if (!preferConstantDisplay && isCanvasLazyLoadPaused()) {
                loadingRef.current = false;
                setIsLoading(false);
                return;
            }

            try {
                // 确保 IndexedDB 已初始化
                await contentStore.init();
                
                const contentId = contentStore.extractId(rawContent);
                
                let loadedContent: string | undefined;
                
                if (useThumbnail || usePreview) {
                    loadedContent = loadedOrUndef(await getThumbnailWithLocalFirst(contentId, usePreview ? 'preview' : 'thumb'));
                    if (!loadedContent) {
                        loadedContent = loadedOrUndef(await contentStore.get(contentId));
                        if (!disableThumbnailStoreWrites && loadedContent && loadedContent.startsWith('data:image')) {
                            await thumbnailStore.storeWithThumbnails(contentId, loadedContent);
                            const generatedThumb = await getThumbnailWithLocalFirst(contentId, usePreview ? 'preview' : 'thumb');
                            if (generatedThumb) loadedContent = generatedThumb;
                        }
                    }
                } else if (useOriginal) {
                    loadedContent = loadedOrUndef(await contentStore.get(contentId));
                } else {
                    // 【内存优化】不直接加载原图用于显示，优先预览图；若无则加载原图后立即生成预览再存回
                    loadedContent = loadedOrUndef(await getThumbnailWithLocalFirst(contentId, 'preview'));
                    if (!loadedContent) {
                        loadedContent = loadedOrUndef(await contentStore.get(contentId));
                        if (!disableThumbnailStoreWrites && loadedContent && loadedContent.startsWith('data:image')) {
                            const id = contentId;
                            thumbnailStore.storeWithThumbnails(id, loadedContent).catch(() => {});
                            const preview = await getThumbnailWithLocalFirst(id, 'preview');
                            if (preview) loadedContent = preview;
                        }
                    }
                }
                
                // 检查组件是否仍然挂载 / 换图后本次加载是否已被作废
                if (!mountedRef.current || cancelled) return;
                
                if (loadedContent && isMediaUnavailablePlaceholderUrl(loadedContent)) {
                    loadedContent = undefined;
                }
                if (loadedContent) {
                    const cacheKey = contentId + cacheKeySuffix || contentId;
                    const display = await internAndCache(cacheKey, loadedContent);
                    if (!mountedRef.current || cancelled) return;
                    setContent(display);
                    setIsFromStore(true);
                    setHasError(!display);
                    lastCommittedLoadIdentityRef.current = loadIdentity;
                } else {
                    // 【打包修复】IndexedDB 在打包后可能延迟可见，短时重试
                    for (let retry = 0; retry < 3 && mountedRef.current && !cancelled && !loadedContent; retry++) {
                        await new Promise(r => setTimeout(r, 200 + retry * 200));
                        loadedContent = loadedOrUndef(await contentStore.get(contentId));
                        if (loadedContent && (useThumbnail || usePreview)) {
                            const generatedThumb = await getThumbnailWithLocalFirst(contentId, usePreview ? 'preview' : 'thumb');
                            if (generatedThumb) loadedContent = generatedThumb;
                        }
                    }
                    if (loadedContent && mountedRef.current && !cancelled) {
                        const cacheKey = contentId + cacheKeySuffix || contentId;
                        const display = await internAndCache(cacheKey, loadedContent);
                        if (!mountedRef.current || cancelled) return;
                        setContent(display);
                        setIsFromStore(true);
                        setHasError(!display);
                        lastCommittedLoadIdentityRef.current = loadIdentity;
                    } else if (blobRecoveryAssetIds?.length && mountedRef.current && !cancelled) {
                        try {
                            const { resolveLocalCachedDisplayUrls } = await import(
                                '../utils/historyLocalAssetResolve'
                            );
                            for (const assetId of blobRecoveryAssetIds) {
                                const fromPreview = await getThumbnailWithLocalFirst(
                                    assetId,
                                    usePreview ? 'preview' : 'thumb'
                                );
                                if (fromPreview) {
                                    loadedContent = fromPreview;
                                    break;
                                }
                                const resolved = await resolveLocalCachedDisplayUrls(assetId);
                                if (resolved?.displayUrl) {
                                    loadedContent = resolved.displayUrl;
                                    break;
                                }
                            }
                        } catch {
                            /* ignore */
                        }
                        if (loadedContent && mountedRef.current && !cancelled) {
                            const cacheKey = contentId + cacheKeySuffix || contentId;
                            const display = await internAndCache(cacheKey, loadedContent);
                            if (!mountedRef.current || cancelled) return;
                            setContent(display);
                            setIsFromStore(true);
                            setHasError(!display);
                            lastCommittedLoadIdentityRef.current = loadIdentity;
                        } else if (!cancelled) {
                            console.warn('[useLazyContent] Content not found in IndexedDB:', contentId);
                            if (!(preferConstantDisplay || isStickyMediaNodeType(nodeType))) {
                                setContent(undefined);
                            }
                            setHasError(true);
                            lastCommittedLoadIdentityRef.current = loadIdentity;
                        }
                    } else if (!cancelled) {
                        console.warn('[useLazyContent] Content not found in IndexedDB:', contentId);
                        if (!(preferConstantDisplay || isStickyMediaNodeType(nodeType))) {
                            setContent(undefined);
                        }
                        setHasError(true);
                        lastCommittedLoadIdentityRef.current = loadIdentity;
                    }
                }
            } catch (error) {
                console.error('[useLazyContent] Failed to load content:', error);
                if (mountedRef.current && !cancelled) {
                    if (!(preferConstantDisplay || isStickyMediaNodeType(nodeType))) {
                        setContent(undefined);
                    }
                    setHasError(true);
                    lastCommittedLoadIdentityRef.current = loadIdentity;
                }
            } finally {
                if (mountedRef.current && !cancelled) {
                    setIsLoading(false);
                }
                loadingRef.current = false;
            }
        };

        loadContent();
        return () => {
            cancelled = true;
        };
    }, [rawContent, blobRecoveryKey, enabled, placeholder, cachedContent, useThumbnail, usePreview, useOriginal, cacheKeySuffix, retryTrigger, renderQuality, distanceToViewportCenter, shouldLoadContent, preferConstantDisplay, disableThumbnailStoreWrites, blobRecoveryAssetIds, allowDirectOssUrl, allowSessionBlob, ossQueueNodeId, resolvedOssMapPriority]);

    return { content, isLoading, hasError, isFromStore };
}

async function resolveBatchLazyDisplayUrl(
    rawContent: string,
    options: UseLazyContentOptions,
    prevContent?: string,
): Promise<UseLazyContentResult> {
    const {
        usePreview = false,
        useOriginal = false,
        preferConstantDisplay = false,
        allowDirectOssUrl = false,
        allowSessionBlob = false,
        blobRecoveryAssetIds,
        ossQueueNodeId,
        ossMapPriority,
        enabled = true,
        shouldLoadContent = true,
        placeholder,
        canvasNodeId,
        nodeType = 'unknown',
    } = options;
    const resolvedOssQueueNodeId =
        ossQueueNodeId?.trim() ||
        canvasNodeId?.trim() ||
        `${nodeType}:${rawContent.substring(0, 48)}`;

    const isPlaceholder = isMediaUnavailablePlaceholderUrl(rawContent);
    if (isPlaceholder) {
        return {
            content: preferConstantDisplay ? prevContent : placeholder,
            isLoading: false,
            hasError: true,
            isFromStore: false,
        };
    }

    const isAlreadyLocalBlob =
        rawContent.startsWith('blob:') || rawContent.startsWith('data:');
    const isOssDirect =
        isCanvasOssDisplayMode() &&
        !isAlreadyLocalBlob &&
        (shouldMapOssUrlForDisplay(rawContent) || isOssPublicHttpUrl(rawContent));

    if (
        isCanvasLocalCacheMode() &&
        isOssPublicHttpUrl(rawContent) &&
        enabled &&
        shouldLoadContent
    ) {
        const display = await resolveCanvasLocalModeDisplayUrl(
            rawContent,
            blobRecoveryAssetIds,
        );
        return {
            content: display ?? undefined,
            isLoading: false,
            hasError: !display,
            isFromStore: Boolean(display?.startsWith('blob:')),
        };
    }

    if (isOssDirect && enabled && shouldLoadContent) {
        if (useOriginal && /\/thumbnails\//i.test(rawContent)) {
            return { content: undefined, isLoading: false, hasError: false, isFromStore: false };
        }
        // 与单内容 hook 保持一致：普通 OSS 预览直连，原像素工具链才映射 Blob。
        if (
            allowDirectOssUrl ||
            ((!useOriginal || isOssVideoPlaybackUrl(rawContent)) &&
                isCanvasOssDisplayMode()) ||
            isCanvasProjectBootOssDeferred()
        ) {
            const { normalizeOssPublicHttpUrl } = await import('../utils/globalOssMaterial');
            const direct = normalizeOssPublicHttpUrl(rawContent) || rawContent;
            return { content: direct, isLoading: false, hasError: false, isFromStore: false };
        }
        try {
            const { normalizeOssPublicHttpUrl } = await import('../utils/globalOssMaterial');
            const resolved = await enqueueOssUrlMapping(
                rawContent,
                resolvedOssQueueNodeId,
                ossMapPriority,
                blobRecoveryAssetIds?.[0],
                useOriginal,
            );
            const display = resolved || normalizeOssPublicHttpUrl(rawContent) || rawContent;
            return {
                content: display,
                isLoading: false,
                hasError: false,
                isFromStore: display.startsWith('blob:') || display.startsWith('data:'),
            };
        } catch {
            const { normalizeOssPublicHttpUrl } = await import('../utils/globalOssMaterial');
            return {
                content: normalizeOssPublicHttpUrl(rawContent) || rawContent,
                isLoading: false,
                hasError: false,
                isFromStore: false,
            };
        }
    }

    if (
        rawContent.startsWith('blob:') &&
        blobRecoveryAssetIds?.length &&
        shouldLoadContent &&
        enabled
    ) {
        try {
            let alive = false;
            try {
                const r = await fetch(rawContent, { cache: 'no-store' });
                alive = r.ok;
            } catch {
                alive = false;
            }
            if (alive) {
                return { content: rawContent, isLoading: false, hasError: false, isFromStore: false };
            }
            const { recoverDeadBlobUrl } = await import('../utils/helpers');
            const recovered = await recoverDeadBlobUrl(rawContent, blobRecoveryAssetIds);
            if (recovered) {
                return { content: recovered, isLoading: false, hasError: false, isFromStore: false };
            }
            const { resolveLocalCachedDisplayUrls } = await import('../utils/historyLocalAssetResolve');
            for (const assetId of blobRecoveryAssetIds) {
                const resolved = await resolveLocalCachedDisplayUrls(assetId);
                if (resolved?.displayUrl) {
                    return {
                        content: resolved.displayUrl,
                        isLoading: false,
                        hasError: false,
                        isFromStore: resolved.displayUrl.startsWith('blob:'),
                    };
                }
            }
        } catch {
            // fall through
        }
    }

    const isDeadSessionBlob =
        rawContent.startsWith('blob:') &&
        !isTrustedSessionBlobUrl(rawContent) &&
        !blobRecoveryAssetIds?.length &&
        !allowSessionBlob;
    if (isDeadSessionBlob) {
        return {
            content: preferConstantDisplay ? prevContent : undefined,
            isLoading: false,
            hasError: true,
            isFromStore: false,
        };
    }

    const blockedOssInLocal =
        isCanvasLocalCacheMode() && isOssPublicHttpUrl(rawContent);
    let display = blockedOssInLocal ? (preferConstantDisplay ? prevContent : undefined) : rawContent;
    if (display && isOversizedLazyInlineString(display)) {
        display = await internLazyDisplayUrl(display);
    }
    return {
        content: display,
        isLoading: false,
        hasError: blockedOssInLocal || !display,
        isFromStore: Boolean(display?.startsWith('blob:')),
    };
}

/**
 * 批量懒加载多个内容
 */
export function useLazyContents(
    rawContents: (string | undefined)[],
    options: UseLazyContentOptions = {}
): UseLazyContentResult[] {
    const {
        useThumbnail = false,
        usePreview = false,
        useOriginal = false,
        preferConstantDisplay = false,
        disableThumbnailStoreWrites = false,
        loadOnlyIndices,
        allowDirectOssUrl = false,
        blobRecoveryAssetIdsPerIndex,
    } = options;

    const loadOnlyIndicesKey = loadOnlyIndices?.length ? loadOnlyIndices.join(',') : '';
    const blobRecoveryIdsKey =
        blobRecoveryAssetIdsPerIndex?.map((ids) => ids?.join(',') || '').join('|') || '';
    
    // 创建一个稳定的依赖键，用于检测内容变化
    // 对于 content_ref，使用引用本身；对于 data URL，使用前缀
    const contentsKey = useMemo(() => {
        return rawContents.map(c => {
            if (!c) return 'empty';
            // 确保 c 是字符串类型
            if (typeof c !== 'string') {
                // 如果是对象，尝试转换为 JSON 字符串的哈希
                try {
                    return JSON.stringify(c).substring(0, 100);
                } catch {
                    return 'object';
                }
            }
            if (contentStore.isContentRef(c)) return c; // content_ref 本身就是短字符串
            return c.substring(0, 100); // data URL 只取前缀
        }).join('|') + `\0${blobRecoveryIdsKey}`;
    }, [rawContents, blobRecoveryIdsKey]);
    
    // 使用 useMemo 计算初始结果
    const initialResults = useMemo(() => 
        rawContents.map(c => {
            if (!c) {
                return {
                    content: c,
                    isLoading: false,
                    hasError: false,
                    isFromStore: false
                };
            }
            
            // 确保 c 是字符串类型，否则直接返回
            if (typeof c !== 'string') {
                return {
                    content: c,
                    isLoading: false,
                    hasError: false,
                    isFromStore: false
                };
            }
            
            const isRef = contentStore.isContentRef(c);
            if (!isRef) {
                const isPlaceholder = isMediaUnavailablePlaceholderUrl(c);
                const blockedOssInLocal = isCanvasLocalCacheMode() && isOssPublicHttpUrl(c);
                const rawDisplay = isPlaceholder || blockedOssInLocal ? undefined : c;
                return {
                    content: rejectOversizedLazyInline(rawDisplay),
                    isLoading: Boolean(rawDisplay && isOversizedLazyInlineString(rawDisplay)),
                    hasError: isPlaceholder || blockedOssInLocal,
                    isFromStore: false,
                };
            }
            
            // 检查全局缓存 + ContentStore 同步缓存（拖回视窗时直接命中，不转圈）
            const contentId = contentStore.extractId(c);
            const suffix = useOriginal ? '' : (usePreview ? '_preview' : (useThumbnail ? '_thumb' : '_preview'));
            const cacheKey = contentId + suffix;
            const cached = rejectOversizedLazyInline(
                globalContentCache.get(cacheKey) ?? (useOriginal ? contentStore.getFromCacheSync(contentId) : undefined) ?? undefined,
            );
            if (cached) {
                return {
                    content: cached,
                    isLoading: false,
                    hasError: false,
                    isFromStore: true
                };
            }
            
            return {
                content: undefined,
                isLoading: true,
                hasError: false,
                isFromStore: false
            };
        }),
        [contentsKey, useThumbnail, usePreview, useOriginal]
    );
    
    const [results, setResults] = useState<UseLazyContentResult[]>(initialResults);
    const prevRawContentsRef = useRef<(string | undefined)[]>([]);

    const buildPrevResultsByRaw = useCallback(
        (prevResults: UseLazyContentResult[], prevRaw: (string | undefined)[]) => {
            const map = new Map<string, UseLazyContentResult>();
            prevRaw.forEach((raw, i) => {
                if (!raw || typeof raw !== 'string') return;
                const item = prevResults[i];
                if (item?.content) map.set(raw, item);
            });
            return map;
        },
        [],
    );
    
    // 当 initialResults 变化时，更新 results。常驻媒体不清空旧内容，避免 content_ref 解析间隙黑闪。
    useEffect(() => {
        setResults((prev) => {
            if (!preferConstantDisplay) {
                prevRawContentsRef.current = rawContents.slice();
                return initialResults;
            }
            const prevByRaw = buildPrevResultsByRaw(prev, prevRawContentsRef.current);
            const merged = initialResults.map((next, i) => {
                const raw = rawContents[i];
                if (!next.content && typeof raw === 'string' && raw) {
                    const prevItem = prevByRaw.get(raw);
                    if (prevItem?.content && !isOversizedLazyInlineString(prevItem.content)) {
                        return {
                            ...next,
                            content: prevItem.content,
                            isLoading: next.isLoading,
                            hasError: false,
                            isFromStore: prevItem.isFromStore,
                        };
                    }
                }
                return next;
            });
            prevRawContentsRef.current = rawContents.slice();
            // 调用方可以传入新的等价数组；未变的展示结果不能再次触发渲染。
            return merged.length === prev.length && merged.every((item, index) => {
                const old = prev[index];
                return item.content === old.content && item.isLoading === old.isLoading &&
                    item.hasError === old.hasError && item.isFromStore === old.isFromStore;
            }) ? prev : merged;
        });
    }, [initialResults, preferConstantDisplay, rawContents, buildPrevResultsByRaw]);
    
    const mountedRef = useRef(true);
    const pendingRestoreRef = useRef(false);
    
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const [retryTrigger, setRetryTrigger] = useState(0); // 【性能优化】拖动结束后重新触发批量加载

    useEffect(() => {
        if (preferConstantDisplay) return;
        return subscribePanResume(() => {
            if (mountedRef.current) setRetryTrigger((t) => t + 1);
        });
    }, [preferConstantDisplay]);

    useEffect(() => {
        const onRelease = (ev: Event) => {
            pendingRestoreRef.current = true;
            setResults((prev) =>
                prev.map((item) => {
                    if (!item.content) return item;
                    const c = item.content;
                    const isHeavy =
                        item.isFromStore ||
                        (typeof c === 'string' && (c.startsWith('data:') || c.startsWith('blob:')));
                    if (!isHeavy) return item;
                    return { ...item, content: undefined, isLoading: false, hasError: false };
                })
            );
            const deferRestore =
                (ev as CustomEvent<{ deferRestore?: boolean }>).detail?.deferRestore === true;
            // 与单槽一致：闲置回收 defer，避免批量 sticky 立刻回填
            if (!deferRestore && mountedRef.current) {
                pendingRestoreRef.current = false;
                setRetryTrigger((t) => t + 1);
            }
        };
        const onActivity = () => {
            if (!pendingRestoreRef.current || !mountedRef.current) return;
            pendingRestoreRef.current = false;
            setRetryTrigger((t) => t + 1);
        };
        window.addEventListener('lazyContentMemoryRelease', onRelease);
        window.addEventListener('canvasActivity', onActivity);
        return () => {
            window.removeEventListener('lazyContentMemoryRelease', onRelease);
            window.removeEventListener('canvasActivity', onActivity);
        };
    }, []);
    
    useEffect(() => {
        // 换图/切换多结果时旧批量加载须作废：否则旧 loadAll 晚于新结果落地会把 results 回退到旧像素。
        let cancelled = false;

        // 【性能优化】拖动画布时暂停批量加载；平移结束由 subscribePanResume 统一 retryTrigger
        if (!preferConstantDisplay && isCanvasLazyLoadPaused()) {
            return;
        }
        
        const loadAll = async () => {
            // 确保 IndexedDB 已初始化
            await contentStore.init();
            
            // 【性能优化】加载前再次检查平移/缩放状态（预览缩略图不暂停）
            if (!preferConstantDisplay && isCanvasLazyLoadPaused()) {
                return;
            }

            const prevByRaw = buildPrevResultsByRaw(results, prevRawContentsRef.current);

            const newResults = await Promise.all(
                rawContents.map(async (rawContent, index) => {
                    const perIndexBlobIds = blobRecoveryAssetIdsPerIndex?.[index];
                    if (
                        loadOnlyIndices &&
                        loadOnlyIndices.length > 0 &&
                        !loadOnlyIndices.includes(index)
                    ) {
                        const prevContent = results[index]?.content;
                        if (prevContent) {
                            return {
                                content: prevContent,
                                isLoading: false,
                                hasError: false,
                                isFromStore: results[index]?.isFromStore ?? false,
                            };
                        }
                        if (!rawContent || typeof rawContent !== 'string') {
                            return {
                                content: rawContent as string | undefined,
                                isLoading: false,
                                hasError: false,
                                isFromStore: false,
                            };
                        }
                        if (!contentStore.isContentRef(rawContent)) {
                            const isPlaceholder = isMediaUnavailablePlaceholderUrl(rawContent);
                            const rawDisplay = isPlaceholder ? undefined : rawContent;
                            const display = rawDisplay && isOversizedLazyInlineString(rawDisplay)
                                ? await internLazyDisplayUrl(rawDisplay)
                                : rawDisplay;
                            return {
                                content: display,
                                isLoading: false,
                                hasError: isPlaceholder || !display,
                                isFromStore: Boolean(display?.startsWith('blob:')),
                            };
                        }
                        return {
                            content: undefined,
                            isLoading: false,
                            hasError: false,
                            isFromStore: false,
                        };
                    }

                    // 确保 rawContent 是字符串类型
                    const prevContent =
                        typeof rawContent === 'string' && rawContent
                            ? prevByRaw.get(rawContent)?.content
                            : undefined;
                    if (!rawContent || typeof rawContent !== 'string' || !contentStore.isContentRef(rawContent)) {
                        if (!rawContent || typeof rawContent !== 'string') {
                            return {
                                content: rawContent as string | undefined,
                                isLoading: false,
                                hasError: false,
                                isFromStore: false,
                            };
                        }
                        return resolveBatchLazyDisplayUrl(
                            rawContent,
                            {
                                ...options,
                                blobRecoveryAssetIds: perIndexBlobIds ?? options.blobRecoveryAssetIds,
                            },
                            preferConstantDisplay ? prevContent : undefined,
                        );
                    }

                    if (options.enabled === false) {
                        return {
                            content: preferConstantDisplay ? (prevContent ?? options.placeholder) : options.placeholder,
                            isLoading: false,
                            hasError: false,
                            isFromStore: true
                        };
                    }
                    
                    const contentId = contentStore.extractId(rawContent);
                    const suffix = useOriginal ? '' : (usePreview ? '_preview' : (useThumbnail ? '_thumb' : '_preview'));
                    const cacheKey = contentId + suffix;
                    const cached = rejectOversizedLazyInline(
                        globalContentCache.get(cacheKey) ?? (useOriginal ? contentStore.getFromCacheSync(contentId) : undefined) ?? undefined,
                    );
                    if (cached) {
                        return {
                            content: cached,
                            isLoading: false,
                            hasError: false,
                            isFromStore: true
                        };
                    }

                    try {
                        let loadedContent: string | undefined;
                        // 【打包修复】使用顶部静态导入的 thumbnailStore，避免打包后动态 import 失败导致 aget 引用媒体不显示
                        if (useOriginal) {
                            loadedContent = loadedOrUndef(await contentStore.get(contentId));
                        } else if (useThumbnail || usePreview) {
                            loadedContent = loadedOrUndef(await getThumbnailWithLocalFirst(contentId, usePreview ? 'preview' : 'thumb'));
                            if (!loadedContent) {
                                loadedContent = loadedOrUndef(await contentStore.get(contentId));
                                if (!disableThumbnailStoreWrites && loadedContent && loadedContent.startsWith('data:image')) {
                                    await thumbnailStore.storeWithThumbnails(contentId, loadedContent);
                                    const generatedThumb = await getThumbnailWithLocalFirst(contentId, usePreview ? 'preview' : 'thumb');
                                    if (generatedThumb) loadedContent = generatedThumb;
                                }
                            }
                        } else {
                            loadedContent = loadedOrUndef(await getThumbnailWithLocalFirst(contentId, 'preview'));
                            if (!loadedContent) {
                                loadedContent = loadedOrUndef(await contentStore.get(contentId));
                                if (!disableThumbnailStoreWrites && loadedContent && loadedContent.startsWith('data:image')) {
                                    thumbnailStore.storeWithThumbnails(contentId, loadedContent).catch(() => {});
                                    const preview = await getThumbnailWithLocalFirst(contentId, 'preview');
                                    if (preview) loadedContent = preview;
                                }
                            }
                        }
                        // 【打包修复】IndexedDB 可能延迟就绪，首次未取到则短延迟重试一次
                        if (!loadedContent) {
                            await new Promise(r => setTimeout(r, 200));
                            loadedContent = useOriginal
                                ? loadedOrUndef(await contentStore.get(contentId))
                                : loadedOrUndef(
                                      (await getThumbnailWithLocalFirst(
                                          contentId,
                                          useThumbnail ? 'thumb' : 'preview',
                                      )) || (await contentStore.get(contentId)),
                                  );
                        }
                        if (!loadedContent && perIndexBlobIds?.length) {
                            try {
                                const { resolveLocalCachedDisplayUrls } = await import(
                                    '../utils/historyLocalAssetResolve'
                                );
                                for (const assetId of perIndexBlobIds) {
                                    loadedContent =
                                        (await getThumbnailWithLocalFirst(
                                            assetId,
                                            usePreview ? 'preview' : 'thumb',
                                        )) || undefined;
                                    if (!loadedContent) {
                                        loadedContent =
                                            (await resolveLocalCachedDisplayUrls(assetId))?.displayUrl;
                                    }
                                    if (loadedContent) break;
                                }
                            } catch {
                                /* ignore */
                            }
                        }
                        
                        if (loadedContent && isMediaUnavailablePlaceholderUrl(loadedContent)) {
                            loadedContent = undefined;
                        }
                        if (loadedContent) {
                            const display = await internAndCache(cacheKey, loadedContent);
                            return {
                                content: display,
                                isLoading: false,
                                hasError: !display,
                                isFromStore: true
                            };
                        } else {
                            console.warn('[useLazyContents] Content not found:', contentId);
                            return {
                                content: preferConstantDisplay && prevContent && !isOversizedLazyInlineString(prevContent)
                                    ? prevContent
                                    : undefined,
                                isLoading: false,
                                hasError: true,
                                isFromStore: true
                            };
                        }
                    } catch (error) {
                        console.error('[useLazyContents] Failed to load content:', error);
                        return {
                            content: preferConstantDisplay ? (prevContent ?? options.placeholder) : options.placeholder,
                            isLoading: false,
                            hasError: true,
                            isFromStore: true
                        };
                    }
                })
            );

            if (mountedRef.current && !cancelled) {
                setResults(newResults);
                prevRawContentsRef.current = rawContents.slice();
            }
        };

        // 只有当有 content_ref 需要加载时才执行
        const hasRefsToLoad = rawContents.some((c, index) => {
            if (!c || typeof c !== 'string') return false;
            if (loadOnlyIndices && loadOnlyIndices.length > 0 && !loadOnlyIndices.includes(index)) {
                return false;
            }
            return contentStore.isContentRef(c) || isOversizedLazyInlineString(c);
        });
        if (hasRefsToLoad) {
            loadAll();
        }
        return () => {
            cancelled = true;
        };
    }, [contentsKey, options.enabled, options.placeholder, useThumbnail, usePreview, useOriginal, retryTrigger, preferConstantDisplay, disableThumbnailStoreWrites, loadOnlyIndicesKey]);

    return results;
}

export default useLazyContent;

/**
 * 清除全局内容缓存
 * 在切换项目或清空画布时调用
 */
export function clearContentCache(): void {
    for (const value of globalContentCache.values()) {
        if (value.startsWith('blob:')) {
            releaseTransientBlobUrlIfUnprotected(value);
        }
    }
    globalContentCache.clear();
    cacheAccessOrder.length = 0;
    currentCacheSize = 0;
    clearInternedLazyDisplayUrls();
    if (import.meta.env.DEV) {
        console.log('[useLazyContent] Global content cache cleared');
    }
}

/** 剔除已误入缓存的巨型 data URL（巡检 / 软裁剪时调用） */
export function trimOversizedContentCache(): number {
    let removed = 0;
    for (const [id, value] of [...globalContentCache.entries()]) {
        if (!isOversizedLazyInlineString(value)) continue;
        currentCacheSize -= value.length * 2;
        globalContentCache.delete(id);
        const idx = cacheAccessOrder.indexOf(id);
        if (idx > -1) cacheAccessOrder.splice(idx, 1);
        removed += 1;
    }
    currentCacheSize = Math.max(0, currentCacheSize);
    return removed;
}

/** @internal vitest：缩小预算以便覆盖「更新已有 key 也要淘汰」 */
export function __setLazyContentCacheLimitsForTest(
    opts: { maxBytes?: number; maxItems?: number } | null,
): void {
    clearContentCache();
    if (opts == null) {
        MAX_CACHE_SIZE = lazyCacheLimits.maxBytes;
        MAX_CACHE_ITEMS = lazyCacheLimits.maxItems;
        return;
    }
    if (typeof opts.maxBytes === 'number' && opts.maxBytes > 0) MAX_CACHE_SIZE = opts.maxBytes;
    if (typeof opts.maxItems === 'number' && opts.maxItems > 0) MAX_CACHE_ITEMS = opts.maxItems;
}

/**
 * 按 LRU 裁剪全局懒加载缓存（保留 keepRatio 比例）
 * @returns 移除的条目数
 */
export function trimContentCache(keepRatio: number = 0.5): number {
    const ratio = Math.min(1, Math.max(0, keepRatio));
    const target = Math.ceil(globalContentCache.size * ratio);
    let removed = 0;
    while (globalContentCache.size > target && cacheAccessOrder.length > 0) {
        const oldestId = cacheAccessOrder.shift();
        if (!oldestId || !globalContentCache.has(oldestId)) continue;
        const old = globalContentCache.get(oldestId);
        if (old) {
            currentCacheSize -= old.length * 2;
            // 【内存】裁剪缓存项时顺带释放未托管的临时 blob
            if (old.startsWith('blob:')) {
                releaseTransientBlobUrlIfUnprotected(old);
            }
        }
        globalContentCache.delete(oldestId);
        removed += 1;
    }
    currentCacheSize = Math.max(0, currentCacheSize);
    return removed;
}

/** 图片输入节点换图后：同一 content_ref id 下像素已变，须清掉懒加载全局缓存，否则绘画/视频参考条仍显示旧图 */
export function invalidateLazyContentCacheForRef(contentRef: string | undefined): void {
    if (!contentRef || !contentStore.isContentRef(contentRef)) return;
    const contentId = contentStore.extractId(contentRef);
    const prefixes = [contentId, `${contentId}_thumb`, `${contentId}_preview`];
    for (const key of prefixes) {
        if (!globalContentCache.has(key)) continue;
        const old = globalContentCache.get(key);
        if (old) {
            currentCacheSize -= old.length * 2;
            if (old.startsWith('blob:')) {
                releaseTransientBlobUrlIfUnprotected(old);
            }
        }
        globalContentCache.delete(key);
        const idx = cacheAccessOrder.indexOf(key);
        if (idx > -1) cacheAccessOrder.splice(idx, 1);
    }
}

/**
 * 获取缓存统计
 */
export function getContentCacheStats(): { count: number; totalSize: number } {
    return {
        count: globalContentCache.size,
        totalSize: currentCacheSize
    };
}
