/**
 * MemoryMonitor - 内存监控和自动清理
 * 防止内存溢出，自动清理缓存，智能垃圾回收
 * 【设备分档】巡检周期/阈值由 utils/deviceTier 决定，低端机更宽松避免主线程争用
 */

import { thumbnailStore, setThumbnailDecodedPressure } from './thumbnailStore';

const DEBUG = import.meta.env.DEV; // 仅开发环境输出日志
import { contentStore } from './contentStore';
import { cleanupNodes } from './nodeCleanup';
import { clearContentCache, releaseLazyContentMemory } from '../hooks/useLazyContent';
import { clearRustCache } from './rustCacheHelper';
import { getDeviceTierConfig } from './deviceTier';
import { forceMajorGcPasses, isManualGcAvailable } from './forceV8Gc';
import { trimMemoryCaches } from './memoryCacheTrim';
import type { CanvasNode } from '../types';

// 检测操作系统
const isWindows = typeof navigator !== 'undefined' && (
    navigator.platform.toLowerCase().includes('win') || navigator.userAgent.toLowerCase().includes('win')
);
const isMac = typeof navigator !== 'undefined' && (
    navigator.platform.toLowerCase().includes('mac') || navigator.userAgent.toLowerCase().includes('mac')
);
const isMacOrWindows = isWindows || isMac;

// 【设备分档】低端机走 45s 巡检（deviceTier.memoryCheckIntervalMs），中高端 30s
// 阈值按"V8 4GB 硬顶"重新校准：
//   Windows 下 jsHeapSizeLimit ≈ 4GB（指针压缩硬顶），75% ≈ 3GB 时距 OOM 仅剩 1GB，
//   一次大粘贴/大 undo 就能撞顶 → SAD_TAB（图2）。把警戒线下移到 60%/70%，
//   预留更多缓冲让 cleanup() 异步链路有时间把 blob/缓存释放掉。
//   Mac WKWebView 没有这个 4GB 硬顶（WebKit 走 system malloc），保留原阈值。
const _TIER_CFG = getDeviceTierConfig();
const MEMORY_CHECK_INTERVAL = _TIER_CFG.memoryCheckIntervalMs;
const MEMORY_WARNING_THRESHOLD = isWindows ? 0.60 : (isMac ? 0.70 : 0.75);   // Win: 60%（原 65%），Mac: 70%，其他: 75%
const MEMORY_CRITICAL_THRESHOLD = isWindows ? 0.70 : (isMac ? 0.82 : 0.85);  // Win: 70%（原 75%），Mac: 82%，其他: 85%
/** Win：约 28%（~1.2GB/4GB）就开始催多轮 GC；原先 38% 时用户堆已 ~1.5GB 仍不触发 */
const GC_THRESHOLD = isWindows ? 0.28 : (isMac ? 0.50 : 0.60);

/**
 * 绝对堆占用阈值（MB）
 * 注意：Win 常态基线常在 500～700MB（历史冷索引 + React + 少量可见图）。
 * 中等清理若压在 ~560MB，会每 ~40s 跑 sessionReclaim → 清缓存 → 可见节点回填 → 再触发，空转刷屏。
 */
const SOFT_TRIM_HEAP_MB = isWindows ? 520 : (isMac ? 520 : 560);
const MODERATE_CLEANUP_HEAP_MB = isWindows ? 900 : (isMac ? 900 : 780);
/** 会话级深度回收：持续高堆即收；Win 从 1.2GB 下调到 1.0GB，减少「只有拍快照才掉」 */
const SESSION_RECLAIM_SUSTAINED_MB = isWindows ? 1000 : 1300;
/** 绝对堆达到此值也催多轮 GC（不依赖比例；覆盖「34% 但已 1.4GB」） */
const SMART_GC_HEAP_MB = isWindows ? 750 : (isMac ? 800 : 700);
const SOFT_TRIM_RATIO = isWindows ? 0.13 : 0.14;
const MODERATE_CLEANUP_RATIO = isWindows ? 0.22 : 0.18;
/** reclaim 几乎没释放 / 仍卡在触发带时拉长冷却，避免挂机刷屏 */
const SESSION_RECLAIM_INEFFECTIVE_COOLDOWN_MS = 8 * 60 * 1000;
const SESSION_RECLAIM_MIN_FREE_MB = 8;
/** 回收后若仍高于「阈值 − 此值」，视为无效空转（可见媒体回填把堆顶回去） */
const SESSION_RECLAIM_STILL_HIGH_SLACK_MB = 40;

// 扩展 Window 接口以支持 gc()（签名见 forceV8Gc；勿再传 true=minor）
declare global {
    interface Window {
        gc?: (options?: boolean | { type?: string; execution?: string; flavor?: string }) => void | Promise<void>;
    }
}

class MemoryMonitor {
    private intervalId: number | null = null;
    private isMonitoring = false;
    private lastGcTime = 0;
    private gcCooldown = 45000; // 催 GC 冷却 45 秒；高堆时再拉长，避免每 20s 阻塞主线程
    private gcPassInFlight = false;
    private lastCleanupTime = 0;
    private lastSoftTrimTime = 0;
    private lastSessionReclaimTime = 0;
    private highMemoryStreak = 0;
    private lowSystemMemStreak = 0;
    private lastSystemRamReliefTime = 0;
    /** 无效 reclaim 后临时加长的冷却截止时间 */
    private sessionReclaimBackoffUntil = 0;
    /** 拖动画布/节点期间推迟 soft/moderate/session 清理，避免清 NodePool 掉帧 */
    private pendingPostInteractionCheck = false;
    private settledUnsub: (() => void) | null = null;
    private readonly cleanupCooldown = isMac ? 3 * 60 * 1000 : 2 * 60 * 1000;
    private readonly softTrimCooldown = 25 * 1000;
    private readonly moderateCooldown = 75 * 1000;
    private readonly sessionReclaimCooldown = 120 * 1000;
    private readonly emergencyCooldown = 60 * 1000;

    private async isCanvasGestureActive(): Promise<boolean> {
        try {
            const { isCanvasViewInteracting, getCanvasPanning, getCanvasZooming } =
                await import('./canvasDragState');
            return isCanvasViewInteracting() || getCanvasPanning() || getCanvasZooming();
        } catch {
            return false;
        }
    }

    /** 是否存在进行中的生成任务（任务期推迟非紧急清理，避免清缓存↔回填抖动） */
    private async isGenerationTaskRunning(): Promise<boolean> {
        try {
            const { taskRuntimeStore } = await import('../stores/taskRuntimeStore');
            return taskRuntimeStore.hasActiveGeneratingTasks();
        } catch {
            return false;
        }
    }

    private scheduleCheckAfterInteraction(): void {
        if (this.pendingPostInteractionCheck) return;
        this.pendingPostInteractionCheck = true;
        void import('./canvasDragState')
            .then(({ subscribeCanvasInteractionSettled }) => {
                this.settledUnsub?.();
                this.settledUnsub = subscribeCanvasInteractionSettled(() => {
                    this.settledUnsub?.();
                    this.settledUnsub = null;
                    this.pendingPostInteractionCheck = false;
                    void this.checkMemory();
                });
            })
            .catch(() => {
                this.pendingPostInteractionCheck = false;
            });
    }

    /**
     * 开始监控内存
     */
    start() {
        if (this.isMonitoring) return;
        
        this.isMonitoring = true;
        if (DEBUG) console.log('[MemoryMonitor] Started with smart GC enabled');
        
        // 检查是否支持手动 GC
        if (DEBUG) {
            if (isManualGcAvailable()) {
                console.log('[MemoryMonitor] Manual major GC available (--expose-gc enabled)');
            } else {
                console.log('[MemoryMonitor] Manual GC not available (run with --expose-gc flag)');
            }
        }
        
        // 立即检查一次
        this.checkMemory();
        
        // 定期检查
        this.intervalId = window.setInterval(() => {
            this.checkMemory();
        }, MEMORY_CHECK_INTERVAL);
    }

    /**
     * 停止监控
     */
    stop() {
        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }
        this.settledUnsub?.();
        this.settledUnsub = null;
        this.pendingPostInteractionCheck = false;
        this.isMonitoring = false;
        if (DEBUG) console.log('[MemoryMonitor] Stopped');
    }

    /**
     * 检查内存使用情况
     */
    private async checkMemory() {
        try {
            // 检查是否支持 performance.memory API
            const memory = (performance as any).memory;
            if (!memory) {
                return; // 不支持内存API，跳过检查
            }

            const usedMemory = memory.usedJSHeapSize;
            const totalMemory = memory.jsHeapSizeLimit;
            const usageRatio = usedMemory / totalMemory;
            const usedMB = usedMemory / 1024 / 1024;

            if (DEBUG) console.log(`[MemoryMonitor] Memory: ${(usageRatio * 100).toFixed(1)}% (${usedMB.toFixed(0)}MB / ${(totalMemory / 1024 / 1024).toFixed(0)}MB)`);

            const now = Date.now();
            const shouldSoftTrim = usedMB >= SOFT_TRIM_HEAP_MB || usageRatio >= SOFT_TRIM_RATIO;
            const shouldModerateCleanup = usedMB >= MODERATE_CLEANUP_HEAP_MB || usageRatio >= MODERATE_CLEANUP_RATIO;
            const shouldSessionReclaim = usedMB >= SESSION_RECLAIM_SUSTAINED_MB;

            // 页面隐藏时只保留"紧急清理"分支：
            //   挂机切到别的窗口时画布仍可能在跑（autoSave / fetch 回调 / Worker 消息回灌），
            //   这时仍能继续累内存。原来直接 return 会导致切回时已经撞 V8 4GB 硬顶 → SAD_TAB。
            //   常规清理涉及 IndexedDB / Blob URL revoke，会抢主线程；隐藏时只在 critical
            //   阈值才动手。session reclaim 不得在 hidden 时空转刷屏。
            const hidden = typeof document !== 'undefined' && document.hidden;

            // 【起手优化】拖动/平移/缩放中：连 emergency 也推迟 ——
            // 用户实测拖动有连接节点时偶发 1.3s 主线程冻结，根因是内存 ≥70%（Win）时
            // emergencyCleanup 无视交互保护直接跑 sessionReclaim（卸载媒体 + 多轮 GC），
            // 正在拖动的画布周边图片被卸载重载。交互结束（settle）后由
            // scheduleCheckAfterInteraction 补检，不会漏掉真正的 OOM 风险。
            if (await this.isCanvasGestureActive()) {
                if (DEBUG) {
                    console.log(
                        `[MemoryMonitor] defer ALL cleanup while canvas interacting (${usedMB.toFixed(0)}MB)`,
                    );
                }
                this.scheduleCheckAfterInteraction();
                return;
            }

            // 紧急清理（隐藏 / 可见都执行）
            if (usageRatio >= MEMORY_CRITICAL_THRESHOLD) {
                if (now - this.lastCleanupTime < this.emergencyCooldown) return;
                if (DEBUG) console.warn(`[MemoryMonitor] 🔴 Critical (${(MEMORY_CRITICAL_THRESHOLD * 100).toFixed(0)}%+)${hidden ? ' [hidden]' : ''}! Emergency cleanup...`);
                await this.emergencyCleanup();
                return;
            }

            // 生成任务进行中：非紧急清理（soft / moderate / session reclaim）会清缓存、卸载
            // 可见媒体，任务期立刻回填重载 → 卡顿 + 清理白做（日志里 900→500 又立刻被顶回）。
            // 等任务结束后下一次巡检再收；critical 仍在上方兜底，不会漏 OOM 风险。
            if (await this.isGenerationTaskRunning()) {
                if (DEBUG) {
                    console.log(
                        `[MemoryMonitor] defer non-critical cleanup while generation running (${usedMB.toFixed(0)}MB)`,
                    );
                }
                return;
            }

            try {
                const { getSystemMemoryInfo } = await import('./largeDataProcessor');
                const sys = await getSystemMemoryInfo();
                const availableMemMB = Number(sys.available_memory_mb) || 0;
                if (availableMemMB > 0 && availableMemMB < 500) {
                    this.lowSystemMemStreak += 1;
                } else {
                    this.lowSystemMemStreak = 0;
                    setThumbnailDecodedPressure(false);
                }
                if (this.lowSystemMemStreak >= 3) {
                    setThumbnailDecodedPressure(true);
                    if (now - this.lastSystemRamReliefTime >= 60_000) {
                        this.lastSystemRamReliefTime = now;
                        if (DEBUG) {
                            console.warn(
                                `[MemoryMonitor] system RAM ${availableMemMB.toFixed(0)}MB available, trim decoded thumbs`,
                            );
                        }
                        await trimMemoryCaches({
                            keepRatio: 0.35,
                            releaseComponentState: false,
                            releaseOffscreenMedia: true,
                        });
                    }
                }
            } catch {
                /* 无 Rust 内存信息时只走 JS 堆分档 */
            }

            // 历史 / 批量素材刚关：用户马上拖画布。此时堆仍可能 1~2GB，
            // 立刻 session reclaim 会清 NodePool + lazy + 阻塞 GC → 6 个 Low 节点掉到 30~40 帧。
            try {
                const { isPanelHydrateGraceActive } = await import('./panelHydrateGrace');
                if (isPanelHydrateGraceActive(now)) {
                    if (DEBUG) {
                        console.log(
                            `[MemoryMonitor] panel hydrate/close grace — skip reclaim/GC (${usedMB.toFixed(0)}MB)`,
                        );
                    }
                    return;
                }
            } catch {
                /* ignore */
            }

            // 隐藏时仅做内存读数 + critical 兜底，warning / reclaim / GC 等到回到前台再说
            if (hidden) {
                this.highMemoryStreak = 0;
                return;
            }

            if (shouldSessionReclaim) {
                this.highMemoryStreak += 1;
            } else {
                this.highMemoryStreak = 0;
            }

            // 堆持续 > ~1.2GB：即使比例不高也做会话级深度回收（解决「只有重启才回落」）
            const reclaimCooldownActive =
                now < this.sessionReclaimBackoffUntil ||
                now - this.lastSessionReclaimTime < this.sessionReclaimCooldown;
            if (this.highMemoryStreak >= 2 && !reclaimCooldownActive) {
                if (DEBUG) {
                    console.warn(
                        `[MemoryMonitor] 🟠 Sustained high heap (${usedMB.toFixed(0)}MB × ${this.highMemoryStreak}), session reclaim...`,
                    );
                }
                const beforeMB = usedMB;
                await this.sessionReclaim();
                this.highMemoryStreak = 0;
                this.applyReclaimBackoffIfIneffective(beforeMB, SESSION_RECLAIM_SUSTAINED_MB);
                return;
            }

            // 软裁剪：堆偏高但未到中等带时，裁 LRU + 视口外解码图（不跑深度回收）
            if (shouldSoftTrim && !shouldModerateCleanup) {
                if (now - this.lastSoftTrimTime >= this.softTrimCooldown) {
                    if (DEBUG) console.log(`[MemoryMonitor] 🟢 Soft trim (${usedMB.toFixed(0)}MB)...`);
                    await this.softTrim();
                }
            }

            // 中等清理：堆 > ~900MB 时深度回收；无效空转期间只 soft trim，避免清缓存↔回填刷屏
            if (shouldModerateCleanup && usageRatio < MEMORY_WARNING_THRESHOLD) {
                // Chat / 生产历史刚打开灌盘：只 soft trim，避免 reclaim 清掉列表缩略图缓存
                try {
                    const { isPanelHydrateGraceActive } = await import('./panelHydrateGrace');
                    if (isPanelHydrateGraceActive(now)) {
                        if (now - this.lastSoftTrimTime >= this.softTrimCooldown) {
                            if (DEBUG) {
                                console.log(
                                    `[MemoryMonitor] 🟢 Panel hydrate grace — soft trim only (${usedMB.toFixed(0)}MB)...`,
                                );
                            }
                            await this.softTrim();
                        }
                        return;
                    }
                } catch {
                    /* ignore */
                }
                if (now < this.sessionReclaimBackoffUntil) {
                    if (now - this.lastSoftTrimTime >= this.softTrimCooldown) {
                        if (DEBUG) {
                            console.log(
                                `[MemoryMonitor] 🟢 Reclaim backoff — soft trim only (${usedMB.toFixed(0)}MB)...`,
                            );
                        }
                        await this.softTrim();
                    }
                    // 堆地板下不来时强制多轮 GC 就是卡顿本身，冷却期内不再 trySmartGC(true)
                    return;
                }
                if (now - this.lastCleanupTime >= this.moderateCooldown) {
                    if (DEBUG) console.warn(`[MemoryMonitor] 🟡 Moderate cleanup (${usedMB.toFixed(0)}MB)...`);
                    await this.moderateCleanup();
                    return;
                }
            }

            // 自动清理 - 包括 GC
            if (usageRatio >= MEMORY_WARNING_THRESHOLD) {
                if (now - this.lastCleanupTime < this.cleanupCooldown) return;
                if (DEBUG) console.warn(`[MemoryMonitor] 🟡 High (${(MEMORY_WARNING_THRESHOLD * 100).toFixed(0)}%+)! Auto cleanup + GC...`);
                await this.cleanup();
                // 清理后立即多轮催 GC
                await this.trySmartGC(true);
                if (DEBUG) console.log('[MemoryMonitor] ✅ Auto cleanup + multi-pass GC completed');
            }
            // 智能 GC：比例或绝对堆超标即催多轮；无 window.gc（浏览器/未开 --expose-gc）时改清缓存，
            // 否则「只有 DevTools 拍快照才降」——浏览器里 window.gc 不存在，多轮 GC 永远不执行。
            else if (usageRatio >= GC_THRESHOLD || usedMB >= SMART_GC_HEAP_MB) {
                if (isManualGcAvailable()) {
                    await this.trySmartGC();
                } else {
                    if (now - this.lastCleanupTime < this.cleanupCooldown) return;
                    if (DEBUG) {
                        console.log(
                            `[MemoryMonitor] No window.gc — cache cleanup fallback (${usedMB.toFixed(0)}MB)`,
                        );
                    }
                    await this.cleanup();
                }
            }
        } catch (error) {
            // 静默失败，不输出完整错误对象
            if (DEBUG) console.warn('[MemoryMonitor] Check failed');
        }
    }

    /**
     * 智能垃圾回收（多轮，对齐拍堆快照时的 Major GC 效果）
     * 只催 V8 回收已不可达对象，不拆画布缓存，避免清↔回填空转。
     * 无 window.gc（浏览器 dev / 未开 --expose-gc）时降级为清缓存释放引用，
     * 让 V8 后续自然 GC 能收回更多；并留出「拍快照同效」的卸栈等待窗口。
     */
    private async trySmartGC(force = false) {
        if (this.gcPassInFlight) return;

        // 拖动画布/节点时连 GC 也推迟：同步 full major 是阻塞式，
        // 撞上拖拽帧会造成明显卡顿；交互结束后由 scheduleCheckAfterInteraction 补检。
        if (await this.isCanvasGestureActive()) {
            this.scheduleCheckAfterInteraction();
            return;
        }

        const now = Date.now();
        const usedMB = this.readUsedHeapMB(0);
        const highHeap = usedMB >= 1000;
        const cooldown = highHeap ? 90_000 : this.gcCooldown;
        if (!force && now - this.lastGcTime < cooldown) {
            return;
        }

        if (!isManualGcAvailable()) {
            // 无 window.gc：清缓存释放引用（老生代垃圾只能等 V8 自然 Major GC；
            // 至少把 chat base64 / blob URL / lazy 缓存引用断掉，让后续自动 GC 能收）。
            if (now - this.lastCleanupTime >= this.cleanupCooldown) {
                this.lastCleanupTime = now;
                this.lastGcTime = now;
                if (DEBUG) {
                    console.log(
                        '[MemoryMonitor] window.gc unavailable — fallback cache cleanup to free references',
                    );
                }
                try {
                    await trimMemoryCaches({
                        keepRatio: 0.35,
                        releaseComponentState: true,
                        releaseOffscreenMedia: true,
                    });
                    // blobSerialization 缓存可能持有数十 MB 的 base64/blob 互转结果，单独清
                    const { clearBlobSerializationCache } = await import('./blobSerialization');
                    clearBlobSerializationCache();
                    // 等两帧让 V8 有机会做增量标记/自动 GC
                    await new Promise((r) => setTimeout(r, 0));
                    await new Promise<void>((r) => {
                        if (typeof requestAnimationFrame === 'function') {
                            requestAnimationFrame(() => requestAnimationFrame(() => r()));
                        } else {
                            setTimeout(r, 32);
                        }
                    });
                } catch {
                    /* ignore */
                }
            }
            return;
        }

        this.gcPassInFlight = true;
        this.lastGcTime = now;
        try {
            // 【内存优化】Tauri/WebView2 下优先 CDP HeapProfiler.collectGarbage（=DevTools 拍快照同源）：
            // window.gc() 即便存在也常收不掉老生代垃圾（仓库实测 486MB 不降、拍快照有效），
            // 自动巡检只有走 CDP 才能真正把任务后的堆压回基线；CDP 失败时回退下方 window.gc 多轮。
            let cdpGcDone = false;
            try {
                const { trimOversizedContentCache } = await import('../hooks/useLazyContent');
                trimOversizedContentCache();
            } catch {
                /* ignore */
            }
            try {
                const isTauri =
                    typeof window !== 'undefined' &&
                    ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
                if (isTauri) {
                    const { forceDevToolsLikeGc } = await import('./forceV8Gc');
                    // 高堆时只跑 1 轮 yield 后的 major：多轮 blocking GC 本身就是卡顿。
                    const rounds = usedMB >= 1000 ? 1 : 2;
                    await forceDevToolsLikeGc({ maxRounds: rounds, skipCdp: true });
                    cdpGcDone = true;
                }
            } catch {
                /* CDP 不可用时回退 window.gc 多轮 */
            }
            if (!cdpGcDone) {
                if (DEBUG) console.log('[MemoryMonitor] 🧹 Triggering multi-pass major GC...');
                const rounds = usedMB >= 1000 ? 1 : 2;
                for (let gcRound = 0; gcRound < rounds; gcRound++) {
                    if (gcRound > 0 && (await this.isCanvasGestureActive())) {
                        if (DEBUG) {
                            console.log('[MemoryMonitor] 🧹 Major GC aborted — canvas interaction started');
                        }
                        break;
                    }
                    await forceMajorGcPasses(1);
                }
            }

            if (DEBUG) {
                const memory = (performance as any).memory;
                if (memory) {
                    const usedMemory = memory.usedJSHeapSize;
                    const totalMemory = memory.jsHeapSizeLimit;
                    const usageRatio = usedMemory / totalMemory;
                    console.log(
                        `[MemoryMonitor] ✅ After multi-pass major GC: ${(usageRatio * 100).toFixed(1)}% (${(usedMemory / 1024 / 1024).toFixed(0)}MB)`,
                    );
                }
            }
        } catch {
            if (DEBUG) console.warn('[MemoryMonitor] GC failed');
        } finally {
            this.gcPassInFlight = false;
        }
    }

    /**
     * 获取当前内存使用情况
     */
    getMemoryUsage(): { used: number; total: number; ratio: number; formatted: string } | null {
        try {
            const memory = (performance as any).memory;
            if (!memory) return null;

            const usedMemory = memory.usedJSHeapSize;
            const totalMemory = memory.jsHeapSizeLimit;
            const usageRatio = usedMemory / totalMemory;

            return {
                used: usedMemory,
                total: totalMemory,
                ratio: usageRatio,
                formatted: `${(usedMemory / 1024 / 1024).toFixed(1)}MB / ${(totalMemory / 1024 / 1024).toFixed(1)}MB (${(usageRatio * 100).toFixed(1)}%)`
            };
        } catch {
            return null;
        }
    }

    /**
     * 检查是否有足够内存进行保存操作
     * @param estimatedSize 预估需要的内存大小（字节）
     */
    canSafeSave(estimatedSize: number = 0): { canSave: boolean; reason?: string; suggestion?: string } {
        const usage = this.getMemoryUsage();
        if (!usage) {
            // 无法检测内存，假设可以保存
            return { canSave: true };
        }

        // 如果当前内存使用率已经很高
        if (usage.ratio >= MEMORY_CRITICAL_THRESHOLD) {
            return {
                canSave: false,
                reason: `当前内存使用率过高 (${(usage.ratio * 100).toFixed(1)}%)`,
                suggestion: '建议先关闭其他标签页或重启浏览器后再保存'
            };
        }

        // 如果预估保存后会超过限制
        if (estimatedSize > 0) {
            const estimatedRatio = (usage.used + estimatedSize) / usage.total;
            if (estimatedRatio >= MEMORY_CRITICAL_THRESHOLD) {
                return {
                    canSave: false,
                    reason: `保存操作预计需要 ${(estimatedSize / 1024 / 1024).toFixed(1)}MB，可能导致内存不足`,
                    suggestion: '建议减少节点数量、删除大型视频节点、或使用性能更好的设备'
                };
            }
        }

        // 内存使用率在警告范围，但可以尝试保存
        if (usage.ratio >= MEMORY_WARNING_THRESHOLD) {
            return {
                canSave: true,
                reason: `当前内存使用率较高 (${(usage.ratio * 100).toFixed(1)}%)`,
                suggestion: '保存过程中如遇到问题，建议先清理缓存或关闭其他标签页'
            };
        }

        return { canSave: true };
    }

    /**
     * 软裁剪：保留约一半 LRU 缓存，释放视口外 img/video 解码缓冲
     */
    private async softTrim() {
        try {
            this.lastSoftTrimTime = Date.now();
            // 静态 import：资源紧张时动态 import 会 ERR_INSUFFICIENT_RESOURCES，反而清不了
            const result = await trimMemoryCaches({
                keepRatio: 0.45,
                releaseComponentState: false,
                releaseOffscreenMedia: true,
            });
            if (DEBUG) {
                console.log('[MemoryMonitor] Soft trim completed', result);
            }
        } catch (error) {
            if (DEBUG) console.warn('[MemoryMonitor] Soft trim failed:', error);
        }
    }

    /**
     * 会话级深度回收（模块 Map + 视口外媒体 + 多轮 GC）
     * devToolsGc：无 window.gc 时也走 CDP 浏览器进程级完整回收，
     * 否则 chat agent 等批量操作后堆涨到 >1GB 只能等 V8 自然回收，长时间挂着不降。
     */
    private async sessionReclaim() {
        try {
            this.lastSessionReclaimTime = Date.now();
            this.lastCleanupTime = Date.now();
            const { sessionMemoryReclaim } = await import('./sessionMemoryReclaim');
            await sessionMemoryReclaim({ gcRounds: 1 });
            this.lastGcTime = Date.now();
        } catch (error) {
            if (DEBUG) console.error('[MemoryMonitor] Session reclaim failed:', error);
        }
    }

    /** 读当前 usedJSHeapSize（MB）；不可用时回退 beforeMB */
    private readUsedHeapMB(fallbackMB: number): number {
        try {
            const m = (performance as any).memory;
            if (m?.usedJSHeapSize) return m.usedJSHeapSize / 1024 / 1024;
        } catch {
            /* ignore */
        }
        return fallbackMB;
    }

    /**
     * 深度回收后若几乎没降、或仍卡在触发带附近 → 长冷却。
     * 避免「清缓存 → 可见节点立刻回填 → 40s 后再清」空转。
     */
    private applyReclaimBackoffIfIneffective(beforeMB: number, triggerThresholdMB: number) {
        const afterMB = this.readUsedHeapMB(beforeMB);
        const freedMB = Math.max(0, beforeMB - afterMB);
        const stillAboveBand = afterMB >= triggerThresholdMB - SESSION_RECLAIM_STILL_HIGH_SLACK_MB;
        if (freedMB < SESSION_RECLAIM_MIN_FREE_MB || stillAboveBand) {
            this.sessionReclaimBackoffUntil = Date.now() + SESSION_RECLAIM_INEFFECTIVE_COOLDOWN_MS;
            if (DEBUG) {
                console.log(
                    `[MemoryMonitor] reclaim 后仍 ${afterMB.toFixed(0)}MB（释放 ~${freedMB.toFixed(0)}MB），` +
                    `${(SESSION_RECLAIM_INEFFECTIVE_COOLDOWN_MS / 60000).toFixed(0)} 分钟内不再深度回收`,
                );
            }
        } else {
            this.sessionReclaimBackoffUntil = 0;
        }
    }

    /**
     * 中等强度清理 → 会话级回收（带空转冷却）
     */
    private async moderateCleanup() {
        const beforeMB = this.readUsedHeapMB(MODERATE_CLEANUP_HEAP_MB);
        await this.sessionReclaim();
        this.applyReclaimBackoffIfIneffective(beforeMB, MODERATE_CLEANUP_HEAP_MB);
    }

    /**
     * 常规清理
     * 【Win10/11】高占用时也释放 assetStore blob URL 缓存、memoryPoolManager 缓冲池
     */
    private async cleanup() {
        try {
            this.lastCleanupTime = Date.now();
            await thumbnailStore.clearMemoryCache();
            contentStore.clearMemoryCache();
            clearContentCache();
            releaseLazyContentMemory();
            await clearRustCache();
            try {
                const { assetStore } = await import('./assetStore');
                assetStore.clearBlobUrlCache?.();
            } catch {
                /* 静默 */
            }
            try {
                const { memoryPoolManager } = await import('./memoryPoolManager');
                memoryPoolManager.cleanup();
            } catch {
                /* 静默 */
            }
            try {
                const { dispatchMediaBlobUrlsInvalidated } = await import('./mediaBlobInvalidation');
                dispatchMediaBlobUrlsInvalidated();
            } catch {
                /* 静默 */
            }
            if (DEBUG) console.log('[MemoryMonitor] Cleanup completed');
        } catch (error) {
            if (DEBUG) console.error('[MemoryMonitor] Error during cleanup:', error);
        }
    }

    /**
     * 清理节点资源（Blob URL等）
     * @param nodes 节点数组
     * @param onlyInvisible 是否只清理不可见的节点（默认false，清理所有）
     */
    cleanupNodeResources(nodes: CanvasNode[], onlyInvisible: boolean = false): number {
        let cleanedCount = 0;
        
        try {
            if (onlyInvisible) {
                // 只清理不可见的节点（这里可以根据视口判断，暂时清理所有）
                // 可以扩展为根据节点是否在视口内判断
                nodes.forEach(node => {
                    cleanupNodes([node]);
                    cleanedCount++;
                });
            } else {
                // 清理所有节点的Blob URL
                cleanupNodes(nodes);
                cleanedCount = nodes.length;
            }
            
            if (DEBUG) console.log(`[MemoryMonitor] Cleaned ${cleanedCount} node resources`);
        } catch (error) {
            if (DEBUG) console.error('[MemoryMonitor] Error cleaning node resources:', error);
        }
        
        return cleanedCount;
    }

    /**
     * 清理历史记录中的旧数据
     * 【内存优化】更激进的清理策略，防止历史记录占用过多内存
     * @param history 历史记录数组
     * @param maxItems 保留的最大数量（Mac/Windows: 300，其他: 100）
     */
    cleanupHistory(history: Array<{ id: string; [key: string]: unknown }>, maxItems?: number): Array<{ id: string; [key: string]: unknown }> {
        // 【内存优化】减少默认保留数量
        const defaultMaxItems = isMacOrWindows ? 300 : 100; // 从 500/200 减少到 300/100
        const limit = maxItems ?? defaultMaxItems;
        if (history.length <= limit) {
            return history;
        }
        
        // 只保留最新的记录
        const cleaned = history.slice(-limit);
        const removedCount = history.length - cleaned.length;
        
        if (DEBUG) console.log(`[MemoryMonitor] Cleaned ${removedCount} old history items, kept ${cleaned.length} items`);
        
        return cleaned;
    }

    /**
     * 全面清理（包括节点资源、历史记录、所有缓存）
     * @param nodes 节点数组（可选）
     * @param history 历史记录数组（可选）
     */
    async fullCleanup(nodes?: CanvasNode[], history?: Array<{ id: string; [key: string]: unknown }>): Promise<{
        nodeResourcesCleaned: number;
        historyItemsRemoved: number;
        cachesCleared: boolean;
    }> {
        if (DEBUG) console.log('[MemoryMonitor] Starting full cleanup...');
        
        let nodeResourcesCleaned = 0;
        let historyItemsRemoved = 0;
        
        try {
            // 1. 清理节点资源
            if (nodes && nodes.length > 0) {
                nodeResourcesCleaned = this.cleanupNodeResources(nodes, false);
            }
            
            // 2. 清理历史记录（如果提供）
            // 【内存优化】更激进的清理限制
            const historyLimit = isMacOrWindows ? 300 : 100; // 从 500/200 减少到 300/100
            if (history && history.length > historyLimit) {
                const originalLength = history.length;
                const cleaned = this.cleanupHistory(history, historyLimit);
                historyItemsRemoved = originalLength - cleaned.length;
            }
            
            // 3. 清理所有缓存
            await thumbnailStore.clearMemoryCache();
            contentStore.clearMemoryCache();
            clearContentCache();
            await clearRustCache();
            
            // 4. 清理IndexedDB中的过期数据（可选，需要assetStore支持）
            try {
                const { assetStore } = await import('./assetStore');
                // 可以添加清理过期缓存的方法
            } catch (e) {
                // assetStore可能不存在，忽略
            }
            
            // 5. 强制多轮垃圾回收
            await this.trySmartGC(true);
            
            if (DEBUG) console.log('[MemoryMonitor] ✅ Full cleanup completed', {
                nodeResourcesCleaned,
                historyItemsRemoved,
                cachesCleared: true
            });
            
            return {
                nodeResourcesCleaned,
                historyItemsRemoved,
                cachesCleared: true
            };
        } catch (error) {
            if (DEBUG) console.error('[MemoryMonitor] Full cleanup failed:', error);
            return {
                nodeResourcesCleaned,
                historyItemsRemoved,
                cachesCleared: false
            };
        }
    }

    /**
     * 紧急清理（更激进）
     * 【Win10/11】含 assetStore blob URL、memoryPoolManager 释放，减轻 Out of Memory
     */
    private async emergencyCleanup() {
        try {
            await this.sessionReclaim();
            if (DEBUG) console.log('[MemoryMonitor] ✅ Emergency cleanup completed');
        } catch (error) {
            if (DEBUG) console.warn('[MemoryMonitor] Emergency cleanup failed');
        }
    }

    /**
     * 手动触发智能 GC（供外部调用）
     */
    forceGC() {
        if (!isManualGcAvailable()) {
            if (DEBUG) console.warn('[MemoryMonitor] Manual GC not available');
            return;
        }
        if (DEBUG) console.log('[MemoryMonitor] 🧹 Manual multi-pass major GC triggered');
        void this.trySmartGC(true);
    }

    /** 手动触发会话级深度回收（供设置面板 / 看门狗调用） */
    async manualSessionReclaim() {
        if (DEBUG) console.log('[MemoryMonitor] Manual session reclaim triggered');
        await this.sessionReclaim();
    }

    /** 手动触发清理（chat 对话结束 / 设置面板 / 看门狗调用） */
    async manualCleanup() {
        if (DEBUG) console.log('[MemoryMonitor] Manual cleanup triggered');
        const usage = this.getMemoryUsage();
        if (usage && (usage.ratio >= GC_THRESHOLD || usage.used / 1024 / 1024 >= MODERATE_CLEANUP_HEAP_MB)) {
            await this.sessionReclaim();
        } else {
            await this.cleanup();
        }
        // 无论走哪条路径都补一轮多轮 GC：有 window.gc 时对齐 DevTools 拍快照效果，
        // 无 gc 时 trySmartGC 内部降级为清缓存释放引用（浏览器环境也能回落）。
        await this.trySmartGC(true);
    }

    /** 看门狗尖峰分支：比 manualCleanup 更激进 */
    async manualEmergencyCleanup() {
        if (DEBUG) console.log('[MemoryMonitor] Manual emergency cleanup triggered');
        await this.sessionReclaim();
    }

    /**
     * 保存前清理（为保存操作腾出内存）
     */
    async cleanupBeforeSave() {
        if (DEBUG) console.log('[MemoryMonitor] Cleanup before save');
        await this.cleanup();
        
        // 让出执行权，等待垃圾回收
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

// 单例导出
export const memoryMonitor = new MemoryMonitor();
export default memoryMonitor;
