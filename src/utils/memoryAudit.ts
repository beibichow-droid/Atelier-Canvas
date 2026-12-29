/**
 * 内存审计工具：控制台执行 `__memoryAudit()` 查看 JS 堆到底被什么占住。
 *
 * 背景：OSS URL 模式下长会话 JS 堆可涨到 1~2GB+，且 SessionMemoryReclaim 只能清模块级缓存，
 * React 常驻数组 / 巨型字符串 / 大缓存往往需要逐项核对。本工具汇总已知模块缓存与 React 根
 * 的体积快照（JSON 长度估算），帮助定位「2GB 堆在哪里」。
 *
 * 用法：
 *   __memoryAudit()            // 打印完整报告
 *   __memoryAudit('summary')   // 只打印汇总
 */

function mb(bytes: number): string {
    return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

function kb(bytes: number): string {
    if (bytes >= 1024 * 1024) return mb(bytes);
    return `${(bytes / 1024).toFixed(0)}KB`;
}

/** 递归估算对象 JSON 序列化体积（超大对象用长度上限保护，避免审计本身触发 Invalid string length） */
function estimateJsonBytes(value: unknown, cap = 64 * 1024 * 1024): number {
    try {
        const json = JSON.stringify(value);
        if (!json) return 0;
        // 粗略按 UTF-16 2 字节/字符估算
        return Math.min(json.length * 2, cap);
    } catch {
        return -1; // 序列化失败（可能含循环引用或超大字符串）
    }
}

export interface MemoryAuditReport {
    timestamp: string;
    heap: {
        usedMB: number;
        limitMB: number;
        ratio: number;
    };
    reactRoots: {
        nodes: { count: number; estBytes: number };
        connections: { count: number; estBytes: number };
        history: { count: number; estBytes: number };
    };
    caches: Record<string, unknown>;
    totalEstimatedBytes: number;
}

export async function runMemoryAudit(): Promise<MemoryAuditReport> {
    const heap: MemoryAuditReport['heap'] = { usedMB: 0, limitMB: 0, ratio: 0 };
    try {
        const m = (performance as { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } })
            .memory;
        if (m?.usedJSHeapSize) {
            heap.usedMB = m.usedJSHeapSize / 1024 / 1024;
            heap.limitMB = (m.jsHeapSizeLimit || 0) / 1024 / 1024;
            heap.ratio = heap.limitMB > 0 ? heap.usedMB / heap.limitMB : 0;
        }
    } catch {
        /* ignore */
    }

    const roots = (window as unknown as { __getCanvasMemoryRoots?: () => unknown }).__getCanvasMemoryRoots?.();
    const reactRoots: MemoryAuditReport['reactRoots'] = {
        nodes: { count: 0, estBytes: 0 },
        connections: { count: 0, estBytes: 0 },
        history: { count: 0, estBytes: 0 },
    };
    if (roots && typeof roots === 'object') {
        const r = roots as { nodes?: unknown[]; connections?: unknown[]; history?: unknown[] };
        reactRoots.nodes.count = Array.isArray(r.nodes) ? r.nodes.length : 0;
        reactRoots.connections.count = Array.isArray(r.connections) ? r.connections.length : 0;
        reactRoots.history.count = Array.isArray(r.history) ? r.history.length : 0;
        reactRoots.nodes.estBytes = estimateJsonBytes(r.nodes);
        reactRoots.connections.estBytes = estimateJsonBytes(r.connections);
        reactRoots.history.estBytes = estimateJsonBytes(r.history);
    }

    const caches: Record<string, unknown> = {};
    const grab = async (name: string, load: () => Promise<unknown>) => {
        try {
            caches[name] = await load();
        } catch {
            caches[name] = 'n/a';
        }
    };

    await Promise.all([
        grab('ossSessionCache', async () => {
            const { getOssSessionCacheAudit } = await import('./ossUrlLocalCache');
            const s = getOssSessionCacheAudit();
            return { ...s, bytesLabel: kb(s.bytes) };
        }),
        grab('tauriDownloadCache', async () => {
            const { getTauriDownloadCacheAudit } = await import('./tauriDownloader');
            const s = getTauriDownloadCacheAudit();
            return { ...s, bytesLabel: kb(s.bytes) };
        }),
        grab('globalOssMaterial', async () => {
            const { getGlobalOssMaterialMemoryAudit } = await import('./globalOssMaterial');
            const s = getGlobalOssMaterialMemoryAudit();
            return { ...s, cachedHistoryRawLabel: kb(s.cachedHistoryRawBytes) };
        }),
        grab('editImageHistoryCache', async () => {
            const { getEditImageHistorySyncCacheAudit } = await import('./editImageHistoryLocalCache');
            const s = getEditImageHistorySyncCacheAudit();
            return { ...s, cachedHistoryRawLabel: kb(s.cachedHistoryRawBytes) };
        }),
        grab('deferredQueues', async () => {
            const { getDeferredQueueAudit } = await import('./canvasDragState');
            return getDeferredQueueAudit();
        }),
        grab('rememberedNodeMedia', async () => {
            const { getRememberedNodeMediaAudit } = await import('./canvasNodeMediaMemory');
            return getRememberedNodeMediaAudit();
        }),
        grab('ossThumbViewport', async () => {
            const { getOssThumbViewportAudit } = await import('./ossThumbViewport');
            return getOssThumbViewportAudit();
        }),
        grab('thumbnailStore', async () => {
            const { thumbnailStore } = await import('./thumbnailStore');
            return thumbnailStore.getStats();
        }),
        grab('contentStore', async () => {
            const { contentStore } = await import('./contentStore');
            return await contentStore.getStats();
        }),
        grab('lazyContent', async () => {
            const { getContentCacheStats } = await import('../hooks/useLazyContent');
            const { getInternedLazyDisplayAudit } = await import('./lazyContentHeapPolicy');
            const s = getContentCacheStats();
            return { ...s, bytesLabel: kb(s.totalSize), interned: getInternedLazyDisplayAudit() };
        }),
        grab('localObjectUrlRegistry', async () => {
            const { getLocalObjectUrlRegistryStats } = await import('./localObjectUrlRegistry');
            return getLocalObjectUrlRegistryStats();
        }),
        grab('mediaResourceRegistry', async () => {
            const { mediaResourceRegistry } = await import('./mediaResourceRegistry');
            return mediaResourceRegistry.getStats();
        }),
    ]);

    // 粗略合计：仅统计已枚举且可数的缓存字节（React 根按估算计）
    let totalEstimatedBytes = 0;
    const oss = caches.ossSessionCache as { bytes?: number } | undefined;
    if (oss?.bytes) totalEstimatedBytes += oss.bytes;
    const tdc = caches.tauriDownloadCache as { bytes?: number } | undefined;
    if (tdc?.bytes) totalEstimatedBytes += tdc.bytes;
    const gom = caches.globalOssMaterial as { cachedHistoryRawBytes?: number } | undefined;
    if (gom?.cachedHistoryRawBytes) totalEstimatedBytes += gom.cachedHistoryRawBytes;
    const eic = caches.editImageHistoryCache as { cachedHistoryRawBytes?: number } | undefined;
    if (eic?.cachedHistoryRawBytes) totalEstimatedBytes += eic.cachedHistoryRawBytes;
    const cs = caches.contentStore as { memoryCacheSize?: number } | undefined;
    if (cs?.memoryCacheSize) totalEstimatedBytes += cs.memoryCacheSize;
    const lc = caches.lazyContent as { totalSize?: number } | undefined;
    if (lc?.totalSize) totalEstimatedBytes += lc.totalSize;
    totalEstimatedBytes += reactRoots.nodes.estBytes + reactRoots.history.estBytes;

    return {
        timestamp: new Date().toISOString(),
        heap,
        reactRoots,
        caches,
        totalEstimatedBytes,
    };
}

export function formatMemoryAuditReport(report: MemoryAuditReport): string {
    const lines: string[] = [];
    lines.push('===== JS 堆审计 =====');
    lines.push(
        `堆: ${report.heap.usedMB.toFixed(1)}MB / ${report.heap.limitMB.toFixed(0)}MB (${(
            report.heap.ratio * 100
        ).toFixed(1)}%)`,
    );
    lines.push('----- React 根（JSON 估算） -----');
    lines.push(`nodes: ${report.reactRoots.nodes.count} 条 ~ ${kb(report.reactRoots.nodes.estBytes)}`);
    lines.push(`connections: ${report.reactRoots.connections.count} 条 ~ ${kb(report.reactRoots.connections.estBytes)}`);
    lines.push(`history: ${report.reactRoots.history.count} 条 ~ ${kb(report.reactRoots.history.estBytes)}`);
    lines.push('----- 模块缓存 -----');
    for (const [name, value] of Object.entries(report.caches)) {
        lines.push(`${name}: ${JSON.stringify(value)}`);
    }
    lines.push(`----- 已枚举缓存合计（估算）: ${kb(report.totalEstimatedBytes)} -----`);
    lines.push('提示：合计远小于堆用量时，剩余部分在 React 组件 state / 闭包 / 字符串池 / V8 老生代碎片中，需用 DevTools Memory 拍快照（若报 Invalid string length，说明存在巨型字符串，重点查 history/chat 全文缓存与节点 settings 里的 data: URL）。');
    return lines.join('\n');
}

/** 挂到全局：控制台执行 __memoryAudit() */
if (typeof window !== 'undefined') {
    (window as unknown as Record<string, unknown>).__memoryAudit = async (mode?: 'summary') => {
        const report = await runMemoryAudit();
        const text = formatMemoryAuditReport(report);
        if (mode === 'summary') {
            // eslint-disable-next-line no-console
            console.log(
                `[MemoryAudit] 堆 ${report.heap.usedMB.toFixed(0)}MB/${report.heap.limitMB.toFixed(0)}MB · ` +
                    `nodes ${report.reactRoots.nodes.count} · history ${report.reactRoots.history.count} · ` +
                    `ossSession ${JSON.stringify(report.caches.ossSessionCache)} · ` +
                    `contentStore ${JSON.stringify(report.caches.contentStore)} · ` +
                    `lazy ${JSON.stringify(report.caches.lazyContent)}`,
            );
        } else {
            // eslint-disable-next-line no-console
            console.log(text);
        }
        return report;
    };
}
