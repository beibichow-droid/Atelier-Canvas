import { Channel, invoke } from '@tauri-apps/api/core';
import { writeBlobToFile } from '../../../utils/tauriBinaryIpc';
import type { VideoTimelineClip, VideoTimelineSource } from './types';

interface TimelineExportProgress {
    phase: 'preparing' | 'rendering' | 'packaging';
    progress: number;
    message: string;
}

interface NativeExportClip { input: string; sourceStart: number; sourceEnd: number; kind?: 'image' }
export interface NativeExportResult {
    outputPath: string;
    fileName: string;
    clipCount: number;
    durationSeconds: number;
    size: number;
    width: number;
    height: number;
}
export interface ExportVideoTimelineOptions {
    clips: VideoTimelineClip[];
    sources: VideoTimelineSource[];
    suggestedName: string;
    /** Bot deliveries already have a workspace destination; the timeline UI still opens Save. */
    outputPath?: string;
    muted?: boolean;
    objectFit?: 'contain' | 'cover';
    signal?: AbortSignal;
    onProgress?: (progress: TimelineExportProgress) => void;
}
export type ExportVideoTimelineOutcome = { cancelled: true } | { cancelled: false; result: NativeExportResult };

export function timelineExportFileName(raw: string): string {
    const stem = raw.trim().replace(/\.mp4$/i, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '').slice(0, 120);
    if (!stem) throw new Error('请输入文件名');
    return `${/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem) ? '_' : ''}${stem}.mp4`;
}

export function validateTimelineExport(clips: VideoTimelineClip[], sources: VideoTimelineSource[]): number {
    if (!clips.length) throw new Error('请先向时间线添加素材');
    const byId = new Map(sources.map(source => [source.id, source]));
    return clips.reduce((total, clip, index) => {
        const source = byId.get(clip.sourceId);
        if (!source || (!source.url?.trim() && !source.assetId && !source.localFilePath)) throw new Error(`第 ${index + 1} 个片段的素材已丢失`);
        if (!Number.isFinite(clip.sourceStart) || !Number.isFinite(clip.sourceEnd) || clip.sourceStart < 0 || clip.sourceEnd <= clip.sourceStart) throw new Error(`第 ${index + 1} 个片段的裁剪范围无效`);
        if (!Number.isFinite(source.duration) || source.duration <= 0) throw new Error(`第 ${index + 1} 个片段的素材尚未就绪`);
        if (source.kind !== 'image' && clip.sourceEnd > source.duration + 1 / 30) throw new Error(`第 ${index + 1} 个片段超出源视频时长`);
        return total + clip.sourceEnd - clip.sourceStart;
    }, 0);
}

function checkCancelled(signal: AbortSignal): void {
    if (signal.aborted) throw new DOMException('导出已取消', 'AbortError');
}
function isDesktopRuntime(): boolean {
    const runtime = window as Window & { __TAURI__?: unknown; __TAURI_INTERNALS__?: unknown };
    return Boolean(runtime.__TAURI__ || runtime.__TAURI_INTERNALS__);
}
function extensionForSource(source: VideoTimelineSource): string {
    return source.fileName.match(/\.([a-z0-9]{2,5})$/i)?.[1] || source.url.match(/\.([a-z0-9]{2,5})(?:[?#].*)?$/i)?.[1] || (source.kind === 'image' ? 'png' : 'mp4');
}
function joinDesktopPath(directory: string, name: string): string {
    return `${directory.replace(/[\\/]+$/, '')}${directory.includes('\\') ? '\\' : '/'}${name}`;
}
function localInput(source: VideoTimelineSource): string | null {
    if (source.localFilePath?.trim()) return source.localFilePath.trim();
    const url = source.url.trim();
    return /^(file:|[A-Za-z]:[\\/]|\/|\\\\)/i.test(url) ? url : null;
}
async function cachedInput(source: VideoTimelineSource): Promise<string | null> {
    if (!source.assetId) return null;
    try {
        const { localCacheManager } = await import('../../../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        const path = await localCacheManager.getAssetSourcePath(source.assetId);
        const { exists } = await import('@tauri-apps/plugin-fs');
        return path && await exists(path) ? path : null;
    } catch { return null; }
}
async function loadSourceBlob(source: VideoTimelineSource, signal: AbortSignal): Promise<Blob> {
    try {
        const response = await fetch(source.url, { signal });
        if (response.ok) return await response.blob();
    } catch { checkCancelled(signal); }
    if (source.assetId) {
        const { assetStore } = await import('../../../utils/assetStore');
        const blob = await assetStore.getAssetBlob(source.assetId);
        if (blob) return blob;
    }
    throw new Error(`无法读取源素材：${source.fileName}`);
}
async function cleanupInputs(directory?: string) {
    if (directory) await invoke('cleanup_video_timeline_export_temp_dir', { directory }).catch(() => undefined);
}
async function resolveNativeInputs(sources: VideoTimelineSource[], signal: AbortSignal) {
    const inputs = new Map<string, string>();
    let temporaryInputDirectory: string | undefined;
    try {
        for (const [index, source] of sources.entries()) {
            checkCancelled(signal);
            const candidate = localInput(source);
            const { exists } = await import('@tauri-apps/plugin-fs');
            const path = (candidate && (/^file:/i.test(candidate) || await exists(candidate).catch(() => true)) ? candidate : null) || await cachedInput(source);
            checkCancelled(signal);
            if (path || /^https?:/i.test(source.url)) {
                inputs.set(source.id, path || source.url);
                continue;
            }
            temporaryInputDirectory ||= await invoke<string>('get_export_temp_dir');
            const blob = await loadSourceBlob(source, signal);
            checkCancelled(signal);
            const tempPath = joinDesktopPath(temporaryInputDirectory, `timeline-source-${index}.${({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' } as Record<string, string>)[blob.type] || extensionForSource(source)}`);
            await writeBlobToFile(tempPath, blob);
            inputs.set(source.id, tempPath);
        }
        return { inputs, temporaryInputDirectory };
    } catch (error) { await cleanupInputs(temporaryInputDirectory); throw error; }
}
export function buildNativeExportClips(clips: VideoTimelineClip[], inputBySourceId: ReadonlyMap<string, string>, sources: VideoTimelineSource[] = []): NativeExportClip[] {
    const images = new Set(sources.filter(source => source.kind === 'image').map(source => source.id));
    return clips.map((clip, index) => {
        const input = inputBySourceId.get(clip.sourceId);
        if (!input) throw new Error(`第 ${index + 1} 个片段的源视频已丢失`);
        if (!Number.isFinite(clip.sourceStart) || !Number.isFinite(clip.sourceEnd) || clip.sourceStart < 0 || clip.sourceEnd <= clip.sourceStart) throw new Error(`第 ${index + 1} 个片段的裁剪范围无效`);
        return { input, sourceStart: clip.sourceStart, sourceEnd: clip.sourceEnd, ...(images.has(clip.sourceId) ? { kind: 'image' as const } : {}) };
    });
}
export async function exportVideoTimeline({ clips, sources, suggestedName, outputPath: destination, muted = false, objectFit = 'contain', signal = new AbortController().signal, onProgress }: ExportVideoTimelineOptions): Promise<ExportVideoTimelineOutcome> {
    validateTimelineExport(clips, sources);
    if (!isDesktopRuntime()) throw new Error('视频合成导出需要在桌面客户端中使用');
    checkCancelled(signal);
    const date = new Date();
    const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('');
    const fileName = timelineExportFileName(`${suggestedName.replace(/\.[a-z0-9]{2,5}$/i, '').trim() || '剪辑时间线'}-合并-${stamp}`);
    const { save } = await import('@tauri-apps/plugin-dialog');
    const selected = destination || await save({ title: '导出合并时间线', defaultPath: fileName, filters: [{ name: 'MP4 视频', extensions: ['mp4'] }] });
    if (!selected) return { cancelled: true };
    const outputPath = /\.mp4$/i.test(selected) ? selected : `${selected}.mp4`;
    const jobId = crypto.randomUUID();
    checkCancelled(signal);
    const referenced = new Set(clips.map(clip => clip.sourceId));
    const exportSources = sources.filter(source => referenced.has(source.id));
    const firstSource = sources.find(source => source.id === clips[0].sourceId);
    let temporaryInputDirectory: string | undefined;
    const cancelNative = () => { void invoke('cancel_video_timeline_export', { jobId }).catch(() => undefined); };
    signal.addEventListener('abort', cancelNative);
    try {
        onProgress?.({ phase: 'preparing', progress: 0, message: '正在准备原始素材…' });
        const resolved = await resolveNativeInputs(exportSources, signal);
        temporaryInputDirectory = resolved.temporaryInputDirectory;
        checkCancelled(signal);
        const channel = new Channel<TimelineExportProgress>();
        channel.onmessage = progress => { if (signal.aborted) cancelNative(); else onProgress?.(progress); };
        const result = await invoke<NativeExportResult>('export_video_timeline', {
            args: { clips: buildNativeExportClips(clips, resolved.inputs, exportSources), outputPath, targetWidth: firstSource?.width || 1280, targetHeight: firstSource?.height || 720, muted, objectFit, jobId, temporaryInputDirectory },
            onProgress: channel,
        });
        checkCancelled(signal);
        return { cancelled: false, result };
    } catch (error) {
        if (signal.aborted || String(error).includes('导出已取消')) throw new DOMException('导出已取消', 'AbortError');
        throw error;
    } finally { signal.removeEventListener('abort', cancelNative); await cleanupInputs(temporaryInputDirectory); }
}
