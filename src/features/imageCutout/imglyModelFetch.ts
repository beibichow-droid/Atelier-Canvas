/**
 * IMG.LY 抠图模型在桌面 WebView 里直连 staticimgly.com 会得到 Failed to fetch，文件实际没下下来。
 * 这里改走已有的后端下载，并按文件名记在本机，下次抠图不再整包重下。
 */

import { describeLocalInferenceFailure } from '../../utils/originCleanImage';

const MODEL_HOST = 'staticimgly.com';
const MODEL_PATH = '/@imgly/background-removal-data/';
const MAX_PARALLEL = 3;

const memory = new Map<string, Blob>();
const inflight = new Map<string, Promise<Blob>>();
const bypass = new Set<string>();
let active = 0;
const waiters: Array<() => void> = [];

export function isImglyModelUrl(url: string): boolean {
    const raw = String(url || '').trim();
    if (!raw) return false;
    try {
        const parsed = new URL(raw, 'http://localhost');
        if (parsed.hostname === MODEL_HOST && parsed.pathname.includes(MODEL_PATH)) return true;
        return parsed.pathname.startsWith('/api/imgly-proxy/@imgly/background-removal-data/');
    } catch {
        return false;
    }
}

export function describeCutoutFailure(error: unknown, fallback: string): string {
    return describeLocalInferenceFailure(error, fallback);
}

function requestUrl(input: RequestInfo | URL): string {
    if (typeof input === 'string') return input;
    if (input instanceof URL) return input.href;
    if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
    return '';
}

function cacheId(url: string): string {
    const name = new URL(url).pathname.split('/').filter(Boolean).pop() || 'resources.json';
    return `imgly_${name}`;
}

function devProxyUrl(url: string): string | null {
    if (!import.meta.env.DEV) return null;
    try {
        const parsed = new URL(url);
        if (parsed.hostname !== MODEL_HOST) return null;
        return `/api/imgly-proxy${parsed.pathname}${parsed.search}`;
    } catch {
        return null;
    }
}

function acquireSlot(): Promise<void> {
    if (active < MAX_PARALLEL) {
        active += 1;
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        waiters.push(() => {
            active += 1;
            resolve();
        });
    });
}

function releaseSlot(): void {
    active = Math.max(0, active - 1);
    const next = waiters.shift();
    if (next) next();
}

async function readPersisted(url: string): Promise<Blob | null> {
    try {
        const { assetStore } = await import('../../utils/assetStore');
        await assetStore.init();
        const blob = await assetStore.getAssetBlob(cacheId(url));
        return blob?.size ? blob : null;
    } catch {
        return null;
    }
}

function remember(url: string, blob: Blob): void {
    memory.set(url, blob);
    void import('../../utils/assetStore')
        .then(async ({ assetStore }) => {
            await assetStore.init();
            await assetStore.saveBlobAsset(cacheId(url), blob, url, undefined, { idbOnly: true, silent: true });
        })
        .catch(() => {
            /* 这次抠图已经拿到字节，落盘失败下次再下 */
        });
}

async function downloadModelFile(url: string, nativeFetch: typeof fetch): Promise<Blob> {
    const cached = memory.get(url);
    if (cached?.size) return cached;
    const pending = inflight.get(url);
    if (pending) return pending;

    const task = (async () => {
        const stored = await readPersisted(url);
        if (stored) {
            memory.set(url, stored);
            return stored;
        }
        await acquireSlot();
        bypass.add(url);
        try {
            const again = memory.get(url);
            if (again?.size) return again;
            const { downloadWithFallback } = await import('../../utils/tauriDownloader');
            try {
                const blob = await downloadWithFallback(url, 120000, { cacheResult: false });
                if (!blob.size) throw new Error('模型文件为空');
                remember(url, blob);
                return blob;
            } catch (error) {
                const message = describeCutoutFailure(error, '抠图模型下载失败，请检查网络后重试');
                const proxy = devProxyUrl(url);
                if (proxy) {
                    try {
                        const response = await nativeFetch(proxy);
                        if (response.ok) {
                            const blob = await response.blob();
                            if (blob.size) {
                                remember(url, blob);
                                return blob;
                            }
                        }
                    } catch {
                        /* 开发代理也不通时，给出下载失败说明 */
                    }
                }
                throw new Error(message);
            }
        } finally {
            bypass.delete(url);
            releaseSlot();
        }
    })();

    inflight.set(url, task);
    try {
        return await task;
    } finally {
        if (inflight.get(url) === task) inflight.delete(url);
    }
}

/** 只在这次抠图期间接管模型地址，结束时把 fetch 还回去。 */
export async function withImglyModelFetch<T>(run: () => Promise<T>): Promise<T> {
    const root = globalThis as typeof globalThis & { fetch?: typeof fetch };
    if (typeof root.fetch !== 'function') return run();
    const previous = root.fetch.bind(root);
    const patched: typeof fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = requestUrl(input);
        if (url && isImglyModelUrl(url) && !bypass.has(url)) {
            const blob = await downloadModelFile(url, previous);
            const type = url.split('?')[0].endsWith('.json')
                ? 'application/json'
                : blob.type || 'application/octet-stream';
            return new Response(blob, {
                status: 200,
                headers: {
                    'content-type': type,
                    'content-length': String(blob.size),
                },
            });
        }
        return previous(input, init);
    };
    root.fetch = patched;
    try {
        return await run();
    } finally {
        if (root.fetch === patched) root.fetch = previous;
    }
}

export function resetImglyModelFetchForTests(): void {
    memory.clear();
    inflight.clear();
    bypass.clear();
    active = 0;
    waiters.length = 0;
}
