/**
 * RendererWatchdog — WebView 渲染进程白屏 / 假死兜底
 *
 * 解决两类现象：
 *  1) 主线程长时间被同步阻塞（V8 GC 抖动、超大 JSON / Blob 处理等）
 *     → 用户看到"白屏 + 标题栏还在"，所有定时器 / rAF 不再回调。
 *  2) V8 堆即将打到 jsHeapSizeLimit
 *     → 浏览器 OOM kill 渲染进程，弹出"此页存在问题"（SAD_TAB）。
 *
 * 思路：
 *  - 双心跳：rAF + setInterval(1s)，两者中只要还在跳就视为存活；
 *    rAF 在 tab 不可见时会停（这是规范），所以仅在 rAF 回调过近期才用 rAF 心跳。
 *  - 卡死阈值：连续 STALL_THRESHOLD_MS 没有任何心跳 → 主线程死。
 *  - 内存阈值：jsHeapSizeLimit 用满 ≥ MEM_CRITICAL_RATIO 持续 MEM_CRITICAL_HOLD_MS
 *    → 主动 reload，让 V8 重新分配，避免被 OS 杀掉触发 SAD_TAB。
 *  - 自恢复防风暴：sessionStorage 计数，60s 窗口内连续自动 reload ≥ MAX_AUTO_RELOADS
 *    就停掉自动恢复，提示用户手动处理（避免崩溃环）。
 *
 * 不做：
 *  - 不监听 React 错误（那是 ErrorBoundary 的职责）
 *  - 不做 GC（那是 MemoryMonitor 的职责）
 *  - reload 前只做有超时保护的紧急保存，不在看门狗热路径做重活
 */

import { safeReload, writeReloadDiag } from './safeReload';

const DEBUG = (import.meta as any).env?.DEV === true;

// 调谐参数（按"V8 isolate 4GB 硬顶"现实重新校准）
//
// 为什么要比改前更激进：
//   V8 在 64-bit Chromium 默认开启指针压缩，单 isolate 老生代上限 ≈ 4GB（硬顶），
//   --max-old-space-size 写多大都没用。一次大粘贴 / 大 undo / 大工程载入能在 5-10s
//   内让 usedJSHeapSize 从 60% 飙到 OOM。原来 92%/30s 的"持续判定"在快机上根本来不及，
//   所以这里：
//     1) 把高水位阈值从 92% 收到 88%，持续时间从 30s 缩到 10s（顶配机够用）
//     2) 增加"快速尖峰"分支：5s 滚动窗口内 used 上涨 ≥ 800MB 且 ratio≥82% 时
//        先紧急清缓存（不 reload），同一 45s 内最多缓解 2 次；≥92% 或缓解耗尽才 reload
//     3) 增加 80% "预警 GC"：还没到 reload 阈值时就主动叫 MemoryMonitor 全量清理 + gc()，
//        把多数情况压回低水位，避免真的走到 reload
const HEARTBEAT_INTERVAL_MS = 1_000;          // 1s 一次心跳
const STALL_CHECK_INTERVAL_MS = 2_000;        // 巡检从 5s 加快到 2s（OOM 飙升窗口可能 < 5s）
const STALL_THRESHOLD_MS = 15_000;            // 连续 15s 无心跳判定为卡死
const MEM_PREEMPT_RATIO = 0.80;               // 80% 触发预清理 + GC（不 reload）
const MEM_PREEMPT_COOLDOWN_MS = 30_000;       // 预清理冷却 30s，避免反复触发
/** 绝对堆 MB：长时间 > 此值也触发会话回收（比例低但绝对值高，如 1.7GB/4GB=40%） */
const MEM_ABSOLUTE_PREEMPT_MB = 1100;
const MEM_ABSOLUTE_PREEMPT_HOLD_MS = 45_000;
const MEM_CRITICAL_RATIO = 0.88;              // 88% 持续才 reload（从 92% 收紧）
const MEM_CRITICAL_HOLD_MS = 10_000;          // 持续 10s（从 30s 收紧）
const MEM_SPIKE_DELTA_BYTES = 800 * 1024 * 1024; // 5s 涨 800MB 视为快速尖峰（略放宽，减少本地载入误触）
const MEM_SPIKE_WINDOW_MS = 5_000;
const MEM_SPIKE_MIN_RATIO = 0.82;             // 尖峰须在高水位才介入（避免 10%→60% 的正常载入误触）
const MEM_SPIKE_IMMEDIATE_RELOAD_RATIO = 0.92; // ≥92% 且尖峰 → 跳过缓解直接 reload（真 OOM 边缘）
const MEM_SPIKE_MAX_MITIGATIONS = 2;          // 同一窗口内先缓解 N 次，仍尖峰才 reload
const MEM_SPIKE_MITIGATION_WINDOW_MS = 45_000;
const MEM_HOLD_MAX_MITIGATIONS = 2;           // 高水位持续分支：先缓解 N 次，仍高位才 reload
const MEM_HOLD_MITIGATION_WINDOW_MS = 45_000;
const MEM_HOLD_IMMEDIATE_RELOAD_RATIO = 0.92; // ≥92% 高水位 → 跳过缓解直接 reload（真 OOM 边缘）
const MEM_HOLD_CRITICAL_HOLD_MS = 5_000;      // ≥92% 时缩短持续判定（慢爬升也要及时 reload）
const MAX_AUTO_RELOADS = 2;                   // 60s 窗口内最多自动 reload 2 次
const RELOAD_WINDOW_MS = 60_000;
const RELOAD_COUNT_KEY = 'qiaodoumayi.watchdog.reloadCount';
const RELOAD_FIRST_AT_KEY = 'qiaodoumayi.watchdog.reloadFirstAt';
const RELOAD_REASON_KEY = 'qiaodoumayi.watchdog.lastReason';

type StopFn = () => void;

interface WatchdogState {
    started: boolean;
    lastHeartbeatAt: number;
    rafScheduled: boolean;
    memCriticalSinceMs: number;
    /** 上次预清理（80% 触发）的时间戳，用于冷却 */
    lastPreemptCleanupAt: number;
    /** 内存采样滚动窗口：[time, usedBytes][]，最多保留 MEM_SPIKE_WINDOW_MS 内的样本 */
    memSamples: Array<{ t: number; used: number }>;
    /** 尖峰缓解：窗口起点与已缓解次数（避免 reload→重载工程→再尖峰 的崩溃环） */
    spikeMitigationWindowStart: number;
    spikeMitigationCount: number;
    /** 高水位持续缓解：大工程长时间 88-91% 时先清缓存，避免 reload 崩溃环 */
    holdMitigationWindowStart: number;
    holdMitigationCount: number;
    /** 绝对堆 MB 超阈值起始时刻 */
    memAbsoluteHighSinceMs: number;
    stop?: StopFn;
}

const state: WatchdogState = {
    started: false,
    lastHeartbeatAt: Date.now(),
    rafScheduled: false,
    memCriticalSinceMs: 0,
    lastPreemptCleanupAt: 0,
    memSamples: [],
    spikeMitigationWindowStart: 0,
    spikeMitigationCount: 0,
    holdMitigationWindowStart: 0,
    holdMitigationCount: 0,
    memAbsoluteHighSinceMs: 0,
};

/** 高水位持续分支：记录一次缓解尝试，窗口内未耗尽则返回 true */
function tryRecordHoldMitigation(now: number): boolean {
    if (state.holdMitigationWindowStart === 0 ||
        now - state.holdMitigationWindowStart > MEM_HOLD_MITIGATION_WINDOW_MS) {
        state.holdMitigationWindowStart = now;
        state.holdMitigationCount = 0;
    }
    if (state.holdMitigationCount >= MEM_HOLD_MAX_MITIGATIONS) return false;
    state.holdMitigationCount += 1;
    return true;
}

function readRamUsage(): { ratio: number; used: number; limit: number } | null {
    try {
        const m: any = (performance as any).memory;
        if (!m || !m.jsHeapSizeLimit) return null;
        const used = m.usedJSHeapSize as number;
        const limit = m.jsHeapSizeLimit as number;
        if (!used || !limit) return null;
        return { ratio: used / limit, used, limit };
    } catch {
        return null;
    }
}

/** 兼容老调用：仅返回比例 */
function readRamUsageRatio(): number | null {
    const r = readRamUsage();
    return r ? r.ratio : null;
}

/**
 * 预清理：80% 但还没到 reload 阈值时主动调 MemoryMonitor 全量清理 + GC。
 * 多数情况能把堆压回低水位，避免真的走到 reload。
 * 用动态 import 避免循环依赖（MemoryMonitor 也可能间接 import 看门狗）。
 */
async function tryPreemptCleanup(reason: string) {
    try {
        const { memoryMonitor } = await import('./memoryMonitor');
        if (DEBUG) console.warn('[Watchdog] preemptive cleanup, reason:', reason);
        await memoryMonitor.manualCleanup();
        try { (window as any).gc?.(); } catch { /* noop */ }
    } catch (e) {
        if (DEBUG) console.warn('[Watchdog] preemptive cleanup failed:', e);
    }
}

/** 绝对堆偏高：会话级深度回收（不 reload） */
async function trySessionReclaim(reason: string) {
    try {
        const { memoryMonitor } = await import('./memoryMonitor');
        if (DEBUG) console.warn('[Watchdog] session reclaim, reason:', reason);
        await memoryMonitor.manualSessionReclaim();
    } catch (e) {
        if (DEBUG) console.warn('[Watchdog] session reclaim failed:', e);
    }
}

/** 尖峰缓解：紧急清缓存 + GC，不 reload（reload 会重载工程再次尖峰，易触发风暴防护弹窗） */
async function trySpikeMitigation(reason: string) {
    try {
        const { memoryMonitor } = await import('./memoryMonitor');
        if (DEBUG) console.warn('[Watchdog] spike mitigation (no reload), reason:', reason);
        await memoryMonitor.manualEmergencyCleanup();
        try { (window as any).gc?.(); } catch { /* noop */ }
    } catch (e) {
        if (DEBUG) console.warn('[Watchdog] spike mitigation failed:', e);
    }
}

function readReloadStats(): { count: number; firstAt: number } {
    try {
        const c = parseInt(sessionStorage.getItem(RELOAD_COUNT_KEY) || '0', 10);
        const f = parseInt(sessionStorage.getItem(RELOAD_FIRST_AT_KEY) || '0', 10);
        return {
            count: Number.isFinite(c) ? c : 0,
            firstAt: Number.isFinite(f) ? f : 0,
        };
    } catch {
        return { count: 0, firstAt: 0 };
    }
}

function bumpReloadStats(reason: string): boolean {
    try {
        const now = Date.now();
        const { count, firstAt } = readReloadStats();
        if (firstAt > 0 && now - firstAt > RELOAD_WINDOW_MS) {
            // 窗口已过，重置
            sessionStorage.setItem(RELOAD_COUNT_KEY, '1');
            sessionStorage.setItem(RELOAD_FIRST_AT_KEY, String(now));
            sessionStorage.setItem(RELOAD_REASON_KEY, reason);
            return true;
        }
        const next = count + 1;
        if (next > MAX_AUTO_RELOADS) {
            // 触发风暴防护，拒绝自动 reload
            return false;
        }
        sessionStorage.setItem(RELOAD_COUNT_KEY, String(next));
        if (firstAt === 0) sessionStorage.setItem(RELOAD_FIRST_AT_KEY, String(now));
        sessionStorage.setItem(RELOAD_REASON_KEY, reason);
        return true;
    } catch {
        // sessionStorage 不可用时为保守起见也允许一次 reload
        return true;
    }
}

function safeAutoReload(reason: string) {
    if (DEBUG) console.warn('[Watchdog] auto-reload, reason:', reason);
    if (!bumpReloadStats(reason)) {
        // 风暴防护：连续崩溃，停止自动恢复
        if (DEBUG) console.error('[Watchdog] reload storm guard tripped, staying put');
        writeReloadDiag(reason, 'save-timeout-or-failed');
        showCrashLoopOverlay(reason);
        return;
    }
    safeReload(reason);
}

function showCrashLoopOverlay(reason: string) {
    if (typeof document === 'undefined') return;
    if (document.getElementById('__qdm_watchdog_overlay__')) return;
    const wrap = document.createElement('div');
    wrap.id = '__qdm_watchdog_overlay__';
    wrap.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:2147483647',
        'background:rgba(9,9,11,0.92)', 'color:#e4e4e7',
        'display:flex', 'align-items:center', 'justify-content:center',
        'font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif',
    ].join(';');
    wrap.innerHTML = `
      <div style="max-width:520px;padding:24px 28px;background:#18181b;border:1px solid #27272a;border-radius:12px;">
        <div style="font-size:16px;font-weight:600;margin-bottom:8px;">画布看上去卡住了</div>
        <div style="font-size:13px;color:#a1a1aa;line-height:1.6;margin-bottom:16px;">
          应用刚刚自动恢复了多次仍未稳定，已暂停自动重启以防循环。<br>
          原因参考：${reason}<br>
          建议：手动点击下方按钮重新加载，或关闭应用后重新打开。
        </div>
        <div style="display:flex;gap:8px;">
          <button id="__qdm_watchdog_reload__" style="padding:8px 16px;background:#2563eb;color:#fff;border:0;border-radius:6px;cursor:pointer;font-size:13px;">手动重新加载</button>
          <button id="__qdm_watchdog_dismiss__" style="padding:8px 16px;background:#27272a;color:#e4e4e7;border:0;border-radius:6px;cursor:pointer;font-size:13px;">关闭提示</button>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);
    const r = document.getElementById('__qdm_watchdog_reload__');
    const d = document.getElementById('__qdm_watchdog_dismiss__');
    if (r) r.addEventListener('click', () => {
        try {
            sessionStorage.removeItem(RELOAD_COUNT_KEY);
            sessionStorage.removeItem(RELOAD_FIRST_AT_KEY);
        } catch { /* noop */ }
        safeReload(`watchdog_manual_reload:${reason}`);
    });
    if (d) d.addEventListener('click', () => {
        wrap.remove();
    });
}

/** 启动看门狗。重复调用安全（幂等）。 */
export function startRendererWatchdog(): StopFn {
    if (state.started) return state.stop || (() => undefined);
    state.started = true;
    state.lastHeartbeatAt = Date.now();
    if (DEBUG) console.log('[Watchdog] started');

    // setInterval 心跳：tab 隐藏时仍会按 ≥1Hz 触发（虽然被节流），不会完全停
    const heartbeatTimer = window.setInterval(() => {
        state.lastHeartbeatAt = Date.now();
    }, HEARTBEAT_INTERVAL_MS);

    // rAF 心跳：tab 可见时频率高、抖动小，能更快发现卡顿
    const tickRaf = () => {
        state.lastHeartbeatAt = Date.now();
        state.rafScheduled = false;
        scheduleRaf();
    };
    const scheduleRaf = () => {
        if (state.rafScheduled) return;
        state.rafScheduled = true;
        try {
            requestAnimationFrame(tickRaf);
        } catch {
            state.rafScheduled = false;
        }
    };
    scheduleRaf();

    // 卡死 / 内存阈值检查
    const checkTimer = window.setInterval(() => {
        const now = Date.now();

        // ① 主线程卡死：心跳停了 > 15s
        // 注意：tab 隐藏时 setInterval 也会被节流到 1Hz 左右，但仍会跳；
        //       真卡死才会让两个心跳同时停。所以检查窗口比阈值更宽松不会误杀。
        const stalledFor = now - state.lastHeartbeatAt;
        if (stalledFor >= STALL_THRESHOLD_MS) {
            // 但要排除"页面被挂起"（freeze API / 系统休眠）的伪卡死：
            //   document.hidden = true 或 document.visibilityState !== 'visible' 时跳过
            const hidden = typeof document !== 'undefined' && document.hidden;
            if (!hidden) {
                if (DEBUG) console.warn(`[Watchdog] main thread stalled for ${stalledFor}ms`);
                safeAutoReload(`main_thread_stall_${stalledFor}ms`);
                return;
            } else {
                // 隐藏期间正常，重置心跳避免回到前台立刻误判
                state.lastHeartbeatAt = now;
            }
        }

        // 【起手优化】拖动/平移/缩放中：跳过内存缓解分支（预清理 / 会话回收 / 多轮 GC）。
        // 这些操作会卸载画布周边媒体 + 强制 Major GC，拖动中执行是「偶发 1~1.5s 冻结、
        // 掉帧」的根因（大画布内存常态 80%+/1.1GB+，2s 巡检频繁触发）。
        // 只保留卡死检测（① 已在上方执行）；交互结束由 settle 补检内存。
        const interacting =
            typeof document !== 'undefined' &&
            (document.body.classList.contains('canvas-interacting') ||
                document.body.classList.contains('canvas-node-dragging') ||
                document.body.classList.contains('canvas-panning'));
        if (interacting) {
            if (DEBUG) console.log('[Watchdog] defer memory mitigation while canvas interacting');
            return;
        }

        // ② 内存监控：采样 → 尖峰 / 预清理 / 高水位三道闸
        const usage = readRamUsage();
        if (!usage) return;
        const { ratio, used } = usage;

        // 维护 5s 滚动窗口
        state.memSamples.push({ t: now, used });
        const cutoff = now - MEM_SPIKE_WINDOW_MS;
        while (state.memSamples.length > 0 && state.memSamples[0].t < cutoff) {
            state.memSamples.shift();
        }

        // ②-A 快速尖峰：5s 内涨幅 ≥ 800MB 且 ratio ≥ 82%
        // 本地模式载入大工程时常见短暂尖峰；直接 reload 会重载工程再次尖峰 → 崩溃环弹窗。
        // 策略：先紧急清缓存（不丢画布状态），同一 45s 窗口内最多缓解 2 次；≥92% 或缓解耗尽才 reload。
        if (state.memSamples.length >= 2) {
            const oldest = state.memSamples[0];
            const delta = used - oldest.used;
            if (delta >= MEM_SPIKE_DELTA_BYTES && ratio >= MEM_SPIKE_MIN_RATIO) {
                const spikeReason = `memory_spike_${(delta / 1024 / 1024).toFixed(0)}MB_in_${MEM_SPIKE_WINDOW_MS / 1000}s`;
                if (ratio >= MEM_SPIKE_IMMEDIATE_RELOAD_RATIO) {
                    if (DEBUG) console.error(`[Watchdog] memory spike @ ${(ratio * 100).toFixed(0)}% (critical), reloading`);
                    safeAutoReload(spikeReason);
                    return;
                }
                if (state.spikeMitigationWindowStart === 0 ||
                    now - state.spikeMitigationWindowStart > MEM_SPIKE_MITIGATION_WINDOW_MS) {
                    state.spikeMitigationWindowStart = now;
                    state.spikeMitigationCount = 0;
                }
                if (state.spikeMitigationCount < MEM_SPIKE_MAX_MITIGATIONS) {
                    state.spikeMitigationCount += 1;
                    state.memSamples = [{ t: now, used }];
                    if (DEBUG) {
                        console.warn(
                            `[Watchdog] memory spike +${(delta / 1024 / 1024).toFixed(0)}MB @ ${(ratio * 100).toFixed(0)}%` +
                            ` → mitigation ${state.spikeMitigationCount}/${MEM_SPIKE_MAX_MITIGATIONS}`
                        );
                    }
                    trySpikeMitigation(spikeReason);
                    return;
                }
                if (DEBUG) console.error(`[Watchdog] memory spike persists after mitigations, reloading`);
                safeAutoReload(spikeReason);
                return;
            }
        }

        // ②-B 高水位持续：88% 持续 10s 才考虑 reload
        // Win11 大工程可能长时间 88-91% 但并未 OOM；直接 reload 会重载工程再次高水位 → 崩溃环弹窗。
        // 策略：进入高水位先紧急清缓存，45s 内最多缓解 2 次并重置计时；≥92% 或缓解耗尽才 reload。
        if (ratio >= MEM_CRITICAL_RATIO) {
            const holdReason = `memory_${(ratio * 100).toFixed(0)}%_hold_${MEM_CRITICAL_HOLD_MS}ms`;
            const holdMs = ratio >= MEM_HOLD_IMMEDIATE_RELOAD_RATIO
                ? MEM_HOLD_CRITICAL_HOLD_MS
                : MEM_CRITICAL_HOLD_MS;

            if (state.memCriticalSinceMs === 0) {
                state.memCriticalSinceMs = now;
                if (DEBUG) console.warn(`[Watchdog] memory hit ${(ratio * 100).toFixed(1)}%`);
                if (ratio < MEM_HOLD_IMMEDIATE_RELOAD_RATIO && tryRecordHoldMitigation(now)) {
                    if (DEBUG) {
                        console.warn(
                            `[Watchdog] memory hold enter @ ${(ratio * 100).toFixed(0)}%` +
                            ` → mitigation ${state.holdMitigationCount}/${MEM_HOLD_MAX_MITIGATIONS}`
                        );
                    }
                    trySpikeMitigation(`memory_hold_enter_${(ratio * 100).toFixed(0)}%`);
                }
            } else if (now - state.memCriticalSinceMs >= holdMs) {
                if (ratio >= MEM_HOLD_IMMEDIATE_RELOAD_RATIO) {
                    if (DEBUG) console.error(`[Watchdog] memory critical @ ${(ratio * 100).toFixed(0)}% for ${holdMs}ms, reloading`);
                    safeAutoReload(holdReason);
                    return;
                }
                if (tryRecordHoldMitigation(now)) {
                    state.memCriticalSinceMs = now;
                    if (DEBUG) {
                        console.warn(
                            `[Watchdog] memory hold persists @ ${(ratio * 100).toFixed(0)}%` +
                            ` → mitigation ${state.holdMitigationCount}/${MEM_HOLD_MAX_MITIGATIONS}`
                        );
                    }
                    trySpikeMitigation(holdReason);
                    return;
                }
                if (DEBUG) console.error(`[Watchdog] memory hold persists after mitigations, reloading`);
                safeAutoReload(holdReason);
                return;
            }
        } else {
            state.memCriticalSinceMs = 0;

            const usedMB = used / 1024 / 1024;

            // ②-D 绝对堆偏高：> 1.1GB 持续 45s → 会话回收（不等到 80% 比例）
            if (usedMB >= MEM_ABSOLUTE_PREEMPT_MB) {
                if (state.memAbsoluteHighSinceMs === 0) {
                    state.memAbsoluteHighSinceMs = now;
                } else if (
                    now - state.memAbsoluteHighSinceMs >= MEM_ABSOLUTE_PREEMPT_HOLD_MS &&
                    now - state.lastPreemptCleanupAt >= MEM_PREEMPT_COOLDOWN_MS
                ) {
                    state.lastPreemptCleanupAt = now;
                    state.memAbsoluteHighSinceMs = now;
                    trySessionReclaim(`memory_absolute_${usedMB.toFixed(0)}MB`);
                }
            } else {
                state.memAbsoluteHighSinceMs = 0;
            }

            // ②-C 预警预清理：80%+ 但未到 critical，主动叫 MemoryMonitor 清理
            // 比 reload 温柔得多，多数情况能把堆压回 60% 以下避免真走到 reload
            if (ratio >= MEM_PREEMPT_RATIO &&
                now - state.lastPreemptCleanupAt >= MEM_PREEMPT_COOLDOWN_MS) {
                state.lastPreemptCleanupAt = now;
                // 异步触发，不阻塞巡检
                tryPreemptCleanup(`memory_${(ratio * 100).toFixed(0)}%_preempt`);
            }
        }
    }, STALL_CHECK_INTERVAL_MS);

    const stop: StopFn = () => {
        try { clearInterval(heartbeatTimer); } catch { /* noop */ }
        try { clearInterval(checkTimer); } catch { /* noop */ }
        state.started = false;
    };
    state.stop = stop;
    return stop;
}

/** 暴露到全局便于排查 */
if (typeof window !== 'undefined') {
    (window as any).__rendererWatchdog = {
        start: startRendererWatchdog,
        stats: readReloadStats,
        clearStats: () => {
            try {
                sessionStorage.removeItem(RELOAD_COUNT_KEY);
                sessionStorage.removeItem(RELOAD_FIRST_AT_KEY);
                sessionStorage.removeItem(RELOAD_REASON_KEY);
            } catch { /* noop */ }
        },
        lastReason: () => {
            try { return sessionStorage.getItem(RELOAD_REASON_KEY); } catch { return null; }
        },
        /**
         * 实时观察当前内存状态，方便用户复现 OOM 时把现场截屏发回来。
         * 控制台输入：__rendererWatchdog.inspect()
         */
        inspect: () => {
            const u = readRamUsage();
            const samples = state.memSamples;
            const oldest = samples[0];
            const newest = samples[samples.length - 1];
            const deltaMB = oldest && newest ? (newest.used - oldest.used) / 1024 / 1024 : 0;
            return {
                ratio: u ? `${(u.ratio * 100).toFixed(1)}%` : 'n/a',
                used: u ? `${(u.used / 1024 / 1024).toFixed(0)}MB` : 'n/a',
                limit: u ? `${(u.limit / 1024 / 1024).toFixed(0)}MB` : 'n/a',
                spikeWindow: `${samples.length} samples, Δ=${deltaMB.toFixed(0)}MB / ${MEM_SPIKE_WINDOW_MS / 1000}s`,
                criticalSinceMs: state.memCriticalSinceMs ? Date.now() - state.memCriticalSinceMs : 0,
                lastPreemptAgo: state.lastPreemptCleanupAt ? `${((Date.now() - state.lastPreemptCleanupAt) / 1000).toFixed(0)}s` : 'never',
                spikeMitigations: `${state.spikeMitigationCount}/${MEM_SPIKE_MAX_MITIGATIONS} in ${MEM_SPIKE_MITIGATION_WINDOW_MS / 1000}s window`,
                holdMitigations: `${state.holdMitigationCount}/${MEM_HOLD_MAX_MITIGATIONS} in ${MEM_HOLD_MITIGATION_WINDOW_MS / 1000}s window`,
                thresholds: {
                    preempt: `${MEM_PREEMPT_RATIO * 100}%`,
                    critical: `${MEM_CRITICAL_RATIO * 100}% × ${MEM_CRITICAL_HOLD_MS / 1000}s`,
                    holdReload: `≥${MEM_HOLD_IMMEDIATE_RELOAD_RATIO * 100}% × ${MEM_HOLD_CRITICAL_HOLD_MS / 1000}s or mitigations exhausted`,
                    spike: `${MEM_SPIKE_DELTA_BYTES / 1024 / 1024}MB / ${MEM_SPIKE_WINDOW_MS / 1000}s @ ≥${MEM_SPIKE_MIN_RATIO * 100}%`,
                    spikeReload: `≥${MEM_SPIKE_IMMEDIATE_RELOAD_RATIO * 100}% or mitigations exhausted`,
                },
            };
        },
    };
}
