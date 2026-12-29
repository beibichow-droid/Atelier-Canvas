import { invoke, isTauri } from '@tauri-apps/api/core';
import type { HistoryItem } from '../../types';
import { ensureCacheRootReadyForWrite, localCacheManager } from '../../hooks/useCacheDirectory';
import { createHistoryTimeFields } from '../../utils/historySort';
import { writeLocalAssetVideoPreviewViaRust } from '../../utils/historyLocalAssetResolve';
import { isElectronNativeShell } from '../../utils/tauriProxy';

export type MediaDownloadHealth = { ready: boolean; message: string; version: string | null; ffmpeg: boolean };
export type MediaFormat = { id: string; quality: string; label: string; ext: string; height: number; fps: number; filesize: number | null };
export type MediaProbe = { url: string; title: string; duration: number; host: string; thumbnail?: string | null; formats: MediaFormat[]; cached: boolean };
export type MediaFile = {
    assetId: string; relativePath: string; absolutePath: string; mimeType: string; size: number;
    extension: string; title: string; width: number; height: number; sourceUrl: string; mediaType: 'video' | 'audio' | 'image' | string;
};

export function mediaDownloadDesktop(): boolean {
    return isTauri() && !isElectronNativeShell();
}

export function formatDuration(seconds: number): string {
    if (!seconds) return '时长未提供';
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function formatSize(bytes: number): string {
    if (!bytes) return '';
    return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.ceil(bytes / 1000)} KB`;
}

function failure(error: unknown): Error {
    if (error instanceof Error && error.message) return error;
    const text = typeof error === 'string' ? error : '';
    return new Error(text || '请求失败');
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (!mediaDownloadDesktop()) throw new Error('媒体下载需要桌面版，并在本机安装 yt-dlp');
    try {
        return await invoke<T>(command, args);
    } catch (error) {
        throw failure(error);
    }
}

export function mediaDownloadHealth(): Promise<MediaDownloadHealth> {
    return call('media_download_health');
}

export function mediaDownloadParse(raw: string, requestId: string): Promise<MediaProbe> {
    return call('media_download_parse', { args: { raw, requestId } });
}

export function mediaDownloadCreate(raw: string, formatId: string, cacheRoot: string, requestId: string): Promise<MediaFile> {
    return call('media_download_create', { args: { raw, formatId, cacheRoot, requestId } });
}

export function mediaDownloadCancel(requestId: string): Promise<void> {
    if (!mediaDownloadDesktop()) return Promise.resolve();
    return invoke<void>('media_download_cancel', { requestId }).catch(() => undefined);
}

export function buildMediaDownloadHistory(file: MediaFile, displayUrl: string, poster = ''): HistoryItem {
    const kind = file.mediaType === 'audio' || file.mediaType === 'image' ? file.mediaType : 'video';
    const size = file.width > 0 && file.height > 0 ? { width: file.width, height: file.height } : {};
    return {
        id: file.assetId,
        type: kind,
        url: displayUrl,
        originalUrl: displayUrl,
        thumbnailUrl: poster || undefined,
        videoPosterUrl: poster || undefined,
        ...(kind === 'audio' ? { audioUrl: displayUrl } : {}),
        prompt: `${file.title} · ${file.extension.toUpperCase()}`,
        modelName: '媒体下载',
        studioTool: 'media-download',
        status: 'completed',
        progress: 100,
        _assetId: file.assetId,
        ...createHistoryTimeFields(Date.now()),
        ...size,
    };
}

/** 把 yt-dlp 落盘结果登记进画布缓存，视频再抽一帧封面。不把整段文件读进页面。 */
export async function storeMediaDownload(file: MediaFile): Promise<HistoryItem> {
    await ensureCacheRootReadyForWrite();
    const registered = await localCacheManager.registerExistingAsset({
        assetId: file.assetId,
        relativePath: file.relativePath,
        mimeType: file.mimeType,
        size: file.size,
        absolutePath: file.absolutePath,
        remoteUrl: `file://media-download/${file.assetId}.${file.extension}`,
    });
    if (!registered) throw new Error('结果已下载，但本地缓存登记失败');
    const displayUrl = await localCacheManager.getConvertFileSrcForAsset(file.assetId);
    if (!displayUrl) throw new Error('结果已下载，但无法预览本地文件');
    const poster = file.mediaType === 'video'
        ? await writeLocalAssetVideoPreviewViaRust(file.assetId, file.relativePath).catch(() => null)
        : null;
    return buildMediaDownloadHistory(file, displayUrl, poster || '');
}
