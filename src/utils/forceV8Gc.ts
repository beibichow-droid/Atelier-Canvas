/**
 * 强制 V8 Major GC（对齐 Chrome DevTools Memory「拍快照 / 垃圾桶」）。
 *
 * 用户实测：一键清理只掉 ~25MB（939→914），去 Memory 拍快照后掉到 ~140MB。
 *
 * 根因：
 * 1) `gc(true)` 在现代 V8 = minor（已禁）；传对象参数在不支持对象签名的
 *    WebView2/Chromium 上会被当 truthy → 静默变成 gc(true)=minor，invoked 成功但堆不降。
 *    因此本文件所有调用都优先「无参 gc()」= full major（forceMajorGcOnce 已处理）。
 * 2) **sync major** 时 Embedder 按「栈上可能有堆指针」处理；清理函数 / async 激活帧
 *    里的局部会被当成根，老生代垃圾收不掉
 * 3) DevTools 拍快照的 GC **无业务栈**，才能一把收到 ~140MB
 *
 * 对策：先 yield 卸栈 → 无参 full major（多轮）→ last-resort → 读数取最低点
 */

export type ForceGcMode = 'major' | 'last-resort';

type GcOptions = {
    type?: 'major' | 'minor' | 'major-snapshot';
    execution?: 'sync' | 'async';
    flavor?: 'regular' | 'last-resort';
};

type GcFn = {
    (options?: boolean | GcOptions): void | Promise<void>;
};

function resolveGcFn(): GcFn | null {
    if (typeof window === 'undefined') return null;
    const w = window as Window & { gc?: GcFn };
    if (typeof w.gc === 'function') return w.gc;
    const g = globalThis as typeof globalThis & { gc?: GcFn };
    if (typeof g.gc === 'function') return g.gc;
    return null;
}

export function isManualGcAvailable(): boolean {
    return resolveGcFn() !== null;
}

function sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
}

/** 卸掉调用方同步栈 + 等两帧，避免栈根挡住回收 */
async function yieldForClearStack(): Promise<void> {
    await sleep(0);
    await new Promise<void>((r) => {
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => requestAnimationFrame(() => r()));
        } else {
            setTimeout(r, 16);
        }
    });
}

async function awaitMaybePromise(result: void | Promise<void>): Promise<void> {
    if (result != null && typeof (result as Promise<void>).then === 'function') {
        await result;
    }
}

function readUsedHeapMB(): number {
    try {
        const m = (performance as { memory?: { usedJSHeapSize?: number } }).memory;
        if (m?.usedJSHeapSize) return m.usedJSHeapSize / (1024 * 1024);
    } catch {
        /* ignore */
    }
    return 0;
}

/**
 * 单次 GC。
 *
 * 【关键】调用顺序：无参 gc() 最优先！
 * WebView2 / 部分 Chromium 的 --expose-gc 只支持旧签名 `gc(boolean)`：
 *   - gc(true)           = minor GC（只清新生代，老生代大字符串收不掉）
 *   - gc() / gc(false)   = full major GC（等效 DevTools 拍快照的完整回收）
 * 若传对象参数 gc({type:'major',...})，不支持的版本不会抛错，而是把对象当 truthy
 * → 静默变成 gc(true) = minor GC → invoked 显示成功但堆永远不降（用户实测的根因）。
 * 因此必须优先无参调用，确保拿到 full major；对象参数仅作为后备。
 */
export async function forceMajorGcOnce(mode: ForceGcMode = 'major'): Promise<boolean> {
    const gcFn = resolveGcFn();
    if (!gcFn) return false;

    // 1) 无参 gc() = full major + sync（所有 --expose-gc 版本语义一致，最可靠）
    try {
        gcFn();
        return true;
    } catch {
        /* fall through */
    }

    // 2) 显式 false = full major（等价无参；个别实现可能区分）
    try {
        gcFn(false);
        return true;
    } catch {
        /* fall through */
    }

    const flavor = mode === 'last-resort' ? ('last-resort' as const) : undefined;

    // 3) 对象参数（新版 V8 才支持；不支持时上两步已成功，不会走到这里）
    try {
        await awaitMaybePromise(
            gcFn({
                type: 'major-snapshot',
                execution: 'async',
                ...(flavor ? { flavor } : {}),
            }),
        );
        return true;
    } catch {
        /* fall through */
    }

    try {
        await awaitMaybePromise(
            gcFn({
                type: 'major',
                execution: 'async',
                ...(flavor ? { flavor } : {}),
            }),
        );
        return true;
    } catch {
        /* fall through */
    }

    try {
        gcFn({
            type: 'major',
            execution: 'sync',
            ...(flavor ? { flavor } : {}),
        });
        return true;
    } catch {
        return false;
    }
}

/**
 * 自检：window.gc() 是否真的有效（WebView2 的 --expose-gc 若因引号问题未生效，
 * window.gc 可能不存在；若存在但「高堆时」调用后堆不降，则可能是 stub / 参数被忽略）。
 *
 * 判定要点：堆很低（如刚启动 75MB）时本来就没垃圾，GC 后不降是正常现象，
 * 不能误报为 stub。只有当堆明显偏高（≥ GC_EFFECTIVE_CHECK_MIN_MB）且 GC 后
 * 几乎无下降时才判定为「可能无效」。
 */
export const GC_EFFECTIVE_CHECK_MIN_MB = 400;

export async function probeGcEffectiveness(): Promise<{
    available: boolean;
    beforeMB: number;
    afterMB: number;
    effective: boolean;
    highHeap: boolean;
}> {
    const beforeMB = readUsedHeapMB();
    const gcFn = resolveGcFn();
    if (!gcFn) {
        return { available: false, beforeMB, afterMB: beforeMB, effective: false, highHeap: false };
    }
    // 无参 full major
    try {
        gcFn();
    } catch {
        /* ignore */
    }
    await sleep(60);
    await yieldForClearStack();
    try {
        gcFn(false);
    } catch {
        /* ignore */
    }
    await sleep(120);
    const afterMB = readUsedHeapMB();
    const highHeap = beforeMB >= GC_EFFECTIVE_CHECK_MIN_MB;
    // 高堆时下降 ≥ 1MB 视为有效；低堆（无垃圾可收）一律视为有效，避免误报
    const effective = !highHeap || (afterMB > 0 && beforeMB - afterMB >= 1);
    return { available: true, beforeMB, afterMB, effective, highHeap };
}

/**
 * 多轮 major。每轮先 yield；最后一轮 last-resort。
 */
export async function forceMajorGcPasses(passes = 5): Promise<{
    available: boolean;
    invoked: number;
}> {
    if (!resolveGcFn()) {
        return { available: false, invoked: 0 };
    }

    const count = Math.max(1, passes);
    let invoked = 0;

    for (let i = 0; i < count; i++) {
        await yieldForClearStack();
        const mode: ForceGcMode = i >= count - 1 ? 'last-resort' : 'major';
        if (await forceMajorGcOnce(mode)) invoked += 1;
        await sleep(i === 0 ? 120 : 280);
    }

    return { available: true, invoked };
}

/**
 * 在「全新宏任务」里跑 GC，保证调用方 async 激活帧已结束、局部已不可达。
 * 一键清理应走这条，而不是在 sessionMemoryReclaim 返回前的同一段 await 链里硬催。
 *
 * 对齐 DevTools 拍堆快照：快照前后 DevTools 会反复触发 major-snapshot GC 直到堆稳定，
 * 这里也循环到「连续两轮下降 < 1MB」或达到轮次上限，而不是固定轮数。
 */
export function forceDevToolsLikeGc(options?: {
    /** 最大 window.gc 轮数：自动巡检建议传 2~4，手动一键清理用默认 12 */
    maxRounds?: number;
    /** 跳过 CDP（WebView2 上 CDP 可能不可用/超时，自动路径直接走 window.gc，避免被拖住） */
    skipCdp?: boolean;
}): Promise<{
    available: boolean;
    invoked: number;
    heapMBAfter: number;
}> {
    return new Promise((resolve) => {
        // 彻底离开 cleanupMemory / reclaim 的 Promise 链
        setTimeout(() => {
            void (async () => {
                // 【Tauri 优先】走 Rust 端 WebView2 CDP HeapProfiler.collectGarbage：
                // 与 DevTools 拍快照完全同源（浏览器进程级 full 回收），
                // 能收到 window.gc() 收不掉的垃圾（用户实测 486MB 不降而拍快照有效）。
                // 注意：部分 WebView2 版本上 CDP 回调一直不来（实测 15s 超时），
                // 这里用 2.5s 竞速兜底；skipCdp 时自动路径完全不等 CDP。
                if (!options?.skipCdp) {
                    try {
                        const isTauri = typeof window !== 'undefined' &&
                            ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
                        if (isTauri) {
                            const { invoke } = await import('@tauri-apps/api/core');
                            const cdpOk = await Promise.race([
                                invoke<boolean>('force_devtools_gc').catch(() => false),
                                sleep(2500).then(() => false),
                            ]);
                            if (cdpOk) {
                                // CDP collectGarbage 已完成；等一小段让堆读数稳定
                                await sleep(150);
                                await yieldForClearStack();
                                const beforeMB = readUsedHeapMB();
                                for (let i = 0; i < 3; i++) {
                                    await yieldForClearStack();
                                    await forceMajorGcOnce(i === 2 ? 'last-resort' : 'major');
                                    await sleep(120);
                                }
                                const heapMBAfter = readUsedHeapMB();
                                if (import.meta.env.DEV) {
                                    console.log(
                                        `[forceV8Gc] CDP collectGarbage: ${beforeMB.toFixed(0)}MB → ${heapMBAfter.toFixed(0)}MB`,
                                    );
                                }
                                resolve({ available: true, invoked: 1, heapMBAfter });
                                return;
                            }
                        }
                    } catch (e) {
                        // CDP 不可用/失败：把真实原因打出来，便于定位「拍快照有效但一键清理无效」
                        if (import.meta.env.DEV) {
                            console.warn('[forceV8Gc] CDP collectGarbage 不可用，回退 window.gc：', e);
                        }
                    }
                }

                if (!resolveGcFn()) {
                    // 无 window.gc（浏览器 dev / 未开 --expose-gc）：无法强制 Major GC，
                    // 但拍快照能降是因为 DevTools 在「无业务栈」时回收。这里至少卸栈 +
                    // 空转几个宏任务，让 V8 有机会做自动 GC；再取最低堆读数。
                    let invoked = 0;
                    const beforeMB = readUsedHeapMB();
                    for (let i = 0; i < 4; i++) {
                        await yieldForClearStack();
                        await sleep(i === 0 ? 120 : 220);
                    }
                    let heapMBAfter = readUsedHeapMB();
                    for (let i = 0; i < 3; i++) {
                        await sleep(100);
                        await yieldForClearStack();
                        heapMBAfter = Math.min(heapMBAfter, readUsedHeapMB());
                    }
                    if (import.meta.env.DEV && heapMBAfter > 0 && heapMBAfter < beforeMB) {
                        console.log(
                            `[forceV8Gc] No window.gc — natural GC window: ${beforeMB.toFixed(0)}MB → ${heapMBAfter.toFixed(0)}MB`,
                        );
                    }
                    resolve({ available: false, invoked, heapMBAfter });
                    return;
                }

                let invoked = 0;
                const beforeMB = readUsedHeapMB();
                let lastMB = beforeMB;
                const MAX_ROUNDS = Math.min(12, Math.max(1, options?.maxRounds ?? 12));

                for (let i = 0; i < MAX_ROUNDS; i++) {
                    await yieldForClearStack();
                    // 前几轮 full major（无参 gc()，兼容 WebView2 旧签名），最后一轮 last-resort
                    const mode: ForceGcMode =
                        i >= MAX_ROUNDS - 1 ? 'last-resort' : 'major';
                    if (await forceMajorGcOnce(mode)) invoked += 1;
                    // 同步 full major 是阻塞式；等两帧让 V8 完成增量整理 + 让 UI 呼吸
                    await sleep(200 + i * 25);

                    // 连续两轮几乎无下降 → 堆已稳定，提前收尾
                    const nowMB = readUsedHeapMB();
                    if (i >= 1 && nowMB > 0 && lastMB - nowMB < 1) break;
                    if (nowMB > 0) lastMB = nowMB;
                }

                // 再空等并取一段窗口内的最低堆（对齐拍快照后 UI 刷新）
                // 轮数跟随主循环上限：自动轻量路径只补 2~3 轮，手动一键清理才跑满
                let heapMBAfter = readUsedHeapMB();
                const sweepRounds = Math.min(3, MAX_ROUNDS);
                for (let i = 0; i < sweepRounds; i++) {
                    await sleep(120);
                    await yieldForClearStack();
                    if (await forceMajorGcOnce(i === sweepRounds - 1 ? 'last-resort' : 'major')) invoked += 1;
                    heapMBAfter = Math.min(heapMBAfter, readUsedHeapMB());
                }

                if (import.meta.env.DEV) {
                    console.log(
                        `[forceV8Gc] DevTools-like GC: ${beforeMB.toFixed(0)}MB → ${heapMBAfter.toFixed(0)}MB` +
                            ` (invoked ${invoked})`,
                    );
                }

                resolve({ available: true, invoked, heapMBAfter });
            })();
        }, 50);
    });
}
