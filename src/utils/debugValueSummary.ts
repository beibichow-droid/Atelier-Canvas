const MAX_KEYS = 40;
const MAX_ARRAY_ITEMS = 20;
const MAX_STRING_PREVIEW = 160;

function summarizeString(value: string): string {
    if (value.length <= MAX_STRING_PREVIEW) return value;
    const kind = value.startsWith('data:')
        ? value.slice(0, Math.min(value.indexOf(',') + 1 || 32, 80))
        : value.startsWith('blob:')
          ? 'blob:'
          : 'string';
    return `[${kind} ${value.length} chars]`;
}

/**
 * 为开发日志创建不含大字符串/Blob 强引用的轻量快照。
 * 禁止直接把 API payload、节点 settings 输出到 DevTools，否则控制台历史会阻止 GC。
 */
export function summarizeDebugValue(
    value: unknown,
    depth = 0,
    seen: WeakSet<object> = new WeakSet(),
): unknown {
    if (typeof value === 'string') return summarizeString(value);
    if (value == null || typeof value !== 'object') return value;
    if (depth >= 4) return `[${Array.isArray(value) ? 'Array' : 'Object'}]`;
    if (seen.has(value)) return '[Circular]';
    seen.add(value);

    if (typeof Blob !== 'undefined' && value instanceof Blob) {
        return { type: value.type || 'application/octet-stream', size: value.size };
    }
    if (typeof FormData !== 'undefined' && value instanceof FormData) {
        const entries: Record<string, unknown> = {};
        let count = 0;
        value.forEach((entry, key) => {
            if (count < MAX_KEYS) entries[key] = summarizeDebugValue(entry, depth + 1, seen);
            count += 1;
        });
        if (count > MAX_KEYS) entries.__truncatedEntries = count - MAX_KEYS;
        return entries;
    }
    if (Array.isArray(value)) {
        const items = value
            .slice(0, MAX_ARRAY_ITEMS)
            .map((item) => summarizeDebugValue(item, depth + 1, seen));
        if (value.length > MAX_ARRAY_ITEMS) items.push(`[+${value.length - MAX_ARRAY_ITEMS} items]`);
        return items;
    }

    const entries = Object.entries(value as Record<string, unknown>);
    const summary: Record<string, unknown> = {};
    for (const [key, entry] of entries.slice(0, MAX_KEYS)) {
        summary[key] = summarizeDebugValue(entry, depth + 1, seen);
    }
    if (entries.length > MAX_KEYS) summary.__truncatedKeys = entries.length - MAX_KEYS;
    return summary;
}
