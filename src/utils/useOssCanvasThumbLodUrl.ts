/**
 * 画布 OSS 缩略图：按 zoom 档位追加 x-oss-process，跨 zoom 带切换时更新 src。
 *
 * 【性能】LOD 档位（edge）由 zoom + 密集概览状态共同决定，全画布同一时刻只有一个值。
 * - 本地缓存模式或非 OSS URL 直接短路跳过订阅与异步 L2/解码链路；
 * - 桌面端（Tauri）优先批量查 L2 磁盘索引，未命中时走 Rust 单次流式拉取落盘返回 asset://，
 *   避免“WebView 拉一次 + Rust 后台再拉一次”的双倍流量；
 * - 浏览器兜底 decode 队列支持同 URL 去重、交互期间暂停派发与取消释放槽位。
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
    getLatestCanvasView,
    isCanvasViewInteracting,
    scheduleCanvasMediaUpdate,
    subscribeCanvasInteractionSettled,
    subscribeCanvasView,
    subscribeCanvasViewInteracting,
} from './canvasDragState';
import { isCanvasOssDisplayMode } from './canvasStorageMode';
import { shouldUseDenseMediaMicroThumb, subscribeDenseMediaOverview } from './denseMediaOverview';
import {
    computeOssDisplayLongEdgePx,
    resolveOssCanvasThumbDisplayUrl,
    resolveOssSelectedCrispUrl,
    ossThumbDisplayEdge,
    ossCanvasThumbSizingZoom,
    getOssThumbLodEdge,
    markOssImageProcessBroken,
    OSS_THUMB_LOD_FULL_EDGE,
    shouldApplyOssThumbLod,
    stripOssImageProcessParams,
    urlHasOssImageProcess,
} from './ossThumbLodUrl';
import {
    fetchOssDiskL2DisplayUrl,
    invalidateOssDiskL2Url,
    isOssDiskL2AssetUrl,
    lookupOssDiskL2DisplayUrl,
    peekOssDiskL2DisplayUrl,
} from './ossDiskLruCache';

/** 停手后隔这一小段再换 OSS 变体，松手那一帧不解码。 */
const OSS_LOD_VARIANT_SETTLE_MS = 80;
const noopSubscribe = () => () => {};
const EMPTY_LOD_SNAPSHOT = '0:0';
const getEmptyLodSnapshot = () => EMPTY_LOD_SNAPSHOT;

function isTauriRuntime(): boolean {
    return (
        typeof window !== 'undefined' &&
        ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
    );
}

// === 共享 LOD 档位 store：全画布只订阅一次 view / dense，edge 变化时才广播 ===
let lodEdgeValue = -1;
let lodZoomBandValue = -1;
let lodMicroActive = false;
const lodEdgeSubscribers = new Set<() => void>();
let lodEdgeSubscriptionsReady = false;
let lodVariantHoldUntil = 0;
let lodVariantSettleTimer: ReturnType<typeof setTimeout> | null = null;

function computeLodEdgeNow(): number {
    return getOssThumbLodEdge(getLatestCanvasView().zoom, lodMicroActive);
}

function computeLodZoomBandNow(): number {
    const zoom = getLatestCanvasView().zoom;
    lodMicroActive = shouldUseDenseMediaMicroThumb(zoom, undefined, lodMicroActive);
    return ossCanvasThumbSizingZoom(zoom);
}

function syncLodEdge(): void {
    // 拖/缩期间不换变体；停手后的短窗口里也不换，避免松手帧解码
    if (isCanvasViewInteracting()) return;
    if (performance.now() < lodVariantHoldUntil) return;
    const next = computeLodEdgeNow();
    const nextBand = computeLodZoomBandNow();
    if (next === lodEdgeValue && nextBand === lodZoomBandValue) return;
    lodEdgeValue = next;
    lodZoomBandValue = nextBand;
    lodEdgeSubscribers.forEach((cb) => {
        try {
            cb();
        } catch {
            /* ignore */
        }
    });
}

function cancelLodVariantSettle(): void {
    if (lodVariantSettleTimer != null) {
        clearTimeout(lodVariantSettleTimer);
        lodVariantSettleTimer = null;
    }
    lodVariantHoldUntil = 0;
}

function scheduleLodVariantAfterMotion(): void {
    cancelLodVariantSettle();
    lodVariantHoldUntil = performance.now() + OSS_LOD_VARIANT_SETTLE_MS;
    lodVariantSettleTimer = setTimeout(() => {
        lodVariantSettleTimer = null;
        lodVariantHoldUntil = 0;
        syncLodEdge();
    }, OSS_LOD_VARIANT_SETTLE_MS);
}

function ensureLodEdgeSubscriptions(): void {
    if (lodEdgeSubscriptionsReady) return;
    lodEdgeSubscriptionsReady = true;
    subscribeCanvasView(syncLodEdge);
    subscribeDenseMediaOverview(syncLodEdge);
    subscribeCanvasViewInteracting((active) => {
        if (active) {
            cancelLodVariantSettle();
            return;
        }
        scheduleLodVariantAfterMotion();
    });
    subscribeCanvasInteractionSettled(() => {
        if (lodVariantSettleTimer != null) return;
        syncLodEdge();
    });
    syncLodEdge();
}

/** 每张基础缩略图最近一次已解码的变体地址（含远景轻壳画过的小档）。 */
const decodedVariantByBase = new Map<string, string>();
/** 已解码的精确变体集合（用于跳过 CanvasLazyImage 的二次 decode / 双缓冲）。 */
const decodedExactUrls = new Set<string>();
const DECODED_VARIANT_LIMIT = 600;

/** 某个变体已经在页面上解码过：节点重新挂载时可先显示它，避免空白。 */
export function rememberDecodedOssVariant(url: string | null | undefined): void {
    const raw = String(url || '').trim();
    if (!/^https?:\/\//i.test(raw)) return;
    decodedExactUrls.delete(raw);
    decodedExactUrls.add(raw);
    while (decodedExactUrls.size > DECODED_VARIANT_LIMIT * 2) {
        const oldest = decodedExactUrls.values().next().value;
        if (oldest === undefined) break;
        decodedExactUrls.delete(oldest);
    }
    const base = stripOssImageProcessParams(raw);
    if (!base) return;
    decodedVariantByBase.delete(base);
    decodedVariantByBase.set(base, raw);
    while (decodedVariantByBase.size > DECODED_VARIANT_LIMIT) {
        const oldest = decodedVariantByBase.keys().next().value;
        if (oldest === undefined) break;
        decodedVariantByBase.delete(oldest);
    }
}

/** 同步判断某个展示 URL 是否已完成预解码或命中本地 L2 磁盘缓存（可直接 skipDualBuffer）。 */
export function isDecodedOssVariantReady(url: string | null | undefined): boolean {
    const raw = String(url || '').trim();
    if (!raw) return false;
    return isOssDiskL2AssetUrl(raw) || decodedExactUrls.has(raw);
}

function isL2EligibleOssUrl(url: string): boolean {
    return shouldApplyOssThumbLod(url) || urlHasOssImageProcess(url);
}

/**
 * 远景轻壳换成完整节点时，新节点的目标档位往往还没下载。
 * 先用同一张图已解码的其它档位垫着，新档就绪后再替换。
 */
function seedHeldOssDisplayUrl(nextUrl: string, enabled: boolean): string {
    const raw = String(nextUrl || '').trim();
    if (!raw || !enabled) return raw;
    const l2Hit = peekOssDiskL2DisplayUrl(raw);
    if (l2Hit) return l2Hit;
    if (decodedExactUrls.has(raw)) return raw;
    const base = stripOssImageProcessParams(raw);
    const decoded = base ? decodedVariantByBase.get(base) : undefined;
    if (decoded) return decoded;
    // 桌面端冷启动先留空等待微任务批量查 L2 索引（~0.1ms），避免先发一枪注定作废的 https:// 请求
    if (isTauriRuntime() && isL2EligibleOssUrl(raw)) {
        return '';
    }
    return raw;
}

/**
 * 新档位还没解码时继续显示上一张。第一张和清空立即采用。
 */
export function resolveHeldOssDisplayUrl(shown: string, next: string, nextReady: boolean): string {
    if (!next || !shown || shown === next || nextReady) return next;
    return shown;
}

/**
 * LOD 换档图像加载并发控制池：
 * - 同 URL 去重（多节点引用同一缩略图只下载/解码一次）；
 * - 拖动/缩放交互期间暂停派发新任务，停手后恢复；
 * - 最后一个等待者取消时中止在途下载并释放槽位。
 */
const MAX_LOD_DECODE_CONCURRENCY = 6;
let lodDecodeActive = 0;
let lodDecodeResumeBound = false;
type LodDecodeTask = {
    url: string;
    started: boolean;
    cancelled: boolean;
    img: HTMLImageElement | null;
    waiters: Set<() => void>;
};
const lodDecodeQueue: LodDecodeTask[] = [];
const lodDecodeByUrl = new Map<string, LodDecodeTask>();

function ensureLodDecodeResumeBound(): void {
    if (lodDecodeResumeBound) return;
    lodDecodeResumeBound = true;
    subscribeCanvasInteractionSettled(() => {
        pumpLodDecodeQueue();
    });
}

function finishLodDecodeTask(task: LodDecodeTask, ok: boolean): void {
    if (task.cancelled) return;
    task.cancelled = true;
    lodDecodeByUrl.delete(task.url);
    const img = task.img;
    task.img = null;
    if (img) {
        img.onload = null;
        img.onerror = null;
    }
    if (task.started) {
        lodDecodeActive = Math.max(0, lodDecodeActive - 1);
    }
    if (ok) rememberDecodedOssVariant(task.url);
    const callbacks = [...task.waiters];
    task.waiters.clear();
    for (const cb of callbacks) cb();
    pumpLodDecodeQueue();
}

function pumpLodDecodeQueue(): void {
    if (isCanvasViewInteracting()) {
        if (lodDecodeQueue.length > 0) ensureLodDecodeResumeBound();
        return;
    }
    while (lodDecodeActive < MAX_LOD_DECODE_CONCURRENCY && lodDecodeQueue.length > 0) {
        if (isCanvasViewInteracting()) {
            ensureLodDecodeResumeBound();
            return;
        }
        const task = lodDecodeQueue.shift()!;
        if (task.cancelled || task.waiters.size === 0) {
            lodDecodeByUrl.delete(task.url);
            continue;
        }
        task.started = true;
        lodDecodeActive += 1;
        const img = new Image();
        task.img = img;
        img.onload = () => {
            if (task.cancelled) return;
            if (typeof img.decode === 'function') {
                void img.decode().then(
                    () => finishLodDecodeTask(task, true),
                    () => finishLodDecodeTask(task, true),
                );
                return;
            }
            finishLodDecodeTask(task, true);
        };
        img.onerror = () => finishLodDecodeTask(task, false);
        img.decoding = 'async';
        img.src = task.url;
    }
}

function enqueueLodImageDecode(url: string, onDone: () => void): () => void {
    if (decodedExactUrls.has(url)) {
        onDone();
        return () => {};
    }
    let task = lodDecodeByUrl.get(url);
    if (!task) {
        task = {
            url,
            started: false,
            cancelled: false,
            img: null,
            waiters: new Set(),
        };
        lodDecodeByUrl.set(url, task);
        lodDecodeQueue.push(task);
    }
    task.waiters.add(onDone);
    pumpLodDecodeQueue();

    return () => {
        if (task.cancelled) return;
        task.waiters.delete(onDone);
        if (task.waiters.size > 0) return;
        task.cancelled = true;
        lodDecodeByUrl.delete(url);
        const idx = lodDecodeQueue.indexOf(task);
        if (idx >= 0) {
            lodDecodeQueue.splice(idx, 1);
            return;
        }
        if (task.img) {
            const img = task.img;
            task.img = null;
            img.onload = null;
            img.onerror = null;
            try { img.src = ''; } catch { /* ignore */ }
            if (task.started) {
                lodDecodeActive = Math.max(0, lodDecodeActive - 1);
            }
            pumpLodDecodeQueue();
        }
    };
}

function useHeldOssDisplayUrl(nextUrl: string, enabled: boolean): string {
    const [initial] = useState(() => seedHeldOssDisplayUrl(nextUrl, enabled));
    const shownRef = useRef(initial);
    const [shown, setShown] = useState(initial);

    useEffect(() => {
        if (!enabled) {
            if (shownRef.current !== nextUrl) {
                shownRef.current = nextUrl;
                setShown(nextUrl);
            }
            return;
        }
        const current = shownRef.current;
        if (!nextUrl) {
            if (current !== '') {
                shownRef.current = '';
                setShown('');
            }
            return;
        }
        if (current && current === nextUrl) {
            return;
        }
        // 同步热路径优先检查桌面端 L2 磁盘缓存（命中直接走本地 asset:// 秒出图，零网络解码延迟）
        const localL2Hit = peekOssDiskL2DisplayUrl(nextUrl);
        if (localL2Hit) {
            rememberDecodedOssVariant(nextUrl);
            if (current !== localL2Hit) {
                shownRef.current = localL2Hit;
                setShown(localL2Hit);
            }
            return;
        }
        if (decodedExactUrls.has(nextUrl)) {
            if (current !== nextUrl) {
                shownRef.current = nextUrl;
                setShown(nextUrl);
            }
            return;
        }

        let cancelled = false;
        let cancelCommit: (() => void) | undefined;
        let cancelDecode: (() => void) | null = null;
        const commitImmediate = (resolvedUrl: string) => {
            if (cancelled) return;
            rememberDecodedOssVariant(nextUrl);
            if (shownRef.current === resolvedUrl) return;
            shownRef.current = resolvedUrl;
            setShown(resolvedUrl);
        };
        const commitScheduled = (resolvedUrl: string) => {
            if (cancelled) return;
            cancelCommit?.();
            cancelCommit = scheduleCanvasMediaUpdate(() => {
                if (cancelled) return;
                rememberDecodedOssVariant(nextUrl);
                if (shownRef.current === resolvedUrl) return;
                shownRef.current = resolvedUrl;
                setShown(resolvedUrl);
            });
        };

        if (typeof Image !== 'function') {
            commitImmediate(nextUrl);
            return () => {
                cancelled = true;
            };
        }

        if (isTauriRuntime() && isL2EligibleOssUrl(nextUrl)) {
            void lookupOssDiskL2DisplayUrl(nextUrl).then((diskHit) => {
                if (cancelled) return;
                if (diskHit) {
                    // 本地磁盘已命中：直接切 asset://，跳过每帧 2 条的慢队列
                    commitImmediate(diskHit);
                    return;
                }
                // 桌面端未命中 L2：优先通过 Rust 连接池单次流式拉取落盘并返回 asset://，
                // 彻底消除“WebView 拉一次 + Rust 后台再拉一次”的双倍流量。
                void fetchOssDiskL2DisplayUrl(nextUrl).then((fetchedAssetUrl) => {
                    if (cancelled) return;
                    if (fetchedAssetUrl) {
                        commitImmediate(fetchedAssetUrl);
                        return;
                    }
                    // Rust 拉取失败（例如代理/证书兼容问题）时才退回浏览器直连解码
                    cancelDecode = enqueueLodImageDecode(nextUrl, () => commitScheduled(nextUrl));
                });
            });
        } else {
            cancelDecode = enqueueLodImageDecode(nextUrl, () => commitScheduled(nextUrl));
        }

        return () => {
            cancelled = true;
            cancelCommit?.();
            cancelDecode?.();
        };
    }, [nextUrl, enabled]);

    if (!enabled) return nextUrl;
    if (!nextUrl) return '';
    // 冷启动等待 L2 批量索引期间若尚无垫底图，保持空串避免先发一枪注定被替换的 https:// 请求
    if (!shown && isTauriRuntime() && isL2EligibleOssUrl(nextUrl)) {
        return '';
    }
    return resolveHeldOssDisplayUrl(shown, nextUrl, shown === nextUrl);
}

function getLodEdgeSnapshot(): string {
    ensureLodEdgeSubscriptions();
    if (lodEdgeValue < 0) {
        lodEdgeValue = computeLodEdgeNow();
        lodZoomBandValue = computeLodZoomBandNow();
    }
    return `${lodEdgeValue}:${lodZoomBandValue}`;
}

function subscribeLodEdge(onChange: () => void): () => void {
    ensureLodEdgeSubscriptions();
    lodEdgeSubscribers.add(onChange);
    return () => {
        lodEdgeSubscribers.delete(onChange);
    };
}

/**
 * 将基础 thumbnails/ URL 映射为当前 zoom 的 LOD 展示 URL。
 * 本地缓存模式或非 OSS URL 原样返回且零订阅开销。
 */
export interface OssCanvasThumbDisplaySize {
    worldWidth?: number;
    worldHeight?: number;
    devicePixelRatio?: number;
    /** 仅当前选中节点开启：保底 512px，屏幕物理像素 > 512 且有阿里云 OSS 原图时按需升至 1024px WebP。 */
    preferCrisp?: boolean;
    /** 对应 images/ 原图公网 URL（仅选中节点高清增强使用，未选中或非阿里云自动忽略）。 */
    originalUrl?: string;
}

export function useOssCanvasThumbLodUrl(
    baseUrl: string,
    displaySize?: OssCanvasThumbDisplaySize,
): string {
    const trimmed = String(baseUrl || '').trim();
    const preferCrisp = Boolean(displaySize?.preferCrisp);
    const originalUrl = String(displaySize?.originalUrl || '').trim();
    const active =
        Boolean(trimmed) &&
        isCanvasOssDisplayMode() &&
        (shouldApplyOssThumbLod(trimmed) || (preferCrisp && (urlHasOssImageProcess(trimmed) || Boolean(originalUrl))));
    const lodSnapshot = useSyncExternalStore(
        active ? subscribeLodEdge : noopSubscribe,
        active ? getLodEdgeSnapshot : getEmptyLodSnapshot,
        getEmptyLodSnapshot,
    );
    const [edgeText, bandText] = lodSnapshot.split(':');
    const storeEdge = active ? (Number(edgeText) || getOssThumbLodEdge(getLatestCanvasView().zoom)) : 0;
    const lodZoomBand = active ? (Number(bandText) || 0) : 0;
    // 共享档位在缩放过程中冻结；从远景放大时新挂上的节点若沿用冻结的 128 档，
    // 要等停手后才换 512，期间小图放大显示就是"模糊过渡"。挂载时按实时缩放选档，
    // 共享档位之后变化再交还给它。新档解码完才换上（useHeldOssDisplayUrl），不占缩放帧。
    const mountRef = useRef<{ url: string; storeEdge: number; liveEdge: number } | null>(null);
    if (active && (!mountRef.current || mountRef.current.url !== trimmed)) {
        mountRef.current = {
            url: trimmed,
            storeEdge,
            liveEdge: getOssThumbLodEdge(getLatestCanvasView().zoom),
        };
    }
    const lodEdge = active && mountRef.current
        ? (storeEdge === mountRef.current.storeEdge
            ? Math.max(storeEdge, mountRef.current.liveEdge)
            : storeEdge)
        : 0;
    const worldWidth = displaySize?.worldWidth;
    const worldHeight = displaySize?.worldHeight;
    const pixelRatio = displaySize?.devicePixelRatio;
    const heldEdgeRef = useRef<number | undefined>(undefined);

    const targetUrl = useMemo(() => {
        if (!active) return trimmed;
        const zoom = getLatestCanvasView().zoom;
        if (preferCrisp) {
            const displayLongEdge = computeOssDisplayLongEdgePx(zoom, worldWidth, worldHeight, pixelRatio);
            const crispUrl = resolveOssSelectedCrispUrl(trimmed, originalUrl, displayLongEdge);
            if (crispUrl) return crispUrl;
            // 未命中 1024px 增强时，选中单节点至少保证直出原始 512px 缩略图
            if (shouldApplyOssThumbLod(trimmed) && zoom >= 0.45) {
                return resolveOssCanvasThumbDisplayUrl(
                    trimmed,
                    zoom,
                    { worldWidth, worldHeight, devicePixelRatio: pixelRatio },
                    OSS_THUMB_LOD_FULL_EDGE,
                    OSS_THUMB_LOD_FULL_EDGE,
                );
            }
        }
        const size = { worldWidth, worldHeight, devicePixelRatio: pixelRatio };
        const edge = ossThumbDisplayEdge(zoom, worldWidth, worldHeight, pixelRatio, heldEdgeRef.current, lodEdge);
        heldEdgeRef.current = edge;
        return resolveOssCanvasThumbDisplayUrl(trimmed, zoom, size, lodEdge, heldEdgeRef.current);
    }, [active, trimmed, lodEdge, lodZoomBand, worldWidth, worldHeight, pixelRatio, preferCrisp, originalUrl]);
    return useHeldOssDisplayUrl(targetUrl, active);
}

/**
 * LOD URL 加载失败：
 * - 若是 L2 本地 asset:// 失效（例如外部手动删了缓存文件），剔除索引并回退到源 HTTPS；
 * - 若是 images/?x-oss-process=...（如选中高清增强）失败，优先回退到传入的 512px 缩略图，禁止退回裸原图；
 * - 若是 thumbnails/ 的 x-oss-process / imageView2 失败，去掉参数回退原 thumb，并标记本会话不再追加 process。
 * 返回是否已处理（调用方应阻止继续走本地 blob 恢复）。
 */
export function handleOssThumbLodMediaError(
    failedSrc: string,
    setSrc: (next: string) => void,
    originalUrl?: string,
): boolean {
    if (isOssDiskL2AssetUrl(failedSrc)) {
        invalidateOssDiskL2Url(failedSrc);
        const fallback = originalUrl && originalUrl !== failedSrc ? originalUrl : '';
        if (fallback) {
            setSrc(fallback);
            return true;
        }
    }
    if (!urlHasOssImageProcess(failedSrc)) return false;
    markOssImageProcessBroken();
    if (/\/images\//i.test(failedSrc) && originalUrl && originalUrl !== failedSrc && !/\/images\//i.test(originalUrl)) {
        setSrc(originalUrl);
        return true;
    }
    if (/\/images\//i.test(failedSrc) && originalUrl && urlHasOssImageProcess(originalUrl) && originalUrl !== failedSrc) {
        setSrc(originalUrl);
        return true;
    }
    if (/\/images\//i.test(failedSrc)) {
        // 禁止把 images/?x-oss-process=... 剥参成裸原图直接挂进画布 <img>
        return false;
    }
    const base = stripOssImageProcessParams(failedSrc);
    if (base && base !== failedSrc) {
        setSrc(base);
        return true;
    }
    return false;
}
