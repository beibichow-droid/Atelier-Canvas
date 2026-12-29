/**
 * Electron / 纯浏览器 dev：将渲染进程对阿里云 OSS 的 fetch 改写为同源 /api/image-proxy，
 * 避免 Alt 复制节点等场景触发 CORS 控制台报错（connectionLineOptimizer 栈里可见）。
 */

import { isTauriRuntime } from './networkFetchMonitor';
import { isPosHostedHttpUrl } from './posS3';

export function extractFetchUrl(input: unknown): string {
    if (typeof input === 'string') return input;
    if (input instanceof Request) return input.url;
    return '';
}

export function isOssPublicHttpFetchUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u) || !/aliyuncs\.com/i.test(u) || u.includes('/api/image-proxy')) {
        return false;
    }
    return true;
}

/**
 * 火山方舟生成结果落在 TOS（ark-content-generation-*.tos-*.volces.com）。
 * 桶没有 Access-Control-Allow-Origin。带 crossOrigin 的 <img>/Image 会在控制台刷
 * “Access to image … blocked by CORS”，并且图片本身加载失败。
 * ark.cn-beijing.volces.com 是 API，不能改写。
 */
export function isVolcengineTosObjectUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!/^https?:\/\//i.test(u) || u.includes('/api/image-proxy')) return false;
    try {
        const host = new URL(u).hostname.toLowerCase();
        if (!host.endsWith('.volces.com')) return false;
        return host.includes('.tos-') || host.startsWith('ark-content-generation');
    } catch {
        return false;
    }
}

export function sameOriginImageProxyPath(url: string): string {
    const path = `/api/image-proxy?url=${encodeURIComponent(url)}`;
    // inline Worker 的基址是 blob:，相对路径解析不到 Vite 代理。
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
        return `${window.location.origin}${path}`;
    }
    return path;
}

/**
 * 开发态 / Electron 壳把 TOS 直链换成同源代理；其它环境保持原链，交给不带 crossOrigin 的 <img> 显示。
 */
export function volcengineTosDisplayUrl(url: string): string {
    if (!isVolcengineTosObjectUrl(url) || !shouldRewriteOssFetchToSameOriginProxy()) return url;
    return sameOriginImageProxyPath(url);
}

/**
 * 是否把 OSS/TOS 直链改写成同源 `/api/image-proxy`。
 *
 * 判定依据是「有没有 Vite dev server 的同源代理」，与 Tauri 壳无关：
 * - tauri dev 的页面源是 http://localhost:5173，同源代理存在，但仍要求 Tauri 后端下载，
 *   所以这里不再对 Tauri 环境返回 true（Tauri 由 tauriDownloader 走后端）；
 * - 打包后的 tauri.localhost 没有该代理；
 * - Electron 壳（dev/prod 本地静态服）提供 /api/image-proxy。
 */
export function shouldRewriteOssFetchToSameOriginProxy(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as { __LINGO_ELECTRON_NATIVE_SHELL__?: unknown };
    if (w.__LINGO_ELECTRON_NATIVE_SHELL__) return true;
    if (!import.meta.env.DEV) return false;
    // Tauri dev：页面由 Vite 提供，但素材下载走 Rust 后端，避免与 exe 行为分叉
    return !isTauriRuntime();
}


export type FetchArgs = Parameters<typeof fetch>;

export function withFetchInput(args: FetchArgs, input: RequestInfo | URL): FetchArgs {
    return args[1] !== undefined ? [input, args[1]] : [input];
}

export function rewriteOssFetchArgs(args: FetchArgs): FetchArgs {
    if (!shouldRewriteOssFetchToSameOriginProxy()) return args;
    const input = args[0];
    const url = extractFetchUrl(input);
    if (!isOssPublicHttpFetchUrl(url) && !isVolcengineTosObjectUrl(url)) return args;

    const proxyPath = sameOriginImageProxyPath(url);
    if (typeof input === 'string') {
        return withFetchInput(args, proxyPath);
    }
    if (input instanceof Request) {
        return withFetchInput(args, new Request(proxyPath, input));
    }
    return args;
}

/**
 * 拦截 <img>/new Image() 对火山 TOS、POS 的赋值。
 * 先清掉 anonymous，TOS 在有代理时改走同源地址。POS 保持原链给 <img> 展示。
 * 避免浏览器自己打出无法过滤的 CORS 红字。
 */
export function installVolcengineTosImageLoader(): void {
    if (typeof window === 'undefined' || typeof HTMLImageElement === 'undefined') return;
    const flag = '__volcesTosImageLoader';
    const host = window as Window & { [flag]?: boolean };
    if (host[flag]) return;
    host[flag] = true;

    const proto = HTMLImageElement.prototype;
    const srcDesc = Object.getOwnPropertyDescriptor(proto, 'src');
    const crossDesc = Object.getOwnPropertyDescriptor(proto, 'crossOrigin');
    if (!srcDesc?.get || !srcDesc.set || !crossDesc?.get || !crossDesc.set) return;

    const nativeSrcGet = srcDesc.get;
    const nativeSrcSet = srcDesc.set;
    const nativeCrossSet = crossDesc.set;

    Object.defineProperty(proto, 'src', {
        configurable: true,
        enumerable: srcDesc.enumerable ?? true,
        get() {
            return nativeSrcGet.call(this);
        },
        set(value: string) {
            const raw = String(value ?? '');
            if (!isVolcengineTosObjectUrl(raw) && !isPosHostedHttpUrl(raw)) {
                nativeSrcSet.call(this, raw);
                return;
            }
            nativeCrossSet.call(this, null);
            nativeSrcSet.call(this, isVolcengineTosObjectUrl(raw) ? volcengineTosDisplayUrl(raw) : raw);
        },
    });

    Object.defineProperty(proto, 'crossOrigin', {
        configurable: true,
        enumerable: crossDesc.enumerable ?? true,
        get() {
            return crossDesc.get!.call(this);
        },
        set(value: string | null) {
            const current = String(nativeSrcGet.call(this) || '');
            if (
                value &&
                (isVolcengineTosObjectUrl(current) ||
                    isPosHostedHttpUrl(current) ||
                    current.includes('/api/image-proxy?url='))
            ) {
                nativeCrossSet.call(this, null);
                return;
            }
            nativeCrossSet.call(this, value);
        },
    });
}
