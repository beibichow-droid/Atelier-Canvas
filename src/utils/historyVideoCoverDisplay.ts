/**
 * 历史视频封面展示 URL 解析
 *
 * 历史记录里的视频成品可能存的是裸 OSS mp4 播放地址，直接拿去 <img> 无法显示；
 * 这里把播放地址转换为可显示的 OSS 视频帧快照 URL（x-oss-process=video/snapshot）。
 * 已带快照处理的地址原样保留。
 */
import {
    isOssPublicHttpUrl,
    isOssVideoFrameProcessUrl,
} from './globalOssMaterial';

const VIDEO_SNAPSHOT_PROCESS = 'video/snapshot,t_1000,f_jpg,w_512,h_0,m_fast';

/** 判断一个 URL 是否已经是可显示的视频帧快照（x-oss-process=video/snapshot…） */
function isVideoSnapshotUrl(url: string): boolean {
    return isOssVideoFrameProcessUrl(url);
}

/**
 * 把「历史视频封面下载/展示地址」规范化：
 * - 已是视频帧快照 URL → 原样返回；
 * - 裸 OSS mp4 → 追加 x-oss-process=video/snapshot 快照参数；
 * - 其他（图片等）→ 原样返回。
 */
export function resolveHistoryVideoCoverDownloadUrl(url: string): string {
    const u = String(url || '').trim();
    if (!u) return u;
    if (isVideoSnapshotUrl(u)) return u;
    if (/\.mp4(\?|$)/i.test(u)) {
        const sep = u.includes('?') ? '&' : '?';
        return `${u}${sep}x-oss-process=${VIDEO_SNAPSHOT_PROCESS}`;
    }
    return u;
}

/**
 * 同步判断 URL 是否已可直接作为封面 src 展示。
 * 只有已是视频帧快照的地址直接可用；裸 mp4 需走 resolve* 异步构建快照，这里返回 undefined。
 */
export function peekHistoryVideoCoverDisplayUrl(url: string | undefined): string | undefined {
    const u = String(url || '').trim();
    if (!u) return undefined;
    if (isVideoSnapshotUrl(u)) return u;
    return undefined;
}

/**
 * 异步解析一个可展示的封面 URL：
 * - 已是快照 → 直接返回；
 * - OSS mp4 播放地址 → 构建快照 URL；
 * - 其他 http(s) 地址（图片等）→ 原样返回；
 * - 空/非法 → null。
 * @param itemId 预留：本地视频封面等场景可传入媒体条目 id 做兜底解析
 */
export async function resolveHistoryVideoCoverDisplayUrl(
    url: string | undefined,
    _itemId?: string,
): Promise<string | null> {
    const u = String(url || '').trim();
    if (!u) return null;
    if (isVideoSnapshotUrl(u)) return u;
    if (isOssPublicHttpUrl(u) && /\.mp4(\?|$)/i.test(u)) {
        return resolveHistoryVideoCoverDownloadUrl(u);
    }
    return u;
}