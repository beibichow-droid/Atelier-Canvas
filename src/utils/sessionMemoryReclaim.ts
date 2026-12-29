/**
 * 会话级内存回收 — 长时间运行时不靠重启也能把堆压回合理水位
 *
 * 与 moderateMemoryCleanup 的区别：
 *  - 清模块级 Map/Set（globalOss、history cover ensure、localStorage 短缓存等）
 *  - 强制释放视口外节点的注册媒体 + DOM 解码图
 *  - 多轮 gc() 间隔等待，让 V8 真正回收（单次 gc 往往不够）
 *  - 闲置路径：defer sticky 回填、forceBorrowed 清 object URL、剥离 history 内 blob:、清素材预览
 */

import {
    moderateMemoryCleanup,
    releaseOffscreenDecodedMedia,
} from './memoryCacheTrim';
import { clearPathCache, clearAllNodeCaches } from '../hooks/useEdgeSystem';
import { clearAllLocalStorageCache } from './localStorageShortCache';
import { destroyNodePool } from '../hooks/useNodePool';
import { clearConnectionCache } from './connectionOptimizer';
import { getCanvasDOMBatchOptimizer } from './canvasDOMBatchOptimizer';
import { clearNodeUpdateQueue } from './performanceOptimizer';
import { getIsHistoryOpen } from './historyPanelOpenStore';
import { getBatchManageOpen } from './batchManageModalStore';
import { forceMajorGcPasses } from './forceV8Gc';

export interface SessionReclaimResult {
    beforeMB: number;
    afterMB: number;
    freedMB: number;
    offscreenNodesReleased: number;
}

function readUsedMB(): number {
    try {
        const m = (performance as any).memory;
        if (m?.usedJSHeapSize) return m.usedJSHeapSize / 1024 / 1024;
    } catch {
        /* ignore */
    }
    return 0;
}

/**
 * 历史侧栏 / 灯箱 / 批量素材仍会直接消费会话 blob URL。
 * 画布为空不代表这些 URL 已无消费者；此时强制 revoke 会让卡片先黑掉，
 * 随后灯箱继续拿同一死链并报“文件已过期”。
 */
function hasActiveMediaConsumer(): boolean {
    try {
        if (getIsHistoryOpen() || getBatchManageOpen()) return true;
    } catch {
        /* ignore */
    }
    try {
        return Boolean(
            typeof document !== 'undefined' &&
                document.querySelector('.sketch-lightbox'),
        );
    } catch {
        return false;
    }
}

/** 释放视口外节点在 mediaResourceRegistry 中登记的 blob / Image / Video */
async function releaseOffscreenRegisteredMedia(): Promise<number> {
    if (typeof window === 'undefined') return 0;
    const getter = (window as any).__getVisibleNodeIds as (() => Set<string>) | undefined;
    const visible = getter?.();
    // getter 不存在时无法判定；空集合则代表当前视口没有节点，应释放全部已注册媒体。
    if (!visible) return 0;

    try {
        const { mediaResourceRegistry } = await import('./mediaResourceRegistry');
        const stats = mediaResourceRegistry.getStats();
        if (stats.totalNodes === 0) return 0;

        const roots = (window as any).__getCanvasMemoryRoots?.() as { nodes?: Array<{ id: string }> } | undefined;
        const allNodeIds = roots?.nodes?.map((n) => n.id) ?? [];

        let released = 0;
        for (const nodeId of allNodeIds) {
            if (visible.has(nodeId)) continue;
            if (mediaResourceRegistry.getNodeResourceCount(nodeId) > 0) {
                mediaResourceRegistry.releaseNode(nodeId, true);
                released += 1;
            }
        }
        return released;
    } catch {
        return 0;
    }
}

function getActiveHistoryIds(): Set<string> {
    const ids = new Set<string>();
    try {
        const roots = (window as any).__getCanvasMemoryRoots?.() as { history?: Array<{ id: string }> } | undefined;
        // 只把最近窗口视为活跃根；全量 OSS 历史不能阻止旧 cover/ensure 缓存被裁剪。
        for (const h of (roots?.history ?? []).slice(0, 80)) {
            const id = String(h?.id || '').trim();
            if (id) ids.add(id);
        }
    } catch {
        /* ignore */
    }
    return ids;
}

/**
 * 深度会话回收：清缓存 + 模块 Map + 视口外媒体 + 多轮 GC
 * 适合堆 > ~1.2GB 且持续居高（不靠重启无法回落）的场景
 *
 * options.devToolsGc：走 WebView2 CDP `HeapProfiler.collectGarbage`
 *（与 DevTools 拍快照同源的浏览器进程级完整回收）。WebView2 的 window.gc() 即便存在
 * 也常收不掉老生代垃圾（实测 486MB 不降、拍快照有效），故此开关下不再依赖 window.gc；
 * 否则 chat agent 等批量操作后堆会长时间挂着不降。
 */
export async function sessionMemoryReclaim(
    options?: { devToolsGc?: boolean; gcRounds?: number },
): Promise<SessionReclaimResult> {
    const beforeMB = readUsedMB();

    // 拖动画布/节点期间禁止深度回收：会清 NodePool / lazy 缓存，主线程卡顿表现为掉帧发沉
    try {
        const { isCanvasViewInteracting, getCanvasPanning, getCanvasZooming } =
            await import('./canvasDragState');
        if (isCanvasViewInteracting() || getCanvasPanning() || getCanvasZooming()) {
            if (import.meta.env.DEV) {
                console.log('[SessionMemoryReclaim] skipped — canvas interacting');
            }
            return {
                beforeMB,
                afterMB: beforeMB,
                freedMB: 0,
                offscreenNodesReleased: 0,
            };
        }
    } catch {
        /* ignore */
    }

    try {
        const { isPanelHydrateGraceActive } = await import('./panelHydrateGrace');
        if (isPanelHydrateGraceActive()) {
            if (import.meta.env.DEV) {
                console.log('[SessionMemoryReclaim] skipped — panel hydrate/close grace');
            }
            return {
                beforeMB,
                afterMB: beforeMB,
                freedMB: 0,
                offscreenNodesReleased: 0,
            };
        }
    } catch {
        /* ignore */
    }

    // 闲置/长跑回收：lazy 释放后延后回填，否则 preferConstantDisplay 节点会立刻把堆顶回去
    await moderateMemoryCleanup({ deferLazyRestore: true });
    // 清理链包含异步步骤；结束后再取 UI 状态，避免期间刚打开历史/灯箱仍被误回收。
    const preserveActiveMedia = hasActiveMediaConsumer();

    // 空画布且没有历史/灯箱/批量素材消费者时，才可 revoke 历次生成缩略图。
    // “画布为空”不能推导出“媒体无人使用”：历史侧栏正是最常见的反例。
    try {
        const roots = (window as any).__getCanvasMemoryRoots?.() as { nodes?: unknown[] } | undefined;
        if (
            !preserveActiveMedia &&
            Array.isArray(roots?.nodes) &&
            roots.nodes.length === 0
        ) {
            const [{ discardDeferredCanvasReactUpdates }, { releaseAllDisplayUrlBlobMappings }] =
                await Promise.all([import('./canvasDragState'), import('./helpers')]);
            const discardedUpdates = discardDeferredCanvasReactUpdates();
            const releasedDisplayUrls = releaseAllDisplayUrlBlobMappings();
            if (import.meta.env.DEV && (discardedUpdates > 0 || releasedDisplayUrls > 0)) {
                console.log(
                    `[SessionMemoryReclaim] empty canvas released deferred ${discardedUpdates}, display URLs ${releasedDisplayUrls}`,
                );
            }
        }
    } catch {
        /* ignore */
    }

    if (!preserveActiveMedia) {
        try {
            const demote = (window as any).__demoteHistoryEphemeralMedia as (() => void) | undefined;
            demote?.();
        } catch {
            /* ignore */
        }
    }

    try {
        const { clearProjectMediaResolveCaches } = await import('./projectLocalAssetResolve');
        clearProjectMediaResolveCaches();
    } catch {
        /* ignore */
    }

    try {
        const { clearAllMaterialPreviewCache } = await import('./aiRoleMaterialPreviewCache');
        clearAllMaterialPreviewCache();
    } catch {
        /* ignore */
    }

    try {
        window.dispatchEvent(new CustomEvent('canvasSessionMemoryReclaimed'));
    } catch {
        /* ignore */
    }

    try {
        const { clearGlobalOssMaterialMemoryCaches } = await import('./globalOssMaterial');
        clearGlobalOssMaterialMemoryCaches(getActiveHistoryIds());
    } catch {
        /* ignore */
    }

    try {
        // 改图/合并图层历史同步反序列化缓存（历史 JSON 全文常驻，含巨型字符串风险）
        const { clearEditImageHistorySyncCache } = await import('./editImageHistoryLocalCache');
        clearEditImageHistorySyncCache();
    } catch {
        /* ignore */
    }

    try {
        const { clearChatApiImageUrlCache } = await import('./agentAliyunOssMedia');
        clearChatApiImageUrlCache();
    } catch {
        /* ignore */
    }

    try {
        const { pruneHistoryTaskLifecycle } = await import('./historyTaskLifecycle');
        pruneHistoryTaskLifecycle(getActiveHistoryIds());
    } catch {
        /* ignore */
    }

    try {
        clearPathCache();
    } catch {
        /* ignore */
    }

    try {
        // 【内存】nodeSizeCache 卸载不删、长会话随累计节点数增长；深度回收时一并清空
        clearAllNodeCaches();
    } catch {
        /* ignore */
    }

    try {
        clearAllLocalStorageCache();
    } catch {
        /* ignore */
    }

    // 画布上仍有节点时不要拆 NodePool：关历史/批量素材后的 reclaim 会让可见节点重挂，拖动掉帧。
    // 空画布 / 清项目仍由 handleClearCanvas 显式 destroyNodePool。
    try {
        const roots = (window as any).__getCanvasMemoryRoots?.() as { nodes?: unknown[] } | undefined;
        if (!Array.isArray(roots?.nodes) || roots.nodes.length === 0) {
            destroyNodePool();
        }
    } catch {
        /* ignore */
    }

    try {
        clearConnectionCache();
        getCanvasDOMBatchOptimizer().clear();
        clearNodeUpdateQueue();
    } catch {
        /* ignore */
    }

    try {
        const { autoDownloadManager } = await import('./autoDownloadManager');
        autoDownloadManager.clearBlobUrlCache?.();
    } catch {
        /* ignore */
    }

    let ossSessionEntriesCleared = 0;
    try {
        const [
            { clearOssUrlLocalMemoryCache },
            { clearOssUrlPriorityQueue },
            { resetOssThumbPreloadState },
            { clearTauriDownloadSessionCache },
        ] = await Promise.all([
            import('./ossUrlLocalCache'),
            import('./ossUrlPriorityQueue'),
            import('./ossThumbViewport'),
            import('./tauriDownloader'),
        ]);
        // 先清队列中缓存的 blob: 结果，再 revoke 会话 Blob，避免后续命中失效 URL。
        clearOssUrlPriorityQueue();
        const ossSessionCleared = clearOssUrlLocalMemoryCache();
        resetOssThumbPreloadState();
        clearTauriDownloadSessionCache();
        // 记录：会话 OSS blob 缓存被清空时，下方需通知消费方重新解析（否则 <img> 会挂已 revoke 的死链裂图）
        ossSessionEntriesCleared += ossSessionCleared.entries;
    } catch {
        /* ignore */
    }

    let objectUrlsPurged = 0;
    try {
        const { purgeIdleLocalObjectUrls } = await import('./localObjectUrlRegistry');
        // 仅无可见媒体消费者时清 borrowed；历史/灯箱打开时 borrowed URL 仍可能正挂在 DOM。
        const purged = purgeIdleLocalObjectUrls({
            maxAgeMs: 30_000,
            maxEntries: 16,
            forceBorrowed: !preserveActiveMedia,
        });
        objectUrlsPurged = purged.purged;
    } catch {
        /* ignore */
    }

    try {
        const { clearLocalGenApiBlobCache } = await import('./agentAliyunOssMedia');
        clearLocalGenApiBlobCache();
    } catch {
        /* ignore */
    }

    const offscreenNodesReleased = await releaseOffscreenRegisteredMedia();
    releaseOffscreenDecodedMedia();

    // 【内存优化】devToolsGc 开启时直接走 CDP 浏览器进程级完整回收
    // （HeapProfiler.collectGarbage，与 DevTools 拍快照同源）：WebView2 的 window.gc() 即便存在
    // 也常收不掉老生代垃圾（仓库实测 486MB 不降、拍快照有效），自动回收不能再依赖它。
    // forceDevToolsLikeGc 内部自带多轮 window.gc 兜底；未开启 devToolsGc 时维持轻量 window.gc 轮次。
    const gcRounds = Math.max(1, Math.min(4, options?.gcRounds ?? (options?.devToolsGc ? 2 : 1)));
    const gcResult = options?.devToolsGc
        ? await (async () => {
              try {
                  const { forceDevToolsLikeGc } = await import('./forceV8Gc');
                  await forceDevToolsLikeGc({ maxRounds: gcRounds, skipCdp: true });
                  return { available: true, invoked: 1 };
              } catch {
                  return { available: false, invoked: 0 };
              }
          })()
        : await forceMajorGcPasses(gcRounds);
    if (!gcResult.available) {
        await new Promise<void>((r) => {
            if (typeof requestAnimationFrame === 'function') {
                requestAnimationFrame(() => requestAnimationFrame(() => r()));
            } else {
                setTimeout(r, 32);
            }
        });
        await new Promise((r) => setTimeout(r, 60));
    }

    // 先读 afterMB：invalidate 会触发历史面板/lazy 重解析，瞬时堆上涨会污染「已释放」读数
    const afterMB = readUsedMB();
    const freedMB = Math.max(0, beforeMB - afterMB);

    // 仅在确实 revoke 了 object URL / 释放了屏外节点 / 清空了 OSS 会话 blob 时通知 UI；
    // 否则历史开着时全量重载只会把堆顶回去（OSS 会话缓存清空后不通知，组件会挂死链裂图）
    if (objectUrlsPurged > 0 || offscreenNodesReleased > 0 || ossSessionEntriesCleared > 0) {
        try {
            const { dispatchMediaBlobUrlsInvalidated } = await import('./mediaBlobInvalidation');
            dispatchMediaBlobUrlsInvalidated();
        } catch {
            /* ignore */
        }
    }

    if (import.meta.env.DEV || freedMB > 10) {
        console.log(
            `[SessionMemoryReclaim] ${beforeMB.toFixed(0)}MB → ${afterMB.toFixed(0)}MB` +
            ` (freed ~${freedMB.toFixed(0)}MB, offscreen nodes ${offscreenNodesReleased})`,
        );
    }

    return { beforeMB, afterMB, freedMB, offscreenNodesReleased };
}

if (typeof window !== 'undefined') {
    (window as any).__sessionMemoryReclaim = sessionMemoryReclaim;
}
