/**
 * 项目加载性能监控工具
 * 
 * 使用方法：
 * 1. 在浏览器控制台中导入此模块
 * 2. 调用 startPerformanceMonitoring()
 * 3. 打开项目，观察加载进度
 * 4. 调用 getPerformanceReport() 获取完整报告
 */

import { getOssUrlQueueStatus } from './ossUrlPriorityQueue';
import { canvasGestureDiagnostics } from './canvasGestureDiagnostics';

export interface PerformanceMetrics {
    startTime: number;
    projectOpenTime?: number;
    firstNodeRenderTime?: number;
    firstImageLoadTime?: number;
    allImagesLoadedTime?: number;
    mainThreadBlockEvents: Array<{ duration: number; timestamp: number }>;
    ossQueueSnapshots: Array<{ timestamp: number; status: ReturnType<typeof getOssUrlQueueStatus> }>;
}

const metrics: PerformanceMetrics = {
    startTime: Date.now(),
    mainThreadBlockEvents: [],
    ossQueueSnapshots: [],
};

let monitoringInterval: ReturnType<typeof setInterval> | null = null;
let perfObserver: PerformanceObserver | null = null;

/**
 * 启动性能监控
 */
export function startPerformanceMonitoring(): void {
    metrics.startTime = Date.now();
    metrics.mainThreadBlockEvents = [];
    metrics.ossQueueSnapshots = [];

    // 监控主线程阻塞事件
    if ('PerformanceObserver' in window) {
        try {
            perfObserver = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    if (entry.duration > 50) {
                        // 记录超过 50ms 的任务
                        metrics.mainThreadBlockEvents.push({
                            duration: entry.duration,
                            timestamp: entry.startTime,
                        });
                    }
                }
            });
            perfObserver.observe({ entryTypes: ['longtask', 'measure'] });
        } catch (e) {
            console.warn('[PerformanceMonitor] PerformanceObserver setup failed:', e);
        }
    }

    // 定期采样 OSS 队列状态
    monitoringInterval = setInterval(() => {
        const status = getOssUrlQueueStatus();
        metrics.ossQueueSnapshots.push({
            timestamp: Date.now() - metrics.startTime,
            status,
        });
    }, 200);

    console.log('[PerformanceMonitor] 监控已启动');
}

/**
 * 停止性能监控
 */
export function stopPerformanceMonitoring(): void {
    if (monitoringInterval) {
        clearInterval(monitoringInterval);
        monitoringInterval = null;
    }
    if (perfObserver) {
        perfObserver.disconnect();
        perfObserver = null;
    }
    console.log('[PerformanceMonitor] 监控已停止');
}

/**
 * 标记项目打开时间
 */
export function markProjectOpened(): void {
    metrics.projectOpenTime = Date.now() - metrics.startTime;
    console.log(`[PerformanceMonitor] 项目打开: ${metrics.projectOpenTime}ms`);
}

/**
 * 标记首个节点渲染
 */
export function markFirstNodeRendered(): void {
    if (!metrics.firstNodeRenderTime) {
        metrics.firstNodeRenderTime = Date.now() - metrics.startTime;
        console.log(`[PerformanceMonitor] 首个节点渲染: ${metrics.firstNodeRenderTime}ms`);
    }
}

/**
 * 标记首个图片加载完成
 */
export function markFirstImageLoaded(): void {
    if (!metrics.firstImageLoadTime) {
        metrics.firstImageLoadTime = Date.now() - metrics.startTime;
        console.log(`[PerformanceMonitor] 首个图片加载: ${metrics.firstImageLoadTime}ms`);
    }
}

/**
 * 标记所有图片加载完成
 */
export function markAllImagesLoaded(): void {
    if (!metrics.allImagesLoadedTime) {
        metrics.allImagesLoadedTime = Date.now() - metrics.startTime;
        console.log(`[PerformanceMonitor] 所有图片加载完成: ${metrics.allImagesLoadedTime}ms`);
    }
}

/**
 * 获取完整性能报告
 */
export function getPerformanceReport(): {
    summary: Record<string, unknown>;
    mainThreadEvents: typeof metrics.mainThreadBlockEvents;
    queueHistory: typeof metrics.ossQueueSnapshots;
    analysis: string;
} {
    const summary = {
        总耗时: `${Date.now() - metrics.startTime}ms`,
        项目打开: metrics.projectOpenTime ? `${metrics.projectOpenTime}ms` : '未记录',
        首个节点渲染: metrics.firstNodeRenderTime ? `${metrics.firstNodeRenderTime}ms` : '未记录',
        首个图片加载: metrics.firstImageLoadTime ? `${metrics.firstImageLoadTime}ms` : '未记录',
        所有图片加载: metrics.allImagesLoadedTime ? `${metrics.allImagesLoadedTime}ms` : '未记录',
    };

    const mainThreadBlockCount = metrics.mainThreadBlockEvents.length;
    const totalBlockTime = metrics.mainThreadBlockEvents.reduce((sum, e) => sum + e.duration, 0);
    const avgBlockTime = mainThreadBlockCount > 0 ? totalBlockTime / mainThreadBlockCount : 0;

    const analysis = `
主线程阻塞分析：
- 阻塞事件数: ${mainThreadBlockCount}
- 总阻塞时间: ${totalBlockTime.toFixed(0)}ms
- 平均阻塞时间: ${avgBlockTime.toFixed(0)}ms
- 最大单次阻塞: ${mainThreadBlockCount > 0 ? Math.max(...metrics.mainThreadBlockEvents.map(e => e.duration)).toFixed(0) : 0}ms

OSS 队列历史：
- 采样点数: ${metrics.ossQueueSnapshots.length}
- 最大待处理数: ${Math.max(...metrics.ossQueueSnapshots.map(s => s.status.queuedCount), 0)}
- 最大进行中数: ${Math.max(...metrics.ossQueueSnapshots.map(s => s.status.inflightCount), 0)}
- 最终完成数: ${metrics.ossQueueSnapshots[metrics.ossQueueSnapshots.length - 1]?.status.completedCount || 0}

性能评分：
${
    (metrics.firstNodeRenderTime ?? Infinity) < 1000 &&
    (metrics.allImagesLoadedTime ?? Infinity) < 3000
        ? '⭐⭐⭐⭐⭐ 优秀'
        : (metrics.firstNodeRenderTime ?? Infinity) < 2000 &&
          (metrics.allImagesLoadedTime ?? Infinity) < 5000
        ? '⭐⭐⭐⭐ 良好'
        : (metrics.firstNodeRenderTime ?? Infinity) < 3000
        ? '⭐⭐⭐ 及格'
        : '⭐⭐ 需要优化'
}
`;

    return {
        summary,
        mainThreadEvents: metrics.mainThreadBlockEvents,
        queueHistory: metrics.ossQueueSnapshots,
        analysis,
    };
}

/**
 * 打印完整的性能报告
 */
export function printPerformanceReport(): void {
    const report = getPerformanceReport();
    console.group('[PerformanceMonitor] 性能报告');
    console.table(report.summary);
    console.log(report.analysis);
    console.log('主线程阻塞事件:', report.mainThreadEvents);
    console.log('OSS 队列历史:', report.queueHistory);
    console.groupEnd();
}

/**
 * 导出性能数据为 JSON
 */
export function exportPerformanceData(): string {
    return JSON.stringify(getPerformanceReport(), null, 2);
}

/**
 * 在控制台中快速使用的辅助函数
 */
if (typeof window !== 'undefined') {
    (window as any).PerformanceMonitor = {
        gestures: canvasGestureDiagnostics,
        start: startPerformanceMonitoring,
        stop: stopPerformanceMonitoring,
        markProjectOpened,
        markFirstNodeRendered,
        markFirstImageLoaded,
        markAllImagesLoaded,
        report: printPerformanceReport,
        export: exportPerformanceData,
    };
}

export default {
    startPerformanceMonitoring,
    stopPerformanceMonitoring,
    markProjectOpened,
    markFirstNodeRendered,
    markFirstImageLoaded,
    markAllImagesLoaded,
    getPerformanceReport,
    printPerformanceReport,
    exportPerformanceData,
};
