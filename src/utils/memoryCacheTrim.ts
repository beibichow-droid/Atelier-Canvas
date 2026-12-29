/**
 * 分级内存缓存裁剪 — 在堆占用偏高但尚未到 critical 时主动释放
 */

import { clearContentCache, releaseLazyContentMemory, trimContentCache, trimOversizedContentCache } from '../hooks/useLazyContent';
import { contentStore } from './contentStore';
import { thumbnailStore } from './thumbnailStore';

const TRANSPARENT_1PX =
    'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export interface MemoryTrimOptions {
    /** 保留缓存比例 0~1，默认 0.5（裁掉约一半 LRU） */
    keepRatio?: number;
    /** 是否释放 hook 内持有的 base64/blob 字符串 */
    releaseComponentState?: boolean;
    /** 是否清掉视口外 img/video 的解码缓冲 */
    releaseOffscreenMedia?: boolean;
}

export interface MemoryTrimResult {
    lazyCacheItemsRemoved: number;
    offscreenImagesReleased: number;
    offscreenVideosReleased: number;
}

function getVisibleNodeIds(): Set<string> | null {
    if (typeof window === 'undefined') return null;
    const getter = (window as any).__getVisibleNodeIds as (() => Set<string>) | undefined;
    if (!getter) return null;
    try {
        const ids = getter();
        return ids instanceof Set ? ids : null;
    } catch {
        return null;
    }
}

/** 释放视口外节点的 img/video 解码缓冲（保留 DOM，滚动回来会按需重载） */
export function releaseOffscreenDecodedMedia(): { images: number; videos: number } {
    if (typeof document === 'undefined') return { images: 0, videos: 0 };

    const visible = getVisibleNodeIds();
    if (!visible || visible.size === 0) return { images: 0, videos: 0 };

    let images = 0;
    let videos = 0;

    document.querySelectorAll<HTMLElement>('.node-wrapper[data-node-id]').forEach((wrapper) => {
        const nodeId = wrapper.getAttribute('data-node-id');
        if (!nodeId || visible.has(nodeId)) return;

        wrapper.querySelectorAll('img').forEach((img) => {
            const src = img.src || img.currentSrc || '';
            if (!src || src === TRANSPARENT_1PX || src.startsWith('data:image/gif')) return;
            img.src = TRANSPARENT_1PX;
            img.removeAttribute('srcset');
            images += 1;
        });

        wrapper.querySelectorAll('video').forEach((video) => {
            if (!video.src && !video.currentSrc) return;
            try {
                video.pause();
                video.removeAttribute('src');
                video.load();
                videos += 1;
            } catch {
                /* ignore */
            }
        });
    });

    return { images, videos };
}

/**
 * 软裁剪：按 LRU 裁掉部分缓存，可选释放组件内媒体字符串与视口外解码图
 */
export async function trimMemoryCaches(options: MemoryTrimOptions = {}): Promise<MemoryTrimResult> {
    const keepRatio = Math.min(1, Math.max(0.1, options.keepRatio ?? 0.5));
    const releaseComponentState = options.releaseComponentState ?? false;
    const releaseOffscreenMedia = options.releaseOffscreenMedia ?? true;

    const oversizedRemoved = trimOversizedContentCache();
    const lazyRemoved = trimContentCache(keepRatio) + oversizedRemoved;
    contentStore.trimMemoryCache(keepRatio);
    await thumbnailStore.trimMemoryCache(keepRatio);

    if (releaseComponentState) {
        releaseLazyContentMemory();
    }

    let offscreenImagesReleased = 0;
    let offscreenVideosReleased = 0;
    if (releaseOffscreenMedia) {
        const offscreen = releaseOffscreenDecodedMedia();
        offscreenImagesReleased = offscreen.images;
        offscreenVideosReleased = offscreen.videos;
    }

    return {
        lazyCacheItemsRemoved: lazyRemoved,
        offscreenImagesReleased,
        offscreenVideosReleased,
    };
}

export interface ModerateMemoryCleanupOptions {
    /** 会话闲置回收：释放 lazy state 后延后回填，避免 sticky 节点瞬间顶回堆 */
    deferLazyRestore?: boolean;
}

/** 中等强度：清空全部内存热缓存并释放组件状态 */
export async function moderateMemoryCleanup(
    options: ModerateMemoryCleanupOptions = {},
): Promise<void> {
    await thumbnailStore.clearMemoryCache();
    contentStore.clearMemoryCache();
    clearContentCache();
    releaseLazyContentMemory({ deferRestore: options.deferLazyRestore === true });
    releaseOffscreenDecodedMedia();
    try {
        const { assetStore } = await import('./assetStore');
        assetStore.clearBlobUrlCache?.();
    } catch {
        /* ignore */
    }
    try {
        const { clearBlobSerializationCache } = await import('./blobSerialization');
        clearBlobSerializationCache();
    } catch {
        /* ignore */
    }
    try {
        const { clearDisplayDecodeCache } = await import('./displayImageDecode');
        clearDisplayDecodeCache();
    } catch {
        /* ignore */
    }
    try {
        const { clearRustCache } = await import('./rustCacheHelper');
        await clearRustCache();
    } catch {
        /* ignore */
    }
    try {
        const { memoryPoolManager } = await import('./memoryPoolManager');
        memoryPoolManager.cleanup();
    } catch {
        /* ignore */
    }
}
