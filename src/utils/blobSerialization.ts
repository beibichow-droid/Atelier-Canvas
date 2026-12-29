/**
 * Blob 序列化中间件 - 优化版本
 * 
 * 解决 Blob URL 的持久化问题：
 * 1. Hydration: 加载时将 Base64 转换为 Blob URL（防止 V8 Heap 爆炸）
 * 2. Serialization: 保存时将 Blob URL 还原为 Base64（确保可移植性）
 * 
 * 【优化】
 * - 流式处理：分批转换，不阻塞主线程
 * - 缓存：避免重复转换
 * - 优先级：优先加载关键资源
 */

// 转换缓存（重要：绝不能用超长 Base64 作为 key，否则会把大字符串永久留在内存里）
// 这里使用短 hash 作为 key，并做 LRU 上限，避免节点多时内存持续攀升。
type CacheKey = string;
const conversionCache = new Map<CacheKey, string>(); // LRU: newest at end
const conversionInProgress = new Map<CacheKey, Promise<string>>();

const MAX_CONVERSION_CACHE_ENTRIES = 300;
/**
 * 转换缓存字节预算：仅条数上限时，多条大 base64（如 chat 内联图）可各占几十 MB，
 * 300 条 × 数 MB 会把 JS 堆顶到 GB 级（堆快照里 67MB 的 ExternalStringData 即此类）。
 * 超预算逐出最旧项（LRU），优先保留短值。
 */
const MAX_CONVERSION_CACHE_BYTES = 32 * 1024 * 1024;
let conversionCacheBytes = 0;

function touchCacheKey(key: CacheKey) {
    const val = conversionCache.get(key);
    if (val === undefined) return;
    conversionCache.delete(key);
    conversionCache.set(key, val);
}

function evictOneConversionCacheEntry(): void {
    for (const key of conversionCache.keys()) {
        const evicted = conversionCache.get(key);
        conversionCache.delete(key);
        if (evicted) conversionCacheBytes -= evicted.length * 2;
        if (evicted?.startsWith('blob:')) {
            void import('./localObjectUrlRegistry').then(({ isManagedLocalObjectUrl }) => {
                if (!isManagedLocalObjectUrl(evicted)) URL.revokeObjectURL(evicted);
            });
        }
        return;
    }
}

function setCacheLRU(key: CacheKey, value: string) {
    if (conversionCache.has(key)) {
        const prev = conversionCache.get(key);
        if (prev !== undefined) conversionCacheBytes -= prev.length * 2;
        conversionCache.delete(key);
    }
    // 单条超过预算一半、或巨型 data URL：不进缓存（转换结果仍返回给调用方）
    if (value.length * 2 > MAX_CONVERSION_CACHE_BYTES / 2) {
        return;
    }
    if (value.startsWith('data:') && value.length > 96 * 1024) {
        return;
    }
    conversionCache.set(key, value);
    conversionCacheBytes += value.length * 2;
    while (
        conversionCache.size > MAX_CONVERSION_CACHE_ENTRIES ||
        conversionCacheBytes > MAX_CONVERSION_CACHE_BYTES
    ) {
        if (conversionCache.size === 0) break;
        evictOneConversionCacheEntry();
    }
}

export function clearBlobSerializationCache(): void {
    for (const value of conversionCache.values()) {
        if (value.startsWith('blob:')) {
            void import('./localObjectUrlRegistry').then(({ isManagedLocalObjectUrl }) => {
                if (!isManagedLocalObjectUrl(value)) URL.revokeObjectURL(value);
            });
        }
    }
    conversionCache.clear();
    conversionInProgress.clear();
    conversionCacheBytes = 0;
    clearSyncBlobUrlCache();
}

// 非加密 hash：避免缓存 key 引用原始大字符串
function fnv1a32(str: string): number {
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        // hash *= 16777619 (FNV prime) with 32-bit overflow
        hash = (hash + (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)) >>> 0;
    }
    return hash >>> 0;
}

function makeBase64CacheKey(base64: string): CacheKey {
    // 仅做少量规范化，避免同一内容多 key
    const trimmed = base64.trim();
    const h = fnv1a32(trimmed);
    return `b64:${trimmed.length}:${h.toString(16)}`;
}

function makeUrlCacheKey(url: string): CacheKey {
    const trimmed = url.trim();
    const h = fnv1a32(trimmed);
    return `url:${trimmed.length}:${h.toString(16)}`;
}

/**
 * 检测字符串是否为 Base64 图片/视频数据
 */
function isBase64Media(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    return value.startsWith('data:image/') || 
           value.startsWith('data:video/') || 
           value.startsWith('data:audio/');
}

/**
 * 检测字符串是否为 Blob URL
 */
function isBlobUrl(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    return value.startsWith('blob:');
}

/**
 * 检测字符串是否为需要转换的图片URL（包括blob URL和远程URL）
 */
function needsImageConversion(value: unknown): boolean {
    if (typeof value !== 'string') return false;
    // 如果是 data URL，不需要转换
    if (value.startsWith('data:')) return false;
    // 如果是 blob URL，需要转换
    if (value.startsWith('blob:')) return true;
    // 如果是 http/https URL，也需要转换为 base64（确保离线可用）
    if (value.startsWith('http://') || value.startsWith('https://')) return true;
    return false;
}

/** Chrome/WebView2 对 data URL 在 img src 中有 ~2MB 限制，超出会 net::ERR_INVALID_URL */
const DATA_URL_IMG_LIMIT = 2 * 1024 * 1024;

/**
 * 从 data URL 提取实际 base64（处理双重前缀：data:image/png;base64,data:image/png;base64,xxx）
 */
function extractBase64FromDataUrl(dataUrl: string): { mime: string; base64: string } | null {
    if (!dataUrl?.startsWith('data:')) return null;
    const lastMarker = dataUrl.lastIndexOf(';base64,');
    if (lastMarker === -1) return null;
    const header = dataUrl.slice(0, dataUrl.indexOf(','));
    const mime = (header.match(/:(.*?);/)?.[1] as string) || 'image/png';
    const base64 = dataUrl.slice(lastMarker + 8).replace(/\s/g, ''); // ';base64,'.length === 8
    return { mime, base64 };
}

/**
 * 规范化 data URL（去除双重前缀、非法字符），返回可用的 data URL
 */
export function normalizeDataUrl(url: string): string {
    if (!url?.startsWith('data:image')) return url;
    const extracted = extractBase64FromDataUrl(url);
    if (!extracted) return url;
    try {
        atob(extracted.base64); // 校验是否合法
        return `data:${extracted.mime};base64,${extracted.base64}`;
    } catch {
        return url;
    }
}

/**
 * 将超长 data URL 转为 blob URL，避免 img.src 触发 ERR_INVALID_URL
 * 使用 atob+Blob 转换，支持双重前缀（data:...;base64,data:...;base64,xxx）
 */
export function dataUrlToBlobUrlSync(dataUrl: string): string {
    if (!dataUrl?.startsWith('data:') || !dataUrl.includes(';base64,')) return dataUrl;
    try {
        const extracted = extractBase64FromDataUrl(dataUrl);
        if (!extracted) return dataUrl;
        const binary = atob(extracted.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: extracted.mime });
        return URL.createObjectURL(blob);
    } catch (e) {
        console.warn('[BlobSerialization] dataUrlToBlobUrlSync failed:', e);
        return dataUrl;
    }
}

/**
 * 【内存】getDisplaySafeImageUrlSync 的同步转换缓存。
 *
 * 该函数被渲染路径（InputImageNode / GlobalPerspectiveNodeInline / ImageCompareNodeInline /
 * inputImageLightbox 等）高频调用：同一份超大 data URL 每次调用都会新建一个 blob URL 且无人 revoke，
 * 节点内容/尺寸频繁变化时 blob 无限累积（长会话 JS 堆上涨来源之一）。
 *
 * 这里做组件级 LRU + 延迟 revoke：
 * - 同一 data URL 复用同一个 blob URL（不重复创建）；
 * - 超限逐出最旧项，并在「img 不再使用该 URL」后真正 revoke（带 DOM 检查的延迟回收）。
 */
const syncBlobUrlCache = new Map<string, string>();
const syncBlobUrlOrder: string[] = [];
const SYNC_BLOB_URL_CACHE_MAX = 48;
/** 待回收的 blob URL（可能仍在 DOM 渲染，需等 img 不再使用后才 revoke） */
const retiredSyncBlobUrls = new Set<string>();
let retiredSweepTimer: ReturnType<typeof setTimeout> | null = null;

function ensureRetiredSweep(): void {
    if (retiredSweepTimer !== null || retiredSyncBlobUrls.size === 0) return;
    retiredSweepTimer = setTimeout(() => {
        retiredSweepTimer = null;
        if (retiredSyncBlobUrls.size === 0) return;
        // 一次 DOM 扫描，找出仍被渲染的 URL（批量，避免每 URL 一次全量查询）
        const inDom = new Set<string>();
        try {
            if (typeof document !== 'undefined') {
                const imgs = document.querySelectorAll('img');
                for (let i = 0; i < imgs.length; i++) {
                    const s = imgs[i].src;
                    if (s.startsWith('blob:') && retiredSyncBlobUrls.has(s)) inDom.add(s);
                    const cs = imgs[i].currentSrc;
                    if (cs.startsWith('blob:') && retiredSyncBlobUrls.has(cs)) inDom.add(cs);
                }
            }
        } catch {
            /* ignore */
        }
        for (const url of [...retiredSyncBlobUrls]) {
            if (inDom.has(url)) continue;
            retiredSyncBlobUrls.delete(url);
            try {
                URL.revokeObjectURL(url);
            } catch {
                /* ignore */
            }
        }
        if (retiredSyncBlobUrls.size > 0) ensureRetiredSweep();
    }, 10_000);
}

function scheduleRetiredSyncBlobRevoke(url: string): void {
    if (!url.startsWith('blob:') || retiredSyncBlobUrls.has(url)) return;
    retiredSyncBlobUrls.add(url);
    ensureRetiredSweep();
}

function evictSyncBlobUrl(url: string): void {
    if (!url.startsWith('blob:')) return;
    scheduleRetiredSyncBlobRevoke(url);
}

function touchSyncBlobUrl(key: string): void {
    const idx = syncBlobUrlOrder.indexOf(key);
    if (idx > -1) syncBlobUrlOrder.splice(idx, 1);
    syncBlobUrlOrder.push(key);
}

/** 清空同步 blob 缓存（内存压力/切项目时调用） */
export function clearSyncBlobUrlCache(): void {
    for (const url of syncBlobUrlCache.values()) {
        evictSyncBlobUrl(url);
    }
    syncBlobUrlCache.clear();
    syncBlobUrlOrder.length = 0;
}
/**
 * 获取可安全用于 img src 的 URL：先规范化（去双重前缀），超 2MB 再转为 blob URL。
 * 带组件级 LRU 缓存 + 延迟 revoke，避免渲染路径反复创建无人释放的 blob URL。
 */
export function getDisplaySafeImageUrlSync(url: string): string {
    if (!url?.startsWith('data:image')) return url;
    const normalized = normalizeDataUrl(url);
    if (normalized.length <= DATA_URL_IMG_LIMIT) return normalized;

    const cacheKey = makeUrlCacheKey(normalized);
    const cached = syncBlobUrlCache.get(cacheKey);
    if (cached) {
        touchSyncBlobUrl(cacheKey);
        return cached;
    }

    const blobUrl = dataUrlToBlobUrlSync(normalized);
    if (!blobUrl.startsWith('blob:')) return blobUrl;

    syncBlobUrlCache.set(cacheKey, blobUrl);
    syncBlobUrlOrder.push(cacheKey);
    while (syncBlobUrlOrder.length > SYNC_BLOB_URL_CACHE_MAX) {
        const oldest = syncBlobUrlOrder.shift();
        if (oldest) {
            const evicted = syncBlobUrlCache.get(oldest);
            syncBlobUrlCache.delete(oldest);
            if (evicted) evictSyncBlobUrl(evicted);
        }
    }
    return blobUrl;
}

/**
 * 将 Base64 转换为 Blob URL（带缓存和去重）
 * 【导出】供导入流程直接使用，与项目管理一致，节点持 blob URL 而非 content_ref
 */
export async function base64ToBlobUrl(
    base64: string,
    createObjectURL?: (blob: Blob) => string,
): Promise<string> {
    const cacheKey = makeBase64CacheKey(base64);
    const owned = Boolean(createObjectURL);

    // 导入会话自建 URL，取消会 revoke；不得写入全局缓存，以免毒化项目打开。
    if (!owned) {
        const cached = conversionCache.get(cacheKey);
        if (cached) {
            touchCacheKey(cacheKey);
            return cached;
        }
        const inFlight = conversionInProgress.get(cacheKey);
        if (inFlight) return inFlight;
    }

    const conversionPromise = (async () => {
        try {
            // 【修复】data URI 格式校验：去除逗号后的空格，避免 net::ERR_INVALID_URL（如 data:text/html;base64, XXXXX）
            let sanitized = base64.trim();
            if (sanitized.startsWith('data:') && sanitized.includes(';base64,')) {
                sanitized = sanitized.replace(/;base64,\s+/, ';base64,');
            }
            const response = await fetch(sanitized);
            const blob = await response.blob();
            const blobUrl = createObjectURL ? createObjectURL(blob) : URL.createObjectURL(blob);
            if (!owned) {
                setCacheLRU(cacheKey, blobUrl);
                conversionInProgress.delete(cacheKey);
            }
            return blobUrl;
        } catch (error) {
            console.error('[Hydration] Failed to convert Base64 to Blob URL:', error);
            if (!owned) conversionInProgress.delete(cacheKey);
            return base64; // 失败时返回原值
        }
    })();

    if (!owned) conversionInProgress.set(cacheKey, conversionPromise);
    return conversionPromise;
}

/**
 * 将 Blob URL 转换为 Base64（带缓存和去重）
 */
async function blobUrlToBase64(blobUrl: string): Promise<string> {
    const cacheKey = makeUrlCacheKey(blobUrl);

    // 检查缓存
    const cached = conversionCache.get(cacheKey);
    if (cached) {
        touchCacheKey(cacheKey);
        return cached;
    }

    // 检查是否已在转换中（去重）
    const inFlight = conversionInProgress.get(cacheKey);
    if (inFlight) return inFlight;

    // 创建转换 Promise
    const conversionPromise = (async () => {
        try {
            // 如果是 http/https URL，也需要转换为 base64
            if (blobUrl.startsWith('http://') || blobUrl.startsWith('https://')) {
                const response = await fetch(blobUrl);
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                }
                const blob = await response.blob();
                
                const base64 = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => {
                        const result = reader.result as string;
                        resolve(result);
                    };
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                });

                // 缓存结果（LRU）
                setCacheLRU(cacheKey, base64);
                conversionInProgress.delete(cacheKey);
                return base64;
            }
            
            // 处理 blob URL
            const response = await fetch(blobUrl);
            const blob = await response.blob();
            
            const base64 = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => {
                    const result = reader.result as string;
                    resolve(result);
                };
                reader.onerror = reject;
                reader.readAsDataURL(blob);
            });

            // 缓存结果（LRU）
            setCacheLRU(cacheKey, base64);
            conversionInProgress.delete(cacheKey);
            return base64;
        } catch (error) {
            console.error('[Serialization] Failed to convert URL to Base64:', error);
            console.warn(`[Serialization] 保留原始URL: ${blobUrl.substring(0, 50)}...`);
            conversionInProgress.delete(cacheKey);
            return blobUrl;
        }
    })();

    conversionInProgress.set(cacheKey, conversionPromise);
    return conversionPromise;
}

/**
 * 深度遍历对象，将 Base64 转换为 Blob URL
 * 
 * @param data 项目数据
 * @param maxDepth 最大递归深度（防止栈溢出）
 * @returns 处理后的数据和统计信息
 */
export async function hydrateProjectData(
    data: any,
    maxDepth: number = 10,
    createObjectURL?: (blob: Blob) => string,
): Promise<{ data: any; stats: { converted: number; skipped: number; totalSize: number } }> {
    console.log('[Hydration] Starting Base64 → Blob URL conversion...');
    
    const stats = {
        converted: 0,
        skipped: 0,
        totalSize: 0
    };
    
    // 使用迭代方式处理，避免栈溢出
    const queue: Array<{ obj: any; key: string | number; parent: any; depth: number }> = [];
    
    // 初始化队列
    if (Array.isArray(data)) {
        data.forEach((item, index) => {
            queue.push({ obj: item, key: index, parent: data, depth: 0 });
        });
    } else if (typeof data === 'object' && data !== null) {
        Object.keys(data).forEach(key => {
            queue.push({ obj: data[key], key, parent: data, depth: 0 });
        });
    }
    
    // 批量处理队列
    const conversionPromises: Array<Promise<void>> = [];
    
    while (queue.length > 0) {
        const { obj, key, parent, depth } = queue.shift()!;
        
        // 检查深度限制
        if (depth > maxDepth) {
            stats.skipped++;
            continue;
        }
        
        // 处理当前值
        if (isBase64Media(obj)) {
            // 找到 Base64，转换为 Blob URL
            const base64 = obj as string;
            const size = base64.length;
            stats.totalSize += size;
            
            // 异步转换
            const promise = base64ToBlobUrl(base64, createObjectURL).then(blobUrl => {
                // 直接使用转换后的 Blob URL，不进行验证（验证会太慢）
                // 如果 Blob URL 无效，浏览器会在显示时自动处理
                parent[key] = blobUrl;
                stats.converted++;
                
                if (stats.converted % 10 === 0) {
                    console.log(`[Hydration] Converted ${stats.converted} images, saved ${(stats.totalSize / 1024 / 1024).toFixed(2)}MB`);
                }
            }).catch(error => {
                console.error(`[Hydration] Failed to convert Base64 at key "${key}":`, error);
                // 转换失败时保留原值（Base64），让组件自己处理
                parent[key] = base64;
                stats.skipped++;
            });
            
            conversionPromises.push(promise);
        } else if (Array.isArray(obj)) {
            // 递归处理数组
            obj.forEach((item, index) => {
                queue.push({ obj: item, key: index, parent: obj, depth: depth + 1 });
            });
        } else if (typeof obj === 'object' && obj !== null) {
            // 递归处理对象
            Object.keys(obj).forEach(childKey => {
                queue.push({ obj: obj[childKey], key: childKey, parent: obj, depth: depth + 1 });
            });
        }
    }
    
    // 等待所有转换完成
    await Promise.all(conversionPromises);
    
    console.log('[Hydration] Conversion complete:', {
        converted: stats.converted,
        skipped: stats.skipped,
        savedMemory: `${(stats.totalSize / 1024 / 1024).toFixed(2)}MB`
    });
    
    return { data, stats };
}

/**
 * 流式 Hydration - 分批处理大型项目
 * 
 * 优化大型项目（48MB+）的加载速度：
 * 1. 分批处理图片转换，不阻塞主线程
 * 2. 优先加载关键资源（节点内容）
 * 3. 后台加载非关键资源（历史记录）
 * 4. 实时更新进度
 */
export async function hydrateProjectDataStreaming(
    data: any,
    onProgress?: (progress: number, message: string) => void,
    maxDepth: number = 10,
    createObjectURL?: (blob: Blob) => string,
): Promise<{ data: any; stats: { converted: number; skipped: number; totalSize: number } }> {
    console.log('[StreamingHydration] Starting streaming Base64 → Blob URL conversion...');
    
    const stats = {
        converted: 0,
        skipped: 0,
        totalSize: 0
    };
    
    // 第一步：收集所有需要转换的 Base64 数据
    const base64Items: Array<{ obj: any; key: string | number; parent: any; priority: number }> = [];
    
    const collectBase64 = (obj: any, parent: any, key: string | number, depth: number, priority: number) => {
        if (depth > maxDepth) return;
        
        if (isBase64Media(obj)) {
            base64Items.push({ obj, key, parent, priority });
        } else if (Array.isArray(obj)) {
            obj.forEach((item, index) => {
                collectBase64(item, obj, index, depth + 1, priority);
            });
        } else if (typeof obj === 'object' && obj !== null) {
            Object.keys(obj).forEach(childKey => {
                // 优先级：nodes > connections > history > others
                let childPriority = priority;
                if (childKey === 'nodes') childPriority = 100;
                else if (childKey === 'connections') childPriority = 90;
                else if (childKey === 'history') childPriority = 50;
                
                collectBase64(obj[childKey], obj, childKey, depth + 1, childPriority);
            });
        }
    };
    
    // 收集所有 Base64 数据
    if (Array.isArray(data)) {
        data.forEach((item, index) => {
            collectBase64(item, data, index, 0, 50);
        });
    } else if (typeof data === 'object' && data !== null) {
        Object.keys(data).forEach(key => {
            let priority = 50;
            if (key === 'nodes') priority = 100;
            else if (key === 'connections') priority = 90;
            else if (key === 'history') priority = 50;
            
            collectBase64(data[key], data, key, 0, priority);
        });
    }
    
    console.log(`[StreamingHydration] Found ${base64Items.length} Base64 items to convert`);
    onProgress?.(5, `发现 ${base64Items.length} 个图片需要转换`);
    
    // 第二步：按优先级排序
    base64Items.sort((a, b) => b.priority - a.priority);
    
    // 第三步：分批处理
    const batchSize = 5; // 每批处理 5 个
    const totalBatches = Math.ceil(base64Items.length / batchSize);
    
    for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
        const start = batchIndex * batchSize;
        const end = Math.min(start + batchSize, base64Items.length);
        const batch = base64Items.slice(start, end);
        
        // 并行处理当前批次
        const batchPromises = batch.map(async ({ obj, key, parent }) => {
            try {
                const base64 = obj as string;
                const size = base64.length;
                stats.totalSize += size;
                
                const blobUrl = await base64ToBlobUrl(base64, createObjectURL);
                parent[key] = blobUrl;
                stats.converted++;
            } catch (error) {
                console.error(`[StreamingHydration] Failed to convert Base64:`, error);
                stats.skipped++;
            }
        });
        
        await Promise.all(batchPromises);
        
        // 更新进度
        const progress = Math.round((end / base64Items.length) * 100);
        onProgress?.(5 + progress * 0.9, `已转换 ${stats.converted}/${base64Items.length} 个图片`);
        
        // 让出主线程，允许 UI 更新
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    
    console.log('[StreamingHydration] Conversion complete:', {
        converted: stats.converted,
        skipped: stats.skipped,
        savedMemory: `${(stats.totalSize / 1024 / 1024).toFixed(2)}MB`
    });
    
    onProgress?.(95, '图片转换完成');
    
    return { data, stats };
}

/**
 * 深度遍历对象，将 Blob URL 还原为 Base64
 * 
 * @param data 项目数据
 * @param maxDepth 最大递归深度（防止栈溢出）
 * @returns 处理后的数据和统计信息
 */
export async function serializeProjectData(
    data: any,
    maxDepth: number = 10
): Promise<{ data: any; stats: { converted: number; skipped: number } }> {
    console.log('[Serialization] Starting Blob URL → Base64 conversion...');
    
    const stats = {
        converted: 0,
        skipped: 0
    };
    
    // 深拷贝数据，避免影响当前画布
    const clonedData = JSON.parse(JSON.stringify(data, (key, value) => {
        // 在序列化时保留 Blob URL（稍后处理）
        return value;
    }));
    
    // 使用迭代方式处理
    const queue: Array<{ obj: any; key: string | number; parent: any; depth: number }> = [];
    
    // 初始化队列
    if (Array.isArray(clonedData)) {
        clonedData.forEach((item, index) => {
            queue.push({ obj: item, key: index, parent: clonedData, depth: 0 });
        });
    } else if (typeof clonedData === 'object' && clonedData !== null) {
        Object.keys(clonedData).forEach(key => {
            queue.push({ obj: clonedData[key], key, parent: clonedData, depth: 0 });
        });
    }
    
    // 批量处理队列
    const conversionPromises: Array<Promise<void>> = [];
    
    while (queue.length > 0) {
        const { obj, key, parent, depth } = queue.shift()!;
        
        // 检查深度限制
        if (depth > maxDepth) {
            stats.skipped++;
            continue;
        }
        
        // 处理当前值
        if (isBlobUrl(obj)) {
            // 找到 Blob URL，转换为 Base64
            const blobUrl = obj as string;
            
            // 异步转换
            const promise = blobUrlToBase64(blobUrl).then(base64 => {
                parent[key] = base64;
                stats.converted++;
                
                if (stats.converted % 10 === 0) {
                    console.log(`[Serialization] Converted ${stats.converted} Blob URLs to Base64`);
                }
            }).catch(error => {
                console.error(`[Serialization] Failed to convert Blob URL at key "${key}":`, error);
                // 转换失败时保留原值，避免数据丢失
                stats.skipped++;
            });
            
            conversionPromises.push(promise);
        } else if (needsImageConversion(obj)) {
            // 处理远程URL（http/https），转换为 Base64 以确保离线可用
            const imageUrl = obj as string;
            
            // 异步转换
            const promise = blobUrlToBase64(imageUrl).then(base64 => {
                parent[key] = base64;
                stats.converted++;
                
                if (stats.converted % 10 === 0) {
                    console.log(`[Serialization] Converted ${stats.converted} remote URLs to Base64`);
                }
            }).catch(error => {
                console.error(`[Serialization] Failed to convert remote URL at key "${key}":`, error);
                // 转换失败时保留原值
                stats.skipped++;
            });
            
            conversionPromises.push(promise);
        } else if (Array.isArray(obj)) {
            // 递归处理数组
            obj.forEach((item, index) => {
                queue.push({ obj: item, key: index, parent: obj, depth: depth + 1 });
            });
        } else if (typeof obj === 'object' && obj !== null) {
            // 递归处理对象
            // 特别关注常见的媒体存储位置
            Object.keys(obj).forEach(childKey => {
                queue.push({ obj: obj[childKey], key: childKey, parent: obj, depth: depth + 1 });
            });
        }
    }
    
    // 等待所有转换完成
    await Promise.all(conversionPromises);
    
    console.log('[Serialization] Conversion complete:', {
        converted: stats.converted,
        skipped: stats.skipped
    });
    
    return { data: clonedData, stats };
}

/**
 * 流式序列化 - 分批处理大型项目的保存
 * 
 * 优化大型项目（48MB+）的保存速度：
 * 1. 分批处理 Blob URL 转换，不阻塞主线程
 * 2. 优先处理关键资源（节点内容）
 * 3. 后台处理非关键资源（历史记录）
 * 4. 实时更新进度
 */
export async function serializeProjectDataStreaming(
    data: any,
    onProgress?: (progress: number, message: string) => void,
    maxDepth: number = 10
): Promise<{ data: any; stats: { converted: number; skipped: number } }> {
    console.log('[StreamingSerialization] Starting streaming Blob URL → Base64 conversion...');
    
    const stats = {
        converted: 0,
        skipped: 0
    };
    
    // 深拷贝数据，避免影响当前画布
    const clonedData = JSON.parse(JSON.stringify(data, (key, value) => {
        return value;
    }));
    
    // 第一步：收集所有需要转换的 Blob URL
    const blobUrlItems: Array<{ obj: any; key: string | number; parent: any; priority: number }> = [];
    
    const collectBlobUrls = (obj: any, parent: any, key: string | number, depth: number, priority: number) => {
        if (depth > maxDepth) return;
        
        if (isBlobUrl(obj) || needsImageConversion(obj)) {
            blobUrlItems.push({ obj, key, parent, priority });
        } else if (Array.isArray(obj)) {
            obj.forEach((item, index) => {
                collectBlobUrls(item, obj, index, depth + 1, priority);
            });
        } else if (typeof obj === 'object' && obj !== null) {
            Object.keys(obj).forEach(childKey => {
                // 优先级：nodes > connections > history > others
                let childPriority = priority;
                if (childKey === 'nodes') childPriority = 100;
                else if (childKey === 'connections') childPriority = 90;
                else if (childKey === 'history') childPriority = 50;
                
                collectBlobUrls(obj[childKey], obj, childKey, depth + 1, childPriority);
            });
        }
    };
    
    // 收集所有 Blob URL
    if (Array.isArray(clonedData)) {
        clonedData.forEach((item, index) => {
            collectBlobUrls(item, clonedData, index, 0, 50);
        });
    } else if (typeof clonedData === 'object' && clonedData !== null) {
        Object.keys(clonedData).forEach(key => {
            let priority = 50;
            if (key === 'nodes') priority = 100;
            else if (key === 'connections') priority = 90;
            else if (key === 'history') priority = 50;
            
            collectBlobUrls(clonedData[key], clonedData, key, 0, priority);
        });
    }
    
    console.log(`[StreamingSerialization] Found ${blobUrlItems.length} Blob URLs to convert`);
    onProgress?.(5, `发现 ${blobUrlItems.length} 个 Blob URL 需要转换`);
    
    // 第二步：按优先级排序
    blobUrlItems.sort((a, b) => b.priority - a.priority);
    
    // 第三步：分批处理
    const batchSize = 3; // 每批处理 3 个（保存时更保守）
    const totalBatches = Math.ceil(blobUrlItems.length / batchSize);
    
    for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
        const start = batchIndex * batchSize;
        const end = Math.min(start + batchSize, blobUrlItems.length);
        const batch = blobUrlItems.slice(start, end);
        
        // 并行处理当前批次
        const batchPromises = batch.map(async ({ obj, key, parent }) => {
            try {
                const url = obj as string;
                const base64 = await blobUrlToBase64(url);
                parent[key] = base64;
                stats.converted++;
            } catch (error) {
                console.error(`[StreamingSerialization] Failed to convert URL:`, error);
                stats.skipped++;
            }
        });
        
        await Promise.all(batchPromises);
        
        // 更新进度
        const progress = Math.round((end / blobUrlItems.length) * 100);
        onProgress?.(5 + progress * 0.9, `已转换 ${stats.converted}/${blobUrlItems.length} 个 Blob URL`);
        
        // 让出主线程，允许 UI 更新
        await new Promise(resolve => setTimeout(resolve, 20));
    }
    
    console.log('[StreamingSerialization] Conversion complete:', {
        converted: stats.converted,
        skipped: stats.skipped
    });
    
    onProgress?.(95, 'Blob URL 转换完成');
    
    return { data: clonedData, stats };
}

/**
 * 迭代扫描项目数据：避免 JSON.stringify 整棵树（大项目数百 MB / 上秒级耗时）。
 * - matcher 命中即短路返回 true
 * - maxVisits 防止极端深度死循环
 * - WeakSet 去环，避免 React 状态对象自引用导致死循环
 */
function someStringInTree(
    root: unknown,
    matcher: (s: string) => boolean,
    maxVisits = 200000,
): boolean {
    const stack: unknown[] = [root];
    const seen = new WeakSet<object>();
    let visits = 0;
    while (stack.length > 0 && visits < maxVisits) {
        visits++;
        const cur = stack.pop();
        if (cur == null) continue;
        const t = typeof cur;
        if (t === 'string') {
            if (matcher(cur as string)) return true;
            continue;
        }
        if (t !== 'object') continue;
        const obj = cur as object;
        if (seen.has(obj)) continue;
        seen.add(obj);
        if (Array.isArray(obj)) {
            for (let i = 0; i < obj.length; i++) stack.push(obj[i]);
        } else {
            // 仅遍历自有可枚举键，避免触发 getter/原型链
            for (const k in obj) {
                if (Object.prototype.hasOwnProperty.call(obj, k)) {
                    stack.push((obj as Record<string, unknown>)[k]);
                }
            }
        }
    }
    return false;
}

/**
 * 快速检查项目数据中是否包含 Base64 媒体
 * 用于判断是否需要进行 hydration
 */
export function containsBase64Media(data: any): boolean {
    return someStringInTree(data, (s) =>
        // 仅判断字符串前缀，避免对超长 base64 做 includes 全扫描
        s.length >= 11 &&
        s.charCodeAt(0) === 100 /* 'd' */ &&
        (s.startsWith('data:image/') ||
            s.startsWith('data:video/') ||
            s.startsWith('data:audio/')),
    );
}

/**
 * 快速检查项目数据中是否包含 Blob URL
 * 用于判断是否需要进行 serialization
 */
export function containsBlobUrls(data: any): boolean {
    return someStringInTree(data, (s) =>
        s.length >= 5 && s.charCodeAt(0) === 98 /* 'b' */ && s.startsWith('blob:'),
    );
}

/**
 * 估算 Base64 数据的总大小
 * 仅累加 data:image/ 字符串的长度，避免 JSON.stringify + 全文正则
 */
export function estimateBase64Size(data: any): number {
    let totalSize = 0;
    const stack: unknown[] = [data];
    const seen = new WeakSet<object>();
    let visits = 0;
    const MAX_VISITS = 200000;
    while (stack.length > 0 && visits < MAX_VISITS) {
        visits++;
        const cur = stack.pop();
        if (cur == null) continue;
        const t = typeof cur;
        if (t === 'string') {
            const s = cur as string;
            if (s.length >= 11 && s.startsWith('data:image/')) {
                totalSize += s.length;
            }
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
    return totalSize;
}
