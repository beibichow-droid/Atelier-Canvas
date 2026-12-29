/**
 * Local Skill 文件正文的模块级 LRU：不进 React / ChatSession / localStorage。
 * 磁盘始终是权威源；这里只加速同一轮内的重复读取。
 */

const MAX_ENTRIES = 16;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

type CacheEntry = {
    key: string;
    content: string;
    bytes: number;
    at: number;
};

const entries = new Map<string, CacheEntry>();
let totalBytes = 0;

function cacheKey(rootPath: string, absPath: string): string {
    return `${rootPath}\0${absPath}`;
}

function evictIfNeeded(): void {
    while ((entries.size > MAX_ENTRIES || totalBytes > MAX_TOTAL_BYTES) && entries.size > 0) {
        let oldest: CacheEntry | null = null;
        for (const item of entries.values()) {
            if (!oldest || item.at < oldest.at) oldest = item;
        }
        if (!oldest) break;
        entries.delete(oldest.key);
        totalBytes = Math.max(0, totalBytes - oldest.bytes);
    }
}

export function peekLocalSkillFileCache(rootPath: string, absPath: string): string | undefined {
    const key = cacheKey(rootPath, absPath);
    const hit = entries.get(key);
    if (!hit) return undefined;
    hit.at = Date.now();
    return hit.content;
}

export function putLocalSkillFileCache(rootPath: string, absPath: string, content: string): void {
    const key = cacheKey(rootPath, absPath);
    const bytes = content.length * 2;
    const prev = entries.get(key);
    if (prev) totalBytes = Math.max(0, totalBytes - prev.bytes);
    entries.set(key, { key, content, bytes, at: Date.now() });
    totalBytes += bytes;
    evictIfNeeded();
}

export function invalidateLocalSkillFileCache(rootPath: string, absPath?: string): void {
    if (!absPath) {
        for (const item of [...entries.values()]) {
            if (item.key.startsWith(`${rootPath}\0`)) {
                entries.delete(item.key);
                totalBytes = Math.max(0, totalBytes - item.bytes);
            }
        }
        return;
    }
    const key = cacheKey(rootPath, absPath);
    const prev = entries.get(key);
    if (!prev) return;
    entries.delete(key);
    totalBytes = Math.max(0, totalBytes - prev.bytes);
}
