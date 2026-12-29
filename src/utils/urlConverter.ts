/**
 * URL Converter Utility
 * 
 * 独立的 URL 转换工具，用于将远程 URL、Blob URL 等转换为 Base64 DataURL
 * 可以在任何地方使用，不依赖 React hooks
 * 
 * 【导入优化】针对外部 URL 失效（404）的处理：
 * - 转换失败时可选返回占位符，避免保留无效 URL 导致图片反复加载失败
 * - 支持静默模式，减少控制台噪音
 */

// 进度回调类型
type ProgressCallback = (progress: number, status: string, type?: 'import' | 'export') => void;

/** 转换失败时的处理策略 */
export type UrlConvertFailedBehavior = 'keep' | 'placeholder';

/** 转换选项 */
export interface UrlConvertOptions {
    /** 失败时保留原 URL 还是返回占位符 */
    onFailedBehavior?: UrlConvertFailedBehavior;
    /** 是否静默失败（不输出 console.warn） */
    silentFail?: boolean;
    /** 【新增】需要保留原图不压缩的字段名（用于保存项目时保留原图供下载） */
    preserveOriginalFields?: string[];
    /** 【内部使用】当前正在处理的字段名（递归时传递） */
    _currentFieldName?: string;
    /** 单次 URL 转换超时毫秒数，默认 2500；4K/大图建议 30000，避免打包后超时导致 N/A */
    timeoutMs?: number;
    /** 全局 OSS：阿里云 OSS 的 https 不转 base64，原样写入项目 JSON */
    skipOssHttps?: boolean;
    /**
     * 【保存兜底】fetch 失败、即将写 N/A 占位前，先调用此回调尝试从「本地资源缓存目录」恢复原图。
     * 命中即返回 dataURL，否则返回 null/undefined。这样即使 blob: 死链 / OSS 网络抖动，
     * 只要本地缓存目录里还有这张图，项目里就不会被替换成 N/A。
     */
    localCacheFallback?: (failedUrl: string) => Promise<string | null | undefined>;
}

/** 项目管理保存时永不转成 base64 的字段（OSS 公网地址须原样保留） */
const PROJECT_SAVE_SKIP_CONVERT_KEYS = new Set([
    '_ossRemoteUrl',
    '_ossThumbnailUrl',
    'originalUrl',
]);

/**
 * 让出主线程：优先 `scheduler.yield`（Chromium 129+，微任务级开销），
 * 退回 `MessageChannel` 异步任务（约 0.1ms），最后才用 `setTimeout(0)`（约 4ms 钟摆）。
 * 项目导入/导出时一次操作可能让出几千次，开销差距可观。
 */
export const yieldToMain: () => Promise<void> = (() => {
    type SchedulerLike = { yield?: () => Promise<void> };
    const scheduler =
        typeof globalThis !== 'undefined'
            ? (globalThis as { scheduler?: SchedulerLike }).scheduler
            : undefined;
    if (scheduler && typeof scheduler.yield === 'function') {
        return () => scheduler.yield!();
    }
    if (typeof MessageChannel === 'function') {
        return () =>
            new Promise<void>((resolve) => {
                const ch = new MessageChannel();
                ch.port1.onmessage = () => {
                    ch.port1.close();
                    resolve();
                };
                ch.port2.postMessage(0);
            });
    }
    return () => new Promise<void>((resolve) => setTimeout(resolve, 0));
})();

/** 一个字符串是否需要被转换为 data: URL（与 convertUrlsToDataURLs / countUrls 的判定一致） */
function isConvertibleUrlString(s: string): boolean {
    if (s.length < 5) return false;
    const trimmed = s.trim();
    if (trimmed.startsWith('data:')) return false;
    return (
        trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('blob:') ||
        trimmed.startsWith('file://') ||
        // Windows 盘符
        /^[a-zA-Z]:[\\/]/.test(trimmed) ||
        // Unix 绝对路径 + 媒体后缀
        (trimmed.startsWith('/') &&
            /\.(jpg|jpeg|png|gif|webp|mp4|webm|mov|avi|mp3|wav|ogg|m4a|aac)$/i.test(trimmed))
    );
}

/**
 * 迭代式预扫描：是否存在任何「需要转 data URL 的字符串」。
 * 早期短路 + WeakSet 去环 + 显式栈，避开递归 / JSON.stringify / 全树 reduce 的开销。
 * 仅用于 convertUrlsToDataURLs 入口判定，结果保守（命中即返回 true）。
 */
export function hasConvertibleUrl(root: unknown, maxVisits = 200000): boolean {
    const stack: unknown[] = [root];
    const seen = new WeakSet<object>();
    let visits = 0;
    while (stack.length > 0 && visits < maxVisits) {
        visits++;
        const cur = stack.pop();
        if (cur == null) continue;
        const t = typeof cur;
        if (t === 'string') {
            if (isConvertibleUrlString(cur as string)) return true;
            continue;
        }
        if (t !== 'object') continue;
        const obj = cur as object;
        if (seen.has(obj)) continue;
        seen.add(obj);
        if (Array.isArray(obj)) {
            for (let i = 0; i < obj.length; i++) stack.push(obj[i]);
        } else {
            for (const k in obj) {
                if (Object.prototype.hasOwnProperty.call(obj, k)) {
                    stack.push((obj as Record<string, unknown>)[k]);
                }
            }
        }
    }
    return false;
}

// 占位符 SVG（资源不可用时的替代）- 使用 Latin1 字符避免 btoa 报错
const PLACEHOLDER_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">' +
    '<rect fill="#374151" width="100" height="100"/>' +
    '<text x="50" y="55" font-size="12" fill="#9ca3af" text-anchor="middle" font-family="sans-serif">N/A</text>' +
    '</svg>';
const PLACEHOLDER_DATAURL = 'data:image/svg+xml;base64,' + btoa(PLACEHOLDER_SVG);

/** 项目管理保存失败时写入的「不可用」占位图（连线缩略图勿当作有效图） */
export function isMediaUnavailablePlaceholderUrl(url: string | undefined): boolean {
    if (!url) return false;
    return url === PLACEHOLDER_DATAURL;
}

function isAliyunHostedUrl(url: string): boolean {
    try {
        const h = new URL(url).hostname.toLowerCase();
        return h.includes('aliyuncs.com');
    } catch {
        return /aliyuncs\.com/i.test(url);
    }
}

/**
 * 图片压缩函数（优化内存使用）
 */
const compressImage = (dataUrl: string, maxWidth = 2048, quality = 0.85): Promise<string> => {
    return new Promise((resolve) => {
        // 如果已经是压缩过的或者很小，直接返回
        if (dataUrl.startsWith('data:image/jpeg')) {
            // 检查大小，如果小于 500KB，可能不需要压缩
            const base64Length = dataUrl.length - dataUrl.indexOf(',') - 1;
            const sizeInMB = (base64Length * 3) / 4 / 1024 / 1024;
            if (sizeInMB < 0.5) {
                resolve(dataUrl);
                return;
            }
        }
        
        const img = new Image();
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d', { 
                    willReadFrequently: false,
                    alpha: false // 禁用透明通道，减少内存
                });
                if (!ctx) {
                    resolve(dataUrl);
                    return;
                }
                
                // 计算压缩后的尺寸
                let width = img.width;
                let height = img.height;
                if (width > maxWidth || height > maxWidth) {
                    const scale = maxWidth / Math.max(width, height);
                    width = Math.floor(width * scale);
                    height = Math.floor(height * scale);
                }
                
                canvas.width = width;
                canvas.height = height;
                
                // 绘制并压缩
                ctx.drawImage(img, 0, 0, width, height);
                // 使用JPEG格式压缩，减少文件大小
                const compressed = canvas.toDataURL('image/jpeg', quality);
                
                // 清理canvas，释放内存
                canvas.width = 0;
                canvas.height = 0;
                
                resolve(compressed);
            } catch (error) {
                console.warn('[compressImage] 压缩失败:', error);
                resolve(dataUrl);
            }
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
    });
};

/**
 * 将 URL 转换为 DataURL（带压缩和超时）
 * @param compress 是否压缩图片
 * @param failedList 失败 URL 列表
 * @param options 转换选项
 */
const urlToDataURL = async (
    url: string, 
    compress = true, 
    failedList?: string[],
    options?: UrlConvertOptions
): Promise<string> => {
    const onFailedBehavior = options?.onFailedBehavior ?? 'keep';
    const silentFail = options?.silentFail ?? false;
    const preserveOriginalFields = options?.preserveOriginalFields ?? [];
    const currentFieldName = options?._currentFieldName ?? '';
    const timeoutMs = options?.timeoutMs ?? 2500;
    
    // 【修复】检查当前字段是否需要保留原图（不压缩）
    const shouldPreserveOriginal = preserveOriginalFields.some(field => 
        currentFieldName === field || 
        currentFieldName.endsWith(`_${field}`) || 
        currentFieldName.includes(`[${field}]`)
    );
    
    // 如果需要保留原图，则不压缩
    const actualCompress = compress && !shouldPreserveOriginal;
    
    if (shouldPreserveOriginal && currentFieldName) {
        console.log(`[urlToDataURL] 保留原图不压缩，字段: ${currentFieldName}`);
    }

    if (options?.skipOssHttps && isAliyunHostedUrl(url)) {
        return url;
    }

    if (!url || url.startsWith('data:')) {
        // 如果是 DataURL 且是图片，尝试压缩（除非需要保留原图）
        if (actualCompress && url.startsWith('data:image/') && !url.startsWith('data:image/jpeg')) {
            try {
                return await compressImage(url);
            } catch {
                return url;
            }
        }
        return url;
    }

    // 【优化】远程 URL 先查本地缓存；blob: 仍走内存 fetch（比读盘快）
    if (options?.localCacheFallback && !url.startsWith('blob:')) {
        try {
            const fromLocal = await options.localCacheFallback(url);
            if (typeof fromLocal === 'string' && fromLocal.startsWith('data:')) {
                return fromLocal;
            }
        } catch {
            /* 未命中，继续走 fetch */
        }
    }
    
    // 对于 blob: URL 或 http: URL，转换为DataURL
    try {
        // 超时控制，404 等错误会更快返回；4K/大图需更长超时（项目管理保存时传 30s）
        const timeoutPromise = new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('转换超时')), timeoutMs);
        });
        
        const fetchBlob = async (): Promise<Blob> => {
            const useTauri =
                typeof window !== 'undefined' &&
                ('__TAURI__' in window || '__TAURI_INTERNALS__' in window) &&
                (url.startsWith('https://') || url.startsWith('http://'));
            if (useTauri && isAliyunHostedUrl(url)) {
                try {
                    const { downloadWithFallback } = await import('./tauriDownloader');
                    return await downloadWithFallback(url, Math.max(timeoutMs, 30000));
                } catch {
                    /* 降级浏览器 fetch */
                }
            }
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            return response.blob();
        };

        const fetchPromise = fetchBlob().then(blob => {
            return new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => {
                    const dataUrl = reader.result as string;
                    // 如果是图片且需要压缩（且不需要保留原图），进行压缩
                    if (actualCompress && dataUrl.startsWith('data:image/')) {
                        compressImage(dataUrl).then(compressed => {
                            resolve(compressed);
                        }).catch(() => resolve(dataUrl));
                    } else {
                        resolve(dataUrl);
                    }
                };
                reader.onerror = () => reject(new Error('FileReader 失败'));
                reader.readAsDataURL(blob);
            });
        });
        
        const result = await Promise.race([fetchPromise, timeoutPromise]);
        return result;
    } catch (error) {
        if (!silentFail) {
            console.warn('[urlToDataURL] 转换失败:', url.substring(0, 60) + '...', error);
        }
        if (failedList) {
            failedList.push(url);
        }
        // blob 失效时再查本地缓存；http 已在 fetch 前查过
        if (options?.localCacheFallback) {
            try {
                const fromLocal = await options.localCacheFallback(url);
                if (typeof fromLocal === 'string' && fromLocal.startsWith('data:')) {
                    return fromLocal;
                }
            } catch {
                /* ignore，继续走 placeholder/keep */
            }
        }
        // 导入/显示场景：返回占位符，避免无效 URL 导致图片反复加载失败
        if (onFailedBehavior === 'placeholder') {
            return PLACEHOLDER_DATAURL;
        }
        return url;
    }
};

/**
 * 递归转换对象中的所有 URL 字段为 DataURL（优化内存使用）
 * @param options.onFailedBehavior 失败时 'keep' 保留原URL / 'placeholder' 返回占位符（推荐用于导入场景）
 * @param options.silentFail 是否静默失败，减少控制台噪音
 * @param options.preserveOriginalFields 需要保留原图不压缩的字段名列表
 */
export const convertUrlsToDataURLs = async (
    obj: unknown, 
    depth = 0,
    onProgress?: ProgressCallback,
    totalItems = { count: 0, current: 0 },
    failedList?: string[],
    options?: UrlConvertOptions
): Promise<unknown> => {
    if (depth > 10) return obj; // 防止无限递归

    if (obj === null || obj === undefined) return obj;

    // 顶层快速预扫描：项目里完全没有「需要转换的 URL」时直接返回，省掉整树深拷贝 + 千百次让出主线程。
    // 本地缓存模式下大多数节点已经被 resolveLocalCacheMediaBeforeProjectSave 落成 data: 或本地路径，
    // 这一刀通常能让保存少跑几秒。
    if (depth === 0 && !hasConvertibleUrl(obj)) {
        return obj;
    }
    
    // 如果是字符串且看起来像 URL 或文件路径
    if (typeof obj === 'string') {
        const trimmed = obj.trim();
        
        // 检查是否是需要转换的 URL 或路径
        const needsConversion = 
            trimmed.startsWith('http://') || 
            trimmed.startsWith('https://') || 
            trimmed.startsWith('blob:') ||
            // Windows 文件路径 (C:\ or C:/)
            trimmed.match(/^[a-zA-Z]:[\\\/]/) ||
            // file:// 协议 (跨平台)
            trimmed.startsWith('file:///') ||
            trimmed.startsWith('file://') ||
            // Unix/Mac 绝对路径 (以/开头且有文件扩展名)
            (trimmed.startsWith('/') && trimmed.match(/\.(jpg|jpeg|png|gif|webp|mp4|webm|mov|avi|mp3|wav|ogg|m4a|aac)$/i));
        
        if (needsConversion && !trimmed.startsWith('data:')) {
            totalItems.current++;
            if (onProgress && totalItems.count > 0) {
                onProgress((totalItems.current / totalItems.count) * 100, `正在转换 ${totalItems.current}/${totalItems.count}`, 'export');
            }
            const result = await urlToDataURL(trimmed, true, failedList, options);
            return result;
        }
        return obj;
    }
    
    // 如果是数组 - 【优化】提高批次大小加快保存速度
    if (Array.isArray(obj)) {
        const result: unknown[] = [];
        const ARRAY_BATCH_SIZE = 20;
        const currentFieldName = options?._currentFieldName ?? '';
        
        for (let i = 0; i < obj.length; i += ARRAY_BATCH_SIZE) {
            const batch = obj.slice(i, i + ARRAY_BATCH_SIZE);
            const convertedBatch = await Promise.all(
                batch.map((item, idx) => {
                    // 【修复】传递数组字段名，用于判断是否需要保留原图
                    const itemOptions = { ...options, _currentFieldName: currentFieldName };
                    return convertUrlsToDataURLs(item, depth + 1, onProgress, totalItems, failedList, itemOptions);
                })
            );
            result.push(...convertedBatch);
            
            // 【优化】每4批让出一次（减少让出频率）
            if (i % (ARRAY_BATCH_SIZE * 4) === 0 && i > 0) {
                await yieldToMain();
            }
        }
        
        return result;
    }
    
    // 如果是对象 - 【优化】提高批次大小加快保存速度
    if (typeof obj === 'object') {
        const result: Record<string, unknown> = {};
        const entries = Object.entries(obj);
        
        // 分批转换所有字段
        const OBJECT_BATCH_SIZE = 30;
        for (let i = 0; i < entries.length; i += OBJECT_BATCH_SIZE) {
            const batch = entries.slice(i, i + OBJECT_BATCH_SIZE);
            const convertedBatch = await Promise.all(
                batch.map(async ([key, value]) => {
                    if (
                        PROJECT_SAVE_SKIP_CONVERT_KEYS.has(key) &&
                        typeof value === 'string' &&
                        (value.startsWith('https://') || value.startsWith('http://')) &&
                        isAliyunHostedUrl(value)
                    ) {
                        return [key, value] as [string, unknown];
                    }
                    const fieldOptions = { ...options, _currentFieldName: key };
                    const convertedValue = await convertUrlsToDataURLs(
                        value,
                        depth + 1,
                        onProgress,
                        totalItems,
                        failedList,
                        fieldOptions
                    );
                    return [key, convertedValue] as [string, unknown];
                })
            );
            
            convertedBatch.forEach(([key, value]) => {
                result[key] = value;
            });
            
            // 【优化】每4批让出一次（减少让出频率）
            if (i % (OBJECT_BATCH_SIZE * 4) === 0 && i > 0) {
                await yieldToMain();
            }
        }
        
        return result;
    }
    
    return obj;
};

/**
 * 统计需要转换的 URL 数量
 * 改为迭代式 + WeakSet 去环，避免大项目上递归 reduce 的栈深与无效遍历开销。
 */
export const countUrls = (obj: unknown): number => {
    let count = 0;
    const stack: unknown[] = [obj];
    const seen = new WeakSet<object>();
    let visits = 0;
    const MAX_VISITS = 200000;
    while (stack.length > 0 && visits < MAX_VISITS) {
        visits++;
        const cur = stack.pop();
        if (cur == null) continue;
        const t = typeof cur;
        if (t === 'string') {
            if (isConvertibleUrlString(cur as string)) count++;
            continue;
        }
        if (t !== 'object') continue;
        const o = cur as object;
        if (seen.has(o)) continue;
        seen.add(o);
        if (Array.isArray(o)) {
            for (let i = 0; i < o.length; i++) stack.push(o[i]);
        } else {
            for (const k in o) {
                if (Object.prototype.hasOwnProperty.call(o, k)) {
                    stack.push((o as Record<string, unknown>)[k]);
                }
            }
        }
    }
    return count;
};
