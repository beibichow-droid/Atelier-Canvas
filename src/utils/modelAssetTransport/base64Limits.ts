/**
 * 内联 Base64 统一上限。
 * 超过时：auto 应改走 multipart / 临时 OSS；禁止大型视频转 Base64；显式报错勿静默拼超大串。
 */

/** 约 12MB 原始文件 → data URL 膨胀后约 16MB+；与常见网关体积极限对齐 */
export const MAX_INLINE_BASE64_SIZE = 12 * 1024 * 1024;

/** data URL 字符串本身上限（含前缀） */
export const MAX_INLINE_BASE64_DATA_URL_CHARS = Math.floor(MAX_INLINE_BASE64_SIZE * 1.37) + 64;

export class InlineBase64TooLargeError extends Error {
    readonly byteSize: number;
    readonly limit: number;
    readonly mimeType: string;

    constructor(byteSize: number, mimeType: string, limit = MAX_INLINE_BASE64_SIZE) {
        super(
            `素材过大无法内联 Base64（${formatBytes(byteSize)} > ${formatBytes(limit)}，mime=${mimeType || 'unknown'}）。请改用 multipart 或临时公网 URL。`,
        );
        this.name = 'InlineBase64TooLargeError';
        this.byteSize = byteSize;
        this.limit = limit;
        this.mimeType = mimeType;
    }
}

function formatBytes(n: number): string {
    if (n < 1024) return `${n}B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
    return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

export function dataUrlCharLimitForByteSize(limitBytes = MAX_INLINE_BASE64_SIZE): number {
    return Math.floor(limitBytes * 1.37) + 64;
}

export function assertInlineBase64Allowed(
    sizeBytes: number,
    mimeType: string,
    limitBytes = MAX_INLINE_BASE64_SIZE,
): void {
    const mime = String(mimeType || '').toLowerCase();
    if (mime.startsWith('video/')) {
        throw new InlineBase64TooLargeError(sizeBytes, mime, 0);
    }
    if (sizeBytes > limitBytes) {
        throw new InlineBase64TooLargeError(sizeBytes, mime, limitBytes);
    }
}

export function assertInlineBase64DataUrlAllowed(
    dataUrl: string,
    limitBytes = MAX_INLINE_BASE64_SIZE,
): void {
    const s = String(dataUrl || '');
    const charLimit = dataUrlCharLimitForByteSize(limitBytes);
    if (s.length > charLimit) {
        const mimeMatch = /^data:([^;]+)/i.exec(s);
        throw new InlineBase64TooLargeError(s.length, mimeMatch?.[1] || 'data-url', charLimit);
    }
    if (/^data:video\//i.test(s)) {
        throw new InlineBase64TooLargeError(s.length, 'video/*', 0);
    }
}
