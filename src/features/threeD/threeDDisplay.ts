import { isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import type { ThreedMeta } from './threeDModel';

export function parseAspectRatio(ratio: string): number {
    const [w, h] = String(ratio || '16:9')
        .split(':')
        .map((part) => Number(part));
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 16 / 9;
    return w / h;
}

export function getCenteredAspectRect(
    width: number,
    height: number,
    aspect: number,
    inset = 0.12,
): { x: number; y: number; width: number; height: number } {
    const availW = Math.max(1, width * (1 - inset * 2));
    const availH = Math.max(1, height * (1 - inset * 2));
    let nextW = availW;
    let nextH = nextW / aspect;
    if (nextH > availH) {
        nextH = availH;
        nextW = nextH * aspect;
    }
    return {
        x: (width - nextW) / 2,
        y: (height - nextH) / 2,
        width: nextW,
        height: nextH,
    };
}

export function cropCanvasToAspect(canvas: HTMLCanvasElement, ratio: string): string {
    const aspect = parseAspectRatio(ratio);
    const srcW = canvas.width;
    const srcH = canvas.height;
    const rect = getCenteredAspectRect(srcW, srcH, aspect, 0.12);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(rect.width));
    out.height = Math.max(1, Math.round(rect.height));
    const ctx = out.getContext('2d');
    if (!ctx) return canvas.toDataURL('image/png');
    ctx.drawImage(
        canvas,
        Math.round(rect.x),
        Math.round(rect.y),
        out.width,
        out.height,
        0,
        0,
        out.width,
        out.height,
    );
    return out.toDataURL('image/png');
}

export function pickThreeDDisplayImageUrl(args: {
    node?: {
        content?: string;
        thumbnailUrl?: string;
        settings?: Record<string, unknown> | null;
    } | null;
    meta?: ThreedMeta | null;
}): string {
    const settings = (args.node?.settings || {}) as Record<string, unknown>;
    const ossThumb = String(settings._ossThumbnailUrl || settings.ossThumbnailUrl || '').trim();
    const ossRemote = String(settings._ossRemoteUrl || '').trim();
    const nodeThumb = String(args.node?.thumbnailUrl || '').trim();
    const nodeContent = String(args.node?.content || '').trim();
    const metaUrl = String(args.meta?.src_thumbnail_url || args.meta?.rendered_image_url || '').trim();
    const candidates = [ossThumb, nodeThumb, ossRemote, nodeContent, metaUrl];
    if (isGlobalOssUploadEnabled()) {
        for (const url of candidates) {
            if (isOssPublicHttpUrl(url)) return url;
        }
    }
    return ossThumb || nodeThumb || metaUrl || nodeContent || '';
}

export function pickThreeDMeshDisplayUrl(
    meta?: ThreedMeta | null,
    settings?: Record<string, unknown> | null,
    fallback?: string,
): string {
    const ossModel = String(settings?._ossModelUrl || '').trim();
    if (isGlobalOssUploadEnabled() && isOssPublicHttpUrl(ossModel)) return ossModel;
    const next = String(fallback || '').trim();
    if (isGlobalOssUploadEnabled() && isOssPublicHttpUrl(next)) return next;
    return next;
}
