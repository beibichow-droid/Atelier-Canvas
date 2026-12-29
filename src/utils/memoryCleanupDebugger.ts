/**
 * 内存清理调试工具
 * 提供"一键清理"功能和内存监控接口
 */

export interface MemoryStats {
    jsHeapUsed: number;      // 字节
    jsHeapLimit: number;     // 字节
    jsHeapUsedMB: number;    // MB
    jsHeapLimitMB: number;   // MB
    usagePercent: number;    // 百分比
    timestamp: number;       // 时间戳
}

class MemoryCleanupDebugger {
    private memoryHistory: MemoryStats[] = [];
    private maxHistoryLength = 100;
    private cleanupIntervalId: number | null = null;

    /**
     * 获取当前内存统计
     */
    getMemoryStats(): MemoryStats | null {
        if (typeof performance === 'undefined' || !(performance as any).memory) {
            return null;
        }

        const mem = (performance as any).memory;
        const jsHeapUsed = mem.usedJSHeapSize || 0;
        const jsHeapLimit = mem.jsHeapSizeLimit || 0;

        const stats: MemoryStats = {
            jsHeapUsed,
            jsHeapLimit,
            jsHeapUsedMB: jsHeapUsed / (1024 * 1024),
            jsHeapLimitMB: jsHeapLimit / (1024 * 1024),
            usagePercent: jsHeapLimit > 0 ? (jsHeapUsed / jsHeapLimit) * 100 : 0,
            timestamp: Date.now(),
        };

        return stats;
    }

    /**
     * 记录内存快照到历史
     */
    recordSnapshot(): MemoryStats | null {
        const stats = this.getMemoryStats();
        if (stats) {
            this.memoryHistory.push(stats);
            if (this.memoryHistory.length > this.maxHistoryLength) {
                this.memoryHistory.shift();
            }
        }
        return stats;
    }

    /**
     * 获取内存历史
     */
    getMemoryHistory(): MemoryStats[] {
        return [...this.memoryHistory];
    }

    /**
     * 计算内存增长速率（MB/秒）
     */
    getMemoryGrowthRate(): number | null {
        if (this.memoryHistory.length < 2) return null;

        const recent = this.memoryHistory[this.memoryHistory.length - 1];
        const older = this.memoryHistory[0];
        const timeDiffSeconds = (recent.timestamp - older.timestamp) / 1000;

        if (timeDiffSeconds === 0) return null;

        const growthMB = recent.jsHeapUsedMB - older.jsHeapUsedMB;
        return growthMB / timeDiffSeconds;
    }

    /**
     * 一键内存清理：清缓存 + 多轮 major-snapshot GC（对齐 DevTools Memory 拍快照 / 垃圾桶）
     * 返回清理前后的内存差异
     */
    async cleanupMemory(): Promise<{
        before: MemoryStats | null;
        after: MemoryStats | null;
        freedMB: number;
        gcAvailable: boolean;
    }> {
        const before = this.recordSnapshot();
        let gcAvailable = false;

        try {
            const { sessionMemoryReclaim } = await import('./sessionMemoryReclaim');
            await sessionMemoryReclaim();
        } catch (e) {
            console.warn('[MemoryCleanup] sessionMemoryReclaim failed, falling back:', e);
            this.releaseOrphanedCanvases();
        }

        // 必须在 reclaim 的 Promise 链之外跑 DevTools 级 GC：
        // sync/同链 async 会把清理帧局部当根 → 只掉几十 MB；拍快照无业务栈 → 掉到 ~140MB。
        let heapHintMB: number | null = null;
        try {
            const { forceDevToolsLikeGc, isManualGcAvailable, probeGcEffectiveness } =
                await import('./forceV8Gc');
            gcAvailable = isManualGcAvailable();
            // 自检：window.gc 是否真的能降堆（WebView2 上 --expose-gc 可能因引号问题未生效，
            // 或 gc 是 stub；仅在「高堆却不降」时警告，低堆无垃圾可收属正常）
            if (gcAvailable) {
                const probe = await probeGcEffectiveness().catch(() => null);
                if (probe && !probe.effective && import.meta.env.DEV) {
                    console.warn(
                        `[MemoryCleanup] ⚠️ window.gc 存在但高堆几乎未降 (${probe.beforeMB.toFixed(0)}→${probe.afterMB.toFixed(0)}MB) — 可能 WebView2 --expose-gc 未真正生效`,
                    );
                }
            }
            // 无论 gc 是否可用都走 forceDevToolsLikeGc：
            //  - gc 可用：内部做多轮 full major 直到堆稳定（对齐拍快照）
            //  - gc 不可用：内部卸栈 + 空转等 V8 自然 GC（尽力而为）
            const gcResult = await forceDevToolsLikeGc();
            heapHintMB = gcResult.heapMBAfter;
        } catch {
            /* ignore */
        }

        await new Promise(resolve => setTimeout(resolve, 100));

        const after = this.recordSnapshot();
        // 若 GC 过程中采样到更低水位，用更低值展示（避免刚回填把 after 顶回去）
        if (after && heapHintMB != null && heapHintMB < after.jsHeapUsedMB) {
            after.jsHeapUsedMB = heapHintMB;
            after.jsHeapUsed = heapHintMB * 1024 * 1024;
            after.usagePercent =
                after.jsHeapLimitMB > 0 ? (after.jsHeapUsedMB / after.jsHeapLimitMB) * 100 : 0;
        }
        const freedMB = before && after ? before.jsHeapUsedMB - after.jsHeapUsedMB : 0;

        return { before, after, freedMB, gcAvailable };
    }

    /**
     * 释放孤立的 Canvas/WebGL 上下文
     */
    private releaseOrphanedCanvases(): void {
        const orphanedCanvases = document.querySelectorAll(
            'canvas:not([data-persist="true"])'
        );

        orphanedCanvases.forEach(canvas => {
            const gl = (canvas as HTMLCanvasElement).getContext('webgl');
            if (gl) {
                const loseContextExt = gl.getExtension('WEBGL_lose_context');
                if (loseContextExt) {
                    (loseContextExt as any).loseContext();
                }
            }
        });
    }

    /**
     * 启用自动内存监控（定期记录快照）
     */
    enableAutoMonitoring(intervalMs: number = 5000): void {
        if (this.cleanupIntervalId !== null) {
            console.warn('[MemoryCleanup] Auto monitoring already enabled');
            return;
        }

        this.cleanupIntervalId = window.setInterval(() => {
            this.recordSnapshot();
        }, intervalMs);

        console.log(`[MemoryCleanup] Auto monitoring enabled (interval: ${intervalMs}ms)`);
    }

    /**
     * 禁用自动内存监控
     */
    disableAutoMonitoring(): void {
        if (this.cleanupIntervalId !== null) {
            window.clearInterval(this.cleanupIntervalId);
            this.cleanupIntervalId = null;
            console.log('[MemoryCleanup] Auto monitoring disabled');
        }
    }

    /**
     * 清除历史记录
     */
    clearHistory(): void {
        this.memoryHistory = [];
    }

    /**
     * 打印内存统计信息（供控制台调试）
     */
    printStats(): void {
        const stats = this.getMemoryStats();
        if (!stats) {
            console.log('[MemoryCleanup] Performance.memory not available');
            return;
        }

        console.group('[MemoryCleanup] Memory Stats');
        console.log(`Used: ${stats.jsHeapUsedMB.toFixed(2)} MB / ${stats.jsHeapLimitMB.toFixed(2)} MB (${stats.usagePercent.toFixed(1)}%)`);

        const growthRate = this.getMemoryGrowthRate();
        if (growthRate !== null) {
            console.log(`Growth rate: ${growthRate.toFixed(2)} MB/s`);
        }

        console.log(`History length: ${this.memoryHistory.length}`);
        console.groupEnd();
    }
}

// 导出单例
export const memoryCleanupDebugger = new MemoryCleanupDebugger();

// 暴露到全局便于调试
if (typeof window !== 'undefined') {
    (window as any).__memoryCleanup = memoryCleanupDebugger;
}
