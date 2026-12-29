import React, { useMemo, useRef, useEffect, useLayoutEffect, useCallback, useState } from 'react';
import { Video, CheckCircle2, Loader2 } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import { useLazyContent, useLazyContents } from '../../hooks/useLazyContent';
import { isVideoUrl } from '../../utils/image';
import { getViewportMediaShellClass } from '../../utils/viewportMediaShell';
import { useMediaNodeLabelDeferEffect } from '../../utils/mediaNodeLabelDefer';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { showAppToast } from '../../utils/appToastBridge';
import { releaseTransientBlobUrlIfUnprotected } from '../../utils/helpers';
import { pickOssVideoImagePosterUrl } from '../../utils/globalOssMaterial';
import { SimpleVideoPlayer } from '../UI/SimpleVideoPlayer';
import { CanvasMediaThumbShell } from './CanvasMediaThumbShell';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface FrameContextMenuState {
    visible: boolean;
    x: number;
    y: number;
    nodeId: string | null;
    frame: { url: string; time: number } | null;
}

interface VideoInputNodeInlineProps {
    node: CanvasNode;
    nodes?: CanvasNode[];
    connections?: Connection[];
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    frameSelectionRef: React.MutableRefObject<Record<string, number>>;
    setFrameContextMenu: React.Dispatch<React.SetStateAction<FrameContextMenuState>>;
    renderQuality?: 'low' | 'medium' | 'high';
}

const VIDEO_INPUT_LAST_DIR_KEY = 'qdm-video-input-last-dir';
const VIDEO_FILE_EXTENSIONS = ['mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'ogg', 'm4v'];

function isTauriRuntime(): boolean {
    return typeof window !== 'undefined' && '__TAURI__' in window;
}

function getFileNameFromPath(filePath: string): string {
    return filePath.split(/[/\\]/).pop() || 'video.mp4';
}

function getFileExt(fileName: string): string {
    return fileName.split('.').pop()?.toLowerCase() || '';
}

function isAcceptedVideoFile(file: File): boolean {
    return file.type.startsWith('video/') || VIDEO_FILE_EXTENSIONS.includes(getFileExt(file.name));
}

function isHttpUrl(src: string): boolean {
    return /^https?:\/\//i.test(src);
}

function isDirectPlayableVideoUrl(src: string | null | undefined): src is string {
    if (!src || typeof src !== 'string') return false;
    if (src.startsWith('blob:') || src.startsWith('data:video/')) return true;
    if (isHttpUrl(src) && isVideoUrl(src)) return true;
    return false;
}

function guessVideoMimeFromUrl(src: string): string {
    const ext = getFileExt(src.split('?')[0] || '');
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'ogg') return 'video/ogg';
    return 'video/mp4';
}

async function remoteVideoToObjectUrl(src: string): Promise<{ url: string; revoke: () => void } | null> {
    try {
        const response = await fetch(src, { mode: 'cors' });
        if (response.ok) {
            const blob = await response.blob();
            const typedBlob = blob.type ? blob : new Blob([blob], { type: guessVideoMimeFromUrl(src) });
            const url = URL.createObjectURL(typedBlob);
            return { url, revoke: () => URL.revokeObjectURL(url) };
        }
    } catch {
        // Tauri/WebView 或 OSS 跨域失败时走 Rust 二进制下载兜底。
    }

    if (isTauriRuntime()) {
        try {
            const { fetchRemoteImageAsBlob } = await import('../../utils/tauriBinaryIpc');
            const blob = await fetchRemoteImageAsBlob(src);
            const typedBlob = blob.type ? blob : new Blob([blob], { type: guessVideoMimeFromUrl(src) });
            const url = URL.createObjectURL(typedBlob);
            return { url, revoke: () => URL.revokeObjectURL(url) };
        } catch (err) {
            console.warn('[VideoInputNodeInline] remote video blob fallback failed:', err);
        }
    }

    return null;
}

async function prepareVideoUrlForExtraction(src: string): Promise<{ url: string; revoke: (() => void) | null }> {
    if (isHttpUrl(src)) {
        const objectUrl = await remoteVideoToObjectUrl(src);
        if (objectUrl) return objectUrl;
    }
    return { url: src, revoke: null };
}

function readVideoMetadata(src: string): Promise<{ duration: number; w: number; h: number } | null> {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        let settled = false;
        let timeout: number;
        const finish = (meta: { duration: number; w: number; h: number } | null) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            video.onloadedmetadata = null;
            video.onerror = null;
            video.removeAttribute('src');
            video.load();
            resolve(meta);
        };
        timeout = window.setTimeout(() => finish(null), 8000);
        video.preload = 'metadata';
        video.onloadedmetadata = () => {
            const duration = Number.isFinite(video.duration) ? video.duration : 0;
            finish({ duration, w: video.videoWidth || 0, h: video.videoHeight || 0 });
        };
        video.onerror = () => finish(null);
        video.src = src;
        video.load();
    });
}

function loadVideoMetadata(src: string): Promise<HTMLVideoElement> {
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        let settled = false;
        let timeout: number;
        const finish = (err?: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            video.onloadedmetadata = null;
            video.onerror = null;
            if (err) {
                video.removeAttribute('src');
                video.load();
                reject(err);
            } else {
                resolve(video);
            }
        };
        timeout = window.setTimeout(() => finish(new Error('视频加载超时')), 15000);
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        if (isHttpUrl(src)) video.crossOrigin = 'anonymous';
        video.onloadedmetadata = () => finish();
        video.onerror = () => finish(new Error(video.error?.message || '视频加载失败'));
        video.src = src;
        video.load();
    });
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
    return new Promise((resolve, reject) => {
        // 同位置 seek：规范允许不触发 seeked（首帧 t=0 时 currentTime 已是 0），直接返回避免挂起/整批中止
        if (Math.abs(video.currentTime - time) <= 0.01) {
            resolve();
            return;
        }
        let settled = false;
        let timeout: number;
        const cleanup = () => {
            video.onseeked = null;
            video.onerror = null;
            clearTimeout(timeout);
        };
        const finish = (err?: Error) => {
            if (settled) return;
            settled = true;
            cleanup();
            err ? reject(err) : resolve();
        };
        timeout = window.setTimeout(() => finish(new Error('视频定位超时')), 10000);
        video.onseeked = () => finish();
        video.onerror = () => finish(new Error(video.error?.message || '视频定位失败'));
        video.currentTime = time;
    });
}

function canvasToJpegDataUrl(canvas: HTMLCanvasElement, quality: number): Promise<string> {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (!blob) {
                reject(new Error('视频帧编码失败'));
                return;
            }
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error || new Error('视频帧读取失败'));
            reader.readAsDataURL(blob);
        }, 'image/jpeg', quality);
    });
}

export const VideoInputNodeInline: React.FC<VideoInputNodeInlineProps> = ({
    node,
    nodes = [],
    connections = [],
    isDark,
    updateNode,
    frameSelectionRef,
    setFrameContextMenu,
    renderQuality = 'high'
}) => {
    useUiLanguage();
    // 上游图片输入节点含视频时，作为可识别的视频源（无本地视频时显示）
    const upstreamVideoContent = useMemo(() => {
        if (node.content) return null;
        const nodesMap = new Map(nodes.map(n => [n.id, n]));
        for (const c of connections) {
            if (c.to !== node.id) continue;
            const source = nodesMap.get(c.from);
            if (source?.type === 'input-image' && source.content) {
                const content = source.content as string;
                if (isVideoUrl(content) || content.startsWith('blob:')) return content;
            }
        }
        return null;
    }, [node.id, node.content, nodes, connections]);

    // 有效视频源：本地内容 或 上游图片输入节点传入的视频（统一走懒加载以支持 content_ref 等）
    const effectiveContentSource = node.content || upstreamVideoContent || null;
    const contentAssetId =
        (node as { _contentAssetId?: string })._contentAssetId ||
        ((node.settings as Record<string, unknown> | undefined)?._assetId as string | undefined);
    const { content: loadedContent, isLoading: isContentLoading } = useLazyContent(effectiveContentSource ?? undefined, {
        nodeType: 'video-input',
        preferConstantDisplay: true,
        // 本地上传/拖拽的 blob: 须允许会话 URL，否则 useLazyContent 会当作 dead blob 清空导致不显示
        allowSessionBlob: true,
        allowDirectOssUrl: true,
        blobRecoveryAssetIds: contentAssetId ? [contentAssetId] : undefined,
        onBlobUrlRecovered: (newUrl) => updateNode(node.id, { content: newUrl }),
    });
    const lastStableContentRef = useRef<string | null>(null);
    useEffect(() => {
        if (loadedContent && loadedContent.trim().length > 0) {
            lastStableContentRef.current = loadedContent;
            return;
        }
        if (isDirectPlayableVideoUrl(effectiveContentSource)) {
            lastStableContentRef.current = effectiveContentSource;
            return;
        }
        if (!effectiveContentSource) {
            lastStableContentRef.current = null;
        }
    }, [loadedContent, effectiveContentSource]);
    const displayContent =
        loadedContent ||
        (isDirectPlayableVideoUrl(effectiveContentSource) ? effectiveContentSource : null) ||
        lastStableContentRef.current ||
        null;

    // 缩略图网格滚动位置持久化，避免移动视窗后再回来时滚动被重置
    const framesGridRef = useRef<HTMLDivElement>(null);
    const videoFileInputRef = useRef<HTMLInputElement>(null);
    const savedScrollTop = (node.settings as Record<string, unknown> | undefined)?.videoFramesScrollTop as number | undefined;
    const savedVideoCurrentTime = (node.settings as Record<string, unknown> | undefined)?.videoCurrentTime as number | undefined;
    const scrollSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const videoTimeSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const videoElementRef = useRef<HTMLVideoElement | null>(null);
    const handleFramesGridScroll = useCallback(() => {
        const el = framesGridRef.current;
        if (!el) return;
        if (scrollSaveTimerRef.current) clearTimeout(scrollSaveTimerRef.current);
        scrollSaveTimerRef.current = setTimeout(() => {
            scrollSaveTimerRef.current = null;
            const top = el.scrollTop;
            if (savedScrollTop !== top) {
                updateNode(node.id, { settings: { ...node.settings, videoFramesScrollTop: top } });
            }
        }, 150);
    }, [node.id, node.settings, updateNode, savedScrollTop]);
    // 恢复滚动位置：节点移出视口会卸载，拖回后重新挂载，需在布局后恢复；网格内容懒加载后高度变化，用 ResizeObserver 再次恢复
    const applySavedScroll = useCallback((el: HTMLDivElement) => {
        const count = (node.frames as unknown[])?.length ?? 0;
        if (count === 0) return;
        const want = typeof savedScrollTop === 'number' && savedScrollTop >= 0 ? savedScrollTop : 0;
        if (Math.abs(el.scrollTop - want) > 2) {
            el.scrollTop = Math.min(want, el.scrollHeight - el.clientHeight);
        }
    }, [node.frames, savedScrollTop]);

    useLayoutEffect(() => {
        const el = framesGridRef.current;
        const count = (node.frames as unknown[])?.length ?? 0;
        if (!el || count === 0) return;
        applySavedScroll(el);
        const ro = new ResizeObserver(() => {
            if (framesGridRef.current) applySavedScroll(framesGridRef.current);
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [node.frames, savedScrollTop, applySavedScroll]);

    // 延迟再恢复一次，应对懒加载图片导致的高度延后变化
    useEffect(() => {
        const el = framesGridRef.current;
        const count = (node.frames as unknown[])?.length ?? 0;
        if (!el || count === 0) return;
        const t1 = setTimeout(() => applySavedScroll(el), 100);
        const t2 = setTimeout(() => applySavedScroll(el), 400);
        return () => { clearTimeout(t1); clearTimeout(t2); };
    }, [node.frames, savedScrollTop, applySavedScroll]);

    useEffect(() => {
        const videoEl = videoElementRef.current;
        if (!videoEl) return;
        if (renderQuality !== 'high') {
            try {
                videoEl.pause();
            } catch {
                // ignore
            }
        }
    }, [renderQuality, displayContent]);

    useEffect(() => {
        const videoEl = videoElementRef.current;
        if (!videoEl || !displayContent) return;
        const handler = () => {
            if (videoTimeSaveTimerRef.current) return;
            // 仅低频落盘进度（用于节点移出视口后恢复），避免每次 timeupdate 重渲染整个节点（含帧缩略图网格）
            videoTimeSaveTimerRef.current = setTimeout(() => {
                videoTimeSaveTimerRef.current = null;
                const t = videoEl.currentTime;
                const prev = (node.settings as Record<string, unknown> | undefined)?.videoCurrentTime as number | undefined;
                if (typeof prev === 'number' && Math.abs(prev - t) < 0.5) return;
                updateNode(node.id, { settings: { ...node.settings, videoCurrentTime: t } });
            }, 2000);
        };
        videoEl.addEventListener('timeupdate', handler);
        return () => {
            videoEl.removeEventListener('timeupdate', handler);
            if (videoTimeSaveTimerRef.current) {
                clearTimeout(videoTimeSaveTimerRef.current);
                videoTimeSaveTimerRef.current = null;
            }
        };
    }, [displayContent, node.id, node.settings, updateNode]);

    const existingFrameCount = (node.frames as Array<{ url: string; time: number }> | undefined)?.length ?? 0;
    const [isUploadingVideo, setIsUploadingVideo] = useState(false);

    const persistVideoBlobAsset = useCallback(async (blob: Blob, fileName: string) => {
        try {
            const { assetStore } = await import('../../utils/assetStore');
            await assetStore.init();
            const assetId = `video_input_${node.id}`;
            const ok = await assetStore.saveBlobAsset(
                assetId,
                blob,
                `file://video-input/${encodeURIComponent(fileName)}`,
                'local',
                undefined,
            );
            if (ok) {
                updateNode(node.id, {
                    _contentAssetId: assetId,
                    settings: { ...node.settings, _assetId: assetId },
                });
            }
        } catch (err) {
            console.warn('[VideoInputNodeInline] persist video asset failed:', err);
        }
    }, [node.id, node.settings, updateNode]);

    const commitVideoSource = useCallback(async (
        src: string,
        fileName: string,
        options: { clearFrames?: boolean; localFilePath?: string; blob?: Blob } = {},
    ) => {
        const { extractNodeNameFromFileName } = await import('../../hooks/useFileDropHandler');
        const nodeName = extractNodeNameFromFileName(fileName);
        // 【P14】换视频前回收旧 blob URL（旧 content / _blobUrl），避免每次换视频泄漏完整视频 Blob
        const prevContent = typeof node.content === 'string' ? node.content : '';
        const prevBlobUrl = String(
            (node.settings as Record<string, unknown> | undefined)?._blobUrl || '',
        ).trim();
        const updates: Partial<CanvasNode> = {
            content: src,
            videoFileName: fileName,
            nodeName,
            errorMsg: undefined,
            ...(options.localFilePath ? { _localFilePath: options.localFilePath } : {}),
            settings: {
                ...node.settings,
                ...(src.startsWith('blob:') ? { _blobUrl: src } : {}),
            },
        };
        if (options.clearFrames) {
            updates.frames = [];
            updates.selectedKeyframes = [];
            updates.settings = {
                ...(updates.settings as Record<string, unknown>),
                videoFramesScrollTop: 0,
                videoCurrentTime: 0,
            };
        }
        updateNode(node.id, updates);
        if (prevContent.startsWith('blob:') && prevContent !== src) {
            releaseTransientBlobUrlIfUnprotected(prevContent);
        }
        if (prevBlobUrl.startsWith('blob:') && prevBlobUrl !== src) {
            releaseTransientBlobUrlIfUnprotected(prevBlobUrl);
        }

        if (options.blob && options.blob.size > 0) {
            void persistVideoBlobAsset(options.blob, fileName);
        }

        const videoMeta = await readVideoMetadata(src);
        if (videoMeta) {
            updateNode(node.id, { videoMeta });
        }
    }, [node.id, node.content, node.settings, updateNode, persistVideoBlobAsset]);

    const commitVideoFile = useCallback(async (file: File, clearFrames = false) => {
        if (!isAcceptedVideoFile(file)) {
            showAppToast('error', '不支持的视频格式', 3000);
            return;
        }
        setIsUploadingVideo(true);
        try {
            const localFilePath = typeof (file as File & { path?: unknown }).path === 'string'
                ? (file as File & { path: string }).path
                : undefined;
            if (isTauriRuntime() && localFilePath) {
                try {
                    const { readFileAsBlob } = await import('../../utils/tauriBinaryIpc');
                    const blob = await readFileAsBlob(localFilePath);
                    const typedBlob = blob.type ? blob : new Blob([blob], { type: file.type || guessVideoMimeFromUrl(file.name) });
                    const url = URL.createObjectURL(typedBlob);
                    await commitVideoSource(url, file.name || getFileNameFromPath(localFilePath), {
                        clearFrames,
                        localFilePath,
                        blob: typedBlob,
                    });
                    return;
                } catch (err) {
                    console.warn('[VideoInputNodeInline] read dropped local video failed, fallback to File object:', err);
                }
            }
            const url = URL.createObjectURL(file);
            await commitVideoSource(url, file.name, {
                clearFrames,
                ...(localFilePath ? { localFilePath } : {}),
                blob: file,
            });
        } catch (err) {
            console.warn('[VideoInputNodeInline] commit video file failed:', err);
            showAppToast('error', '视频加载失败，请重试', 3000);
        } finally {
            setIsUploadingVideo(false);
        }
    }, [commitVideoSource]);

    // 处理视频拖放
    const handleDrop = useCallback(async (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const file = e.dataTransfer.files[0];
        if (!file) return;
        await commitVideoFile(file, Boolean(node.content || existingFrameCount > 0));
    }, [commitVideoFile, existingFrameCount, node.content]);

    // 处理视频文件选择
    const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>, clearFrames = false) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        await commitVideoFile(file, clearFrames);
    }, [commitVideoFile]);

    const handleChooseVideo = useCallback(async (clearFrames = false) => {
        if (!isTauriRuntime()) {
            videoFileInputRef.current?.click();
            return;
        }
        setIsUploadingVideo(true);
        try {
            const { open } = await import('@tauri-apps/plugin-dialog');
            const lastDir = typeof localStorage !== 'undefined' ? localStorage.getItem(VIDEO_INPUT_LAST_DIR_KEY) : undefined;
            const selected = await open({
                multiple: false,
                directory: false,
                title: '选择视频',
                defaultPath: lastDir || undefined,
                filters: [{ name: '视频', extensions: VIDEO_FILE_EXTENSIONS }],
            });
            if (!selected || typeof selected !== 'string') return;
            const filePath = selected;
            try {
                const dir = filePath.replace(/[/\\][^/\\]+$/, '');
                if (dir && dir !== filePath) localStorage.setItem(VIDEO_INPUT_LAST_DIR_KEY, dir);
            } catch {
                /* ignore */
            }
            const { readFileAsBlob } = await import('../../utils/tauriBinaryIpc');
            const blob = await readFileAsBlob(filePath);
            const fileName = getFileNameFromPath(filePath);
            const typedBlob = blob.type ? blob : new Blob([blob], { type: guessVideoMimeFromUrl(fileName) });
            await commitVideoSource(URL.createObjectURL(typedBlob), fileName, {
                clearFrames,
                localFilePath: filePath,
                blob: typedBlob,
            });
        } catch (err) {
            console.warn('[VideoInputNodeInline] choose video failed:', err);
            showAppToast('error', '视频加载失败，请重试', 3000);
            videoFileInputRef.current?.click();
        } finally {
            setIsUploadingVideo(false);
        }
    }, [commitVideoSource]);

    const extractFramesFromCurrentVideo = useCallback(async (mode: 'auto' | 'smart') => {
        const videoUrl = node.content || upstreamVideoContent || null;
        if (!videoUrl) return;
        // content_ref / OSS 缩略引用优先使用懒加载解析后的真实 URL；本地 blob 则直接使用。
        const finalUrl = displayContent || node.content || videoUrl;
        if (!finalUrl || finalUrl.startsWith('content_ref:')) return;

        let prepared: { url: string; revoke: (() => void) | null } | null = null;
        let video: HTMLVideoElement | null = null;
        updateNode(node.id, { extractingFrames: true, errorMsg: undefined });
        try {
            prepared = await prepareVideoUrlForExtraction(finalUrl);
            video = await loadVideoMetadata(prepared.url);
            const duration = Number.isFinite(video.duration) ? video.duration : 0;
            if (duration <= 0) throw new Error('无法读取视频时长');

            const times: number[] = [];
            if (mode === 'auto') {
                const fps = 2;
                // 抽帧上限：长视频按 2fps 会产出数百~上千帧，每帧全分辨率 dataURL 会撑爆节点状态与内存
                const AUTO_MAX_FRAMES = 60;
                for (let t = 0, i = 0; t < duration && i < AUTO_MAX_FRAMES; t += 1 / fps, i++) {
                    times.push(t);
                }
            } else {
                const numFrames = Math.min(30, Math.max(1, Math.ceil(duration)));
                for (let i = 0; i < numFrames; i++) {
                    times.push((i / numFrames) * duration);
                }
            }

            // 缩略图降采样：显示网格只需小图，避免全分辨率 drawImage + JPEG 编码阻塞主线程
            const FRAME_THUMB_MAX_SIDE = 480;
            const srcW = video.videoWidth || 1;
            const srcH = video.videoHeight || 1;
            const scale = Math.min(1, FRAME_THUMB_MAX_SIDE / Math.max(srcW, srcH));
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas 初始化失败');
            canvas.width = Math.max(1, Math.round(srcW * scale));
            canvas.height = Math.max(1, Math.round(srcH * scale));

            const frames: Array<{ url: string; time: number }> = [];
            for (const t of times) {
                const safeTime = Math.max(0, Math.min(t, duration - 0.001));
                await seekVideo(video, safeTime);
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                // toBlob 的 JPEG 编码是异步任务，避免 toDataURL 连续同步编码卡住画布拖拽。
                const frameUrl = await canvasToJpegDataUrl(canvas, 0.75);
                frames.push({ url: frameUrl, time: safeTime });
            }

            updateNode(node.id, { frames, selectedKeyframes: [], extractingFrames: false, errorMsg: undefined });
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.warn('[VideoInputNodeInline] extract frames failed:', err);
            updateNode(node.id, { extractingFrames: false, errorMsg: `抽帧失败：${message}` });
        } finally {
            if (video) {
                video.removeAttribute('src');
                video.load();
            }
            prepared?.revoke?.();
        }
    }, [node.id, node.content, upstreamVideoContent, displayContent, updateNode]);

    // 自动抽帧（2fps）- 支持本地上传、节点链接视频与 OSS 视频
    const handleAutoExtractFrames = useCallback(() => {
        void extractFramesFromCurrentVideo('auto');
    }, [extractFramesFromCurrentVideo]);

    // 智能抽帧 - 支持本地上传、节点链接视频与 OSS 视频
    const handleSmartExtractFrames = useCallback(() => {
        void extractFramesFromCurrentVideo('smart');
    }, [extractFramesFromCurrentVideo]);

    // 帧点击处理
    const handleFrameClick = (e: React.MouseEvent, frame: { url: string; time: number }, idx: number) => {
        const frames = (node.frames as Array<{ url: string; time: number }>) || [];
        const currentSelected = (node.selectedKeyframes as Array<{ url: string; time: number }>) || [];
        const keyOf = (f: { url: string; time: number }) => `${f.time}-${f.url}`;
        const frameMap = new Map(frames.map(f => [keyOf(f), f]));
        let nextSelected = [...currentSelected];

        if (e.shiftKey && frameSelectionRef.current[node.id] !== undefined && frames.length > 0) {
            // Shift 多选：选中第一张到最后一张之间的所有帧
            const lastIndex = frameSelectionRef.current[node.id];
            const start = Math.min(lastIndex, idx);
            const end = Math.max(lastIndex, idx);
            const rangeFrames = frames.slice(start, end + 1);
            const selectedKeys = new Set(nextSelected.map(keyOf));
            rangeFrames.forEach(f => selectedKeys.add(keyOf(f)));
            nextSelected = Array.from(selectedKeys).map(k => frameMap.get(k)).filter(Boolean) as Array<{ url: string; time: number }>;
        } else {
            // 普通点击：切换选中状态
            const exists = nextSelected.some(f => keyOf(f) === keyOf(frame));
            nextSelected = exists 
                ? nextSelected.filter(f => keyOf(f) !== keyOf(frame))
                : [...nextSelected, frame];
        }

        frameSelectionRef.current[node.id] = idx;
        updateNode(node.id, { selectedKeyframes: nextSelected });
    };

    const frames = (node.frames as Array<{ url: string; time: number }>) || [];
    const currentSelected = (node.selectedKeyframes as Array<{ url: string; time: number }>) || [];
    const keyOf = (f: { url: string; time: number }) => `${f.time}-${f.url}`;

    // 懒加载帧图片 - 用于显示
    const rawFrames = (node.frames as Array<{ url: string; time: number }>) || [];
    const nodeSettings = (node.settings || {}) as Record<string, unknown>;
    const videoLowPosterSrc = pickOssVideoImagePosterUrl(
        node.videoPosterUrl,
        typeof nodeSettings.videoPosterUrl === 'string' ? nodeSettings.videoPosterUrl : '',
        rawFrames[0]?.url,
    );
    const frameUrls = rawFrames.map(f => f.url);
    const lazyFrameResults = useLazyContents(frameUrls);
    const isFramesLoading = lazyFrameResults.some(r => r.isLoading);
    
    // 构建加载后的帧数组（用于显示）
    const displayFrames = rawFrames.map((frame, idx) => ({
        ...frame,
        url: lazyFrameResults[idx]?.content || frame.url // 使用加载后的内容，如果没有则使用原始URL
    }));

    const showVideoLowShell =
        renderQuality === 'low' && !!displayContent && !node.isGenerating;

    const [videoInputFrameReady, setVideoInputFrameReady] = useState(false);

    useEffect(() => {
        setVideoInputFrameReady(false);
    }, [displayContent]);

    const showVideoInViewLazyShell =
        renderQuality !== 'low' &&
        !!displayContent &&
        !node.isGenerating &&
        (isContentLoading || !videoInputFrameReady);

    useMediaNodeLabelDeferEffect(
        node.id,
        showVideoLowShell || showVideoInViewLazyShell,
    );

    return (
        <div
            data-node-file-drop-zone="video-input"
            className={`relative w-full h-full flex flex-col transition-colors pointer-events-auto video-input-container ${
                isDark ? 'bg-[#1f1f1f]' : 'bg-white'
            }`}
            onDrop={handleDrop}
            onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            }}
        >
            <input
                ref={videoFileInputRef}
                type="file"
                className="hidden"
                accept="video/*,.mp4,.webm,.mov,.avi,.mkv,.flv,.ogg,.m4v"
                onChange={(e) => handleFileChange(e, Boolean(node.content || frames.length > 0))}
            />
            <div className="flex-1 flex flex-col gap-3 p-3 overflow-hidden min-h-0">
                {displayContent || isUploadingVideo ? (
                    <div className="space-y-2">
                        {upstreamVideoContent && !node.content && (
                            <div className="text-[10px] text-zinc-500 text-center py-0.5">{tUi("视频来自上游图片输入节点")}</div>
                        )}
                        <div
                            data-video-input-preview
                            className={`relative w-full aspect-video rounded-lg overflow-hidden ${isDark ? 'bg-[#1f1f1f]/70' : 'bg-zinc-100'}`}
                        >
                            {isUploadingVideo && !displayContent ? (
                                <div className="flex flex-col items-center justify-center gap-2 text-zinc-500 h-full min-h-[120px]">
                                    <Loader2 size={24} className="animate-spin" />
                                    <span className="text-xs">{tUi("正在加载视频...")}</span>
                                </div>
                            ) : showVideoLowShell ? (
                                videoLowPosterSrc ? (
                                    <div className="absolute inset-0 overflow-hidden rounded-lg" aria-hidden>
                                        <CanvasMediaThumbShell
                                            src={videoLowPosterSrc}
                                            isDark={isDark}
                                            nodeType="video-input"
                                            nodeId={node.id}
                                            worldWidth={node.width}
                                            worldHeight={node.height}
                                        />
                                    </div>
                                ) : (
                                    <div
                                        className={`absolute inset-0 rounded-lg border pointer-events-none ${getViewportMediaShellClass(isDark)}`}
                                        aria-hidden
                                    />
                                )
                            ) : isContentLoading && !displayContent ? (
                                <div className="flex flex-col items-center justify-center gap-2 text-zinc-500 h-full min-h-[120px]">
                                    <Loader2 size={24} className="animate-spin" />
                                    <span className="text-xs">{tUi("加载视频中...")}</span>
                                </div>
                            ) : (
                                <>
                                    {showVideoInViewLazyShell && !videoInputFrameReady ? (
                                        <div
                                            className={`absolute inset-0 z-20 rounded-lg border pointer-events-none ${getViewportMediaShellClass(isDark)}`}
                                            aria-hidden
                                        />
                                    ) : null}
                                    <SimpleVideoPlayer
                                        ref={videoElementRef}
                                        src={displayContent || ''}
                                        className={
                                            videoInputFrameReady
                                                ? 'bg-transparent rounded-lg'
                                                : `${getViewportMediaShellClass(isDark)} !bg-[#1f1f1f]/75 rounded-lg`
                                        }
                                        videoClassName="!object-contain"
                                        poster={node.videoPosterUrl || undefined}
                                        preload="metadata"
                                        releaseOnUnmount={isCanvasLocalCacheMode()}
                                        defaultMuted={true}
                                        defaultControlsVisible={videoInputFrameReady}
                                        onLoadedData={() => setVideoInputFrameReady(true)}
                                        onLoadedMetadata={() => setVideoInputFrameReady(true)}
                                        onCanPlay={(e) => {
                                            const v = e.currentTarget;
                                            const want =
                                                typeof savedVideoCurrentTime === 'number' &&
                                                savedVideoCurrentTime >= 0 &&
                                                savedVideoCurrentTime < v.duration
                                                    ? savedVideoCurrentTime
                                                    : 0;
                                            if (want > 0 && Math.abs(v.currentTime - want) > 0.5) v.currentTime = want;
                                        }}
                                        onPlay={(e) => {
                                            const video = e.currentTarget;
                                            video.setAttribute('data-user-controlled', 'true');
                                            video.setAttribute('data-user-playing', 'true');
                                        }}
                                        onPause={(e) => {
                                            const video = e.currentTarget;
                                            video.setAttribute('data-user-controlled', 'true');
                                            video.setAttribute('data-user-playing', 'false');
                                        }}
                                        onDoubleClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                        }}
                                    />
                                </>
                            )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <button
                                type="button"
                                className={
                                    isDark
                                        ? 'px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer border bg-transparent text-white border-white/30 hover:bg-white/5'
                                        : 'bg-black hover:bg-[#1f1f1f] text-white px-3 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer'
                                }
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    void handleChooseVideo(true);
                                }}
                            >
                                {tUi("更换视频")}</button>
                            <button
                                type="button"
                                disabled={Boolean(node.extractingFrames)}
                                className={`px-3 py-1.5 rounded text-xs border transition-colors ${
                                    isDark
                                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                        : 'border-zinc-300 hover:border-blue-500 hover:text-blue-600'
                                } ${node.extractingFrames ? 'opacity-60 cursor-wait' : ''}`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={handleAutoExtractFrames}
                            >
                                {tUi("自动抽帧（2fps）")}</button>
                            <button
                                type="button"
                                disabled={Boolean(node.extractingFrames)}
                                className={`px-3 py-1.5 rounded text-xs border transition-colors ${
                                    isDark
                                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                        : 'bg-green-50 border-green-300 hover:border-green-500 hover:text-green-600'
                                } ${node.extractingFrames ? 'opacity-60 cursor-wait' : ''}`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={handleSmartExtractFrames}
                            >
                                {tUi("智能抽帧")}</button>
                            {node.extractingFrames && (
                                <span className="text-[11px] text-blue-500">{tUi("抽帧中...")}</span>
                            )}
                            {!node.extractingFrames && node.errorMsg ? (
                                <span className="text-[11px] text-red-500">{node.errorMsg}</span>
                            ) : null}
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center flex-1 gap-3">
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center border ${
                            isDark ? 'bg-zinc-800 border-zinc-700/50' : 'bg-zinc-100 border-zinc-300'
                        }`}>
                            <Video className={`w-6 h-6 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`} />
                        </div>
                        <button
                            type="button"
                            disabled={isUploadingVideo}
                            className={
                                isDark
                                    ? 'px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border bg-transparent text-zinc-100 border-zinc-500 hover:bg-zinc-800/60 disabled:opacity-60 disabled:cursor-wait'
                                    : 'px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer bg-black hover:bg-[#1f1f1f] text-white disabled:opacity-60 disabled:cursor-wait'
                            }
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                void handleChooseVideo(false);
                            }}
                        >
                            {tUi("选择或拖拽视频")}</button>
                        <div className="text-[10px] text-center text-zinc-500 pointer-events-none">
                            {tUi("支持 MP4/WEBM，可点击上传或拖拽到此节点")}</div>
                    </div>
                )}

                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                    <span>{tUi("抽帧缩略图")}</span>
                    <span>{frames.length}{tUi(" 张")}</span>
                </div>
                <div
                    ref={framesGridRef}
                    className="grid gap-3 w-full overflow-y-auto custom-scrollbar flex-1 min-h-0"
                    style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(clamp(100px, 15vw, 160px), 1fr))', gridAutoRows: 'minmax(80px, auto)' }}
                    onScroll={handleFramesGridScroll}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest('button')) return;
                        if (currentSelected.length === 0) return;
                        updateNode(node.id, { selectedKeyframes: [] });
                        delete frameSelectionRef.current[node.id];
                    }}
                    onWheel={(e) => {
                        // 阻止事件冒泡到画布，防止触发画布缩放
                        e.stopPropagation();
                    }}
                >
                    {frames.length === 0 ? (
                        <div className={`col-span-full text-[11px] text-zinc-500 text-center py-4 border rounded ${
                            isDark ? 'bg-zinc-800/40 border-zinc-700' : 'bg-white/40 border-zinc-300'
                        }`}>
                            {tUi("点击「自动抽帧」即可生成缩略图")}</div>
                    ) : (
                        displayFrames.map((frame, idx) => {
                            const selected = currentSelected.some(f => keyOf(f) === keyOf(rawFrames[idx]));
                            const isLoading = lazyFrameResults[idx]?.isLoading;
                            return (
                                <button
                                    key={`${frame.url}-${idx}`}
                                    className={`relative rounded border overflow-hidden group ${selected ? 'ring-2 ring-blue-500' : ''}`}
                                    onMouseDown={(e) => e.stopPropagation()}
                                    onClick={(e) => handleFrameClick(e, rawFrames[idx], idx)}
                                    onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setFrameContextMenu({ visible: true, x: e.clientX, y: e.clientY, nodeId: node.id, frame: rawFrames[idx] });
                                    }}
                                >
                                    {isLoading ? (
                                        <div className="w-full aspect-video flex items-center justify-center bg-black">
                                            <Loader2 size={16} className="animate-spin text-zinc-500" />
                                        </div>
                                    ) : (
                                        <img src={frame.url} className="w-full aspect-video object-contain bg-black" alt={`frame-${idx}`} loading="lazy" />
                                    )}
                                    <div className="absolute left-1 top-1 text-[10px] px-1 py-0.5 rounded bg-black/60 text-white">
                                        {frame.time.toFixed(2)}s
                                    </div>
                                    <div className="absolute right-1 top-1 w-4 h-4 rounded-full border border-white/80 bg-black/40 flex items-center justify-center">
                                        {selected ? <CheckCircle2 size={10} className="text-white" /> : null}
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
};

export default VideoInputNodeInline;
