/**
 * 全局 OSS 缩略图视口分级：可视区挂载 thumb、近屏预加载、远距仅占位框。
 * 平移/拖拽中暂停新任务。
 * 松手后：当前视口 visible 立即泵；preload 环带仍等 settle，避免和 flush / 连线恢复抢带宽。
 * 泵：visible 先占槽；环带同时最多 1 条，下一条等空闲回调；帧预算 critical 时不新开环带解码。
 */

import type { CanvasNode } from '../types';
import { isCanvasGenerationBurst } from './canvasDragState';
import { getFrameBudgetPressure } from './frameBudgetScheduler';
import {
    collectOssThumbUrlsFromNode,
    isGlobalOssUploadEnabled,
} from './globalOssMaterial';
import { mapUrlsToOssThumbLod } from './ossThumbLodUrl';

export type OssThumbZone = 'visible' | 'preload' | 'far' | 'off';

/** 分区语义未变化时保留引用，避免 Context 唤醒所有缩略图消费者。 */
export function reuseOssThumbZoneMap(previous: Map<string, OssThumbZone>, next: Map<string, OssThumbZone>): Map<string, OssThumbZone> {
    if (previous.size !== next.size) return next;
    for (const [id, zone] of next) if (previous.get(id) !== zone) return next;
    return previous;
}

/** 预加载环带：视口外约 1.5～2 屏（取 1.75） */
export const OSS_THUMB_PRELOAD_SCREEN_MARGIN = 1.75;

/** 可视区解码并发。画布缩略图比视频抽帧密，保持 3，不跟解码硬顶 2 绑死。 */
const MAX_CONCURRENT_PRELOAD = 3;
/** 近屏环带同时只占 1 个槽，剩下的留给刚进入可视区的图。 */
const MAX_BACKGROUND_PRELOAD = 1;
/** 环带下一条最多等这么久；浏览器没有空闲回调时退回 0ms 定时器。 */
const BACKGROUND_IDLE_TIMEOUT_MS = 1000;
/** 视口外环带：松手后再等一会，错开质量稳定帧与 flushSync */
export const OSS_THUMB_RING_SETTLE_MS = 480;

export type OssThumbLoadPriority = 'visible' | 'preload';

const loadedUrls = new Set<string>();
/** 会话去重只需覆盖近期视口；无界 Set 会随每次 API 新 URL 永久增长。 */
const MAX_LOADED_URLS = 512;
const inflightUrls = new Set<string>();
const backgroundInflight = new Set<string>();
const visibleQueue: string[] = [];
const preloadQueue: string[] = [];
let activePreloads = 0;
let activeBackground = 0;
let pumping = false;
let queueGeneration = 0;
const activeImages = new Set<HTMLImageElement>();
const activeImageByUrl = new Map<string, HTMLImageElement>();
/** 手势中只记录最新候选，恢复调度时再释放已离开候选集的请求。 */
let pendingCandidateUrls: Set<string> | null = null;
let preloadPaused = false;
/** true：只泵 visible，不泵环带 */
let ringDeferred = false;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
let pumpEpoch = 0;
let cancelPumpTimer: (() => void) | null = null;

function normalizeUrl(url: string): string {
    return url.trim();
}

function markOssThumbLoaded(url: string): void {
    // 刷新插入顺序，按近期使用淘汰；释放模块强引用后浏览器可自行回收旧解码图。
    loadedUrls.delete(url);
    loadedUrls.add(url);
    while (loadedUrls.size > MAX_LOADED_URLS) {
        const oldest = loadedUrls.values().next().value;
        if (oldest === undefined) break;
        loadedUrls.delete(oldest);
    }
    // 懒通知已解码变体表与桌面端 L2 磁盘预热，避免循环依赖及单测 mock 冲突。
    if (typeof window !== 'undefined' && /^https?:\/\//i.test(url)) {
        void import('./useOssCanvasThumbLodUrl')
            .then(({ rememberDecodedOssVariant }) => rememberDecodedOssVariant(url))
            .catch(() => {});
        if ('__TAURI_INTERNALS__' in window || '__TAURI__' in window) {
            void import('./ossDiskLruCache')
                .then(({ warmOssDiskL2ThumbnailInBackground }) => warmOssDiskL2ThumbnailInBackground(url))
                .catch(() => {});
        }
    }
}

export function isOssThumbPreloaded(url: string): boolean {
    const u = normalizeUrl(url);
    return u.length > 0 && loadedUrls.has(u);
}

function hasQueuedWork(): boolean {
    if (visibleQueue.length > 0) return true;
    return !ringDeferred && preloadQueue.length > 0;
}

function takeQueuedUrl(queue: string[]): string | null {
    while (queue.length > 0) {
        const url = normalizeUrl(queue.shift() || '');
        if (url && !loadedUrls.has(url) && !inflightUrls.has(url)) return url;
    }
    return null;
}

/** 可视区先取；环带要等结算、空出后台槽，并且帧预算不是 critical。 */
function takeNextQueuedUrl(): { url: string; background: boolean } | null {
    const visible = takeQueuedUrl(visibleQueue);
    if (visible) return { url: visible, background: false };
    if (ringDeferred || activeBackground >= MAX_BACKGROUND_PRELOAD) return null;
    if (getFrameBudgetPressure() === 'critical') return null;
    const preload = takeQueuedUrl(preloadQueue);
    return preload ? { url: preload, background: true } : null;
}

function clearPumpTimer(): void {
    pumpEpoch += 1;
    cancelPumpTimer?.();
    cancelPumpTimer = null;
}

function armPumpTimer(delayMs: number, run: () => void): void {
    const epoch = pumpEpoch;
    const timer = setTimeout(() => {
        if (epoch !== pumpEpoch) return;
        cancelPumpTimer = null;
        run();
    }, delayMs);
    cancelPumpTimer = () => clearTimeout(timer);
}

function scheduleBackgroundPump(): void {
    if (cancelPumpTimer) return;
    const host = globalThis as typeof globalThis & {
        requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
        cancelIdleCallback?: (id: number) => void;
    };
    if (typeof host.requestIdleCallback === 'function') {
        const epoch = pumpEpoch;
        const id = host.requestIdleCallback(() => {
            if (epoch !== pumpEpoch) return;
            cancelPumpTimer = null;
            pumpPreloadQueue();
        }, { timeout: BACKGROUND_IDLE_TIMEOUT_MS });
        cancelPumpTimer = () => host.cancelIdleCallback?.(id);
        return;
    }
    armPumpTimer(0, pumpPreloadQueue);
}

function schedulePumpPreloadQueue(mode: 'urgent' | 'idle' = 'idle'): void {
    if (visibleQueue.length > 0) mode = 'urgent';
    if (preloadPaused || activePreloads >= MAX_CONCURRENT_PRELOAD || !hasQueuedWork()) {
        return;
    }
    if (!visibleQueue.length && (ringDeferred || activeBackground >= MAX_BACKGROUND_PRELOAD)) return;
    if (isCanvasGenerationBurst()) {
        clearPumpTimer();
        armPumpTimer(320, () => schedulePumpPreloadQueue(mode));
        return;
    }
    if (mode === 'urgent') {
        pumpPreloadQueue();
        return;
    }
    scheduleBackgroundPump();
}

function releaseInflight(url: string): void {
    inflightUrls.delete(url);
    activePreloads = Math.max(0, activePreloads - 1);
    if (backgroundInflight.delete(url)) activeBackground = Math.max(0, activeBackground - 1);
}

function pumpPreloadQueue(): void {
    if (pumping || preloadPaused || activePreloads >= MAX_CONCURRENT_PRELOAD) return;
    pumping = true;
    try {
        while (activePreloads < MAX_CONCURRENT_PRELOAD) {
            const next = takeNextQueuedUrl();
            if (!next) break;
            const { url, background } = next;
            inflightUrls.add(url);
            activePreloads += 1;
            if (background) {
                backgroundInflight.add(url);
                activeBackground += 1;
            }
            const img = new Image();
            const generation = queueGeneration;
            activeImages.add(img);
            activeImageByUrl.set(url, img);
            img.decoding = 'async';
            const done = (loaded: boolean) => {
                if (generation !== queueGeneration || !activeImages.delete(img)) return;
                img.onload = null;
                img.onerror = null;
                activeImageByUrl.delete(url);
                releaseInflight(url);
                if (loaded) markOssThumbLoaded(url);
                schedulePumpPreloadQueue(visibleQueue.length > 0 || ringDeferred ? 'urgent' : 'idle');
            };
            img.onload = () => done(true);
            img.onerror = () => done(false);
            img.src = url;
        }
        if (
            !ringDeferred
            && activeBackground < MAX_BACKGROUND_PRELOAD
            && preloadQueue.length > 0
            && getFrameBudgetPressure() === 'critical'
        ) {
            schedulePumpPreloadQueue('idle');
        }
    } finally {
        pumping = false;
    }
}

function enqueueMappedUrl(url: string, priority: OssThumbLoadPriority): void {
    if (!url || !/^https?:\/\//i.test(url)) return;
    if (loadedUrls.has(url) || inflightUrls.has(url)) return;
    if (priority === 'visible') {
        const i = preloadQueue.indexOf(url);
        if (i >= 0) preloadQueue.splice(i, 1);
        if (!visibleQueue.includes(url)) visibleQueue.unshift(url);
        return;
    }
    if (visibleQueue.includes(url) || preloadQueue.includes(url)) return;
    preloadQueue.push(url);
}

/** 预加载缩略图（去重）；交互暂停时不启动新任务；按当前 zoom 压 LOD 档 */
export function enqueueOssThumbPreload(
    urls: string[],
    options?: { priority?: OssThumbLoadPriority },
): void {
    if (!isGlobalOssUploadEnabled()) return;
    const priority = options?.priority ?? 'preload';
    const mapped = mapUrlsToOssThumbLod(urls);
    for (const raw of mapped) {
        const url = normalizeUrl(raw);
        pendingCandidateUrls?.add(url);
        enqueueMappedUrl(url, priority);
    }
    if (!preloadPaused) schedulePumpPreloadQueue(priority === 'visible' ? 'urgent' : 'idle');
}

function abortInflightOutside(keep: Set<string>): void {
    for (const [url, img] of [...activeImageByUrl]) {
        if (keep.has(url)) continue;
        img.onload = null;
        img.onerror = null;
        img.removeAttribute?.('src');
        activeImages.delete(img);
        activeImageByUrl.delete(url);
        releaseInflight(url);
    }
}

function prunePendingCandidates(): void {
    if (!pendingCandidateUrls) return;
    abortInflightOutside(pendingCandidateUrls);
    pendingCandidateUrls = null;
}

/** 原子替换当前视口所需的最终地址；手势中不中止在途，避免跟手时反复取消。 */
export function replaceOssThumbPreloadCandidates(candidates: { visible: readonly string[]; preload: readonly string[] }): void {
    visibleQueue.length = 0;
    preloadQueue.length = 0;
    if (!isGlobalOssUploadEnabled()) return;
    for (const url of candidates.visible) enqueueMappedUrl(normalizeUrl(url), 'visible');
    for (const url of candidates.preload) enqueueMappedUrl(normalizeUrl(url), 'preload');
    const keep = new Set<string>();
    for (const url of candidates.visible) keep.add(normalizeUrl(url));
    for (const url of candidates.preload) keep.add(normalizeUrl(url));
    pendingCandidateUrls = keep;
    // 只砍已经落到 far 的在途图；visible/preload 环带继续下完，回滑不闪。
    if (!preloadPaused) prunePendingCandidates();
    if (!preloadPaused) schedulePumpPreloadQueue(visibleQueue.length ? 'urgent' : 'idle');
}

export function setOssThumbPreloadPaused(paused: boolean): void {
    if (paused) {
        if (settleTimer) {
            clearTimeout(settleTimer);
            settleTimer = null;
        }
        clearPumpTimer();
    }
    if (preloadPaused === paused) return;
    preloadPaused = paused;
    if (!paused) {
        prunePendingCandidates();
        schedulePumpPreloadQueue(ringDeferred ? 'urgent' : 'idle');
    }
}

/** 松手：visible 立刻泵；环带仍延迟 OSS_THUMB_RING_SETTLE_MS */
export function scheduleOssThumbPreloadAfterInteraction(): void {
    if (settleTimer) clearTimeout(settleTimer);
    ringDeferred = true;
    preloadPaused = false;
    prunePendingCandidates();
    schedulePumpPreloadQueue('urgent');
    settleTimer = setTimeout(() => {
        settleTimer = null;
        ringDeferred = false;
        schedulePumpPreloadQueue('idle');
    }, OSS_THUMB_RING_SETTLE_MS);
}

export function flushOssThumbPreloadNow(): void {
    if (settleTimer) {
        clearTimeout(settleTimer);
        settleTimer = null;
    }
    ringDeferred = false;
    preloadPaused = false;
    prunePendingCandidates();
    pumpPreloadQueue();
}

export function resetOssThumbPreloadState(): void {
    // 清理项目会话时取消预热资源；已排入事件队列的旧回调由代次保护隔离。
    queueGeneration += 1;
    for (const img of activeImages) {
        img.onload = null;
        img.onerror = null;
        img.removeAttribute?.('src');
    }
    activeImages.clear();
    activeImageByUrl.clear();
    pendingCandidateUrls = null;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = null;
    clearPumpTimer();
    preloadPaused = false;
    ringDeferred = false;
    visibleQueue.length = 0;
    preloadQueue.length = 0;
    loadedUrls.clear();
    inflightUrls.clear();
    backgroundInflight.clear();
    activePreloads = 0;
    activeBackground = 0;
    pumping = false;
}

/** 测试用：环带是否仍在松手延迟窗 */
export function isOssThumbRingDeferredForTests(): boolean {
    return ringDeferred;
}

interface ViewState {
    x: number;
    y: number;
    zoom: number;
}

/** 可视区内：挂载缩略图 DOM */
export function shouldMountOssThumbInDom(zone: OssThumbZone): boolean {
    return zone === 'visible';
}

/** 近屏：仍挂载 OSS 缩略图 DOM；仅远距用占位框减轻 GPU */
export function shouldShowOssViewportPlaceholder(zone: OssThumbZone): boolean {
  return zone === 'far';
}

/** 按屏宽倍数计算世界坐标视口（margin=1 为严格可视区） */
export function getWorldViewportByScreenMargin(
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    marginScreens: number
): { worldLeft: number; worldTop: number; worldRight: number; worldBottom: number } {
    const z = view.zoom > 0 ? view.zoom : 1;
    const strictLeft = -view.x / z;
    const strictTop = -view.y / z;
    const strictRight = (viewportWidth - view.x) / z;
    const strictBottom = (viewportHeight - view.y) / z;

    const margin = marginScreens > 0 ? marginScreens : 1;
    const padX = (viewportWidth * (margin - 1)) / 2 / z;
    const padY = (viewportHeight * (margin - 1)) / 2 / z;

    return {
        worldLeft: strictLeft - padX,
        worldTop: strictTop - padY,
        worldRight: strictRight + padX,
        worldBottom: strictBottom + padY,
    };
}

export function getStrictWorldViewport(
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number
): { worldLeft: number; worldTop: number; worldRight: number; worldBottom: number } {
    return getWorldViewportByScreenMargin(view, viewportWidth, viewportHeight, 1);
}

function nodeScreenRect(
    node: CanvasNode,
    view: ViewState
): { left: number; top: number; right: number; bottom: number } | null {
    const z = view.zoom > 0 ? view.zoom : 1;
    const w = node.width ?? 260;
    const h = node.height ?? 200;
    const left = node.x * z + view.x;
    const top = node.y * z + view.y;
    return { left, top, right: left + w * z, bottom: top + h * z };
}

function rectsIntersect(
    a: { left: number; top: number; right: number; bottom: number },
    b: { left: number; top: number; right: number; bottom: number }
): boolean {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * 按屏幕视口划分 OSS 缩略图档位。
 * forceVisible：选中/拖拽/生成中 — 强制 visible。
 */
export function classifyOssThumbZone(
    node: CanvasNode,
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    options?: {
        forceVisible?: boolean;
        preloadMarginScreens?: number;
    }
): OssThumbZone {
    if (!isGlobalOssUploadEnabled()) return 'off';
    const thumbs = collectOssThumbUrlsFromNode(node);
    if (thumbs.length === 0) return 'off';
    if (options?.forceVisible) return 'visible';

    const screen = nodeScreenRect(node, view);
    if (!screen || viewportWidth <= 0 || viewportHeight <= 0) return 'far';

    const strict = { left: 0, top: 0, right: viewportWidth, bottom: viewportHeight };
    if (rectsIntersect(screen, strict)) return 'visible';

    const margin = options?.preloadMarginScreens ?? OSS_THUMB_PRELOAD_SCREEN_MARGIN;
    const padX = (viewportWidth * (margin - 1)) / 2;
    const padY = (viewportHeight * (margin - 1)) / 2;
    const expanded = {
        left: -padX,
        top: -padY,
        right: viewportWidth + padX,
        bottom: viewportHeight + padY,
    };
    if (rectsIntersect(screen, expanded)) return 'preload';
    return 'far';
}

export function buildOssThumbZoneMap(
    nodes: CanvasNode[],
    view: ViewState,
    viewportWidth: number,
    viewportHeight: number,
    forceVisibleIds?: Set<string>
): Map<string, OssThumbZone> {
    const map = new Map<string, OssThumbZone>();
    if (!isGlobalOssUploadEnabled()) return map;
    for (const node of nodes) {
        map.set(
            node.id,
            classifyOssThumbZone(node, view, viewportWidth, viewportHeight, {
                forceVisible: forceVisibleIds?.has(node.id),
            })
        );
    }
    return map;
}

/** 内存审计：OSS 缩略图视口预加载状态 */
export function getOssThumbViewportAudit(): {
    loadedUrls: number;
    inflightUrls: number;
    visibleQueue: number;
    preloadQueue: number;
} {
    return {
        loadedUrls: loadedUrls.size,
        inflightUrls: inflightUrls.size,
        visibleQueue: visibleQueue.length,
        preloadQueue: preloadQueue.length,
    };
}
