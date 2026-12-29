/** 收集已知资源根中的 URL，仅提供保留证据；缺少引用不代表可以销毁资产。 */
export function collectReferencedBlobUrls(roots: unknown): Set<string> {
    const urls = new Set<string>(), seen = new WeakSet<object>(), pending: unknown[] = [roots];
    while (pending.length) {
        const value = pending.pop();
        if (typeof value === 'string') {
            if (value.startsWith('blob:')) urls.add(value);
            continue;
        }
        if (!value || typeof value !== 'object' || seen.has(value)) continue;
        seen.add(value);
        if (value instanceof Map) {
            for (const [key, item] of value) { pending.push(key, item); }
        } else if (value instanceof Set) {
            for (const item of value) pending.push(item);
        } else {
            for (const item of Object.values(value)) pending.push(item);
        }
    }
    return urls;
}
