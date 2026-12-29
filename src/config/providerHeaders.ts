export type ProviderHeader = { name: string; value: string };

const BLOCKED = new Set([
    'authorization', 'proxy-authorization', 'cookie', 'set-cookie', 'host',
    'content-length', 'content-type', 'connection', 'transfer-encoding', 'upgrade',
    'api-key', 'x-api-key', 'x-goog-api-key',
]);
const NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
export const MAX_PROVIDER_HEADERS = 8;

export function validateProviderHeaders(headers?: ProviderHeader[]): string | null {
    if (!headers?.length) return null;
    if (headers.length > MAX_PROVIDER_HEADERS) return `自定义请求头最多 ${MAX_PROVIDER_HEADERS} 项`;
    const seen = new Set<string>();
    let bytes = 0;
    for (const header of headers) {
        const name = String(header?.name || '').trim();
        const value = String(header?.value || '').trim();
        if (!name && !value) continue;
        if (!name || !NAME.test(name) || name.length > 128) return '请求头名称无效，请使用标准 HTTP Header 名称';
        const key = name.toLowerCase();
        if (BLOCKED.has(key) || key.startsWith('x-forwarded-') || key.startsWith('proxy-')) return `${name} 由连接和协议管理，请不要放在自定义请求头里`;
        if (seen.has(key)) return `请求头不能重复：${name}`;
        if (/[\u0000-\u001f\u007f]/.test(value) || value.length > 1024) return `${name} 的值无效`;
        bytes += name.length + value.length;
        if (bytes > 8192) return '自定义请求头总长度过长';
        seen.add(key);
    }
    return null;
}

export function providerHeaderRecord(headers?: ProviderHeader[]): Record<string, string> {
    if (validateProviderHeaders(headers)) return {};
    const record: Record<string, string> = {};
    for (const header of headers || []) {
        const name = header.name.trim();
        const value = header.value.trim();
        if (name && value) record[name] = value;
    }
    return record;
}

/** 只补充尚未设置的头，不覆盖认证、Content-Type 和协议自己的头。 */
export function appendRequestHeaders(target: Record<string, string>, headers?: Record<string, string> | ProviderHeader[]): Record<string, string> {
    const record = Array.isArray(headers) ? providerHeaderRecord(headers) : headers || {};
    const existing = new Set(Object.keys(target).map((key) => key.toLowerCase()));
    for (const [name, value] of Object.entries(record)) {
        const key = name.toLowerCase();
        if (!value || existing.has(key) || BLOCKED.has(key) || key.startsWith('x-forwarded-') || key.startsWith('proxy-')) continue;
        target[name] = value;
        existing.add(key);
    }
    return target;
}
