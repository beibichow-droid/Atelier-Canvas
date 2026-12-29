const INVALID_UNICODE_REPLACEMENT = /[\uFFFD\uFFFE\uFFFF]/u;
const DISALLOWED_CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu;

function hasUnpairedSurrogate(value: string): boolean {
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = value.charCodeAt(i + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
            i++;
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            return true;
        }
    }
    return false;
}

/**
 * 清理画布可见标签。文件名/节点名一旦包含解码替换符或非法代理项，
 * 整段回退到业务标签，避免把「�」乱码继续显示或保存进 UI 截断结果。
 */
export function sanitizeCanvasDisplayText(
    value: unknown,
    fallback = '',
): string {
    const raw = typeof value === 'string' ? value : String(value ?? '');
    if (INVALID_UNICODE_REPLACEMENT.test(raw) || hasUnpairedSurrogate(raw)) {
        return fallback;
    }
    const cleaned = raw
        .replace(DISALLOWED_CONTROL_CHARS, '')
        .replace(/\s+/gu, ' ')
        .trim();
    return cleaned || fallback;
}

export function hasCanvasDisplayMojibake(value: unknown): boolean {
    const raw = typeof value === 'string' ? value : String(value ?? '');
    return INVALID_UNICODE_REPLACEMENT.test(raw) || hasUnpairedSurrogate(raw);
}
