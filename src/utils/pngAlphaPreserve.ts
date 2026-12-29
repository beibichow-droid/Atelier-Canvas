/** PNG / 透明图：缩略图与 OSS 展示须保留 alpha，避免透明像素被压成黑底。 */

export function urlLooksLikePng(url: string | undefined | null): boolean {
    const u = String(url || '').trim().toLowerCase();
    if (!u) return false;
    if (u.startsWith('data:image/png')) return true;
    if (/[?&]format,png(?:[/,]|$)/i.test(u)) return true;
    return /\.png(?:$|\?|#)/i.test(u);
}

export function blobLooksLikePng(blob: Blob | undefined | null): boolean {
    return String(blob?.type || '').toLowerCase().includes('png');
}

export function sourceLikelyHasAlpha(
    imageData: string | undefined | null,
    blob?: Blob | null,
): boolean {
    if (blobLooksLikePng(blob)) return true;
    const u = String(imageData || '').trim().toLowerCase();
    if (!u) return false;
    if (u.startsWith('data:image/png')) return true;
    if (/\.png(?:$|\?|#)/i.test(u)) return true;
    return false;
}

type AlphaCanvasCtx = {
    getImageData: (sx: number, sy: number, sw: number, sh: number) => ImageData;
};

/** 抽样扫描 alpha；画布被污染时返回 false */
export function canvasHasTransparentPixels(
    ctx: AlphaCanvasCtx,
    width: number,
    height: number,
): boolean {
    const w = Math.max(0, Math.floor(width));
    const h = Math.max(0, Math.floor(height));
    if (w < 1 || h < 1) return false;
    try {
        const data = ctx.getImageData(0, 0, w, h).data;
        for (let i = 3; i < data.length; i += 16) {
            if (data[i] < 255) return true;
        }
    } catch {
        return false;
    }
    return false;
}

export function shouldEncodeThumbnailAsPng(options: {
    imageData?: string | null;
    blob?: Blob | null;
    ctx?: AlphaCanvasCtx | null;
    width?: number;
    height?: number;
}): boolean {
    if (sourceLikelyHasAlpha(options.imageData, options.blob)) return true;
    const mime = String(options.blob?.type || '').toLowerCase();
    if (mime.includes('jpeg') || mime.includes('jpg')) return false;
    if (options.ctx && options.width && options.height) {
        return canvasHasTransparentPixels(options.ctx, options.width, options.height);
    }
    return false;
}

/** 阿里云：缩放并强制 PNG，保留透明通道 */
export function buildAliyunPngAlphaDisplayUrl(
    url: string,
    maxEdge = 512,
): string {
    const raw = String(url || '').trim();
    if (!raw || !/^https?:\/\//i.test(raw)) return '';
    let base = raw;
    try {
        const parsed = new URL(raw);
        parsed.searchParams.delete('x-oss-process');
        base = parsed.toString();
    } catch {
        base = raw.replace(/([?&])x-oss-process=[^&#]*/gi, '$1').replace(/[?&]$/, '');
    }
    const hashIdx = base.indexOf('#');
    const withoutHash = hashIdx >= 0 ? base.slice(0, hashIdx) : base;
    const hash = hashIdx >= 0 ? base.slice(hashIdx) : '';
    const edge = Math.max(64, Math.min(2048, Math.round(Number(maxEdge) || 512)));
    const sep = withoutHash.includes('?') ? '&' : '?';
    return `${withoutHash}${sep}x-oss-process=image/resize,l_${edge}/format,png${hash}`;
}
