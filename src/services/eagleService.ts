/**
 * Eagle 素材库 API 服务
 * 当 Eagle 应用打开时，本地服务运行在 http://localhost:41595
 * 文档：https://api.eagle.cool/
 * - 开发环境：Vite 代理 /api/eagle-proxy
 * - 打包环境：通过内置 HTTP 代理（127.0.0.1:41600）fetch，不依赖 invoke；优先连 Eagle 代理（41596），失败则直连 Eagle（41595）
 */

import { ensureBuiltinHttpProxy } from '../utils/tauriProxy';

const EAGLE_PORT = 41595;
const EAGLE_BASE = `http://127.0.0.1:${EAGLE_PORT}`;
const EAGLE_PROXY_PORT = 41596;

function isTauri(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
    return !!(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

/** 纯浏览器 dev（非 Tauri 壳）：用 Vite 代理 */
function useViteProxy(): boolean {
    return !isTauri() && import.meta.env.DEV;
}

/** Tauri 壳（tauri dev 与打包后都用）：走独立 Eagle 代理或直连 Eagle，与 exe 行为一致 */
function useEagleLocalProxy(): boolean {
    return isTauri();
}

const EAGLE_PROXY_BASE = `http://127.0.0.1:${EAGLE_PROXY_PORT}`;

/** 打包后内置 HTTP 代理（第一次连接 Eagle 时按需启动） */
const BUILTIN_PROXY_URL = 'http://127.0.0.1:41600/proxy';

/** 打包环境：用 fetch 请求内置代理转发到 targetUrl */
async function proxyViaBuiltinFetch(targetUrl: string, method: string, body?: string): Promise<string> {
    await ensureBuiltinHttpProxy();
    const res = await fetch(BUILTIN_PROXY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            url: targetUrl,
            method: method.toUpperCase(),
            headers: body ? { 'Content-Type': 'application/json' } : {},
            body: body ?? undefined,
        }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(text || `Proxy failed: ${res.status}`);
    return text;
}

/** 打包环境下当前使用的 Eagle 请求基地址；代理不可用时自动回退到直连 41595 */
let eaglePackagedBaseUrl = EAGLE_PROXY_BASE;
/** 打包环境下是否已确认代理不可用（避免每次请求都先试代理） */
let eagleProxyUnavailable = false;

/** 打包环境下每次点击「连接 Eagle」时调用，重置为优先尝试代理（41596），与测试环境行为一致 */
export function resetEaglePackagedFallback(): void {
    eagleProxyUnavailable = false;
    eaglePackagedBaseUrl = EAGLE_PROXY_BASE;
}

async function eagleFetch(path: string): Promise<string> {
    const proxyUrl = `/api/eagle-proxy${path}`;
    if (useViteProxy()) {
        const res = await fetch(proxyUrl, { method: 'GET' });
        return res.text();
    }
    // Tauri 打包：通过内置 HTTP 代理 fetch（不依赖 invoke），优先连 Eagle 代理（41596），失败则直连 Eagle（41595）
    if (useEagleLocalProxy()) {
        const base = eagleProxyUnavailable ? EAGLE_BASE : eaglePackagedBaseUrl;
        try {
            return await proxyViaBuiltinFetch(`${base}${path}`, 'GET');
        } catch (e) {
            if (!eagleProxyUnavailable && base === EAGLE_PROXY_BASE) {
                eagleProxyUnavailable = true;
                eaglePackagedBaseUrl = EAGLE_BASE;
                return await proxyViaBuiltinFetch(`${EAGLE_BASE}${path}`, 'GET');
            }
            throw e;
        }
    }
    const url = `${EAGLE_BASE}${path}`;
    if (isTauri()) {
        const { invoke } = await import('@tauri-apps/api/core');
        return await invoke<string>('proxy_fetch', {
            url,
            method: 'GET',
            headers: {},
            body: undefined,
            timeoutSecs: 30,
        });
    }
    try {
        const res = await fetch(proxyUrl, { method: 'GET' });
        return res.text();
    } catch {
        const res = await fetch(url, { method: 'GET' });
        return res.text();
    }
}

async function eaglePost(path: string, body: string): Promise<string> {
    const proxyUrl = `/api/eagle-proxy${path}`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (useViteProxy()) {
        const res = await fetch(proxyUrl, { method: 'POST', headers, body });
        return res.text();
    }
    // Tauri 打包：通过内置 HTTP 代理 fetch，与 eagleFetch 一致
    if (useEagleLocalProxy()) {
        const base = eagleProxyUnavailable ? EAGLE_BASE : eaglePackagedBaseUrl;
        try {
            return await proxyViaBuiltinFetch(`${base}${path}`, 'POST', body);
        } catch (e) {
            if (!eagleProxyUnavailable && base === EAGLE_PROXY_BASE) {
                eagleProxyUnavailable = true;
                eaglePackagedBaseUrl = EAGLE_BASE;
                return await proxyViaBuiltinFetch(`${EAGLE_BASE}${path}`, 'POST', body);
            }
            throw e;
        }
    }
    const url = `${EAGLE_BASE}${path}`;
    if (isTauri()) {
        const { invoke } = await import('@tauri-apps/api/core');
        return await invoke<string>('proxy_fetch', {
            url,
            method: 'POST',
            headers,
            body,
            timeoutSecs: 120,
        });
    }
    try {
        const res = await fetch(proxyUrl, { method: 'POST', headers, body });
        return res.text();
    } catch {
        const res = await fetch(url, { method: 'POST', headers, body });
        return res.text();
    }
}

export interface EagleFolder {
    id: string;
    name: string;
    description: string;
    children: EagleFolder[];
    modificationTime: number;
    tags: string[];
    imageCount?: number;
    descendantImageCount?: number;
    iconColor?: string;
    isExpand?: boolean;
}

export interface EagleItem {
    id: string;
    name: string;
    size: number;
    ext: string;
    tags: string[];
    folders: string[];
    width: number;
    height: number;
    modificationTime: number;
    isDeleted?: boolean;
    annotation?: string;
    url?: string;
    duration?: number;
    noThumbnail?: boolean;
}

interface EagleApiResponse<T> {
    status: 'success' | 'failure';
    data: T;
}

async function fetchEagle<T>(path: string): Promise<T> {
    const text = await eagleFetch(path);
    const json = JSON.parse(text) as EagleApiResponse<T>;
    if (json.status !== 'success') {
        throw new Error('Eagle API 返回失败');
    }
    return json.data;
}

/** 检测 Eagle 是否运行（API 是否可访问） */
export async function checkEagleAvailable(): Promise<boolean> {
    // Tauri 开发环境：用 Vite 代理 fetch
    if (useViteProxy()) {
        try {
            const res = await fetch('/api/eagle-proxy/api/folder/list');
            const text = await res.text();
            const json = JSON.parse(text) as EagleApiResponse<unknown>;
            return json.status === 'success';
        } catch {
            return false;
        }
    }
    // Tauri 打包：通过内置代理 fetch，先试代理（41596）再试直连 Eagle（41595）
    if (useEagleLocalProxy()) {
        const doCheck = async (url: string) => {
            const text = await proxyViaBuiltinFetch(url, 'GET');
            const json = JSON.parse(text) as EagleApiResponse<unknown>;
            return json.status === 'success';
        };
        if (!eagleProxyUnavailable) {
            try {
                if (await doCheck(`${EAGLE_PROXY_BASE}/api/folder/list`)) return true;
            } catch {
                eagleProxyUnavailable = true;
                eaglePackagedBaseUrl = EAGLE_BASE;
            }
        }
        try {
            if (await doCheck(`${eaglePackagedBaseUrl}/api/folder/list`)) return true;
        } catch {
            /* continue */
        }
        return false;
    }
    // 纯浏览器 dev：用 eagleFetch
    try {
        const text = await eagleFetch('/api/folder/list');
        const json = JSON.parse(text) as EagleApiResponse<unknown>;
        return json.status === 'success';
    } catch {
        return false;
    }
}

/** 获取文件夹列表 */
export async function getEagleFolders(): Promise<EagleFolder[]> {
    const data = await fetchEagle<EagleFolder[]>('/api/folder/list');
    return Array.isArray(data) ? data : [];
}

export async function getEagleLibraryInfo(): Promise<{ library: { path: string; name: string } }> {
    return fetchEagle('/api/library/info');
}

/** 在文件夹树中按 id 查找（含子文件夹） */
export function findEagleFolderById(folders: EagleFolder[], folderId: string): EagleFolder | undefined {
    for (const f of folders) {
        if (f.id === folderId) return f;
        if (f.children?.length) {
            const found = findEagleFolderById(f.children, folderId);
            if (found) return found;
        }
    }
    return undefined;
}

/** 获取文件列表，支持分页及按文件夹筛选，不限制格式。 */
export async function getEagleItems(opts?: {
    folders?: string;
    limit?: number;
    offset?: number;
    orderBy?: string;
    keyword?: string;
}): Promise<EagleItem[]> {
    const params = new URLSearchParams();
    if (opts?.folders) params.set('folders', opts.folders);
    if (opts?.limit != null) params.set('limit', String(opts.limit));
    if (opts?.offset != null) params.set('offset', String(opts.offset));
    if (opts?.orderBy) params.set('orderBy', opts.orderBy);
    if (opts?.keyword) params.set('keyword', opts.keyword);
    const qs = params.toString();
    const data = await fetchEagle<EagleItem[]>(`/api/item/list${qs ? `?${qs}` : ''}`);
    return Array.isArray(data) ? data : [];
}

/** 获取单张图片的缩略图本地路径（用于列表预览） */
export async function getEagleItemThumbnailPath(itemId: string): Promise<string | null> {
    try {
        const data = await fetchEagle<string>(`/api/item/thumbnail?id=${encodeURIComponent(itemId)}`);
        return typeof data === 'string' ? data : null;
    } catch {
        return null;
    }
}

/** 从文件信息和当前资源库定位原文件，不将缩略图当作视频、音频或文档原件。 */
export async function getEagleItemFilePath(itemId: string): Promise<string | null> {
    const data = await fetchEagle<EagleItem & { path?: string; filePath?: string }>(`/api/item/info?id=${encodeURIComponent(itemId)}`);
    if (data.filePath || data.path) return data.filePath || data.path || null;
    const info = await getEagleLibraryInfo();
    return buildEagleFilePath(info.library.path, data);
}

/** Eagle 原文件与缩略图独立；没有缩略图的音频/文档也能定位原文件。 */
export function buildEagleFilePath(libraryPath: string, item: Pick<EagleItem, 'id' | 'name' | 'ext'>): string {
    if (!libraryPath || !item.id || !item.name || !item.ext || [item.id, item.name, item.ext].some(value => /[/\\]/.test(value) || value === '..')) {
        throw new Error('Eagle 文件路径无效');
    }
    return `${libraryPath.replace(/[/\\]+$/, '')}/images/${item.id}.info/${item.name}.${item.ext}`;
}

/** 添加到 Eagle 的单项参数 */
export interface EagleAddItem {
    url: string;
    name: string;
    website?: string;
    annotation?: string;
    tags?: string[];
    modificationTime?: number;
}

/** 从 data:/http URL 推断真实后缀（jpeg→jpg） */
function extFromEagleUrl(url: string): string | null {
    const dataMime = url.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase();
    if (dataMime) {
        if (dataMime === 'image/jpeg' || dataMime === 'image/jpg') return 'jpg';
        if (dataMime === 'image/png') return 'png';
        if (dataMime === 'image/webp') return 'webp';
        if (dataMime === 'image/gif') return 'gif';
        if (dataMime === 'image/bmp') return 'bmp';
        if (dataMime.startsWith('video/')) {
            if (dataMime.includes('webm')) return 'webm';
            if (dataMime.includes('quicktime')) return 'mov';
            return 'mp4';
        }
        if (dataMime.startsWith('audio/')) {
            if (dataMime.includes('mpeg') || dataMime.includes('mp3')) return 'mp3';
            if (dataMime.includes('wav')) return 'wav';
            return 'mp3';
        }
        const sub = dataMime.split('/')[1]?.replace(/[^a-z0-9]+/gi, '');
        return sub || null;
    }
    const path = url.split('?')[0] || '';
    const m = path.match(/\.([a-z0-9]{2,5})$/i);
    if (!m) return null;
    const e = m[1].toLowerCase();
    return e === 'jpeg' ? 'jpg' : e;
}

/**
 * 校正 Eagle 文件名后缀：避免 name 写 .png 而内容是 jpeg 时，
 * Eagle 再按 MIME 追加 .jpg → 出现 Generated-xxx.png.jpg
 */
function normalizeEagleItemName(name: string, url: string): string {
    const realExt = extFromEagleUrl(url);
    if (!realExt) return name;
    const base = String(name || 'Generated').trim() || 'Generated';
    // 去掉末尾已有扩展（含错误的 .png.jpg 双后缀）
    const withoutExt = base.replace(/(?:\.(?:png|jpe?g|webp|gif|bmp|mp4|webm|mov|mp3|wav|m4a))+$/i, '');
    return `${withoutExt || 'Generated'}.${realExt}`;
}

/**
 * 从 URL 批量添加到 Eagle
 * 支持 http、https、base64（data:）URL
 * 图片和视频均可
 */
export async function addItemsToEagle(items: EagleAddItem[], folderId?: string): Promise<void> {
    const normalized = items.map((it) => ({
        ...it,
        name: normalizeEagleItemName(it.name, it.url),
    }));
    const payload: { items: EagleAddItem[]; folderId?: string } = { items: normalized };
    if (folderId) payload.folderId = folderId;
    const body = JSON.stringify(payload);
    const text = await eaglePost('/api/item/addFromURLs', body);
    const json = JSON.parse(text) as EagleApiResponse<unknown>;
    if (json.status !== 'success') {
        throw new Error('Eagle 添加失败');
    }
}
