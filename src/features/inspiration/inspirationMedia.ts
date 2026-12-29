import { shouldRewriteOssFetchToSameOriginProxy } from '../../utils/ossFetchProxy';

// Keep only failed URL strings, never decoded images, Blobs or object URLs.
const failedUrls = new Set<string>();
const MAX_FAILED_URLS = 512;

export function isInspirationMediaFailed(url: string): boolean { return failedUrls.has(url); }
export function clearInspirationMediaFailures(): void { failedUrls.clear(); }
export function markInspirationMediaFailed(url: string): void {
    if (!url) return;
    failedUrls.delete(url); failedUrls.add(url);
    if (failedUrls.size > MAX_FAILED_URLS) failedUrls.delete(failedUrls.values().next().value!);
}
export function forgetInspirationMediaFailure(url: string): void { if (url) failedUrls.delete(url); }

// ponytail: one queue for the whole gallery. Split by scroll root if two lists mount together.
const COVER_LIMIT = 3;
let coverActive = 0;
const coverWaiters: Array<() => void> = [];

/** Visible cards without a still share three cover downloads. Hover playback does not take a slot. */
export function claimInspirationCover(): Promise<() => void> {
    return new Promise(resolve => {
        const grant = () => {
            coverActive++;
            let released = false;
            resolve(() => {
                if (released) return;
                released = true;
                coverActive--;
                coverWaiters.shift()?.();
            });
        };
        if (coverActive < COVER_LIMIT) grant();
        else coverWaiters.push(grant);
    });
}

export function resetInspirationCoverQueue(): void {
    coverActive = 0;
    coverWaiters.length = 0;
}

export function availableInspirationImage(images: string[], start = 0, direction = 1): number {
    for (let index = start; index >= 0 && index < images.length; index += direction) {
        if (images[index] && !isInspirationMediaFailed(images[index])) return index;
    }
    return -1;
}

export function inspirationImageUrl(url: string): string {
    // Vite and Electron already serve this route. Keep binary data out of the JS heap.
    return /^https:\/\//i.test(url) && shouldRewriteOssFetchToSameOriginProxy()
        ? `/api/image-proxy?url=${encodeURIComponent(url)}` : url;
}

/** 即梦和小云雀演示视频会拒绝带页面来源的请求。同源代理不带来源，播放器才能打开。 */
function rejectsPageReferer(url: string): boolean {
    try {
        const host = new URL(url).hostname;
        return /(^|\.)vlabvod\.com$/i.test(host) || /xyq-video\.jianying\.com$/i.test(host);
    } catch {
        return false;
    }
}

export function inspirationPlaybackUrl(url: string): string {
    if (!/^https:\/\//i.test(url) || !shouldRewriteOssFetchToSameOriginProxy() || !rejectsPageReferer(url)) return url;
    return `/api/image-proxy?url=${encodeURIComponent(url)}`;
}
