import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { appLocalDataDir, join } from '@tauri-apps/api/path';
import { mkdir, open, remove } from '@tauri-apps/plugin-fs';
import type { HistoryItem } from '../../types';
import { ensureCacheRootReadyForWrite, localCacheManager } from '../../hooks/useCacheDirectory';
import { createHistoryTimeFields } from '../../utils/historySort';
import { persistHistoryToStorage } from '../../utils/historyPersistence';

export type ConvertInput = { path: string; name: string; bytes: number; extension: string; targets: string[] };
export type ConvertFile = { path: string; name: string; bytes: number; directory: boolean; mediaType: 'image' | 'video' | 'audio' | 'file'; mimeType: string };
export type ConvertRow = { sources: string[]; state: 'completed' | 'failed' | 'cancelled'; outputs: ConvertFile[]; error?: string; notice?: string };
export type ConvertOptions = { operation: string; target: string; quality: number; width: number; dpi: number; pages: string; compression: string; maxHeight: number; mediaQuality: string; audioBitrate: number };
export type ConvertResult = { id: string; createdAt: number; state: 'completed' | 'partial' | 'cancelled'; options: ConvertOptions; rows: ConvertRow[] };
export type ConvertHealth = { root: string; engines: { id: string; name: string; bytes: number; ready: boolean; version: string; source: string; path: string }[] };
export type ConvertProgress = { phase: string; message: string; bytesDone?: number; bytesTotal?: number; completed?: number; total?: number; rows?: ConvertRow[] };
export const CONVERT_DEFAULTS: ConvertOptions = { operation: 'convert', target: 'png', quality: 90, width: 0, dpi: 150, pages: '', compression: 'Ebook', maxHeight: 0, mediaQuality: 'Balanced', audioBitrate: 192 };
export const CONVERT_CATEGORIES = [
    { id: 'image', label: '图片', extensions: ['jpg', 'png', 'webp', 'bmp', 'tiff', 'ico', 'heic'], targets: ['jpg', 'png', 'webp', 'bmp', 'tiff', 'ico', 'pdf'], target: 'png' },
    { id: 'pdf', label: 'PDF', extensions: ['pdf'], targets: ['pdf', 'png', 'jpg', 'txt', 'docx'], target: 'png' },
    { id: 'document', label: '文档', extensions: ['doc', 'docx', 'xls', 'xlsx', 'csv', 'tsv', 'ppt', 'pptx'], targets: ['pdf', 'docx', 'xlsx', 'csv', 'tsv', 'png', 'jpg'], target: 'pdf' },
    { id: 'video', label: '视频', extensions: ['mp4', 'mov', 'mkv', 'avi', 'webm'], targets: ['mp4', 'webm', 'gif', 'mp3', 'wav'], target: 'mp4' },
    { id: 'audio', label: '音频', extensions: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg'], targets: ['mp3', 'wav', 'flac', 'm4a', 'ogg'], target: 'mp3' },
    { id: 'archive', label: '压缩包', extensions: ['zip', '7z', 'rar', 'tar', 'tgz'], targets: ['folder', 'zip', '7z'], target: 'folder' },
];
export const CONVERT_OPERATIONS = { convert: '格式转换', 'merge-pdf': '合并 PDF', 'split-pdf': '逐页拆分', 'extract-pdf': '提取页码', 'compress-pdf': '压缩 PDF', 'pack-zip': '打包 ZIP' };
export function convertTargetLabel(id: string) { return id === 'folder' ? '解压到文件夹' : id.toUpperCase(); }
export function convertBytes(bytes: number) { return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`; }
export function convertTargets(files: ConvertInput[], fallback: string[]) { return files.length ? fallback.filter(t => files.some(f => f.targets.includes(t))) : fallback; }
export function convertRequired(files: ConvertInput[], options: ConvertOptions) {
    const required = new Set(['filee']);
    if (options.operation === 'pack-zip') return [...required];
    for (const f of files) {
        if (CONVERT_CATEGORIES.slice(3, 5).some(c => c.extensions.includes(f.extension))) required.add('ffmpeg');
        if (['doc', 'docx', 'ppt', 'pptx'].includes(f.extension) || (['xls', 'xlsx', 'csv', 'tsv'].includes(f.extension) && options.target === 'pdf')) required.add('libreoffice');
    }
    return [...required];
}
export async function convertRequest<T>(request: Record<string, unknown>, requestId: string = crypto.randomUUID(), progress?: (value: ConvertProgress) => void): Promise<T> {
    if (!isTauri()) throw new Error('文件转换需要 Windows 桌面版');
    const unlisten = progress ? await listen<ConvertProgress>(`file-convert-${requestId}`, event => { if (event.payload.phase) progress(event.payload); }) : () => {};
    try { return await invoke<T>('file_convert_request', { requestId, request }); }
    catch (error) { throw new Error(error instanceof Error ? error.message : String(error)); }
    finally { unlisten(); }
}
export const cancelConvert = (requestId: string) => invoke('file_convert_cancel', { requestId });

/** WebView2 uses DOM file drops. Stream their bytes to private inputs instead of holding a whole video in memory. */
export async function stageConvertFiles(files: File[]): Promise<string[]> {
    const base = await join(await appLocalDataDir(), 'file-convert', 'inputs', crypto.randomUUID());
    const paths: string[] = [];
    try {
        for (const [i, file] of files.entries()) {
            const dir = await join(base, String(i)); await mkdir(dir, { recursive: true });
            const target = await join(dir, file.name.replace(/[\\/:*?"<>|]/g, '_'));
            const handle = await open(target, { write: true, createNew: true });
            const reader = file.stream().getReader();
            try { for (;;) { const { value, done } = await reader.read(); if (done) break; let offset = 0; while (offset < value.length) offset += await handle.write(value.subarray(offset)); } }
            finally { reader.releaseLock(); await handle.close(); }
            paths.push(target);
        }
        return paths;
    } catch (error) { await remove(base, { recursive: true }).catch(() => {}); throw error; }
}
export async function convertPreview(file: ConvertFile) {
    await invoke('allow_asset_protocol_directory', { path: file.path.replace(/[/\\][^/\\]+$/, '') });
    return convertFileSrc(file.path);
}
export async function saveConvertedMedia(file: ConvertFile): Promise<HistoryItem> {
    if (file.mediaType === 'file' || file.directory) throw new Error('此文件请另存为或打开所在位置');
    await ensureCacheRootReadyForWrite();
    const cacheRoot = localCacheManager.getDirectoryPathTauri(); if (!cacheRoot) throw new Error('请先设置本地缓存目录');
    const id = `file-convert-${crypto.randomUUID()}`, ext = file.name.split('.').pop()!;
    const folder = file.mediaType === 'image' ? 'images' : file.mediaType === 'video' ? 'videos' : 'audio';
    const relativePath = `${folder}/${id}.${ext}`, directory = await join(cacheRoot, folder);
    await mkdir(directory, { recursive: true });
    const output = await convertRequest<ConvertFile>({ action: 'export', source: file.path, destination: await join(cacheRoot, relativePath) });
    const registered = await localCacheManager.registerExistingAsset({ assetId: id, relativePath, absolutePath: output.path, mimeType: file.mimeType, size: file.bytes, remoteUrl: `file://file-convert/${id}.${ext}` });
    if (!registered) throw new Error('转换结果已保存，但素材缓存登记失败');
    const url = await localCacheManager.getConvertFileSrcForAsset(id); if (!url) throw new Error('无法读取已保存素材');
    let size = {};
    if (file.mediaType === 'image') { const image = new Image(); image.src = url; await image.decode(); size = { width: image.naturalWidth, height: image.naturalHeight }; }
    const item: HistoryItem = { id, type: file.mediaType, url, originalUrl: url, ...(file.mediaType === 'audio' ? { audioUrl: url } : {}), ...size, _assetId: id, studioTool: 'file-convert', modelName: '文件转换', prompt: file.name, status: 'completed', progress: 100, ...createHistoryTimeFields(Date.now()) };
    await persistHistoryToStorage([item], { force: true });
    return item;
}
