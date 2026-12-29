export interface LocalObjectUrlLease {
    readonly url: string;
    readonly managed: true;
    release(): void;
}

type RegistryEntry = {
    key: string;
    url: string;
    blob: Blob;
    refs: number;
    borrowed: boolean;
    retired: boolean;
    generation: number;
    lastAccessed: number;
};

const entries = new Map<string, RegistryEntry>();
const entriesByUrl = new Map<string, RegistryEntry>();
const inFlight = new Map<string, Promise<RegistryEntry | null>>();
const generations = new Map<string, number>();

/**
 * 判断某 blob URL 当前是否仍被 DOM 引用（img / video 正在显示）。
 * 用于「空闲淘汰 borrowed 条目」时保护仍在屏幕上的媒体，避免误 revoke 造成裂图。
 */
export function isBlobUrlRenderedInDom(url: string | null | undefined): boolean {
    const u = String(url || '').trim();
    if (!u.startsWith('blob:')) return false;
    if (typeof document === 'undefined') return false;
    try {
        const imgs = document.querySelectorAll('img');
        for (let i = 0; i < imgs.length; i++) {
            const img = imgs[i];
            if (img.src === u || img.currentSrc === u) return true;
        }
        const vids = document.querySelectorAll('video');
        for (let i = 0; i < vids.length; i++) {
            const vid = vids[i];
            if (vid.src === u || vid.currentSrc === u) return true;
        }
        const audios = document.querySelectorAll('audio');
        for (let i = 0; i < audios.length; i++) {
            const audio = audios[i];
            if (audio.src === u || audio.currentSrc === u) return true;
        }
    } catch {
        /* ignore */
    }
    return false;
}

/** 一次性扫描 DOM 构建正在渲染的 blob: URL 集合，避免 O(N×M) 反复 querySelectorAll */
function collectRenderedBlobUrlsInDom(): Set<string> {
    const rendered = new Set<string>();
    if (typeof document === 'undefined') return rendered;
    try {
        const mediaEls = document.querySelectorAll('img, video, audio');
        for (let i = 0; i < mediaEls.length; i++) {
            const el = mediaEls[i] as HTMLImageElement | HTMLVideoElement | HTMLAudioElement;
            if (el.src && el.src.startsWith('blob:')) rendered.add(el.src);
            if (el.currentSrc && el.currentSrc.startsWith('blob:')) rendered.add(el.currentSrc);
        }
    } catch {
        /* ignore */
    }
    return rendered;
}

/** 自动淘汰定时器：注册表首次产生条目后懒启动，周期裁剪「空闲且不在 DOM」的 borrowed / 空闲条目 */
const AUTO_PURGE_INTERVAL_MS = 60_000;
const DEFAULT_MAX_LOCAL_OBJECT_URL_BYTES = 160 * 1024 * 1024;
let autoPurgeStarted = false;
let autoPurgeTimerId: ReturnType<typeof setInterval> | null = null;

function ensureAutoPurgeStarted(): void {
    if (autoPurgeStarted || typeof window === 'undefined') return;
    autoPurgeStarted = true;
    autoPurgeTimerId = setInterval(() => {
        try {
            const { purged, purgedUrls } = purgeIdleLocalObjectUrls({
                maxAgeMs: 90_000,
                maxEntries: 64,
                maxBytes: DEFAULT_MAX_LOCAL_OBJECT_URL_BYTES,
                protectDomRendered: true,
            });
            if (purged > 0 && purgedUrls.size > 0) {
                void import('./mediaBlobInvalidation')
                    .then(({ dispatchMediaBlobUrlsInvalidated }) =>
                        dispatchMediaBlobUrlsInvalidated(purgedUrls),
                    )
                    .catch(() => {});
            }
        } catch {
            /* ignore */
        }
    }, AUTO_PURGE_INTERVAL_MS);
}

function nextGeneration(key: string): number {
    const next = (generations.get(key) || 0) + 1;
    generations.set(key, next);
    return next;
}

function retire(entry: RegistryEntry, force = false): void {
    entry.retired = true;
    if (!force && (entry.refs > 0 || entry.borrowed)) return;
    try {
        URL.revokeObjectURL(entry.url);
    } catch {
        /* ignore */
    }
    entriesByUrl.delete(entry.url);
}

async function loadEntry(key: string, loadBlob: () => Promise<Blob | null>): Promise<RegistryEntry | null> {
    ensureAutoPurgeStarted();
    const current = entries.get(key);
    if (current && !current.retired) {
        current.lastAccessed = Date.now();
        return current;
    }

    const pending = inFlight.get(key);
    if (pending) return pending;

    const generation = generations.get(key) || 0;
    const task = (async () => {
        const blob = await loadBlob();
        if (!blob || blob.size <= 0) return null;
        const url = URL.createObjectURL(blob);
        if ((generations.get(key) || 0) !== generation) {
            URL.revokeObjectURL(url);
            return null;
        }
        const existing = entries.get(key);
        if (existing && !existing.retired) {
            URL.revokeObjectURL(url);
            existing.lastAccessed = Date.now();
            return existing;
        }
        const entry: RegistryEntry = {
            key,
            url,
            blob,
            refs: 0,
            borrowed: false,
            retired: false,
            generation,
            lastAccessed: Date.now(),
        };
        entries.set(key, entry);
        entriesByUrl.set(url, entry);
        return entry;
    })().finally(() => {
        inFlight.delete(key);
    });
    inFlight.set(key, task);
    return task;
}

export async function acquireLocalObjectUrl(
    key: string,
    loadBlob: () => Promise<Blob | null>,
): Promise<LocalObjectUrlLease | null> {
    const entry = await loadEntry(key, loadBlob);
    if (!entry || entry.retired) return null;
    entry.refs += 1;
    entry.lastAccessed = Date.now();
    let released = false;
    return {
        url: entry.url,
        managed: true,
        release() {
            if (released) return;
            released = true;
            entry.refs = Math.max(0, entry.refs - 1);
            if (entry.retired && entry.refs === 0 && !entry.borrowed) retire(entry);
        },
    };
}

/** Compatibility API. Borrowed URLs must never be revoked by callers. */
export async function getBorrowedLocalObjectUrl(
    key: string,
    loadBlob: () => Promise<Blob | null>,
): Promise<string | null> {
    const entry = await loadEntry(key, loadBlob);
    if (!entry || entry.retired) return null;
    entry.borrowed = true;
    entry.lastAccessed = Date.now();
    return entry.url;
}

export function peekLocalObjectUrl(key: string): string | null {
    const entry = entries.get(key);
    if (!entry || entry.retired) return null;
    entry.lastAccessed = Date.now();
    return entry.url;
}

export function isManagedLocalObjectUrl(url: string | null | undefined): boolean {
    return !!url && entriesByUrl.has(url);
}

/** 存储清理核对：把仍在使用的临时显示地址还原为持久化素材 ID。 */
export function getManagedLocalObjectAssetId(url: string): string | null {
    const entry = entriesByUrl.get(url);
    return entry?.key.startsWith('local-asset:') ? entry.key.slice('local-asset:'.length) : null;
}

/** Registry 仍持有的 Blob（即使 object URL 被外部误 revoke，Blob 本体通常仍可读） */
export function getManagedLocalObjectBlob(url: string | null | undefined): Blob | null {
    if (!url) return null;
    const entry = entriesByUrl.get(url);
    if (!entry || entry.retired || !entry.blob || entry.blob.size <= 0) return null;
    entry.lastAccessed = Date.now();
    return entry.blob;
}

/**
 * 托管 URL 被外部误 revoke 后：用 registry 内 Blob 换发新的 object URL，并更新映射。
 * 返回新 URL；无法修复时返回 null。
 */
export function rebindManagedLocalObjectUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    const entry = entriesByUrl.get(url);
    if (!entry || entry.retired || !entry.blob || entry.blob.size <= 0) return null;
    entriesByUrl.delete(entry.url);
    try {
        URL.revokeObjectURL(entry.url);
    } catch {
        /* already dead */
    }
    const next = URL.createObjectURL(entry.blob);
    entry.url = next;
    entry.lastAccessed = Date.now();
    entriesByUrl.set(next, entry);
    return next;
}

/**
 * 安全回收：托管 / borrowed object URL 禁止调用方 revoke，
 * 否则 registry 仍缓存死链，后续 readAssetAsUrl 会反复返回 ERR_FILE_NOT_FOUND。
 */
export function safeRevokeObjectURL(url: string | null | undefined): void {
    if (!url || !url.startsWith('blob:')) return;
    if (isManagedLocalObjectUrl(url)) return;
    try {
        URL.revokeObjectURL(url);
    } catch {
        /* ignore */
    }
}

export function invalidateLocalObjectUrl(key: string): void {
    nextGeneration(key);
    const entry = entries.get(key);
    entries.delete(key);
    if (!entry) return;
    if (entry.borrowed || entry.refs === 0) {
        // borrowed 条目（refs 恒为 0）与无人租用的条目：立即 revoke。
        // 资源被删除/覆盖时旧 URL 必须失效，否则旧 Blob 会一直钉在 JS 堆（删除操作不回收内存）。
        retire(entry, true);
    } else {
        // 仍有活跃租约：标记 retired，等最后一次 release 再 revoke（保持租约语义）。
        retire(entry);
    }
}

/**
 * 按 URL 直接释放托管条目（revoke + 出注册表）。
 * 用于节点删除 / 卸载时让 borrowed 条目的 Blob 真正可回收；返回是否命中。
 */
export function releaseLocalObjectUrlByUrl(url: string | null | undefined): boolean {
    const u = String(url || '').trim();
    if (!u.startsWith('blob:')) return false;
    const entry = entriesByUrl.get(u);
    if (!entry) return false;
    nextGeneration(entry.key);
    entries.delete(entry.key);
    retire(entry, true);
    return true;
}

export function clearLocalObjectUrls(options?: { force?: boolean }): void {
    const force = options?.force === true;
    for (const [key, entry] of entries) {
        nextGeneration(key);
        entries.delete(key);
        retire(entry, force);
    }
}

/**
 * Phase2：回收空闲 / 超限的 object URL（refs=0 且超过 maxAge，或总数超限时按 LRU）。
 * borrowed 条目默认只在 forceBorrowed 时释放；protectDomRendered=true 时，
 * 空闲且已不在 DOM 中的 borrowed 条目同样释放（长期会话内唯一自动回收 borrowed 的路径）。
 */
export function purgeIdleLocalObjectUrls(options?: {
    maxAgeMs?: number;
    maxEntries?: number;
    maxBytes?: number;
    forceBorrowed?: boolean;
    protectDomRendered?: boolean;
}): { purged: number; remaining: number; purgedUrls: Set<string> } {
    const maxAgeMs = options?.maxAgeMs ?? 90_000;
    const maxEntries = options?.maxEntries ?? 48;
    const maxBytes = options?.maxBytes ?? DEFAULT_MAX_LOCAL_OBJECT_URL_BYTES;
    const forceBorrowed = options?.forceBorrowed === true;
    const protectDomRendered = options?.protectDomRendered !== false;
    const now = Date.now();
    let purged = 0;
    const purgedUrls = new Set<string>();
    const renderedUrls = protectDomRendered && !forceBorrowed ? collectRenderedBlobUrlsInDom() : null;
    const isProtectedInDom = (url: string) => Boolean(renderedUrls && renderedUrls.has(url));

    let totalBytes = 0;
    for (const [key, entry] of [...entries.entries()]) {
        const idle = now - entry.lastAccessed >= maxAgeMs;
        const unused =
            entry.refs <= 0 &&
            (!entry.borrowed ||
                forceBorrowed ||
                (protectDomRendered && !isProtectedInDom(entry.url)));
        if (idle && unused) {
            nextGeneration(key);
            entries.delete(key);
            retire(entry, true);
            purgedUrls.add(entry.url);
            purged += 1;
        } else {
            totalBytes += entry.blob?.size || 0;
        }
    }

    if (entries.size > maxEntries || totalBytes > maxBytes) {
        const sorted = [...entries.values()].sort((a, b) => a.lastAccessed - b.lastAccessed);
        for (const entry of sorted) {
            if (entries.size <= maxEntries && totalBytes <= maxBytes) break;
            if (entry.refs > 0 && !forceBorrowed) continue;
            if (
                entry.borrowed &&
                !forceBorrowed &&
                !(protectDomRendered && !isProtectedInDom(entry.url))
            ) {
                continue;
            }
            nextGeneration(entry.key);
            entries.delete(entry.key);
            retire(entry, true);
            purgedUrls.add(entry.url);
            totalBytes = Math.max(0, totalBytes - (entry.blob?.size || 0));
            purged += 1;
        }
    }

    return { purged, remaining: entries.size, purgedUrls };
}

export function getLocalObjectUrlRegistryStats(): { entries: number; inFlight: number; leased: number; borrowed: number } {
    let leased = 0;
    let borrowed = 0;
    entriesByUrl.forEach((entry) => {
        leased += entry.refs;
        if (entry.borrowed) borrowed += 1;
    });
    return { entries: entries.size, inFlight: inFlight.size, leased, borrowed };
}
