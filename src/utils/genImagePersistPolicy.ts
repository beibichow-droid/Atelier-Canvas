/**
 * 生图/生视频结果落盘策略：HTTP(S) CDN（Fal 等）已由 downloadUrlToLocal 写入本地，
 * 再走 FileReader.readAsDataURL 会在主线程造出数 MB 的 V8 字符串，拖动画布时容易掉帧。
 */

export function shouldInternRemoteGenUrlAsContentRef(url: string): boolean {
    const u = String(url || '').trim().toLowerCase();
    if (!u) return false;
    return u.startsWith('data:') || u.startsWith('blob:');
}

/**
 * 视频比图大一个数量级：无论 http / blob / data:video，都禁止 intern 成 content_ref。
 * 展示用 HTTPS 原链或磁盘 convertFileSrc，原片只走 downloadUrlToLocal。
 */
export function shouldInternRemoteGenVideoAsContentRef(_url: string): boolean {
    return false;
}
