import { BoundedLruCache } from './boundedLruCache';
import { isBlobUrlRenderedInDom } from './localObjectUrlRegistry';

/** 淘汰的 blob URL 若仍在画面上，过一会儿再释放，避免正在显示的图被撤掉。 */
function revokeWhenOffscreen(url: string, attempt = 0): void {
    if (isBlobUrlRenderedInDom(url) && attempt < 20) {
        setTimeout(() => revokeWhenOffscreen(url, attempt + 1), 15_000);
        return;
    }
    URL.revokeObjectURL(url);
}

/** 铺底后的 blob URL 缓存：以前只增不减，每张图的 PNG 永久驻留内存。 */
const mattedUrlCache = new BoundedLruCache<string>({
    maxEntries: 64,
    onEvict: (_key, url) => revokeWhenOffscreen(url),
});

/** 已确认没有透明像素的源：不再重复下载、读像素。 */
const opaqueSourceCache = new BoundedLruCache<true>({ maxEntries: 512 });

const inFlight = new Map<string, Promise<string | null>>();

/** 透明检测只读这一档的小图，避免主线程 getImageData 整张原图。 */
const ALPHA_PROBE_EDGE = 96;

function cacheKeyOf(raw: string, fill: string): string {
    return `${raw}\n${fill}`;
}

/** 缩放档位只改尺寸不改透明度：同一张图的 l_128 / l_256 / 原 thumb 共用一次不透明判定。 */
function opacityKeyOf(raw: string): string {
    return raw.replace(/([?&])x-oss-process=image\/resize,l_\d+(\/format,png)?(&|$)/i, (_m, lead, _png, tail) => (tail ? lead : ''));
}

/** JPEG 没有透明通道，直接跳过。 */
function isKnownOpaqueUrl(raw: string): boolean {
    if (/^data:image\/jpe?g[;,]/i.test(raw)) return true;
    let path = raw;
    try {
        path = new URL(raw, 'http://local').pathname;
    } catch {
        /* 用原串判断 */
    }
    if (!/\.jpe?g$/i.test(path)) return false;
    return !/format,png/i.test(raw);
}

/**
 * 同步读铺底缓存：string = 铺好的图，null = 已知不透明（用原图），undefined = 还不知道。
 * 节点重挂载时用它首帧就拿到最终图，避免先显示原图再换图闪一下。
 */
export function peekMattedTransparentImageUrl(
    src: string,
    color: string,
): string | null | undefined {
    const raw = String(src || '').trim();
    const fill = String(color || '').trim() || '#1f1f1f';
    if (!raw) return null;
    if (isKnownOpaqueUrl(raw) || opaqueSourceCache.has(opacityKeyOf(raw))) return null;
    return mattedUrlCache.get(cacheKeyOf(raw, fill));
}

function hasTransparentPixels(img: HTMLImageElement, naturalW: number, naturalH: number): boolean {
    const ratio = Math.min(1, ALPHA_PROBE_EDGE / Math.max(naturalW, naturalH));
    const w = Math.max(1, Math.round(naturalW * ratio));
    const h = Math.max(1, Math.round(naturalH * ratio));
    const probe = document.createElement('canvas');
    probe.width = w;
    probe.height = h;
    const ctx = probe.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] < 250) return true;
    }
    return false;
}

/**
 * 把 PNG 透明像素铺成实色再交出 blob URL。
 * 选中提层后 WebView 会把透明像素合成成纯黑，CSS 底色盖不住，必须写进像素。
 * 没有透明像素时返回 null，调用方继续用原图。
 */
export function matteTransparentImageUrl(
    src: string,
    color: string,
): Promise<string | null> {
    const raw = String(src || '').trim();
    const fill = String(color || '').trim() || '#1f1f1f';
    if (!raw) return Promise.resolve(null);
    const peeked = peekMattedTransparentImageUrl(raw, fill);
    if (peeked !== undefined) return Promise.resolve(peeked);
    const cacheKey = cacheKeyOf(raw, fill);
    const pending = inFlight.get(cacheKey);
    if (pending) return pending;

    const task = new Promise<string | null>((resolve) => {
        const img = new Image();
        if (/^https?:\/\//i.test(raw)) img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        img.onload = () => {
            try {
                const naturalW = img.naturalWidth || img.width;
                const naturalH = img.naturalHeight || img.height;
                if (!naturalW || !naturalH) {
                    resolve(null);
                    return;
                }
                if (!hasTransparentPixels(img, naturalW, naturalH)) {
                    opaqueSourceCache.set(opacityKeyOf(raw), true);
                    resolve(null);
                    return;
                }
                const maxEdge = 1600;
                const ratio =
                    naturalW > maxEdge || naturalH > maxEdge
                        ? Math.min(maxEdge / naturalW, maxEdge / naturalH)
                        : 1;
                const width = Math.max(1, Math.round(naturalW * ratio));
                const height = Math.max(1, Math.round(naturalH * ratio));
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    resolve(null);
                    return;
                }
                ctx.fillStyle = fill;
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);
                canvas.toBlob((blob) => {
                    if (!blob) {
                        resolve(null);
                        return;
                    }
                    const url = URL.createObjectURL(blob);
                    mattedUrlCache.set(cacheKey, url);
                    resolve(url);
                }, 'image/png');
            } catch {
                // 跨域读不到像素：记成不透明，后续不再重试
                opaqueSourceCache.set(opacityKeyOf(raw), true);
                resolve(null);
            }
        };
        img.onerror = () => {
            // OSS 未开 CORS 时匿名加载会失败：记下来，避免每次选中都重新下载
            opaqueSourceCache.set(opacityKeyOf(raw), true);
            resolve(null);
        };
        img.src = raw;
    }).finally(() => {
        inFlight.delete(cacheKey);
    });
    inFlight.set(cacheKey, task);
    return task;
}
