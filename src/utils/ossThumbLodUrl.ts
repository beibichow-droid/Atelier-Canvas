/**
 * 全局 OSS 画布缩略图 Zoom LOD（media-preview?w= 思路）。
 * 
 * 上传侧 thumbnails/ 固定长边 ≈512；低缩放时由图床缩放到更小档位，
 * 减少屏内大量已解码位图参与世界变换合成。
 * 
 * 仅用于画布展示 / 预加载；灯箱、下载、API 原图链路禁止走本模块。
 */

import { getRecommendedThumbnailSize } from './imageOptimizer';
import { isCanvasOssDisplayMode } from './canvasStorageMode';
import { getLatestCanvasView } from './canvasDragState';
import { isCanvasProjectBootActive } from './canvasProjectBoot';
import {
    DENSE_MEDIA_LOD_EDGE,
    DENSE_MEDIA_MICRO_THUMB_EDGE,
    getDenseMediaMicroThumbEdge,
    isDenseMediaOverviewActive,
    shouldUseDenseMediaMicroThumb,
} from './denseMediaOverview';
import { getMediaHostingProvider, isQiniuBuiltinCdnHost, loadMediaHostingStorage, normalizeQiniuDomain } from './mediaHostingOss';
import { isPosHostedHttpUrl } from './posS3';

/** 与 imageOptimizer tiny 档兼容的 128px 档 */
export const OSS_THUMB_LOD_TINY_EDGE = 128;
/** zoom < 0.5 */
export const OSS_THUMB_LOD_SMALL_EDGE = 256;
/** 须与 globalOssMaterial.LIST_PREVIEW_MAX_EDGE 对齐；不 import 以免环依赖 */
export const OSS_THUMB_LOD_FULL_EDGE = 512;

/**
 * CSS：zoom < 此值挂 zoom-oss-lod-tiny（平移期可卸图）。
 * 极远缩放下用于平移期卸图。
 */
export const OSS_THUMB_LOD_TINY_ZOOM = 0.25;

let ossImageProcessKnownBroken = false;

/** 运行时探测：桶/CDN 不支持 x-oss-process 时永久跳过本会话 */
export function markOssImageProcessBroken(): void {
    ossImageProcessKnownBroken = true;
}

export function isOssImageProcessBroken(): boolean {
    return ossImageProcessKnownBroken;
}

/** 测试用重置 */
export function resetOssImageProcessBrokenForTests(): void {
    ossImageProcessKnownBroken = false;
}

/**
 * 正常近看解锁阈值：与 DENSE_MEDIA_COLOR_PROXY_EXIT_ZOOM (0.8) 对齐。
 * 旧值 1.3 会把 100% 视图甚至 130% 视图的大卡片全部死锁在 256px，导致三视图/小字发糊；
 * 放宽到 0.8 后仍由 getOssThumbLodEdgeForDisplay 按落屏物理像素选档：
 * 小卡片留在 128/256px，只有落屏物理像素 > 256 的卡片才直出原始 512px thumbnails/（零图床缩放开销）。
 */
export const QIAODOUMAYI_THUMB_MEDIUM_ZOOM = 0.8;
/**
 * 选中单节点的阿里云 OSS 高清增强长边（仅当前选中且屏幕物理像素 > 512 时按需启用，
 * 使用 WebP 压缩控制体积，不影响未选中多节点的性能）。
 */
export const OSS_THUMB_SELECTED_CRISP_EDGE = 1024;
/**
 * 大项目（≥100 节点）同样配合视口裁切（>24 节点即裁屏外）与 L2 磁盘缓存，
 * 正常浏览（zoom ≥ 0.85）允许屏内大卡片直出 512px 原始 thumbnails/。
 */
const DENSE_PROJECT_LOD_NODE_THRESHOLD = 100;
const DENSE_PROJECT_FULL_LOD_ZOOM = 0.85;

export function getOssThumbLodEdge(zoom: number, wasMicroActive?: boolean): number {
    const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    let recommended = getRecommendedThumbnailSize(z);
    // 打开项目启动期：封顶 256，与 boot 低质对齐（本地模式走其它链路时无害）
    if (isCanvasProjectBootActive()) {
        recommended = Math.min(recommended, OSS_THUMB_LOD_SMALL_EDGE);
    }
    if (z <= QIAODOUMAYI_THUMB_MEDIUM_ZOOM) {
        recommended = Math.min(recommended, OSS_THUMB_LOD_SMALL_EDGE);
    }
    try {
        const g = globalThis as unknown as { __NODE_COUNT__?: number; window?: { __NODE_COUNT__?: number } };
        const n = g.__NODE_COUNT__ ?? g.window?.__NODE_COUNT__;
        if (
            typeof n === 'number' &&
            n >= DENSE_PROJECT_LOD_NODE_THRESHOLD &&
            z < DENSE_PROJECT_FULL_LOD_ZOOM
        ) {
            recommended = Math.min(recommended, OSS_THUMB_LOD_SMALL_EDGE);
        }
    } catch {
        /* ignore */
    }
    if (shouldUseDenseMediaMicroThumb(z, undefined, wasMicroActive)) {
        recommended = Math.min(recommended, getDenseMediaMicroThumbEdge(z));
    } else if (isDenseMediaOverviewActive(z)) {
        recommended = Math.min(recommended, DENSE_MEDIA_LOD_EDGE);
    }
    return Math.min(recommended, OSS_THUMB_LOD_FULL_EDGE);
}

/** 计算节点在当前缩放与 DPR（封顶 2）下的落屏物理长边。 */
export function computeOssDisplayLongEdgePx(
    zoom: number,
    worldWidth?: number,
    worldHeight?: number,
    devicePixelRatio?: number,
): number {
    const w = Number(worldWidth);
    const h = Number(worldHeight);
    if ((!Number.isFinite(w) || w <= 0) && (!Number.isFinite(h) || h <= 0)) return 0;
    const runtimeDpr =
        typeof devicePixelRatio === 'number'
            ? devicePixelRatio
            : typeof globalThis.devicePixelRatio === 'number'
              ? globalThis.devicePixelRatio
              : 1;
    const dpr = Math.max(1, Math.min(2, Number(runtimeDpr) || 1));
    const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return Math.max(
        Number.isFinite(w) && w > 0 ? w : 0,
        Number.isFinite(h) && h > 0 ? h : 0,
    ) * z * dpr;
}

/** 是否为阿里云 OSS（非七牛、非 POS/预签名）且支持安全的服务端缩放增强。 */
function isAliyunOssResizableUrl(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    if (!u || !/^https?:\/\//i.test(u)) return false;
    if (ossImageProcessKnownBroken) return false;
    if (isPosHostedHttpUrl(u) || /[?&]X-Amz-Signature=/i.test(u)) return false;
    if (/\/videos\//i.test(u)) return false;
    const host = normalizeQiniuDomain(u).toLowerCase();
    const qiniuDomain = loadMediaHostingStorage().profiles.qiniu.qiniuDomain.toLowerCase();
    if (isQiniuBuiltinCdnHost(host) || (qiniuDomain && host === qiniuDomain)) return false;
    return true;
}

/**
 * 单选节点高清增强地址（仅阿里云 OSS 原图或已带 x-oss-process 的展示链）：
 * - 当屏幕物理长边超过 512px 且处于选中态时，仅对当前这一张节点请求 1024px WebP，
 *   大幅提升三视图/文字细节，同时保持未选中多节点零额外开销。
 * - 七牛 / POS / 预签名地址原样返回空串，由调用方继续展示 512px thumbnails/。
 */
export function resolveOssSelectedCrispUrl(
    displayUrl: string | undefined | null,
    originalUrl: string | undefined | null,
    displayLongEdgePx: number,
    maxEdge = OSS_THUMB_SELECTED_CRISP_EDGE,
): string {
    if (!isCanvasOssDisplayMode()) return '';
    if (!Number.isFinite(displayLongEdgePx) || displayLongEdgePx <= OSS_THUMB_LOD_FULL_EDGE) return '';
    const targetEdge = displayLongEdgePx <= 768 ? 768 : Math.min(OSS_THUMB_SELECTED_CRISP_EDGE, Math.max(768, Math.round(maxEdge)));

    const candidateOriginal = String(originalUrl || '').trim();
    const candidateDisplay = String(displayUrl || '').trim();
    let source = '';
    if (
        candidateOriginal &&
        /\/images\//i.test(candidateOriginal) &&
        isAliyunOssResizableUrl(candidateOriginal)
    ) {
        source = stripOssImageProcessParams(candidateOriginal);
    } else if (
        candidateDisplay &&
        /\/images\//i.test(candidateDisplay) &&
        /(?:\?|&)x-oss-process=/i.test(candidateDisplay) &&
        isAliyunOssResizableUrl(candidateDisplay)
    ) {
        source = stripOssImageProcessParams(candidateDisplay);
    }
    if (!source) return '';
    const hashIdx = source.indexOf('#');
    const withoutHash = hashIdx >= 0 ? source.slice(0, hashIdx) : source;
    const hash = hashIdx >= 0 ? source.slice(hashIdx) : '';
    const sep = withoutHash.includes('?') ? '&' : '?';
    return `${withoutHash}${sep}x-oss-process=image/resize,l_${targetEdge}/format,webp${hash}`;
}

/**
 * 按节点落到屏幕上的物理像素选档；远景大卡片最多使用现有 256px 档。
 * 未知尺寸仍走全局档，小卡片保留原来的 128px 远景缩略图。
 */
export function getOssThumbLodEdgeForDisplay(
    zoom: number,
    worldWidth?: number,
    worldHeight?: number,
    devicePixelRatio?: number,
    heldEdge?: number,
): number {
    const zoomEdge = getOssThumbLodEdge(zoom);
    const w = Number(worldWidth);
    const h = Number(worldHeight);
    if ((!Number.isFinite(w) || w <= 0) && (!Number.isFinite(h) || h <= 0)) {
        return zoomEdge;
    }
    const displayLongEdge = computeOssDisplayLongEdgePx(zoom, worldWidth, worldHeight, devicePixelRatio);
    const rawEdge =
        displayLongEdge <= 64 ? 64 :
        displayLongEdge <= 128 ? 128 :
        displayLongEdge <= 256 ? 256 :
        OSS_THUMB_LOD_FULL_EDGE;
    const displayCap = Math.max(zoomEdge, OSS_THUMB_LOD_SMALL_EDGE);
    const displayFloor = zoomEdge <= OSS_THUMB_LOD_TINY_EDGE ? OSS_THUMB_LOD_TINY_EDGE : 64;
    return Math.max(displayFloor, Math.min(displayCap, holdOssThumbDisplayEdge(displayLongEdge, rawEdge, heldEdge)));
}

/** 单张图换档迟滞：大约一档的 15%，避免停在 128/256 边界上来回请求。 */
const OSS_THUMB_EDGE_HOLD = 0.15;

export function holdOssThumbDisplayEdge(
    displayLongEdge: number,
    rawEdge: number,
    heldEdge?: number,
): number {
    if (
        heldEdge == null ||
        heldEdge === rawEdge ||
        (heldEdge !== 64 && heldEdge !== 128 && heldEdge !== 256 && heldEdge !== OSS_THUMB_LOD_FULL_EDGE)
    ) {
        return rawEdge;
    }
    if (rawEdge > heldEdge) {
        return displayLongEdge > heldEdge * (1 + OSS_THUMB_EDGE_HOLD) ? rawEdge : heldEdge;
    }
    const lower = heldEdge / 2;
    return displayLongEdge < lower * (1 - OSS_THUMB_EDGE_HOLD) ? rawEdge : heldEdge;
}

export function ossCanvasThumbSizingZoom(zoom: number): number {
    return zoom > 0.75 && zoom < 1 ? 0.85 : zoom;
}

/** 远景允许按落屏像素升到 256；heldEdge 只在边界附近粘住上一档。 */
export function ossThumbDisplayEdge(
    zoom: number,
    worldWidth?: number,
    worldHeight?: number,
    devicePixelRatio?: number,
    heldEdge?: number,
    edgeCap?: number,
): number {
    const picked = getOssThumbLodEdgeForDisplay(
        ossCanvasThumbSizingZoom(zoom),
        worldWidth,
        worldHeight,
        devicePixelRatio,
        heldEdge,
    );
    const cap = Math.max(OSS_THUMB_LOD_SMALL_EDGE, edgeCap ?? getOssThumbLodEdge(zoom));
    return Math.min(cap, picked);
}

export function isOssThumbLodTinyZoom(zoom: number): boolean {
    const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    return z < OSS_THUMB_LOD_TINY_ZOOM;
}

/** 是否应对该 URL 做画布 LOD（仅 thumbnails/ 公网图） */
export function shouldApplyOssThumbLod(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    if (!u || !/^https?:\/\//i.test(u)) return false;
    // S3 不支持阿里云图片处理；给预签名地址追加查询参数也会破坏签名。
    if (isPosHostedHttpUrl(u) || /[?&]X-Amz-Signature=/i.test(u)) return false;
    if (/\/videos\//i.test(u)) return false;
    if (/\/images\//i.test(u) && !/\/thumbnails\//i.test(u)) return false;
    return /\/thumbnails\//i.test(u);
}

export function stripOssImageProcessParams(url: string): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    let out = raw;
    try {
        const parsed = new URL(raw);
        let changed = false;
        if (parsed.searchParams.has('x-oss-process')) {
            parsed.searchParams.delete('x-oss-process');
            changed = true;
        }
        // 七牛列表封面：imageView2/2/w/512
        const keysToDelete: string[] = [];
        parsed.searchParams.forEach((_v, k) => {
            if (/^imageView2\b/i.test(k) || k.toLowerCase().startsWith('imageview2')) {
                keysToDelete.push(k);
            }
        });
        for (const k of keysToDelete) {
            parsed.searchParams.delete(k);
            changed = true;
        }
        if (changed) out = parsed.toString();
    } catch {
        /* fall through to regex */
    }
    out = out
        .replace(/([?&])x-oss-process=[^&#]*/gi, '$1')
        .replace(/([?&])imageView2\/[^&#]*/gi, '$1')
        .replace(/\?&/, '?')
        .replace(/&&+/g, '&')
        .replace(/[?&]$/, '')
        .replace(/\?&/, '?');
    return out;
}

export function urlHasOssImageProcess(url: string | undefined | null): boolean {
    const u = String(url || '');
    return /(?:\?|&)x-oss-process=/i.test(u) || /(?:\?|&)imageView2\//i.test(u);
}

/**
 * 按缩略图所属图床追加等比缩放参数。
 * maxEdge ≥ 上传档时返回去 process 的原 thumb URL。
 * process 值保持字面量（不经 searchParams 编码 / 与 ,），兼容 OSS 网关。
 */
export function applyOssImageResizeProcess(url: string, maxEdge: number): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    const base = stripOssImageProcessParams(raw);
    if (!shouldApplyOssThumbLod(base)) return base;
    if (ossImageProcessKnownBroken) return base;

    const edge = Math.max(64, Math.min(2048, Math.round(Number(maxEdge) || OSS_THUMB_LOD_FULL_EDGE)));
    if (edge >= OSS_THUMB_LOD_FULL_EDGE) return base;

    const hashIdx = base.indexOf('#');
    const withoutHash = hashIdx >= 0 ? base.slice(0, hashIdx) : base;
    const hash = hashIdx >= 0 ? base.slice(hashIdx) : '';
    const sep = withoutHash.includes('?') ? '&' : '?';
    const host = normalizeQiniuDomain(base).toLowerCase();
    const qiniuDomain = loadMediaHostingStorage().profiles.qiniu.qiniuDomain.toLowerCase();
    if (isQiniuBuiltinCdnHost(host) || (qiniuDomain && host === qiniuDomain)) {
        return `${withoutHash}${sep}imageView2/2/w/${edge}/h/${edge}${hash}`;
    }
/** 阿里云 PNG 缩略图改用 WebP（原生支持透明通道且体积减小 5~10 倍） */
    const keepPng = /\.png(?:$|\?|#)/i.test(withoutHash);
    const process = keepPng
        ? `image/resize,l_${edge}/format,webp`
        : `image/resize,l_${edge}`;
    return `${withoutHash}${sep}x-oss-process=${process}${hash}`;
}

/**
 * 提示词参考槽 / Chat 小图统一使用的固定资源档。
 * 与画布 zoom LOD 解耦：只缩公网缩略图或已有阿里云处理参数的图片，
 * blob / 本地 preview / 原图 URL 均保持原样。
 */
export function resolveCompactUiThumbnailUrl(
    url: string | undefined | null,
    maxEdge = OSS_THUMB_LOD_SMALL_EDGE,
): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (shouldApplyOssThumbLod(raw)) {
        if (ossImageProcessKnownBroken) return stripOssImageProcessParams(raw) || raw;
        if (getMediaHostingProvider() === 'qiniu') {
            const base = stripOssImageProcessParams(raw);
            const edge = Math.max(
                64,
                Math.min(2048, Math.round(Number(maxEdge) || OSS_THUMB_LOD_SMALL_EDGE)),
            );
            const hashIdx = base.indexOf('#');
            const withoutHash = hashIdx >= 0 ? base.slice(0, hashIdx) : base;
            const hash = hashIdx >= 0 ? base.slice(hashIdx) : '';
            const sep = withoutHash.includes('?') ? '&' : '?';
            return `${withoutHash}${sep}imageView2/2/w/${edge}/h/${edge}${hash}`;
        }
        return applyOssImageResizeProcess(raw, maxEdge);
    }
    // 某些阿里云展示链位于 images/，但已明确带 x-oss-process=l_512。
    // 仅替换这类已知支持图片处理的 URL，禁止给裸原图或七牛链追加阿里云参数。
    if (!/(?:\?|&)x-oss-process=/i.test(raw) || ossImageProcessKnownBroken) return raw;
    const base = stripOssImageProcessParams(raw);
    const edge = Math.max(64, Math.min(2048, Math.round(Number(maxEdge) || OSS_THUMB_LOD_SMALL_EDGE)));
    const hashIdx = base.indexOf('#');
    const withoutHash = hashIdx >= 0 ? base.slice(0, hashIdx) : base;
    const hash = hashIdx >= 0 ? base.slice(hashIdx) : '';
    const sep = withoutHash.includes('?') ? '&' : '?';
/** 阿里云 PNG 缩略图改用 WebP（原生支持透明通道且体积减小 5~10 倍） */
    const keepPng = /\.png(?:$|\?|#)/i.test(withoutHash);
    const process = keepPng
        ? `image/resize,l_${edge}/format,webp`
        : `image/resize,l_${edge}`;
    return `${withoutHash}${sep}x-oss-process=${process}${hash}`;
}

/** 固定小图档加载失败时原位回退 512 基础缩略图。 */
export function recoverCompactUiThumbnailImage(img: HTMLImageElement): boolean {
    const failed = img.currentSrc || img.src;
    if (!urlHasOssImageProcess(failed)) return false;
    const base = stripOssImageProcessParams(failed);
    if (!base || base === failed) return false;
    markOssImageProcessBroken();
    img.src = base;
    return true;
}

/** 按 zoom（或当前 latest view）解析画布展示 LOD URL */
export function resolveOssCanvasThumbLodUrl(
    url: string | undefined | null,
    zoom?: number,
): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (!isCanvasOssDisplayMode()) return raw;
    if (!shouldApplyOssThumbLod(raw)) return stripOssImageProcessParams(raw) || raw;

    const z =
        typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0
            ? zoom
            : getLatestCanvasView().zoom;
    return applyOssImageResizeProcess(raw, getOssThumbLodEdge(z));
}

/**
 * 固定档位的画布展示 URL：位图尺寸与缩放无关的场景（如远景轻壳的 128px 画布）用它，
 * 缩放途中重渲染不会换地址，也就不会再解码、重绘一次。
 */
export function resolveOssCanvasThumbFixedEdgeUrl(
    url: string | undefined | null,
    edge: number,
): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (!isCanvasOssDisplayMode()) return raw;
    if (!shouldApplyOssThumbLod(raw)) return stripOssImageProcessParams(raw) || raw;
    return applyOssImageResizeProcess(raw, edge);
}

/** 预加载队列：按当前 zoom 压档后再入队 */
export function mapUrlsToOssThumbLod(urls: string[], zoom?: number): string[] {
    if (!isCanvasOssDisplayMode()) return urls;
    const z =
        typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0
            ? zoom
            : getLatestCanvasView().zoom;
    return urls.map((u) => resolveOssCanvasThumbLodUrl(u, z));
}

/** 画布图片与预加载共用的最终地址；保持过渡缩放带和现有显示清晰度。 */
export function resolveOssCanvasThumbDisplayUrl(
    url: string,
    zoom: number,
    size?: { worldWidth?: number; worldHeight?: number; devicePixelRatio?: number },
    edge = getOssThumbLodEdge(zoom),
    heldEdge?: number,
): string {
    const raw = String(url || '').trim();
    if (!raw || !isCanvasOssDisplayMode() || !shouldApplyOssThumbLod(raw)) return raw;
    const displayEdge = ossThumbDisplayEdge(
        zoom,
        size?.worldWidth,
        size?.worldHeight,
        size?.devicePixelRatio,
        heldEdge,
        edge,
    );
    return applyOssImageResizeProcess(raw, displayEdge);
}

/** 仅预热已知缩略图或视频封面，不修改节点展示的原图回退。 */
export function isOssCanvasImagePreloadUrl(url: string): boolean {
    const raw = String(url || '').trim();
    if (!/^https?:\/\//i.test(raw)) return false;
    let pathname: string;
    try { pathname = new URL(raw).pathname; } catch { return false; }
    const processed = urlHasOssImageProcess(raw);
    const video = /\.(?:mp4|webm|mov|m4v|m3u8)(?:$)/i.test(pathname) || /\/videos\//i.test(pathname);
    if (video) return /(?:[?&])x-oss-process=video(?:%2f|\/)snapshot/i.test(raw);
    return /\/thumbnails\//i.test(pathname) || processed;
}
