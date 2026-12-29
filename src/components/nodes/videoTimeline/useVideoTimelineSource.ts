import { useCallback, useRef, useState, type ChangeEvent } from 'react';
import type { CanvasNode } from '../../../types';
import { showAppToast } from '../../../utils/appToastBridge';
import type { VideoTimelineSource } from './types';
import { STILL_CLIP_SECONDS } from './VideoTimelineCanvasPicker';
import { cacheTimelineLocalFile } from './localTimelineSource';
import { captureNodeUpdate } from '../../../app/nodeCommands/nodeUpdateScope';

const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'ogg', 'm4v'];
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp'];
const LAST_DIRECTORY_KEY = 'qdm-video-timeline-last-dir';

function makeId(prefix: string): string {
    const suffix =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return `${prefix}-${suffix}`;
}

function isTauriRuntime(): boolean {
    return typeof window !== 'undefined' && '__TAURI__' in window;
}

function fileNameFromPath(path: string): string {
    return path.split(/[/\\]/).pop() || 'video.mp4';
}

function videoMime(fileName: string, fallback = ''): string {
    if (fallback) return fallback;
    const ext = fileName.split('.').pop()?.toLowerCase();
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'ogg') return 'video/ogg';
    return 'video/mp4';
}

function acceptedMedia(file: File): boolean {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    return file.type.startsWith('video/') || file.type.startsWith('image/') || [...VIDEO_EXTENSIONS, ...IMAGE_EXTENSIONS].includes(ext);
}

function readImageMetadata(url: string): Promise<{ duration: number; width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve({ duration: STILL_CLIP_SECONDS, width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => reject(new Error('无法读取图片'));
        image.src = url;
    });
}

function readMetadata(url: string): Promise<{ duration: number; width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        let settled = false;
        const timeout = window.setTimeout(() => finish(new Error('读取视频信息超时')), 15000);
        const finish = (error?: Error) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeout);
            video.onloadedmetadata = null;
            video.onerror = null;
            if (error) {
                video.removeAttribute('src');
                video.load();
                reject(error);
                return;
            }
            const result = {
                duration: Number.isFinite(video.duration) ? video.duration : 0,
                width: video.videoWidth || 0,
                height: video.videoHeight || 0,
            };
            video.removeAttribute('src');
            video.load();
            resolve(result);
        };
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        video.onloadedmetadata = () => finish();
        video.onerror = () => finish(new Error(video.error?.message || '无法读取视频'));
        video.src = url;
        video.load();
    });
}

interface UseVideoTimelineSourceOptions {
    node: CanvasNode;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    onSourceReady: (source: VideoTimelineSource, firstSource: boolean) => void;
    hasSources: boolean;
}

export function useVideoTimelineSource({
    node,
    updateNode,
    onSourceReady,
    hasSources,
}: UseVideoTimelineSourceOptions) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [loading, setLoading] = useState(false);

    const persistBlob = useCallback(async (source: VideoTimelineSource, blob: Blob, isCurrent: () => boolean) => {
        try {
            const { assetStore } = await import('../../../utils/assetStore');
            await assetStore.init();
            const assetId = source.assetId || `video_timeline_${node.id}_${source.id}`;
            const saved = await assetStore.saveBlobAsset(
                assetId,
                blob,
                `file://video-timeline/${encodeURIComponent(source.fileName)}`,
                'local',
                undefined,
            );
            if (saved && !hasSources && isCurrent()) {
                updateNode(node.id, {
                    _contentAssetId: assetId,
                    settings: { _assetId: assetId },
                });
            }
        } catch (error) {
            console.warn('[VideoTimeline] persist source failed:', error);
        }
    }, [hasSources, node.id, node.settings, updateNode]);

    const commitBlob = useCallback(async (blob: Blob, fileName: string, localFilePath?: string) => {
        const scope = captureNodeUpdate(updateNode, node.id, current => current.type === 'video-timeline');
        setLoading(true);
        const objectUrl = URL.createObjectURL(blob);
        try {
            const isImage = blob.type.startsWith('image/') || IMAGE_EXTENSIONS.includes(fileName.split('.').pop()?.toLowerCase() || '');
            const metadata = await (isImage ? readImageMetadata(objectUrl) : readMetadata(objectUrl));
            if (scope && !scope.isCurrent()) {
                URL.revokeObjectURL(objectUrl);
                return;
            }
            if (metadata.duration <= 0) throw new Error('视频时长无效');
            const source: VideoTimelineSource = {
                id: makeId('source'),
                kind: isImage ? 'image' : 'video',
                url: objectUrl,
                posterUrl: isImage ? objectUrl : undefined,
                fileName,
                duration: metadata.duration,
                width: metadata.width,
                height: metadata.height,
                assetId: `video_timeline_${node.id}_${makeId('asset')}`,
                localFilePath,
            };
            const firstSource = !hasSources;
            if (firstSource) {
                updateNode(node.id, {
                    content: objectUrl,
                    videoFileName: fileName,
                    videoMeta: { duration: metadata.duration, w: metadata.width, h: metadata.height },
                    ...(localFilePath ? { _localFilePath: localFilePath } : {}),
                });
            }
            onSourceReady(source, firstSource);
            void persistBlob(source, blob, () => !scope || scope.isCurrent());
        } catch (error) {
            URL.revokeObjectURL(objectUrl);
            const message = error instanceof Error ? error.message : '视频加载失败';
            showAppToast('error', message, 3000);
        } finally {
            setLoading(false);
        }
    }, [hasSources, node.id, onSourceReady, persistBlob, updateNode]);

    const commitLocalFile = useCallback(async (filePath: string, fileName: string) => {
        const scope = captureNodeUpdate(updateNode, node.id, current => current.type === 'video-timeline');
        setLoading(true);
        try {
            const assetId = `video_timeline_${node.id}_${makeId('asset')}`;
            const cached = await cacheTimelineLocalFile(filePath, assetId);
            if (scope && !scope.isCurrent()) return true;
            if (!cached) return false;
            const isImage = cached.mimeType.startsWith('image/');
            const metadata = await (isImage ? readImageMetadata(cached.url) : readMetadata(cached.url));
            if (scope && !scope.isCurrent()) return true;
            if (metadata.duration <= 0) throw new Error('视频时长无效');
            const source: VideoTimelineSource = {
                id: makeId('source'), kind: isImage ? 'image' : 'video',
                url: cached.url, posterUrl: isImage ? cached.url : undefined,
                fileName, ...metadata, assetId, localFilePath: cached.localFilePath,
            };
            if (!hasSources) updateNode(node.id, {
                content: source.url, _contentAssetId: assetId, _localFilePath: source.localFilePath,
                videoFileName: fileName, videoMeta: { duration: metadata.duration, w: metadata.width, h: metadata.height },
                settings: { _assetId: assetId },
            });
            onSourceReady(source, !hasSources);
            return true;
        } catch (error) {
            showAppToast('error', error instanceof Error ? error.message : '视频加载失败', 3000);
            return true;
        } finally {
            setLoading(false);
        }
    }, [hasSources, node.id, onSourceReady, updateNode]);

    const commitFile = useCallback(async (file: File) => {
        if (!acceptedMedia(file)) {
            showAppToast('error', '请选择视频或图片文件', 3000);
            return;
        }
        const localFilePath =
            typeof (file as File & { path?: unknown }).path === 'string'
                ? (file as File & { path: string }).path
                : undefined;
        if (isTauriRuntime() && localFilePath) {
            if (await commitLocalFile(localFilePath, file.name || fileNameFromPath(localFilePath))) return;
            try {
                const { readFileAsBlob } = await import('../../../utils/tauriBinaryIpc');
                const raw = await readFileAsBlob(localFilePath);
                const blob = raw.type ? raw : new Blob([raw], { type: videoMime(file.name, file.type) });
                await commitBlob(blob, file.name || fileNameFromPath(localFilePath), localFilePath);
                return;
            } catch (error) {
                console.warn('[VideoTimeline] local file read failed, using File object:', error);
            }
        }
        await commitBlob(file, file.name, localFilePath);
    }, [commitBlob, commitLocalFile]);

    const chooseVideo = useCallback(async () => {
        if (!isTauriRuntime()) {
            inputRef.current?.click();
            return;
        }
        try {
            const { open } = await import('@tauri-apps/plugin-dialog');
            const selected = await open({
                multiple: false,
                directory: false,
                title: '选择时间线素材',
                defaultPath: localStorage.getItem(LAST_DIRECTORY_KEY) || undefined,
                filters: [{ name: '视频和图片', extensions: [...VIDEO_EXTENSIONS, ...IMAGE_EXTENSIONS] }],
            });
            if (!selected || typeof selected !== 'string') return;
            const directory = selected.replace(/[/\\][^/\\]+$/, '');
            if (directory && directory !== selected) localStorage.setItem(LAST_DIRECTORY_KEY, directory);
            if (await commitLocalFile(selected, fileNameFromPath(selected))) return;
            const { readFileAsBlob } = await import('../../../utils/tauriBinaryIpc');
            const raw = await readFileAsBlob(selected);
            const fileName = fileNameFromPath(selected);
            const blob = raw.type ? raw : new Blob([raw], { type: videoMime(fileName) });
            await commitBlob(blob, fileName, selected);
        } catch (error) {
            console.warn('[VideoTimeline] choose video failed:', error);
            inputRef.current?.click();
        }
    }, [commitBlob, commitLocalFile]);

    const onFileChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void commitFile(file);
    }, [commitFile]);

    return { inputRef, onFileChange, loading, chooseVideo, commitFile };
}
