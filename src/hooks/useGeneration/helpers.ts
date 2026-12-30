// 生成相关辅助函数

import { normalizeB64JsonFieldToDataUrl } from '../../utils/helpers';
import { withAsyncSemaphore } from '../../utils/asyncSemaphore';
import { generationHtmlErrorMessage, isRemoteImageExtractError } from '../../utils/apiGenerationErrorMessage';

/** API 提交时图片压缩配置 */
const API_IMAGE_MAX_DIM = 2048;
const API_IMAGE_QUALITY = 0.88;

function inferImageMimeFromUrlHint(url: string): string {
    const u = url.toLowerCase();
    if (u.includes('.png')) return 'image/png';
    if (u.includes('.webp')) return 'image/webp';
    if (u.includes('.gif')) return 'image/gif';
    return 'image/jpeg';
}

/**
 * 拉取远程图片为 Blob：Tauri 下优先走后端下载绕过 OSS 等 CORS；
 * 纯浏览器 dev 再尝试同源 `/api/image-proxy`（vite.config 已配置）。
 */
async function fetchHttpImageBlobBypassCors(url: string): Promise<Blob> {
    const isTauri =
        typeof window !== 'undefined' &&
        (!!(window as unknown as { __TAURI__?: unknown }).__TAURI__ ||
            !!(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

    if (isTauri) {
        try {
            const { downloadWithFallback } = await import('../../utils/tauriDownloader');
            const blob = await downloadWithFallback(url, 120000);
            if (blob.type && blob.type !== 'application/octet-stream') return blob;
            return new Blob([await blob.arrayBuffer()], { type: inferImageMimeFromUrlHint(url) });
        } catch {
            /* 继续走 dev 代理或浏览器 fetch */
        }
    }

    if (import.meta.env.DEV && !isTauri && typeof window !== 'undefined') {
        try {
            const proxyPath = `/api/image-proxy?url=${encodeURIComponent(url)}`;
            const res = await fetch(proxyPath, { credentials: 'same-origin' });
            if (res.ok) {
                const blob = await res.blob();
                const ct = res.headers.get('content-type');
                if (blob.type && blob.type !== 'application/octet-stream') return blob;
                const mime =
                    (ct && ct.startsWith('image/') ? ct.split(';')[0].trim() : '') || inferImageMimeFromUrlHint(url);
                return new Blob([await blob.arrayBuffer()], { type: mime });
            }
        } catch {
            /* ignore */
        }
    }

    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return res.blob();
}

/** 将 Blob 压缩到适合 API 的尺寸（减小内存和传输）；`maxDim` 为长边上限 */
/**
 * 从可显示 URL（含 asset.localhost / blob:）直接解码并压到 API 尺寸。
 * 本地缓存发参优先走这条：避免先 readFileAsBlob 整文件再 Base64 撑爆 JS 堆。
 */
export async function resizeDisplayUrlForApi(
    src: string,
    maxDim: number = API_IMAGE_MAX_DIM,
    quality: number = API_IMAGE_QUALITY,
): Promise<Blob> {
    const url = String(src || '').trim();
    if (!url) throw new Error('resizeDisplayUrlForApi: src 为空');
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            let w = img.naturalWidth;
            let h = img.naturalHeight;
            if (w <= 0 || h <= 0) {
                reject(new Error('resizeDisplayUrlForApi: 无效图片尺寸'));
                return;
            }
            if (w > maxDim || h > maxDim) {
                const r = Math.min(maxDim / w, maxDim / h);
                w = Math.round(w * r);
                h = Math.round(h * r);
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                reject(new Error('resizeDisplayUrlForApi: canvas 不可用'));
                return;
            }
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, w, h);
            canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error('resizeDisplayUrlForApi: toBlob 失败'))),
                'image/jpeg',
                quality,
            );
        };
        img.onerror = () => reject(new Error('resizeDisplayUrlForApi: 图片加载失败'));
        img.src = url;
    });
}

export async function resizeBlobForApi(
    blob: Blob,
    maxDim: number = API_IMAGE_MAX_DIM,
    quality: number = API_IMAGE_QUALITY
): Promise<Blob> {
    if (!blob.type.startsWith('image/')) return blob;
    const objectUrl = URL.createObjectURL(blob);
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            let w = img.naturalWidth, h = img.naturalHeight;
            if (w <= maxDim && h <= maxDim) {
                resolve(blob);
                return;
            }
            const r = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * r);
            h = Math.round(h * r);
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                resolve(blob);
                return;
            }
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, w, h);
            canvas.toBlob(
                (b) => (b ? resolve(b) : resolve(blob)),
                'image/jpeg',
                quality
            );
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(blob);
        };
        img.src = objectUrl;
    });
}

/**
 * 将URL转换为Blob。【可选】压缩到适合 API 的尺寸以降低内存和传输。
 * @param url 图片 URL
 * @param options.compressForApi 为 true 时压缩到 max 2048px，适合发送 API
 */
export const getBlobFromUrl = async (url: string, options?: { compressForApi?: boolean }): Promise<Blob> => {
    const compressForApi = options?.compressForApi ?? true; // 默认压缩，降低内存

    const doCompress = (blob: Blob) =>
        compressForApi ? resizeBlobForApi(blob, API_IMAGE_MAX_DIM, API_IMAGE_QUALITY) : Promise.resolve(blob);

    // 处理 content_ref:xxx（大图存 IndexedDB，Tauri 打包后节点持引用）
    if (url.startsWith('content_ref:')) {
        try {
            const { contentStore } = await import('../../utils/contentStore');
            await contentStore.init();
            const contentId = contentStore.extractId(url);
            const resolvedContent = await contentStore.get(contentId);
            if (resolvedContent) {
                return getBlobFromUrl(resolvedContent, options);
            }
            throw new Error(`content_ref 不存在: ${contentId}`);
        } catch (error) {
            throw new Error(`content_ref 解析失败: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    // 处理 base64 data URL
    if (url.startsWith('data:')) {
        try {
            const res = await fetch(url);
            const blob = await res.blob();
            return doCompress(blob);
        } catch (fetchError) {
            console.warn('[getBlobFromUrl] Fetch data URL 失败，尝试手动解析:', fetchError);
            
            // 方法2：手动解析 base64（备用方案，更可靠）
            try {
                // 标准格式：data:[mime];base64,[data]
                const matches = url.match(/^data:([^;]+);base64,(.+)$/);
                if (matches) {
                    const mimeType = matches[1];
                    const base64Data = matches[2];
                    const binaryString = atob(base64Data);
                    const bytes = new Uint8Array(binaryString.length);
                    for (let i = 0; i < binaryString.length; i++) {
                        bytes[i] = binaryString.charCodeAt(i);
                    }
                    const b = new Blob([bytes], { type: mimeType });
                    return doCompress(b);
                }
                
                // 如果正则匹配失败，尝试直接从逗号位置提取
                const commaIndex = url.indexOf(',');
                if (commaIndex > 0) {
                    const header = url.substring(0, commaIndex);
                    const base64Data = url.substring(commaIndex + 1);
                    const mimeMatch = header.match(/data:([^;]+)/);
                    const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
                    
                    const binaryString = atob(base64Data);
                    const bytes = new Uint8Array(binaryString.length);
                    for (let i = 0; i < binaryString.length; i++) {
                        bytes[i] = binaryString.charCodeAt(i);
                    }
                    const b = new Blob([bytes], { type: mimeType });
                    return doCompress(b);
                }
                
                throw new Error('无法解析 base64 data URL 格式');
            } catch (parseError) {
                console.error('[getBlobFromUrl] 手动解析 base64 失败:', parseError);
                // 方法3：最后尝试 fetch（兜底方案）
                try {
                    const res = await fetch(url);
                    const blob = await res.blob();
                    return doCompress(blob);
                } catch (finalError) {
                    throw new Error(`Base64 data URL 转换失败: ${parseError instanceof Error ? parseError.message : String(parseError)}`);
                }
            }
        }
    }
    
    // 处理 HTTP/HTTPS URL（OSS 等常无 CORS：Tauri 后端 / dev 下 Vite image-proxy）
    if (url.startsWith('http://') || url.startsWith('https://')) {
        try {
            const blob = await fetchHttpImageBlobBypassCors(url);
            return doCompress(blob);
        } catch (error) {
            throw new Error(`HTTP URL 获取失败: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    
    // 处理 blob URL
    if (url.startsWith('blob:')) {
        try {
            const res = await fetch(url);
            const blob = await res.blob();
            return doCompress(blob);
        } catch (error) {
            throw new Error(`Blob URL 已失效或无法访问，请使用原始URL或从缓存重新加载: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    // 本地缓存句柄（含 Chat Agent 入画布的 local_chat_* 素材）；与 OSS http(s) 路径隔离
    if (url.startsWith('local-asset://')) {
        const rawId = url.replace(/^local-asset:\/\//, '').trim();
        let assetId = rawId;
        try {
            const decoded = decodeURIComponent(rawId);
            if (decoded) assetId = decoded;
        } catch {
            /* 使用原始 id */
        }
        if (!assetId) throw new Error('本地参考图 assetId 为空');
        try {
            const { readLocalOriginalAssetBlob } = await import('../../utils/historyLocalAssetResolve');
            const blob = await readLocalOriginalAssetBlob(assetId, undefined, {
                allowPreviewFallback: false,
                exactAssetId: true,
            });
            if (blob && blob.size > 0) {
                return doCompress(blob);
            }
            // 主 asset 仅为 preview 时：走统一原图解析（_compactOriginalRelPath / 同源升级）
            const { resolveOriginalImageBlobForGenApi } = await import('../../utils/agentAliyunOssMedia');
            const original = await resolveOriginalImageBlobForGenApi(`local-asset://${assetId}`, {
                assetId,
            });
            if (original?.size) return doCompress(original);
            throw new Error(`本地参考图读取失败: ${assetId}`);
        } catch (error) {
            throw new Error(
                `本地参考图读取失败: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }
    
    // 其他类型的 URL
    throw new Error(`不支持的 URL 类型: ${url.substring(0, 50)}...`);
};

// 将Blob转换为DataURL（同一 Blob 实例短时内复用，避免多任务重复 FileReader）
const blobDataUrlPromiseCache = new WeakMap<Blob, Promise<string>>();
export const blobToDataURL = (blob: Blob): Promise<string> => {
    const cached = blobDataUrlPromiseCache.get(blob);
    if (cached) return cached;
    // 【性能】readAsDataURL 会在主线程创建整份 base64 字符串；多任务并发发送时串行化，
    // 避免叠加多份巨型字符串（主线程饱和 / 堆尖峰）。信号量为叶子级，无死锁。
    const promise = withAsyncSemaphore(
        () =>
            new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result as string);
                reader.onerror = (err) => {
                    blobDataUrlPromiseCache.delete(blob);
                    reject(err);
                };
                reader.readAsDataURL(blob);
            })
    );
    blobDataUrlPromiseCache.set(blob, promise);
    return promise;
};

// 深度搜索URL的辅助函数
export const deepSearchForUrl = (
    obj: unknown,
    depth = 0,
    isVideoGeneration = false,
): string | null => {
    if (depth > 5) return null;
    if (!obj || typeof obj !== 'object') return null;
    const o = obj as Record<string, unknown>;
    // 检查常见URL字段（按可信度优先：产物类 url > 通用 image/src）
    const urlFields = [
        'url',
        'image_url',
        'result_url',
        'output_url',
        'file_url',
        'download_url',
        'video_url',
        'imageUrl',
        'resultUrl',
        'outputUrl',
        'fileUrl',
        'videoUrl',
        'image',
        'src',
    ];
    const pick = (v: unknown): string | null => {
        if (typeof v !== 'string') return null;
        const t = v.trim();
        if (!t) return null;
        // data:/blob: 仅当非视频时可信（视频不会以 data:image 回传）
        if (/^(data:|blob:)/i.test(t) && !isVideoGeneration) return t;
        // http(s) 必须「像产物媒体」：过滤掉请求回显的参考图/源图/头像等非产物 URL，避免返回错图。
        if (/^https?:\/\//i.test(t) && isLikelyResultMediaUrl(t, isVideoGeneration)) return t;
        return null;
    };
    for (const field of urlFields) {
        const cand = pick(o[field]);
        if (cand) return cand;
    }
    // 如果是数组，检查第一个元素
    if (Array.isArray(obj) && obj.length > 0) {
        const result = deepSearchForUrl(obj[0], depth + 1, isVideoGeneration);
        if (result) return result;
    }
    // 递归搜索其他属性
    for (const key in o) {
        if (Object.prototype.hasOwnProperty.call(o, key) && !urlFields.includes(key)) {
            const result = deepSearchForUrl(o[key], depth + 1, isVideoGeneration);
            if (result) return result;
        }
    }
    return null;
};

const RESULT_URL_FIELDS = new Set([
    'url',
    'uri',
    'href',
    'link',
    'src',
    'image',
    'image_url',
    'imageUrl',
    'result_url',
    'resultUrl',
    'file_url',
    'fileUrl',
    'output_url',
    'outputUrl',
    'download_url',
    'downloadUrl',
    'video_url',
    'videoUrl',
]);

function normalizeResultUrlCandidate(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim().replace(/\\\//g, '/').replace(/\\u002f/gi, '/');
    if (!trimmed) return null;
    if (
        trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('data:image') ||
        trimmed.startsWith('blob:')
    ) {
        return trimmed;
    }
    const match = trimmed.match(/https?:\/\/[^\s"'<>\\)]+/);
    return match?.[0] || null;
}

function tryParseJsonString(value: string): unknown | null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const looksJson = trimmed.startsWith('{') || trimmed.startsWith('[');
    if (!looksJson) return null;
    try {
        return JSON.parse(trimmed);
    } catch {
        try {
            return JSON.parse(trimmed.replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
        } catch {
            return null;
        }
    }
}

function isLikelyResultMediaUrl(url: string, isVideoGeneration: boolean): boolean {
    const lower = url.toLowerCase();
    if (lower.startsWith('data:image') || lower.startsWith('blob:')) return !isVideoGeneration;
    // 无扩展名 CDN/对象存储链（带媒体路径或签名参数）也视为媒体，
    // 避免「后端 success + 无扩展名 URL」被误当成非结果字段而丢弃。
    const isLikelyCdnMediaUrl = (u: string): boolean => {
        if (!/^https?:\/\//i.test(u)) return false;
        if (/\/(?:files|content|asset|resource|download|media|result|output|thumbnails)\//i.test(u)) {
            return true;
        }
        if (/[?&](?:signature|Expires|X-Amz-|x-oss-process|imageView2|response-content-type)/i.test(u)) {
            return true;
        }
        return false;
    };
    if (isVideoGeneration) {
        return (
            /\.(mp4|webm|mov)(?:[?#].*)?$/i.test(lower) ||
            lower.includes('/video') ||
            lower.includes('/videos/') ||
            lower.includes('prod-ss-vidu') ||
            lower.includes('prod-sa-vidu') ||
            isLikelyCdnMediaUrl(lower)
        );
    }
    return (
        /\.(png|jpe?g|webp|gif|bmp)(?:[?#].*)?$/i.test(lower) ||
        lower.includes('/output/') ||
        lower.includes('/thumbnails/') ||
        lower.includes('files.anyroutes.cn') ||
        isLikelyCdnMediaUrl(lower)
    );
}

function collectResultUrlsDeep(
    value: unknown,
    isVideoGeneration: boolean,
    out: string[],
    seen: Set<string>,
    depth = 0
): void {
    if (depth > 8 || value == null || out.length >= 16) return;

    const push = (candidate: unknown) => {
        const url = normalizeResultUrlCandidate(candidate);
        if (!url || seen.has(url) || !isLikelyResultMediaUrl(url, isVideoGeneration)) return;
        seen.add(url);
        out.push(url);
    };

    if (typeof value === 'string') {
        push(value);
        const parsed = tryParseJsonString(value);
        if (parsed != null) {
            collectResultUrlsDeep(parsed, isVideoGeneration, out, seen, depth + 1);
        }
        return;
    }

    if (Array.isArray(value)) {
        for (const item of value) collectResultUrlsDeep(item, isVideoGeneration, out, seen, depth + 1);
        return;
    }

    if (typeof value !== 'object') return;
    const record = value as Record<string, unknown>;

    for (const [key, nested] of Object.entries(record)) {
        if (RESULT_URL_FIELDS.has(key)) {
            push(nested);
            if (nested && typeof nested === 'object') {
                collectResultUrlsDeep(nested, isVideoGeneration, out, seen, depth + 1);
            }
        }
    }
    for (const [key, nested] of Object.entries(record)) {
        if (!RESULT_URL_FIELDS.has(key)) {
            collectResultUrlsDeep(nested, isVideoGeneration, out, seen, depth + 1);
        }
    }
}

function extractResultUrlsDeep(pollData: Record<string, unknown>, isVideoGeneration: boolean): string[] {
    const out: string[] = [];
    collectResultUrlsDeep(pollData, isVideoGeneration, out, new Set());
    return out;
}

/** MiniMax 等上游 code 1013：文件拉不到或缩略图尺寸不合规 */
function appendMediaUrlErrorHintIfNeeded(msg: string): string {
    const m = String(msg || '').trim();
    if (!m) return m;
    if (!/(?:code:\s*1013|\b1013\b)|File processing failed|文件处理失败/i.test(m)) return m;
    if (/原图|转存|重新上传|缩略图|网关/.test(m)) return m;
    return `${m}（常见原因：参考图为列表缩略图或自定义 CDN，上游无法处理；请用原图重试，画布会自动转存可达链接）`;
}

/**
 * Comfly MJ：`image_urls` 可能是 `[{url}]` 数组，或 JSON 字符串。
 * 这四张是单独成图，不是四宫格整图。
 */
export function parseMjImageUrlList(raw: unknown): string[] {
    let list: unknown = raw;
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return [];
        const parsed = tryParseJsonString(trimmed);
        if (parsed != null) list = parsed;
        else if (/^https?:\/\//i.test(trimmed)) return [trimmed];
        else return [];
    }
    if (!Array.isArray(list)) return [];
    const urls: string[] = [];
    for (const entry of list) {
        if (typeof entry === 'string') {
            const t = entry.trim();
            if (t) urls.push(t);
            continue;
        }
        if (entry && typeof entry === 'object') {
            const o = entry as Record<string, unknown>;
            const u = o.url ?? o.uri ?? o.imageUrl ?? o.image_url ?? o.href;
            if (typeof u === 'string' && u.trim()) urls.push(u.trim());
        }
    }
    return [...new Set(urls)];
}

/** Comfly 四宫格整图：`/mj/image/{taskId}`，无分图扩展名 */
export function isMjCompositeGridUrl(url: string): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    if (/\.(png|jpe?g|webp|gif)(?:[?#]|$)/i.test(u)) return false;
    return /\/mj\/image\/\d+(?:\/)?(?:[?#]|$)/i.test(u);
}

function readPollImageUrlListField(d: Record<string, unknown> | undefined): unknown {
    if (!d) return undefined;
    return d.image_urls ?? d.imageUrls ?? d.urls;
}

/** 从轮询体取出 MJ 已切好的分图 URL（优先 image_urls） */
export function extractMjSplitImageUrls(pollData: Record<string, unknown>): string[] {
    const data =
        pollData.data && typeof pollData.data === 'object' && !Array.isArray(pollData.data)
            ? (pollData.data as Record<string, unknown>)
            : undefined;
    const properties =
        pollData.properties && typeof pollData.properties === 'object' && !Array.isArray(pollData.properties)
            ? (pollData.properties as Record<string, unknown>)
            : undefined;
    const candidates = [
        readPollImageUrlListField(pollData),
        readPollImageUrlListField(data),
        readPollImageUrlListField(properties),
    ];
    for (const candidate of candidates) {
        const urls = expandMjServerSplitUrls(parseMjImageUrlList(candidate));
        if (urls.length > 0) return urls;
    }
    return [];
}

/**
 * MJ 回图：有独立分图就用分图（叠卡），否则才回退四宫格整图。
 */
export function resolveMjResultImageUrls(
    pollData: Record<string, unknown>,
    fallbackUrls: string[] = [],
): string[] {
    const splits = extractMjSplitImageUrls(pollData);
    if (splits.length >= 2) return splits.filter((u) => !isMjCompositeGridUrl(u));
    const expanded = expandMjServerSplitUrls(
        (fallbackUrls.length > 0 ? fallbackUrls : splits).filter(Boolean),
    );
    const withoutComposite = expanded.filter((u) => !isMjCompositeGridUrl(u));
    if (withoutComposite.length >= 2) return withoutComposite;
    if (splits.length === 1) return splits;
    if (expanded.length > 0) return expanded;
    const dataObj =
        pollData.data && typeof pollData.data === 'object' && !Array.isArray(pollData.data)
            ? (pollData.data as Record<string, unknown>)
            : undefined;
    const composite =
        (typeof pollData.imageUrl === 'string' && pollData.imageUrl.trim()) ||
        (typeof pollData.image_url === 'string' && pollData.image_url.trim()) ||
        (typeof dataObj?.url === 'string' && dataObj.url.trim()) ||
        (typeof dataObj?.imageUrl === 'string' && dataObj.imageUrl.trim()) ||
        (typeof dataObj?.image_url === 'string' && dataObj.image_url.trim()) ||
        '';
    if (composite) return [composite];
    return fallbackUrls.filter(Boolean);
}

/**
 * MJ 已切好的分图：URL 形如 `…_0.png` / `…_0.png?imageView2/…`。
 * 若只回了 `_0`，按同前缀展开 `_0`…`_3`。
 * 展开时去掉 imageView2 缩略参数，外侧用原图。
 */
export function expandMjServerSplitUrls(urls: string[]): string[] {
    const stripThumbQuery = (u: string): string => {
        try {
            const parsed = new URL(u);
            // 七牛 imageView2 缩略：外侧发送用原图
            if (/imageView2/i.test(parsed.search) || /imageView2/i.test(parsed.pathname)) {
                parsed.search = '';
                return parsed.toString();
            }
        } catch {
            /* keep */
        }
        return u.replace(/\?.*$/i, (q) => (/imageView2/i.test(q) ? '' : q));
    };

    const list = [
        ...new Set(
            (urls || [])
                .map((u) => String(u || '').trim())
                .filter(Boolean)
                .map(stripThumbQuery),
        ),
    ];
    if (list.length >= 4) return list;
    if (list.length !== 1) return list;
    const one = list[0];
    const m = one.match(/^(.*_)(0)(\.(?:png|jpe?g|webp|gif))(\?.*)?$/i);
    if (!m) return list;
    return [0, 1, 2, 3].map((i) => `${m[1]}${i}${m[3]}`);
}

// 从轮询数据中提取结果URL
export const extractResultUrls = (
    pollData: Record<string, unknown>, 
    isVideoGeneration: boolean, 
    isMidjourney: boolean,
    opts?: { quiet?: boolean }
): string[] => {
    const quiet = opts?.quiet === true;
    const log = (...args: unknown[]) => {
        if (!quiet) console.log(...args);
    };
    const warn = (...args: unknown[]) => {
        if (!quiet) console.warn(...args);
    };

    let resultUrls: string[] = [];
    
    // 【性能】pollData 可能内嵌 base64 大字段；JSON.stringify 是同步主线程重活。
    // 日志实参在调用前就求值，quiet 空函数挡不住它，必须显式用 !quiet 短路。
    if (!quiet) {
        log('[extractResultUrls] Input:', {
            isVideoGeneration,
            isMidjourney,
            hasImageUrl: !!pollData.imageUrl,
            pollDataKeys: Object.keys(pollData),
            pollDataSample: JSON.stringify(pollData).substring(0, 200),
        });
    }
    
    // 【Chat Completions 任务结果】Grok Image 等：choices[0].message.content 为字符串 URL 或数组
    if (!isVideoGeneration) {
        const choicesSrc = pollData.choices ?? (pollData.data as Record<string, unknown>)?.choices;
        const choicesArr = Array.isArray(choicesSrc) ? choicesSrc : undefined;
        if (choicesArr && choicesArr.length > 0) {
            const msg = (choicesArr[0] as { message?: { content?: string | Array<{ type?: string; image_url?: { url?: string }; image?: string }> } })?.message;
            const content = msg?.content;
            if (typeof content === 'string' && (content.startsWith('http') || content.startsWith('data:'))) {
                resultUrls = [content.trim()];
                log('[Chat Completions] 从 choices[0].message.content 字符串提取到图片');
                return resultUrls;
            }
            if (Array.isArray(content)) {
                for (const part of content) {
                    if (part?.type === 'image_url' && (part as { image_url?: { url?: string } }).image_url?.url)
                        resultUrls.push((part as { image_url: { url: string } }).image_url.url);
                    else if (part?.type === 'image' && (part as { image?: string }).image)
                        resultUrls.push((part as { image: string }).image);
                }
                if (resultUrls.length > 0) {
                    log('[Chat Completions] 从 choices[0].message.content 数组提取到图片:', resultUrls.length);
                    return resultUrls;
                }
            }
        }

        // 【Google Gemini 官方 generateContent 格式】candidates[0].content.parts[].inline_data / inlineData
        const candidates = pollData.candidates as
            | Array<{ content?: { parts?: Array<Record<string, unknown>> } }>
            | undefined;
        if (Array.isArray(candidates) && candidates.length > 0) {
            const parts = candidates[0]?.content?.parts;
            if (Array.isArray(parts) && parts.length > 0) {
                const finalImages: string[] = [];
                const thoughtImages: string[] = [];
                for (const part of parts) {
                    if (!part || typeof part !== 'object') continue;
                    const inline = (part.inline_data ?? part.inlineData) as
                        | { data?: string; mime_type?: string; mimeType?: string }
                        | undefined;
                    if (!inline || typeof inline.data !== 'string' || !inline.data.trim()) continue;
                    const mime = String(inline.mime_type ?? inline.mimeType ?? 'image/png').trim() || 'image/png';
                    if (mime.toLowerCase().includes('svg')) continue;
                    const dataUrl = `data:${mime};base64,${inline.data.trim()}`;
                    if (part.thought) {
                        thoughtImages.push(dataUrl);
                    } else {
                        finalImages.push(dataUrl);
                    }
                }
                const picked =
                    finalImages.length > 0
                        ? finalImages
                        : thoughtImages.length > 0
                          ? [thoughtImages[thoughtImages.length - 1]]
                          : [];
                if (picked.length > 0) {
                    log('[Gemini Official] 从 candidates[0].content.parts 提取到图片:', picked.length, '张');
                    return picked;
                }
            }
        }
    }

    // 【新增】Wan 2.6 Image 官方 API 格式：output.choices[].message.content[]
    // 异步查询响应格式：{ output: { task_status: "SUCCEEDED", choices: [{ message: { content: [{ image: "...", type: "image" }] } }] } }
    // 同步响应格式：{ output: { choices: [{ message: { content: [{ image: "...", type: "image" }] } }] } }
    if (!isVideoGeneration && pollData.output && typeof pollData.output === 'object') {
        const output = pollData.output as Record<string, unknown>;
        const choices = output.choices as Array<{ message?: { content?: Array<{ image?: string; type?: string }> } }> | undefined;
        
        if (!quiet) {
            log('[Wan 2.6 Image] 检查 output.choices:', {
                hasChoices: !!choices,
                choicesLength: choices?.length || 0,
                choicesSample: choices ? JSON.stringify(choices).substring(0, 500) : 'null',
            });
        }
        
        if (choices && Array.isArray(choices) && choices.length > 0) {
            // 遍历所有 choices，提取其中的图片 URL
            for (let i = 0; i < choices.length; i++) {
                const choice = choices[i];
                log(`[Wan 2.6 Image] 处理 choice[${i}]:`, {
                    hasMessage: !!choice.message,
                    hasContent: !!choice.message?.content,
                    contentLength: choice.message?.content?.length || 0,
                    contentSample: choice.message?.content ? JSON.stringify(choice.message.content).substring(0, 200) : 'null'
                });
                
                if (choice.message?.content && Array.isArray(choice.message.content)) {
                    for (const item of choice.message.content) {
                        if (item.type === 'image' && item.image) {
                            resultUrls.push(item.image);
                            log(`[Wan 2.6 Image] ✓ 提取到图片 ${resultUrls.length}:`, item.image.substring(0, 100));
                        }
                    }
                }
            }
            
            if (resultUrls.length > 0) {
                log('[Wan 2.6 Image] 从 output.choices[].message.content 提取到图片:', resultUrls.length, '张');
                log('[Wan 2.6 Image] 所有图片URL:', resultUrls);
                return resultUrls;
            }
        }
    }
    
    // 视频生成：提取视频URL
    if (isVideoGeneration) {
        // 【新增】Kling O1 特殊格式：data.task_result.videos[]
        // 注意：是 data.task_result，不是 data.data.task_result
        const dataObj = pollData.data as Record<string, unknown> | undefined;
        const taskResult = dataObj?.task_result as Record<string, unknown> | undefined;
        const videos = taskResult?.videos as Array<{ url?: string; id?: string; duration?: string }> | undefined;
        
        if (videos && Array.isArray(videos) && videos.length > 0) {
            // Kling O1 格式：提取 videos 数组中的 url
            resultUrls = videos.map(v => v.url).filter(Boolean) as string[];
            log('[Kling O1] 从 data.task_result.videos 提取到视频:', resultUrls.length, '个');
            return resultUrls;
        }
        
        // 【MJ Video】专用格式：返回4个视频URL
        // MJ Video 返回格式类似 MJ 图片，可能在 videos 数组或 videoUrls 字段
        const mjVideos = pollData.videos as Array<{ url?: string }> | string[] | undefined;
        const mjVideoUrls = pollData.videoUrls as Array<{ url?: string }> | string[] | undefined;
        
        if (mjVideos && Array.isArray(mjVideos) && mjVideos.length > 0) {
            resultUrls = mjVideos.map(v => typeof v === 'string' ? v : v.url).filter(Boolean) as string[];
            log('[MJ Video] 从 videos 数组提取到视频:', resultUrls.length, '个');
            return resultUrls;
        }
        
        if (mjVideoUrls && Array.isArray(mjVideoUrls) && mjVideoUrls.length > 0) {
            // 处理可能是对象数组或字符串数组的情况
            resultUrls = mjVideoUrls.map(v => typeof v === 'string' ? v : (v as { url?: string })?.url).filter(Boolean) as string[];
            log('[MJ Video] 从 videoUrls 数组提取到视频:', resultUrls.length, '个');
            return resultUrls;
        }
        
        // MJ Video 单个视频 URL（类似 imageUrl）
        const mjVideoUrl = pollData.videoUrl as string | undefined;
        if (mjVideoUrl) {
            resultUrls = [mjVideoUrl];
            log('[MJ Video] 从 videoUrl 提取到单个视频:', mjVideoUrl);
            return resultUrls;
        }
        
        // 通用视频格式
        // xAI / Grok 1.5：{ video: { url, duration } }
        const nestedVideo = pollData.video;
        if (nestedVideo && typeof nestedVideo === 'object' && !Array.isArray(nestedVideo)) {
            const nestedUrl = (nestedVideo as { url?: unknown }).url;
            if (typeof nestedUrl === 'string' && nestedUrl.trim()) {
                resultUrls = [nestedUrl.trim()];
                log('[xAI Video] 从 video.url 提取到视频:', resultUrls[0]);
                return resultUrls;
            }
        }

        const videoUrl = (pollData.data as Record<string, unknown>)?.output || pollData.output ||
            (pollData.data as Record<string, unknown>)?.video_url || pollData.video_url ||
            (pollData.data as Record<string, unknown>)?.videoUrl || pollData.videoUrl ||
            (pollData.data as Record<string, unknown>)?.url || pollData.url ||
            ((pollData.data as Record<string, unknown>)?.data as Record<string, unknown>)?.output || 
            ((pollData.data as Record<string, unknown>)?.data as Record<string, unknown>)?.video_url;
        
        if (videoUrl && typeof videoUrl === 'string') {
            resultUrls = [videoUrl];
            log('[Async Video] 提取到视频URL:', videoUrl);
        }
    }
    
    // MJ：优先 image_urls 四张独立分图（叠卡），不再用四宫格整图 imageUrl
    if (!isVideoGeneration && isMidjourney) {
        const mjUrls = resolveMjResultImageUrls(pollData);
        if (mjUrls.length > 0) {
            resultUrls = mjUrls;
            log('[extractResultUrls] 从 MJ image_urls/imageUrl 提取到图片:', resultUrls.length, '张');
            return resultUrls;
        }
    }
    
    // 如果MJ已经提取到了imageUrl，跳过其他提取方式
    if (resultUrls.length === 0) {
        const data = pollData.data as Record<string, unknown> | undefined;
        // 方式0：Soon Midjourney-v9 等返回 data.urls / urls（全部成图 URL；data.url 仅首图）
        const directUrls = parseMjImageUrlList(data?.urls ?? pollData.urls);
        if (directUrls.length > 0) {
            resultUrls = directUrls;
            log('[Async Image] 从 data.urls/urls 提取到图片:', resultUrls.length, '张');
        }
        // 方式1：data.data.data（嵌套格式，最常见）
        else if (data?.data && Array.isArray(data.data) && data.data.length > 0) {
            resultUrls = data.data
                .map((item: { url?: string } | string) =>
                    typeof item === 'string' ? item.trim() : String(item?.url || '').trim()
                )
                .filter(Boolean) as string[];
            log('[Async Image] 从 data.data 提取到图片:', resultUrls.length, '张');
        }
        // 方式1b：data.data.data（三层嵌套，部分同步转异步网关）
        else if (data?.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
            const inner = (data.data as Record<string, unknown>).data;
            if (Array.isArray(inner) && inner.length > 0) {
                resultUrls = inner
                    .map((item: { url?: string } | string) =>
                        typeof item === 'string' ? item.trim() : String(item?.url || '').trim()
                    )
                    .filter(Boolean) as string[];
                log('[Async Image] 从 data.data.data 提取到图片:', resultUrls.length, '张');
            }
        }
        // 方式2：data.data.images
        else if (data?.images && Array.isArray(data.images) && data.images.length > 0) {
            resultUrls = (data.images as Array<{ url?: string } | string>).map((item) => typeof item === 'string' ? item : item.url).filter(Boolean) as string[];
            log('[Async Image] 从 data.data.images 提取到图片:', resultUrls.length, '张');
        }
        // 方式3：data.images
        else if (pollData.images && Array.isArray(pollData.images) && pollData.images.length > 0) {
            resultUrls = (pollData.images as Array<{ url?: string } | string>).map((item) => typeof item === 'string' ? item : item.url).filter(Boolean) as string[];
            log('[Async Image] 从 data.images 提取到图片:', resultUrls.length, '张');
        }
        // 方式4：data.data（标准OpenAI格式，支持 url 和 b64_json）
        else if (pollData.data && Array.isArray(pollData.data) && pollData.data.length > 0) {
            const dataItems = pollData.data as Array<{
                url?: string;
                b64_json?: string;
                base64?: string;
                image_base64?: string;
                img_base64?: string;
                imageData?: string;
            }>;
            resultUrls = dataItems.map((item) => {
                // 优先非空 base64（透明 PNG 需保留 Alpha）；url 为空串的 b64 时再回退
                const rawB64 =
                    item.b64_json ||
                    item.image_base64 ||
                    item.img_base64 ||
                    item.base64 ||
                    item.imageData;
                if (typeof rawB64 === 'string' && rawB64.trim()) {
                    log('[Async Image] ✓ 检测到 base64 图片数据，转换为 data URL');
                    return normalizeB64JsonFieldToDataUrl(rawB64);
                }
                if (item.url) {
                    return item.url;
                }
                return null;
            }).filter(Boolean) as string[];
            log('[Async Image] 从 data.data 提取到图片:', resultUrls.length, '张');
        }
    }
    
    // 方式5：深度搜索（备用方案）
    if (resultUrls.length === 0) {
        log('[extractResultUrls] 常规方式未找到图片，尝试递归收集 URL...');
        resultUrls = extractResultUrlsDeep(pollData, isVideoGeneration);
    }

    if (resultUrls.length === 0) {
        log('[extractResultUrls] 递归收集未找到图片，尝试旧版深度搜索...');
        const foundUrl = deepSearchForUrl(pollData, 0, isVideoGeneration);
        if (foundUrl) {
            resultUrls = [foundUrl];
            log('[extractResultUrls] 深度搜索找到图片URL:', foundUrl);
        } else if (!quiet) {
            warn('[extractResultUrls] 深度搜索也未找到图片，响应数据:', JSON.stringify(pollData).substring(0, 500));
        }
    }
    
    log('[extractResultUrls] Final result:', resultUrls);
    return resultUrls;
};

/** Comfly / sync-task 等网关：任务仍在队列或执行中，不可因根级 success/code 误判为已完成 */
export const POLL_TASK_PENDING_STATUSES = new Set([
    'NOT_START',
    'NOT_STARTED',
    'NOTSTART',
    'PENDING',
    'QUEUED',
    'QUEUE',
    'IN_QUEUE',
    'INQUEUE',
    'RUNNING',
    'PROCESSING',
    'IN_PROGRESS',
    'INPROGRESS',
    'SUBMITTED',
    'WAITING',
    'STARTING',
    'EXECUTING',
    '未启动',
    '进行中',
    '排队',
    '等待',
    '处理中',
]);

export const isPollTaskPendingStatus = (status: string): boolean => {
    const s = String(status || '').trim().toUpperCase();
    if (!s) return false;
    if (POLL_TASK_PENDING_STATUSES.has(s)) return true;
    if (s.startsWith('NOT_') && s.includes('START')) return true;
    if (s.includes('PENDING') || s.includes('RUNNING') || s.includes('PROCESSING')) return true;
    return false;
};

const readPollRawStatus = (pollData: Record<string, unknown>): string => {
    const data = pollData.data as Record<string, unknown> | undefined;
    const rawStatus =
        data?.task_status ||
        data?.taskStatus ||
        data?.task_state ||
        data?.taskState ||
        data?.status ||
        data?.state ||
        (data as Record<string, unknown> | undefined)?.stutus ||
        pollData.status ||
        pollData.task_status ||
        pollData.taskStatus ||
        pollData.task_state ||
        pollData.taskState ||
        pollData.state ||
        (pollData as Record<string, unknown>).stutus ||
        '';
    return String(rawStatus).trim().toUpperCase();
};

/** 轮询终态失败（Comfly sync-task / 通用网关） */
export const POLL_TASK_FAILURE_STATUSES = new Set([
    'FAILED',
    'FAILURE',
    'FAIL',
    'ERROR',
    'EXPIRED',
    'CANCELLED',
    'CANCELED',
    'TIMEOUT',
    'TIMED_OUT',
    'TIMEDOUT',
    'ABORTED',
    'ABORT',
    '失败',
    '超时',
    '已取消',
    '取消',
]);

const POLL_FAILURE_HINT_RE =
    /task timeout|timed?\s*out|timeout|失败|生成失败|fail(ed|ure)?|error|cancelled|canceled|abort/i;

const POLL_FAILURE_CODES = new Set([
    'fail',
    'failed',
    'failure',
    'error',
    'timeout',
    'cancelled',
    'canceled',
]);

export const isPollTaskTerminalFailureStatus = (status: string): boolean => {
    const raw = String(status || '').trim();
    if (!raw) return false;
    const upper = raw.toUpperCase();
    if (POLL_TASK_FAILURE_STATUSES.has(upper) || POLL_TASK_FAILURE_STATUSES.has(raw)) return true;
    if (upper.includes('FAIL') || upper.includes('ERROR') || upper.includes('TIMEOUT') || upper.includes('CANCEL')) {
        return true;
    }
    return /失败|超时|取消/.test(raw);
};

/** 从 poll 体读取失败说明（message / fail_reason / error 等） */
export const readPollFailureHint = (pollData: Record<string, unknown>): string => {
    const data = pollData.data as Record<string, unknown> | undefined;
    const candidates: unknown[] = [
        pollData.failReason,
        pollData.fail_reason,
        pollData.reason,
        pollData.description,
        pollData.detail,
        data?.failReason,
        data?.fail_reason,
        data?.reason,
        data?.description,
        data?.detail,
        pollData.message,
        pollData.error,
        pollData.msg,
        data?.message,
        data?.error,
        data?.msg,
    ];
    for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
        if (candidate && typeof candidate === 'object') {
            const msg = (candidate as { message?: unknown }).message;
            if (typeof msg === 'string' && msg.trim()) return msg.trim();
        }
    }
    return '';
};

const isPollRootFailureCode = (pollData: Record<string, unknown>): boolean => {
    const rootCode = String(pollData.code ?? '').trim().toLowerCase();
    if (POLL_FAILURE_CODES.has(rootCode)) return true;
    const data = pollData.data as Record<string, unknown> | undefined;
    const nestedCode = String(data?.code ?? '').trim().toLowerCase();
    return POLL_FAILURE_CODES.has(nestedCode);
};

/** 是否应终止轮询并展示失败（含 status 仍为 NOT_START 但 message=task timeout 的 Comfly 场景） */
export const isPollTaskFailed = (pollData: Record<string, unknown>): boolean => {
    const rawStatus = readPollRawStatus(pollData);
    if (rawStatus && isPollTaskTerminalFailureStatus(rawStatus)) return true;

    const hint = readPollFailureHint(pollData);
    const data = pollData.data as Record<string, unknown> | undefined;
    // 明确的成功信号优先于 hint：后端成功但 message/detail 含 error/fail/timeout 等字样
    // （如 "0 errors"、"no timeout"）时不得被判失败，避免「后端成功但节点灰图失败」。
    const explicitSuccessSignal =
        pollData.success === true ||
        data?.success === true ||
        (typeof pollData.code === 'number' && pollData.code === 0) ||
        (typeof data?.code === 'number' && data.code === 0) ||
        (rawStatus && isTerminalSuccessStatus(rawStatus));
    if (hint && POLL_FAILURE_HINT_RE.test(hint) && !explicitSuccessSignal) return true;

    const pendingRemoteExtract =
        isRemoteImageExtractError(hint) &&
        (!rawStatus || isPollTaskPendingStatus(rawStatus)) &&
        !isPollTaskTerminalFailureStatus(rawStatus || '');

    if (pollData.success === false) {
        if (pendingRemoteExtract) {
            /* 多窗口并发时网关可能先报拉图失败，任务仍在排队，继续轮询 */
        } else if (hint) return true;
        else if (rawStatus && !isPollTaskPendingStatus(rawStatus)) return true;
    }

    if (data?.success === false && !pendingRemoteExtract && (hint || (rawStatus && !isPollTaskPendingStatus(rawStatus)))) {
        return true;
    }

    if (isPollRootFailureCode(pollData)) return true;

    // sync-task 已结束（finish_time>0）但无 data：后台失败或未产出。
    // 但若已携带明确成功信号（success:true / code:0 / 已识别成功状态串），不得误判为失败。
    const platform = String(pollData.platform ?? '').toLowerCase();
    const action = String(pollData.action ?? '').toLowerCase();
    const isSyncTask = platform.includes('sync') || action.includes('sync');
    const finishTime = Number(
        pollData.finish_time ??
            pollData.finishTime ??
            data?.finish_time ??
            data?.finishTime ??
            0
    );
    if (isSyncTask && finishTime > 0 && pollData.data == null) {
        const explicitSuccess =
            pollData.success === true ||
            data?.success === true ||
            (typeof pollData.code === 'number' && pollData.code === 0) ||
            (typeof data?.code === 'number' && data.code === 0) ||
            (rawStatus && isTerminalSuccessStatus(rawStatus));
        if (!explicitSuccess) return true;
    }

    return false;
};

/** sync-task / image-sync：data 仍为空且 finish_time=0 时视为仍在执行 */
export const isPollResponseStillInFlight = (pollData: Record<string, unknown>, status: string): boolean => {
    if (isPollTaskFailed(pollData)) return false;
    if (isPollTaskTerminalFailureStatus(status)) return false;
    if (isPollTaskPendingStatus(status)) return true;
    const data = pollData.data as Record<string, unknown> | undefined;
    const platform = String(pollData.platform ?? '').toLowerCase();
    const action = String(pollData.action ?? '').toLowerCase();
    const isSyncTask = platform.includes('sync') || action.includes('sync');
    if (!isSyncTask) return false;
    const finishTime = Number(
        pollData.finish_time ??
            pollData.finishTime ??
            data?.finish_time ??
            data?.finishTime ??
            0
    );
    return pollData.data == null && finishTime <= 0;
};

const pollResultItemHasMedia = (value: unknown): boolean => {
    if (typeof value === 'string') {
        const text = value.trim();
        return /^https?:\/\//i.test(text) || text.startsWith('data:');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const item = value as Record<string, unknown>;
    return [item.url, item.image, item.video_url, item.videoUrl, item.output, item.b64_json]
        .some((candidate) => typeof candidate === 'string' && String(candidate).trim().length > 0);
};

/**
 * 后端可能先把 progress 写成 100，再把 status 从 RUNNING 收敛为 SUCCESS。
 * 只有明确的结果容器内已经出现媒体时，才允许 100% 覆盖滞后的 pending 状态。
 */
const hasExplicitCompletedPollPayload = (pollData: Record<string, unknown>): boolean => {
    const data = pollData.data && typeof pollData.data === 'object' && !Array.isArray(pollData.data)
        ? pollData.data as Record<string, unknown>
        : undefined;
    const nestedData = data?.data && typeof data.data === 'object' && !Array.isArray(data.data)
        ? data.data as Record<string, unknown>
        : undefined;
    const arrays = [
        Array.isArray(pollData.data) ? pollData.data : undefined,
        Array.isArray(data?.data) ? data?.data : undefined,
        Array.isArray(nestedData?.data) ? nestedData?.data : undefined,
        Array.isArray(data?.images) ? data?.images : undefined,
        Array.isArray(pollData.images) ? pollData.images : undefined,
    ];
    if (arrays.some((items) => items?.some(pollResultItemHasMedia))) return true;

    if (extractMjSplitImageUrls(pollData).length > 0) return true;

    return [
        pollData.imageUrl,
        pollData.image_url,
        pollData.videoUrl,
        pollData.video_url,
        data?.url,
        data?.imageUrl,
        data?.image_url,
        data?.videoUrl,
        data?.video_url,
    ].some((candidate) => typeof candidate === 'string' && String(candidate).trim().length > 0);
};

// 解析状态
export const parseStatus = (pollData: Record<string, unknown>): string => {
    const data = pollData.data as Record<string, unknown> | undefined;
    const rawStatus = readPollRawStatus(pollData);

    // 失败优先于 pending（避免 NOT_START + message: task timeout 无限轮询）
    if (isPollTaskFailed(pollData)) {
        if (rawStatus && isPollTaskTerminalFailureStatus(rawStatus)) return rawStatus;
        return 'FAILED';
    }

    const dataProgress = data?.progress;
    const rawProgress = pollData.progress ?? dataProgress;
    const progress = typeof rawProgress === 'string'
        ? Number.parseFloat(rawProgress.replace('%', ''))
        : Number(rawProgress);
    if (Number.isFinite(progress) && progress >= 100 && hasExplicitCompletedPollPayload(pollData)) {
        return 'SUCCESS';
    }

    // 显式 pending 状态优先于根级 success/code（避免 NOT_START + success:true 误判完成）
    if (rawStatus && isPollTaskPendingStatus(rawStatus)) {
        return rawStatus;
    }
    if (isPollResponseStillInFlight(pollData, rawStatus)) {
        return rawStatus || 'NOT_START';
    }

    // 【新增】Wan 2.6 Image 官方 API 格式：output.task_status
    if (pollData.output && typeof pollData.output === 'object') {
        const output = pollData.output as Record<string, unknown>;
        if (output.task_status) {
            const wanStatus = String(output.task_status).trim().toUpperCase();
            if (isPollTaskPendingStatus(wanStatus)) return wanStatus;
            return wanStatus;
        }
    }

    if (pollData.success === true) return 'SUCCESS';
    const rootCode = String(pollData.code ?? '').trim().toLowerCase();
    if (rootCode === 'success' || rootCode === 'succeeded' || rootCode === 'completed' || rootCode === 'done') {
        return 'SUCCESS';
    }
    // 部分网关成功体仅 `code: 0`（数字）且无 status/success 字段，须视为成功
    if (pollData.code === 0) return 'SUCCESS';

    if (data?.success === true) return 'SUCCESS';
    const nestedCode = String(data?.code ?? '').trim().toLowerCase();
    if (nestedCode === 'success' || nestedCode === 'succeeded' || nestedCode === 'completed' || nestedCode === 'done') {
        return 'SUCCESS';
    }
    if (data?.code === 0) return 'SUCCESS';

    return rawStatus;
};

export const isTerminalSuccessStatus = (status: string): boolean => {
    const s = String(status || '').trim().toUpperCase();
    return (
        s === 'COMPLETED' ||
        s === 'COMPLETE' ||
        s === 'SUCCESS' ||
        s === 'SUCCEEDED' ||
        s === 'SUCCESSFUL' ||
        s === 'SUCCEED' ||
        s === 'FINISHED' ||
        s === 'FINISH' ||
        s === 'DONE' ||
        s === 'OK' ||
        s === 'READY' ||
        s === 'CREATED' ||
        s === 'GENERATED' ||
        s === '100%' ||
        s === '成功' ||
        s === '已完成' ||
        s === '完成'
    );
};

// 解析进度（API 返回 0 时用 attempt 递推假进度，避免 `0 || fallback` 误判）
export const parseProgress = (pollData: Record<string, unknown>, attempt: number): number => {
    const data = pollData.data as Record<string, unknown> | undefined;
    const rawProgress = pollData.progress ?? data?.progress;
    const fallback = Math.min(10 + attempt * 2, 90);
    if (typeof rawProgress === 'string') {
        const parsed = parseInt(String(rawProgress).replace('%', ''), 10);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
    }
    if (typeof rawProgress === 'number' && Number.isFinite(rawProgress)) {
        return rawProgress > 0 ? rawProgress : fallback;
    }
    return fallback;
};

// 解析错误信息
export const parseErrorMessage = (pollData: Record<string, unknown>, status: string): string => {
    const hint = readPollFailureHint(pollData);
    if (hint) return generationHtmlErrorMessage(hint) ?? appendMediaUrlErrorHintIfNeeded(hint);
    return `任务失败: ${status}`;
};
