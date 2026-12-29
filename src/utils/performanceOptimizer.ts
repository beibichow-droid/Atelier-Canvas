/**
 * 性能优化器 - 针对大项目的React渲染优化
 * 
 * 功能:
 * 1. 智能防抖节流
 * 2. 批量更新优化
 * 3. 渲染队列管理
 */

import { debounce, throttle } from './helpers';

// 节点更新批处理队列
let nodeUpdateQueue: Map<string, any> = new Map();
let nodeUpdateTimer: number | null = null;

/**
 * 批量提交节点更新,减少React重渲染
 */
export function queueNodeUpdate(nodeId: string, updates: any, commitDelay: number = 16): void {
    nodeUpdateQueue.set(nodeId, { ...nodeUpdateQueue.get(nodeId), ...updates });
    
    if (nodeUpdateTimer !== null) {
        clearTimeout(nodeUpdateTimer);
    }
    
    nodeUpdateTimer = window.setTimeout(() => {
        const updates = Array.from(nodeUpdateQueue.entries());
        nodeUpdateQueue.clear();
        nodeUpdateTimer = null;
        
        // 触发批量更新事件
        window.dispatchEvent(new CustomEvent('batchNodeUpdate', { 
            detail: { updates } 
        }));
    }, commitDelay);
}

/**
 * 清空待处理的更新队列
 */
export function clearNodeUpdateQueue(): void {
    if (nodeUpdateTimer !== null) {
        clearTimeout(nodeUpdateTimer);
        nodeUpdateTimer = null;
    }
    nodeUpdateQueue.clear();
}

/** 供堆内存深度探测 */
export function getPerformanceOptimizerProbe(): { pendingNodeUpdates: number } {
    return { pendingNodeUpdates: nodeUpdateQueue.size };
}

/**
 * 创建自适应节流函数 - 根据帧率动态调整节流间隔
 */
export function createAdaptiveThrottle<T extends (...args: any[]) => void>(
    fn: T,
    initialMs: number = 16
): T {
    let lastFps = 60;
    let currentMs = initialMs;
    
    // 监听FPS变化
    if (typeof window !== 'undefined') {
        window.addEventListener('fpsUpdate', ((e: CustomEvent) => {
            lastFps = e.detail.fps;
            // FPS低于30时增加节流间隔,高于50时恢复正常
            if (lastFps < 30) {
                currentMs = initialMs * 2;
            } else if (lastFps > 50) {
                currentMs = initialMs;
            } else {
                currentMs = initialMs * 1.5;
            }
        }) as EventListener);
    }
    
    return throttle(fn, currentMs) as T;
}

/**
 * 大项目专用防抖 - 更长的延迟避免频繁重算
 */
export function createLargeProjectDebounce<T extends (...args: any[]) => void>(
    fn: T,
    nodeCount: number
): T {
    // 节点数越多,防抖延迟越长
    let delay = 100;
    if (nodeCount > 200) delay = 300;
    else if (nodeCount > 100) delay = 200;
    else if (nodeCount > 50) delay = 150;
    
    return debounce(fn, delay) as T;
}

/**
 * 检查是否为低性能设备
 */
export function isLowPerformanceDevice(): boolean {
    if (typeof navigator === 'undefined') return false;
    
    // 检查硬件并发数
    const cores = navigator.hardwareConcurrency || 4;
    if (cores < 4) return true;
    
    // 检查内存(如果可用)
    const memory = (navigator as any).deviceMemory;
    if (memory && memory < 4) return true;
    
    return false;
}

/**
 * 延迟执行非关键任务
 */
export function deferNonCriticalTask(task: () => void, priority: 'low' | 'idle' = 'low'): void {
    if ('requestIdleCallback' in window && priority === 'idle') {
        requestIdleCallback(task, { timeout: 2000 });
    } else {
        setTimeout(task, priority === 'idle' ? 100 : 50);
    }
}

/**
 * 智能分批处理大数组
 */
export async function processBatch<T, R>(
    items: T[],
    processor: (item: T) => R | Promise<R>,
    batchSize: number = 10,
    delayMs: number = 16
): Promise<R[]> {
    const results: R[] = [];
    
    for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        const batchResults = await Promise.all(batch.map(processor));
        results.push(...batchResults);
        
        // 让出主线程,避免长时间阻塞
        if (i + batchSize < items.length) {
            await new Promise(resolve => setTimeout(resolve, delayMs));
        }
    }
    
    return results;
}

// FPS监控(仅开发模式)
if (import.meta.env?.DEV && typeof window !== 'undefined') {
    let lastTime = performance.now();
    let frames = 0;
    
    function measureFPS() {
        frames++;
        const now = performance.now();
        const delta = now - lastTime;
        
        if (delta >= 1000) {
            const fps = Math.round((frames * 1000) / delta);
            window.dispatchEvent(new CustomEvent('fpsUpdate', { detail: { fps } }));
            frames = 0;
            lastTime = now;
        }
        
        requestAnimationFrame(measureFPS);
    }
    
    requestAnimationFrame(measureFPS);
}
