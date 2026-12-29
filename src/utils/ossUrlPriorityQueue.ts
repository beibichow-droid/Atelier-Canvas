/**
 * OSS URL 映射优先级队列管理器
 *
 * 项目加载时大量节点同时触发 resolveOssPublicUrlForDisplay 会导致主线程阻塞。
 * 通过优先级队列 + 并发上限，视口内节点优先映射，屏外延迟处理。
 */

import { isOssPublicHttpUrl, normalizeOssPublicHttpUrl } from './globalOssMaterial';
import { isCanvasLocalCacheMode } from './canvasStorageMode';
import { isCanvasProjectBootOssDeferred } from './canvasProjectBoot';
import {
    acquireOssSessionBlobRef,
    peekOssSessionDisplayUrl,
    releaseOssDisplayUrl,
} from './ossUrlLocalCache';
import { getFrameBudgetPressure } from './frameBudgetScheduler';
import { isCanvasPanelInteracting, awaitCanvasViewportGestureIdle } from './canvasDragState';

export type UrlPriority = 'critical' | 'high' | 'medium' | 'low' | 'deferred';

interface QueuedTask {
    url: string;
    priority: UrlPriority;
    nodeId: string;
    addedAt: number;
    assetId?: string;
    skipPersist?: boolean;
    resolver?: (url: string | null) => void;
    rejecter?: (err: Error) => void;
}

export interface OssUrlResolveOptions {
    assetId?: string;
    skipPersist?: boolean;
}

type ResolveFunction = (url: string, options?: OssUrlResolveOptions) => Promise<string | null>;

function defaultMaxConcurrent(): number {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    if (cores >= 8) return 8;
    if (cores >= 4) return 4;
    return 2;
}

const INTERACTIVE_MAX_CONCURRENT = 2;
const DROPPABLE_PRIORITIES = new Set<UrlPriority>(['low', 'deferred']);
const INTERACTIVE_START_PRIORITIES = new Set<UrlPriority>(['critical', 'high']);

class OssUrlPriorityQueue {
    private queue: QueuedTask[] = [];
    private inflightCount = 0;
    private maxConcurrent = 4;
    private interactionActive = false;
    private cancelPanelResume: (() => void) | undefined;
    private resolveFunc: ResolveFunction | null = null;
    private priorityWeights: Record<UrlPriority, number> = {
        critical: 100,
        high: 75,
        medium: 50,
        low: 25,
        deferred: 0,
    };
    private completedUrls = new Map<string, string>();
    /** 同 URL 入队去重：多个组件等待同一映射结果 */
    private pendingByUrl = new Map<string, QueuedTask[]>();
    private resolveTimeSum = 0;
    private successfulResolveCount = 0;

    /** 【内存】completedUrls 只增不减（每个见过的唯一 OSS URL 一条）；加上限 LRU 防长会话膨胀 */
    private static readonly MAX_COMPLETED_URLS = 2000;
    private completedUrlOrder: string[] = [];

    private recordCompletedUrl(url: string, result: string): void {
        if (this.completedUrls.has(url)) {
            const idx = this.completedUrlOrder.indexOf(url);
            if (idx > -1) this.completedUrlOrder.splice(idx, 1);
        }
        this.completedUrls.set(url, result);
        this.completedUrlOrder.push(url);
        while (this.completedUrlOrder.length > OssUrlPriorityQueue.MAX_COMPLETED_URLS) {
            const oldest = this.completedUrlOrder.shift();
            if (oldest) this.completedUrls.delete(oldest);
        }
    }
    constructor(resolveFunc: ResolveFunction, maxConcurrent: number = 4) {
        this.resolveFunc = resolveFunc;
        this.maxConcurrent = maxConcurrent;
    }

    enqueue(
        url: string | undefined,
        nodeId: string,
        priority: UrlPriority = 'medium',
        assetId?: string,
        skipPersist?: boolean
    ): Promise<string | null> {
        if (!url || !isOssPublicHttpUrl(url)) {
            return Promise.resolve(url || null);
        }

        const normalized = normalizeOssPublicHttpUrl(url) || url;

        // 项目刚打开：不排队下载，直接 OSS 直链，保证画布可拖
        if (isCanvasProjectBootOssDeferred()) {
            return Promise.resolve(normalized);
        }

        const hit = this.completedUrls.get(normalized);
        if (hit) {
            // 【M2】共享会话 blob：命中方递增 refCount，防止任一释放方提前 revoke
            if (hit.startsWith('blob:')) {
                const alive = peekOssSessionDisplayUrl(normalized);
                if (alive) {
                    if (alive !== hit) this.completedUrls.set(normalized, alive);
                    return Promise.resolve(alive);
                }
                this.completedUrls.delete(normalized);
            } else {
                return Promise.resolve(hit);
            }
        }

        const existingWaiters = this.pendingByUrl.get(normalized);
        if (existingWaiters?.length) {
            return new Promise((resolve, reject) => {
                existingWaiters.push({
                    url: normalized,
                    priority,
                    nodeId,
                    addedAt: Date.now(),
                    assetId,
                    skipPersist,
                    resolver: resolve,
                    rejecter: reject,
                });
                this.sortWaiters(normalized);
            });
        }

        return new Promise((resolve, reject) => {
            const task: QueuedTask = {
                url: normalized,
                priority,
                nodeId,
                addedAt: Date.now(),
                assetId,
                skipPersist,
                resolver: resolve,
                rejecter: reject,
            };
            this.queue.push(task);
            this.pendingByUrl.set(normalized, [task]);
            this.sort();
            this.scheduleNext();
        });
    }

    private sortWaiters(normalizedUrl: string): void {
        const waiters = this.pendingByUrl.get(normalizedUrl);
        if (!waiters?.length) return;
        waiters.sort(
            (a, b) => this.priorityWeights[b.priority] - this.priorityWeights[a.priority]
        );
        const best = waiters[0]!;
        const queued = this.queue.find((t) => t.url === normalizedUrl);
        if (queued && this.priorityWeights[best.priority] > this.priorityWeights[queued.priority]) {
            queued.priority = best.priority;
            this.sort();
        }
    }

    private sort(): void {
        this.queue.sort((a, b) => {
            const weightDiff = this.priorityWeights[b.priority] - this.priorityWeights[a.priority];
            if (weightDiff !== 0) return weightDiff;
            return a.addedAt - b.addedAt;
        });
    }

    private effectiveCap(): number {
        // 只用真实交互帧压力降载；网络/磁盘等待时间不代表主线程掉帧。
        const pressure = getFrameBudgetPressure();
        const cap = Math.min(this.maxConcurrent, pressure === 'critical' ? 1 : pressure === 'tight' ? 2 : this.maxConcurrent);
        return this.interactionActive
            ? Math.min(INTERACTIVE_MAX_CONCURRENT, cap)
            : cap;
    }

    private takeNextQueuedTask(): QueuedTask | undefined {
        if (!this.interactionActive) return this.queue.shift();
        const idx = this.queue.findIndex((task) => INTERACTIVE_START_PRIORITIES.has(task.priority));
        if (idx < 0) return undefined;
        return this.queue.splice(idx, 1)[0];
    }

    private scheduleNext(): void {
        if (this.inflightCount >= this.effectiveCap() || this.queue.length === 0) {
            return;
        }
        if (isCanvasPanelInteracting()) {
            if (!this.cancelPanelResume) {
                let cancelled = false;
                this.cancelPanelResume = () => { cancelled = true; };
                void awaitCanvasViewportGestureIdle().then(() => {
                    if (cancelled) return;
                    this.cancelPanelResume = undefined;
                    this.scheduleNext();
                });
            }
            return;
        }

        const task = this.takeNextQueuedTask();
        if (!task || !this.resolveFunc) return;
        const waiters = this.pendingByUrl.get(task.url)!;

        this.inflightCount++;
        const startTime = performance.now();

        this.resolveFunc(task.url, {
            assetId: task.assetId,
            skipPersist: task.skipPersist,
        })
            .then((result) => {
                // clear() 后同一个 URL 可能已有另一批等待者。
                if (this.pendingByUrl.get(task.url) !== waiters) {
                    releaseOssDisplayUrl(result);
                    return;
                }
                if (result) {
                    this.resolveTimeSum += performance.now() - startTime;
                    this.successfulResolveCount++;
                    this.recordCompletedUrl(task.url, result);
                }
                this.flushWaiters(task.url, waiters, result, null);
            })
            .catch((err) => {
                if (this.pendingByUrl.get(task.url) !== waiters) return;
                this.flushWaiters(task.url, waiters, null, err instanceof Error ? err : new Error(String(err)));
            })
            .finally(() => {
                this.inflightCount--;
                this.scheduleNext();
            });

        this.scheduleNext();
    }

    private flushWaiters(url: string, waiters: QueuedTask[], result: string | null, err: Error | null): void {
        this.pendingByUrl.delete(url);
        let deliveredCount = 0;
        for (const w of waiters) {
            if (err) w.rejecter?.(err);
            else {
                if (result && deliveredCount > 0) acquireOssSessionBlobRef(result);
                deliveredCount += 1;
                w.resolver?.(result);
            }
        }
    }

    updateVisibleNodePriorities(visibleNodeIds: ReadonlySet<string>): void {
        for (const task of this.queue) {
            if (visibleNodeIds.has(task.nodeId)) {
                if (task.priority === 'low' || task.priority === 'deferred') {
                    task.priority = 'high';
                }
            }
        }
        this.dropQueuedOutsideVisible(visibleNodeIds);
        this.sort();
        this.scheduleNext();
    }

    /**
     * 只丢掉未开始的 low/deferred。在途映射继续跑，避免已经出网的请求白做；
     * 已挂载节点走直链兜底，滚回视口后 hook 会重挂再入队。
     */
    dropQueuedOutsideVisible(visibleNodeIds: ReadonlySet<string>): void {
        this.queue = this.queue.filter((task) => {
            const waiters = this.pendingByUrl.get(task.url) ?? [task];
            if (waiters.some((waiter) => visibleNodeIds.has(waiter.nodeId) || !DROPPABLE_PRIORITIES.has(waiter.priority))) {
                return true;
            }
            this.pendingByUrl.delete(task.url);
            for (const waiter of waiters) waiter.resolver?.(task.url);
            return false;
        });
    }

    setInteractionActive(active: boolean): void {
        if (this.interactionActive === active) return;
        this.interactionActive = active;
        if (!active) this.scheduleNext();
    }

    clear(): void {
        this.cancelPanelResume?.();
        this.cancelPanelResume = undefined;
        for (const waiters of this.pendingByUrl.values()) {
            for (const w of waiters) {
                w.rejecter?.(new Error('OSS URL queue cleared'));
            }
        }
        this.queue = [];
        // 在途请求仍占用并发槽，由请求自身的 finally 归还。
        this.completedUrls.clear();
        this.completedUrlOrder = [];
        this.pendingByUrl.clear();
        this.resolveTimeSum = 0;
        this.successfulResolveCount = 0;
    }

    getStatus(): {
        queuedCount: number;
        inflightCount: number;
        completedCount: number;
        maxConcurrent: number;
        effectiveMaxConcurrent: number;
        successfulResolveCount: number;
        averageResolveMs: number;
    } {
        return {
            queuedCount: this.queue.length,
            inflightCount: this.inflightCount,
            completedCount: this.completedUrls.size,
            maxConcurrent: this.maxConcurrent,
            effectiveMaxConcurrent: this.effectiveCap(),
            successfulResolveCount: this.successfulResolveCount,
            averageResolveMs: this.successfulResolveCount ? this.resolveTimeSum / this.successfulResolveCount : 0,
        };
    }

    setMaxConcurrent(num: number): void {
        this.maxConcurrent = Math.max(1, Math.min(16, num));
        for (let i = 0; i < num; i++) {
            this.scheduleNext();
        }
    }
}

let globalQueue: OssUrlPriorityQueue | null = null;
let queueInitPromise: Promise<void> | null = null;

function ensureOssUrlPriorityQueue(): OssUrlPriorityQueue | null {
    if (globalQueue) return globalQueue;
    if (typeof window === 'undefined') return null;

    void import('./ossUrlLocalCache').then(({ resolveOssPublicUrlForDisplay }) => {
        if (!globalQueue) {
            globalQueue = new OssUrlPriorityQueue(
                (url, options) =>
                    resolveOssPublicUrlForDisplay(url, {
                        assetId: options?.assetId,
                        skipPersist: options?.skipPersist,
                    }),
                defaultMaxConcurrent()
            );
        }
    });

    return globalQueue;
}

/**
 * 初始化全局优先级队列（App 挂载时调用；enqueue 也会懒初始化）
 */
export function initializeOssUrlPriorityQueue(
    resolveFunc: ResolveFunction,
    maxConcurrent: number = defaultMaxConcurrent()
): OssUrlPriorityQueue {
    globalQueue = new OssUrlPriorityQueue(resolveFunc, maxConcurrent);
    return globalQueue;
}

export function getOssUrlPriorityQueue(): OssUrlPriorityQueue | null {
    return globalQueue;
}

export function clearOssUrlPriorityQueue(): void {
    globalQueue?.clear();
}

export function enqueueOssUrlMapping(
    url: string | undefined,
    nodeId: string,
    priority?: UrlPriority,
    assetId?: string,
    skipPersist?: boolean
): Promise<string | null> {
    if (!url || !isOssPublicHttpUrl(url)) {
        return Promise.resolve(url || null);
    }

    if (isCanvasLocalCacheMode()) {
        const normalized = normalizeOssPublicHttpUrl(url) || url;
        return import('./canvasStorageMode').then(({ resolveCanvasLocalModeDisplayUrl }) =>
            resolveCanvasLocalModeDisplayUrl(normalized, assetId ? [assetId] : undefined),
        );
    }

    if (globalQueue) {
        return globalQueue.enqueue(url, nodeId, priority, assetId, skipPersist);
    }

    ensureOssUrlPriorityQueue();

    // 队列尚未就绪：先返回 OSS 直链占位，异步补映射
    const normalized = normalizeOssPublicHttpUrl(url) || url;
    if (!queueInitPromise) {
        queueInitPromise = import('./ossUrlLocalCache').then(({ resolveOssPublicUrlForDisplay }) => {
            if (!globalQueue) {
                globalQueue = new OssUrlPriorityQueue(
                    (u, options) =>
                        resolveOssPublicUrlForDisplay(u, {
                            assetId: options?.assetId,
                            skipPersist: options?.skipPersist,
                        }),
                    defaultMaxConcurrent()
                );
            }
        });
    }

    return queueInitPromise.then(() => {
        if (!globalQueue) return normalized;
        return globalQueue.enqueue(url, nodeId, priority, assetId, skipPersist);
    });
}

export function updateOssUrlPriorities(visibleNodeIds: ReadonlySet<string>): void {
    globalQueue?.updateVisibleNodePriorities(visibleNodeIds);
}

export function setOssUrlQueueInteractionActive(active: boolean): void {
    globalQueue?.setInteractionActive(active);
}

export function getOssUrlQueueStatus() {
    return (
        globalQueue?.getStatus() || {
            queuedCount: 0,
            inflightCount: 0,
            completedCount: 0,
            maxConcurrent: 0,
            effectiveMaxConcurrent: 0,
            successfulResolveCount: 0,
            averageResolveMs: 0,
        }
    );
}
