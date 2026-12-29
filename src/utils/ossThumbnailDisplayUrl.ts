/** Hosted thumbnail URLs are display resources even when also stored in node.content. */
export function isOssThumbnailDisplayUrl(url: string) {
    return /^https?:\/\//i.test(url) && (
        /\/thumbnails\//i.test(url) || /(?:\?|&)x-oss-process=image\/resize/i.test(url) ||
        /(?:\?|&)imageView2\/2\/w\/\d+/i.test(url));
}

