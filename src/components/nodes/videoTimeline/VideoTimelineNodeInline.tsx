import {
    useCallback,
    useEffect,
    memo,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type Dispatch,
    type DragEvent,
    type SetStateAction,
} from 'react';
import { Download, Expand, Film, Loader2, Plus, Scissors } from 'lucide-react';
import type { RenderQuality } from '../../../hooks/useVisibleNodes';
import type { CanvasNode, Connection } from '../../../types';
import { contentStore } from '../../../utils/contentStore';
import {
    NODE_DEFAULT_PPS,
    NODE_MAX_PPS,
    NODE_MIN_PPS,
    PLAYBACK_UI_INTERVAL_MS,
    WORKSPACE_DEFAULT_PPS,
    WORKSPACE_MAX_PPS,
    WORKSPACE_MIN_PPS,
    applyButtonZoom,
} from './timelineViewport';
import { useLazyContents } from '../../../hooks/useLazyContent';
import { showAppToast } from '../../../utils/appToastBridge';
import {
    MAX_TIMELINE_SECONDS,
    MIN_CLIP_DURATION,
    applyClipTrim,
    canSplitClipAtTimelineTime,
    clipTimelineStart,
    playheadSeekDelta,
    nextTimelinePlayback,
    normalizeTimelineData,
    remainingTimelineCapacity,
    reorderClips,
    resolveTimelinePosition,
    setClipEdgeAtSourceTime,
    splitClipAtTimelineTime,
    timelineDuration,
} from './timelineMath';
import type { VideoTimelineClip, VideoTimelineSettings, VideoTimelineSource } from './types';
import { useVideoTimelineSource } from './useVideoTimelineSource';
import { useVideoTimelineThumbnails } from './useVideoTimelineThumbnails';
import { VideoTimelinePlayer } from './VideoTimelinePlayer';
import { VideoTimelineTrack } from './VideoTimelineTrack';
import { VideoTimelineCanvasPicker, buildTimelineSource } from './VideoTimelineCanvasPicker';
import { VideoTimelineWorkspace } from './VideoTimelineWorkspace';
import { requestVideoTimelineFitView } from './videoTimelineViewportFit';
import { exportVideoTimeline } from './exportVideoTimeline';
import './videoTimeline.css';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface VideoTimelineNodeInlineProps {
    node: CanvasNode;
    nodes: CanvasNode[];
    isDark: boolean;
    selected: boolean;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
    onRequestSelect: () => void;
    setConnections?: Dispatch<SetStateAction<Connection[]>>;
    onDownloadFile?: (url: string, name: string, type: 'image' | 'video' | 'audio') => Promise<void>;
    displayQuality?: RenderQuality;
}

type TimelineEditSnapshot = Pick<VideoTimelineSettings, 'sources' | 'clips' | 'activeClipId' | 'currentTime' | 'previewOpen'>;

const DEFAULT_PIXELS_PER_SECOND = NODE_DEFAULT_PPS;
const MAX_PIXELS_PER_SECOND = NODE_MAX_PPS;

function makeId(prefix = 'clip'): string {
    const suffix =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return `${prefix}-${suffix}`;
}

function readSettings(node: CanvasNode): VideoTimelineSettings {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const rawSources = Array.isArray(settings.videoTimelineSources)
        ? (settings.videoTimelineSources as VideoTimelineSource[]).map((source, index) => (
              index === 0 && !source.localFilePath && node._localFilePath
                  ? { ...source, localFilePath: node._localFilePath }
                  : source
          ))
        : [];
    const fallbackSource =
        !Array.isArray(settings.videoTimelineSources) && node.content && (node.videoMeta?.duration || 0) > 0
            ? [{
                  id: 'source-primary',
                  url: node.content,
                  fileName: node.videoFileName || 'video.mp4',
                  duration: node.videoMeta!.duration,
                  width: node.videoMeta!.w,
                  height: node.videoMeta!.h,
                  assetId: typeof settings._assetId === 'string' ? settings._assetId : undefined,
                  localFilePath: node._localFilePath,
              }]
            : [];
    const sources = rawSources.length > 0 ? rawSources : fallbackSource;
    const rawClips = Array.isArray(settings.videoTimelineClips)
        ? (settings.videoTimelineClips as VideoTimelineClip[])
        : [];
    const fallbackClips =
        !Array.isArray(settings.videoTimelineClips) && sources.length > 0
            ? [{
                  id: 'clip-primary',
                  sourceId: sources[0].id,
                  sourceStart: 0,
                  sourceEnd: sources[0].duration,
              }]
            : [];
    const normalized = normalizeTimelineData(sources, rawClips.length > 0 ? rawClips : fallbackClips);
    const activeCandidate = typeof settings.videoTimelineActiveClipId === 'string'
        ? settings.videoTimelineActiveClipId
        : null;
    return {
        ...normalized,
        activeClipId: normalized.clips.some((clip) => clip.id === activeCandidate)
            ? activeCandidate
            : normalized.clips[0]?.id || null,
        pixelsPerSecond: (() => {
            const stored = settings.videoTimelinePixelsPerSecond;
            // The first implementation used 54 as its default, which made a short clip
            // fill the node. qiaodomayi opens on an approximately 60-second ruler instead.
            if (stored === 54 && settings.videoTimelineZoomVersion !== 2) {
                return DEFAULT_PIXELS_PER_SECOND;
            }
            return typeof stored === 'number'
                ? Math.max(NODE_MIN_PPS, Math.min(MAX_PIXELS_PER_SECOND, stored))
                : DEFAULT_PIXELS_PER_SECOND;
        })(),
        workspacePixelsPerSecond: (() => {
            const stored = settings.videoTimelineWorkspacePixelsPerSecond;
            return typeof stored === 'number'
                ? Math.max(WORKSPACE_MIN_PPS, Math.min(WORKSPACE_MAX_PPS, stored))
                : WORKSPACE_DEFAULT_PPS;
        })(),
        currentTime:
            typeof settings.videoTimelineCurrentTime === 'number'
                ? Math.max(0, settings.videoTimelineCurrentTime)
                : 0,
        previewOpen: settings.videoTimelinePreviewOpen !== false,
        muted: settings.videoTimelineMuted !== false,
        objectFit: settings.videoTimelineObjectFit === 'cover' ? 'cover' : 'contain',
        fitToViewport: settings.videoTimelineFitToViewport === true,
        workspaceOpen: settings.videoTimelineWorkspaceOpen === true,
        restoreGeometry:
            settings.videoTimelineRestoreGeometry && typeof settings.videoTimelineRestoreGeometry === 'object'
                ? (settings.videoTimelineRestoreGeometry as VideoTimelineSettings['restoreGeometry'])
                : undefined,
    };
}

function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('input, textarea, select, [contenteditable="true"], [role="slider"], [role="separator"]'));
}

export function VideoTimelineNodeInline({
    node,
    nodes,
    isDark,
    selected,
    updateNode,
    onRequestSelect,
    setConnections,
    displayQuality = 'high',
}: VideoTimelineNodeInlineProps) {
    useUiLanguage();
    const parsed = useMemo(() => readSettings(node), [node]);
    const [activeClipId, setActiveClipId] = useState<string | null>(parsed.activeClipId);
    const [currentTime, setCurrentTime] = useState(parsed.currentTime);
    const [playing, setPlaying] = useState(false);
    const [hoverTime, setHoverTime] = useState<number | null>(null);
    const [pixelsPerSecond, setPixelsPerSecond] = useState(parsed.pixelsPerSecond);
    const [workspacePixelsPerSecond, setWorkspacePixelsPerSecond] = useState(parsed.workspacePixelsPerSecond ?? WORKSPACE_DEFAULT_PPS);
    const [canvasPickOpen, setCanvasPickOpen] = useState(false);
    const [exporting, setExporting] = useState(false);
    const exportControllerRef = useRef<AbortController | null>(null);
    const [precise, setPrecise] = useState(false);
    const [editHistory, setEditHistory] = useState<{ past: TimelineEditSnapshot[]; future: TimelineEditSnapshot[] }>({ past: [], future: [] });
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const pendingSourceTimeRef = useRef(0);
    const persistTimerRef = useRef<number | null>(null);
    const zoomPersistTimerRef = useRef<number | null>(null);
    const lastPlaybackUiRef = useRef(0);
    const lastScrubUiRef = useRef(0);
    const scrubFlushRef = useRef(0);
    const pendingScrubRef = useRef<{ safeTime: number; clipId: string } | null>(null);
    const resumeAfterScrubRef = useRef(false);
    const playingRef = useRef(false);
    const boundaryClipIdRef = useRef<string | null>(null);
    const previewFullscreenRef = useRef(() => {});
    playingRef.current = playing;

    useEffect(() => setActiveClipId(parsed.activeClipId), [parsed.activeClipId]);
    useEffect(() => {
        if (playingRef.current) return;
        setCurrentTime(parsed.currentTime);
    }, [parsed.currentTime]);
    useEffect(() => setPixelsPerSecond(parsed.pixelsPerSecond), [parsed.pixelsPerSecond]);
    useEffect(() => setWorkspacePixelsPerSecond(parsed.workspacePixelsPerSecond ?? WORKSPACE_DEFAULT_PPS), [parsed.workspacePixelsPerSecond]);
    useEffect(() => {
        if (selected || parsed.workspaceOpen) return;
        setCanvasPickOpen(false);
        setPlaying(false);
        setHoverTime(null);
        setActiveClipId(null);
        videoRef.current?.pause();
        if (parsed.previewOpen) {
            updateNode(node.id, {
                settings: {
                    videoTimelinePreviewOpen: false,
                },
            });
        }
    }, [node.id, parsed.previewOpen, parsed.workspaceOpen, selected, updateNode]);
    useEffect(() => () => {
        exportControllerRef.current?.abort();
        if (persistTimerRef.current != null) window.clearTimeout(persistTimerRef.current);
        if (zoomPersistTimerRef.current != null) window.clearTimeout(zoomPersistTimerRef.current);
    }, []);

    // qiaodomayi's editing timeline is a standalone canvas tool. Migrate away any
    // connection left by the previous implementation so no invisible edge keeps
    // participating in connection layout or upstream media resolution.
    useEffect(() => {
        setConnections?.((current) => {
            const next = current.filter((connection) => connection.from !== node.id && connection.to !== node.id);
            return next.length === current.length ? current : next;
        });
    }, [node.id, setConnections]);

    const rawSourceUrls = useMemo(
        () => parsed.sources.map((source) => source.url || (source.assetId ? contentStore.createRef(source.assetId) : '')),
        [parsed.sources.map((source) => `${source.id}:${source.url}:${source.assetId || ''}`).join('|')],
    );
    const sourceAssetIds = useMemo(
        () => parsed.sources.map((source) => (source.assetId ? [source.assetId] : undefined)),
        [parsed.sources.map((source) => `${source.id}:${source.assetId || ''}`).join('|')],
    );
    const lazySources = useLazyContents(rawSourceUrls, {
        nodeType: 'video-timeline',
        preferConstantDisplay: true,
        allowSessionBlob: true,
        allowDirectOssUrl: true,
        blobRecoveryAssetIdsPerIndex: sourceAssetIds,
    });
    const resolvedSourceSignature = parsed.sources
        .map((source, index) => `${source.id}:${lazySources[index]?.content || source.url}:${source.duration}:${source.width}x${source.height}`)
        .join('|');
    const sources = useMemo(
        () => parsed.sources.map((source, index) => ({
            ...source,
            url: lazySources[index]?.content || source.url,
            // Imported stills initially share their object URL with the poster.
            // Recover both after virtualization releases that temporary URL.
            posterUrl: source.kind === 'image' && (!source.posterUrl || source.posterUrl === source.url)
                ? lazySources[index]?.content || source.url
                : source.posterUrl,
        })),
        [resolvedSourceSignature],
    );
    const sourcesById = useMemo(() => new Map(sources.map((source) => [source.id, source])), [sources]);
    const clips = parsed.clips;
    const duration = timelineDuration(clips);
    const canSplitAtPlayhead = canSplitClipAtTimelineTime(clips, currentTime);
    const playheadPosition = resolveTimelinePosition(clips, currentTime);
    const canTrimStart = Boolean(
        playheadPosition && playheadPosition.sourceTime - playheadPosition.clip.sourceStart >= MIN_CLIP_DURATION,
    );
    const canTrimEnd = Boolean(
        playheadPosition && playheadPosition.clip.sourceEnd - playheadPosition.sourceTime >= MIN_CLIP_DURATION,
    );
    const activeClip =
        clips.find((clip) => clip.id === activeClipId) ||
        resolveTimelinePosition(clips, currentTime)?.clip ||
        clips[0] ||
        null;
    const activeSource = activeClip ? sourcesById.get(activeClip.sourceId) || null : null;
    const playbackClip = activeClip;
    const playbackSource = playbackClip ? sourcesById.get(playbackClip.sourceId) || null : null;
    const generateThumbnails = parsed.workspaceOpen || (selected && displayQuality !== 'low');
    const { thumbnails, generatingIds } = useVideoTimelineThumbnails(sources, generateThumbnails);

    const updateTimelineSettings = useCallback((updates: Record<string, unknown>) => {
        updateNode(node.id, { settings: updates });
    }, [node.id, updateNode]);

    const commitTimelineEdit = useCallback((updates: Record<string, unknown>) => {
        if (persistTimerRef.current != null) window.clearTimeout(persistTimerRef.current);
        setPlaying(false);
        videoRef.current?.pause();
        const snapshot = { sources: parsed.sources, clips, activeClipId, currentTime, previewOpen: parsed.previewOpen };
        setEditHistory((history) => ({ past: [...history.past.slice(-49), snapshot], future: [] }));
        updateTimelineSettings(updates);
    }, [activeClipId, clips, currentTime, parsed.previewOpen, parsed.sources, updateTimelineSettings]);

    const restoreTimelineEdit = useCallback((direction: 'undo' | 'redo') => {
        const stack = direction === 'undo' ? editHistory.past : editHistory.future;
        const snapshot = stack[stack.length - 1];
        if (!snapshot) return;
        if (persistTimerRef.current != null) window.clearTimeout(persistTimerRef.current);
        setPlaying(false);
        videoRef.current?.pause();
        const current = { sources: parsed.sources, clips, activeClipId, currentTime, previewOpen: parsed.previewOpen };
        setEditHistory(direction === 'undo'
            ? { past: stack.slice(0, -1), future: [...editHistory.future, current] }
            : { past: [...editHistory.past, current], future: stack.slice(0, -1) });
        setCurrentTime(snapshot.currentTime);
        setActiveClipId(snapshot.activeClipId);
        pendingSourceTimeRef.current = resolveTimelinePosition(snapshot.clips, snapshot.currentTime)?.sourceTime ?? 0;
        updateTimelineSettings({
            videoTimelineSources: snapshot.sources,
            videoTimelineClips: snapshot.clips,
            videoTimelineActiveClipId: snapshot.activeClipId,
            videoTimelineCurrentTime: snapshot.currentTime,
            videoTimelinePreviewOpen: snapshot.previewOpen,
        });
    }, [activeClipId, clips, currentTime, editHistory, parsed.previewOpen, parsed.sources, updateTimelineSettings]);

    const persistPosition = useCallback((time: number, clipId: string | null = activeClipId) => {
        if (persistTimerRef.current != null) window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = window.setTimeout(() => {
            persistTimerRef.current = null;
            updateTimelineSettings({
                videoTimelineCurrentTime: time,
                videoTimelineActiveClipId: clipId,
            });
        }, 180);
    }, [activeClipId, updateTimelineSettings]);

    const persistZoom = useCallback((key: string, next: number) => {
        if (zoomPersistTimerRef.current != null) window.clearTimeout(zoomPersistTimerRef.current);
        zoomPersistTimerRef.current = window.setTimeout(() => {
            zoomPersistTimerRef.current = null;
            updateTimelineSettings({
                [key]: next,
                videoTimelineZoomVersion: 2,
            });
        }, 120);
    }, [updateTimelineSettings]);

    const handleTimelineZoom = useCallback((nextPixelsPerSecond: number) => {
        const next = Math.max(NODE_MIN_PPS, Math.min(MAX_PIXELS_PER_SECOND, nextPixelsPerSecond));
        setPixelsPerSecond(next);
        persistZoom('videoTimelinePixelsPerSecond', next);
    }, [persistZoom]);

    const handleWorkspaceZoom = useCallback((nextPixelsPerSecond: number) => {
        const next = Math.max(WORKSPACE_MIN_PPS, Math.min(WORKSPACE_MAX_PPS, nextPixelsPerSecond));
        setWorkspacePixelsPerSecond(next);
        persistZoom('videoTimelineWorkspacePixelsPerSecond', next);
    }, [persistZoom]);

    const handleHoverTime = useCallback((_time: number | null) => {
        // 即梦：悬停只画淡色预览针，不改播放头、不暂停、不 seek 画面
    }, []);

    const handleSourceReady = useCallback((source: VideoTimelineSource, firstSource: boolean) => {
        const capacity = remainingTimelineCapacity(parsed.clips);
        if (capacity < MIN_CLIP_DURATION) {
            showAppToast('info', `时间线最长 ${MAX_TIMELINE_SECONDS / 60} 分钟`, 2200);
            return;
        }
        const nextSources = parsed.sources.some((item) => item.id === source.id) ? parsed.sources : [...parsed.sources, source];
        const nextClip: VideoTimelineClip = {
            id: makeId(),
            sourceId: source.id,
            sourceStart: 0,
            sourceEnd: Math.min(source.duration, capacity),
        };
        const nextClips = [...parsed.clips, nextClip];
        const start = timelineDuration(parsed.clips);
        setActiveClipId(nextClip.id);
        setCurrentTime(start);
        pendingSourceTimeRef.current = 0;
        commitTimelineEdit({
            videoTimelineSources: nextSources,
            videoTimelineClips: nextClips,
            videoTimelineActiveClipId: nextClip.id,
            videoTimelineCurrentTime: start,
            videoTimelinePreviewOpen: true,
            ...(firstSource ? { videoTimelineMuted: true } : {}),
        });
    }, [commitTimelineEdit, parsed.clips, parsed.sources]);

    const { inputRef, onFileChange, loading, commitFile } = useVideoTimelineSource({
        node,
        updateNode,
        onSourceReady: handleSourceReady,
        hasSources: parsed.sources.length > 0,
    });

    const beginCanvasPick = useCallback(() => {
        if (exportControllerRef.current) { showAppToast('info', '正在导出，请稍候', 2200); return; }
        setPlaying(false);
        videoRef.current?.pause();
        onRequestSelect();
        setCanvasPickOpen(true);
    }, [onRequestSelect]);

    const openWorkspace = useCallback(() => {
        onRequestSelect();
        updateTimelineSettings({
            videoTimelineWorkspaceOpen: true,
            videoTimelinePreviewOpen: true,
        });
    }, [onRequestSelect, updateTimelineSettings]);

    const closeWorkspace = useCallback(() => {
        exportControllerRef.current?.abort();
        setPlaying(false);
        videoRef.current?.pause();
        if (document.fullscreenElement) void document.exitFullscreen();
        updateTimelineSettings({ videoTimelineWorkspaceOpen: false });
    }, [updateTimelineSettings]);

    const cancelCanvasPick = useCallback(() => setCanvasPickOpen(false), []);

    const handleCanvasSourcePick = useCallback((source: VideoTimelineSource) => {
        handleSourceReady(source, parsed.sources.length === 0);
        setCanvasPickOpen(false);
    }, [handleSourceReady, parsed.sources.length]);

    const applyMediaTime = useCallback((nextTime: number) => {
        const safeTime = Math.max(0, Math.min(nextTime, Math.max(0, duration - 0.001)));
        const resolved = resolveTimelinePosition(clips, safeTime);
        if (!resolved) return null;
        pendingSourceTimeRef.current = resolved.sourceTime;
        const video = videoRef.current;
        const source = sourcesById.get(resolved.clip.sourceId);
        const playUrl = source?.previewUrl || source?.url;
        if (video && playUrl && video.currentSrc === playUrl && video.readyState >= 1) {
            video.currentTime = resolved.sourceTime;
        }
        return { safeTime, clipId: resolved.clip.id };
    }, [clips, duration, sourcesById]);

    const seekTimeline = useCallback((nextTime: number, openPreview = false) => {
        const applied = applyMediaTime(nextTime);
        if (!applied) return;
        boundaryClipIdRef.current = null;
        setCurrentTime(applied.safeTime);
        setActiveClipId(applied.clipId);
        if (openPreview && !parsed.previewOpen) {
            updateTimelineSettings({ videoTimelinePreviewOpen: true });
        }
        persistPosition(applied.safeTime, applied.clipId);
    }, [applyMediaTime, parsed.previewOpen, persistPosition, updateTimelineSettings]);

    const beginScrub = useCallback(() => {
        resumeAfterScrubRef.current = playingRef.current;
        if (playingRef.current) {
            videoRef.current?.pause();
            setPlaying(false);
        }
    }, []);

    const previewSeek = useCallback((nextTime: number) => {
        const applied = applyMediaTime(nextTime);
        if (!applied) return;
        pendingScrubRef.current = applied;
        const now = performance.now();
        if (now - lastScrubUiRef.current < PLAYBACK_UI_INTERVAL_MS) {
            if (scrubFlushRef.current !== 0) return;
            scrubFlushRef.current = window.requestAnimationFrame(() => {
                scrubFlushRef.current = 0;
                const pending = pendingScrubRef.current;
                if (!pending) return;
                lastScrubUiRef.current = performance.now();
                setCurrentTime(pending.safeTime);
                setActiveClipId(pending.clipId);
            });
            return;
        }
        lastScrubUiRef.current = now;
        setCurrentTime(applied.safeTime);
        setActiveClipId(applied.clipId);
    }, [applyMediaTime]);

    const commitSeek = useCallback((nextTime: number, openPreview = false) => {
        if (scrubFlushRef.current !== 0) {
            window.cancelAnimationFrame(scrubFlushRef.current);
            scrubFlushRef.current = 0;
        }
        pendingScrubRef.current = null;
        seekTimeline(nextTime, openPreview);
        if (resumeAfterScrubRef.current) {
            resumeAfterScrubRef.current = false;
            setPlaying(true);
            if (playbackSource?.kind !== 'image') void videoRef.current?.play().catch(() => setPlaying(false));
        }
    }, [playbackSource?.kind, seekTimeline]);

    const syncVideoToPendingTime = useCallback(() => {
        const video = videoRef.current;
        if (!video || !playbackClip) return;
        const wanted = Math.max(playbackClip.sourceStart, Math.min(pendingSourceTimeRef.current, playbackClip.sourceEnd));
        if (Math.abs(video.currentTime - wanted) > 0.02) video.currentTime = wanted;
        if (playing) void video.play().catch(() => setPlaying(false));
    }, [playbackClip, playing]);

    useEffect(() => {
        const resolved = resolveTimelinePosition(clips, currentTime);
        if (resolved && resolved.clip.id === activeClip?.id) {
            pendingSourceTimeRef.current = resolved.sourceTime;
        }
    }, [activeClip?.id, clips, currentTime]);

    const continueTimelinePlayback = useCallback((fromClipId: string) => {
        if (boundaryClipIdRef.current === fromClipId) return;
        boundaryClipIdRef.current = fromClipId;
        const next = nextTimelinePlayback(clips, fromClipId);
        if (!next) {
            videoRef.current?.pause();
            setPlaying(false);
            setCurrentTime(duration);
            persistPosition(duration, fromClipId);
            return;
        }
        pendingSourceTimeRef.current = next.clip.sourceStart;
        setActiveClipId(next.clip.id);
        setCurrentTime(next.timelineTime);
        persistPosition(next.timelineTime, next.clip.id);
    }, [clips, duration, persistPosition]);

    const togglePlay = useCallback(() => {
        setHoverTime(null);
        const video = videoRef.current;
        if (playing) {
            video?.pause();
            setPlaying(false);
            persistPosition(currentTime);
            return;
        }
        if (clips.length === 0) return;
        boundaryClipIdRef.current = null;
        if (!parsed.previewOpen) {
            updateTimelineSettings({ videoTimelinePreviewOpen: true });
        }
        if (currentTime >= duration - 0.04) seekTimeline(0, true);
        setPlaying(true);
        const source = playbackSource;
        if (source?.kind !== 'image' && video) void video.play().catch(() => setPlaying(false));
    }, [clips.length, currentTime, duration, parsed.previewOpen, persistPosition, playbackSource, playing, seekTimeline, updateTimelineSettings]);

    useEffect(() => {
        if (!playing || playbackSource?.kind !== 'image') return;
        let last = performance.now();
        let frame = 0;
        const tick = (now: number) => {
            const delta = Math.min(0.08, (now - last) / 1000);
            last = now;
            setCurrentTime((time) => Math.min(duration, time + delta));
            frame = window.requestAnimationFrame(tick);
        };
        frame = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(frame);
    }, [duration, playbackSource?.kind, playing]);

    useEffect(() => {
        if (!playing || playbackSource?.kind !== 'image' || !activeClip) return;
        const clipIndex = clips.findIndex((clip) => clip.id === activeClip.id);
        if (clipIndex < 0) return;
        const start = clipTimelineStart(clips, clipIndex);
        if (currentTime >= start + (activeClip.sourceEnd - activeClip.sourceStart) - 0.02) {
            continueTimelinePlayback(activeClip.id);
        }
        if (currentTime >= duration - 0.001) setPlaying(false);
    }, [activeClip, clips, continueTimelinePlayback, currentTime, duration, playbackSource?.kind, playing]);

    const handleTimeUpdate = useCallback(() => {
        if (playbackSource?.kind === 'image') return;
        if (!playingRef.current) return;
        const video = videoRef.current;
        if (!video || !activeClip) return;
        const clipIndex = clips.findIndex((clip) => clip.id === activeClip.id);
        if (clipIndex < 0) return;
        const start = clipTimelineStart(clips, clipIndex);
        const nextTimelineTime = start + Math.max(0, video.currentTime - activeClip.sourceStart);
        if ((video.currentTime >= activeClip.sourceEnd - 0.025 || video.ended) && playingRef.current) {
            continueTimelinePlayback(activeClip.id);
            return;
        }
        const now = performance.now();
        if (now - lastPlaybackUiRef.current < PLAYBACK_UI_INTERVAL_MS) return;
        lastPlaybackUiRef.current = now;
        setCurrentTime(Math.min(duration, nextTimelineTime));
    }, [activeClip, clips, continueTimelinePlayback, duration, playbackSource?.kind]);

    useEffect(() => {
        if (!playing) return;
        const video = videoRef.current;
        if (video && video.readyState >= 1) syncVideoToPendingTime();
    }, [activeClipId, activeSource?.url, playing, syncVideoToPendingTime]);

    const setPlayheadEdge = useCallback((edge: 'start' | 'end') => {
        const resolved = resolveTimelinePosition(clips, currentTime);
        const source = resolved ? sourcesById.get(resolved.clip.sourceId) : null;
        if (!resolved || !source) return;
        const next = setClipEdgeAtSourceTime(clips, resolved.clip.id, edge, resolved.sourceTime, source.duration);
        if (!next) {
            showAppToast('info', edge === 'start' ? '入点距离片段边缘不足 1 秒' : '出点距离片段边缘不足 1 秒', 1800);
            return;
        }
        const nextTime = Math.min(currentTime, timelineDuration(next));
        setCurrentTime(nextTime);
        commitTimelineEdit({ videoTimelineClips: next, videoTimelineCurrentTime: nextTime });
    }, [clips, commitTimelineEdit, currentTime, sourcesById]);

    const splitAtPlayhead = useCallback(() => {
        if (clips.length === 0) return;
        const result = splitClipAtTimelineTime(clips, currentTime, () => makeId());
        if (!result) {
            showAppToast('info', '切割位置需距离片段两端至少 1 秒', 1800);
            return;
        }
        setActiveClipId(result.activeClipId);
        commitTimelineEdit({
            videoTimelineClips: result.clips,
            videoTimelineActiveClipId: result.activeClipId,
            videoTimelineCurrentTime: currentTime,
        });
    }, [clips, commitTimelineEdit, currentTime]);

    const deleteActiveClip = useCallback((clipId = activeClipId) => {
        if (!clipId) return false;
        const removedIndex = clips.findIndex((clip) => clip.id === clipId);
        if (removedIndex < 0) return false;

        const nextClips = clips.filter((clip) => clip.id !== clipId);
        const nextActiveClip = nextClips[Math.min(removedIndex, Math.max(0, nextClips.length - 1))] || null;
        const nextDuration = timelineDuration(nextClips);
        const nextTime = Math.min(currentTime, Math.max(0, nextDuration - 0.001));

        setPlaying(false);
        videoRef.current?.pause();
        setActiveClipId(nextActiveClip?.id || null);
        setCurrentTime(nextTime);
        commitTimelineEdit({
            videoTimelineClips: nextClips,
            videoTimelineActiveClipId: nextActiveClip?.id || null,
            videoTimelineCurrentTime: nextTime,
            ...(nextClips.length === 0 ? { videoTimelinePreviewOpen: false } : {}),
        });
        return true;
    }, [activeClipId, clips, commitTimelineEdit, currentTime]);

    const trimClip = useCallback((clipId: string, edge: 'start' | 'end', sourceTime: number) => {
        const clip = clips.find((item) => item.id === clipId);
        const source = clip ? sourcesById.get(clip.sourceId) : null;
        if (!clip || !source) return;
        const nextClip = applyClipTrim(clip, edge, sourceTime, source.duration);
        if (!nextClip || (nextClip.sourceStart === clip.sourceStart && nextClip.sourceEnd === clip.sourceEnd)) return;
        setPlaying(false);
        videoRef.current?.pause();
        const nextClips = clips.map((item) => (item.id === clipId ? nextClip : item));
        const nextDuration = timelineDuration(nextClips);
        const nextTime = Math.min(currentTime, Math.max(0, nextDuration - 0.001));
        setCurrentTime(nextTime);
        commitTimelineEdit({
            videoTimelineClips: nextClips,
            videoTimelineCurrentTime: nextTime,
        });
    }, [clips, commitTimelineEdit, currentTime, sourcesById]);

    const reorderTimelineClips = useCallback((clipId: string, toIndex: number) => {
        const nextClips = reorderClips(clips, clipId, toIndex);
        if (nextClips === clips) return;
        const fromIndex = clips.findIndex((clip) => clip.id === clipId);
        const toClipIndex = nextClips.findIndex((clip) => clip.id === clipId);
        const offset = Math.max(0, Math.min(currentTime - clipTimelineStart(clips, fromIndex), clips[fromIndex].sourceEnd - clips[fromIndex].sourceStart));
        const nextTime = clipTimelineStart(nextClips, toClipIndex) + offset;
        setActiveClipId(clipId);
        setCurrentTime(nextTime);
        commitTimelineEdit({
            videoTimelineClips: nextClips,
            videoTimelineActiveClipId: clipId,
            videoTimelineCurrentTime: nextTime,
        });
    }, [clips, commitTimelineEdit, currentTime]);

    useEffect(() => {
        if (!selected && !parsed.workspaceOpen) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            const key = event.key.toLowerCase();
            const historyKey = (event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y');
            const target = event.target instanceof HTMLElement ? event.target : null;
            if (isEditableTarget(event.target) && !(historyKey && target?.closest('[role="slider"], [role="separator"]'))) return;
            if (historyKey && (parsed.workspaceOpen || target?.closest('.video-timeline-node'))) {
                event.preventDefault();
                event.stopImmediatePropagation();
                restoreTimelineEdit(key === 'y' || event.shiftKey ? 'redo' : 'undo');
                return;
            }
            if (event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
                && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
                && target?.closest('.video-timeline-clip__surface') && activeClipId) {
                event.preventDefault();
                event.stopImmediatePropagation();
                reorderTimelineClips(activeClipId, clips.findIndex((clip) => clip.id === activeClipId) + (event.key === 'ArrowRight' ? 2 : -1));
                return;
            }
            const splitByJimeng = key === 'b' && (event.ctrlKey || event.metaKey) && !event.altKey;
            const splitByCanvas = (key === 'c' || key === 'b') && !event.ctrlKey && !event.metaKey && !event.altKey;
            if (splitByJimeng || splitByCanvas) {
                event.preventDefault();
                event.stopPropagation();
                setPlaying(false);
                videoRef.current?.pause();
                splitAtPlayhead();
            }
            if ((key === 'i' || key === 'q') && !event.ctrlKey && !event.metaKey) {
                event.preventDefault();
                setPlaying(false);
                videoRef.current?.pause();
                setPlayheadEdge('start');
            }
            if ((key === 'o' || key === 'w') && !event.ctrlKey && !event.metaKey) {
                event.preventDefault();
                setPlaying(false);
                videoRef.current?.pause();
                setPlayheadEdge('end');
            }
            if (key === 'n' && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                setPrecise((current) => !current);
            }
            if (
                parsed.workspaceOpen
                && (event.ctrlKey || event.metaKey)
                && !event.altKey
                && (event.key === '=' || event.key === '+' || event.key === '-')
            ) {
                event.preventDefault();
                handleWorkspaceZoom(applyButtonZoom(
                    workspacePixelsPerSecond,
                    event.key === '-' ? 'out' : 'in',
                    WORKSPACE_MIN_PPS,
                    WORKSPACE_MAX_PPS,
                ));
                return;
            }
            if ((event.key === 'Home' || event.key === 'End') && clips.length > 0) {
                event.preventDefault();
                seekTimeline(event.key === 'Home' ? 0 : duration, true);
                return;
            }
            const seekDelta = playheadSeekDelta(event);
            if (seekDelta != null && clips.length > 0) {
                event.preventDefault();
                if (event.altKey && activeClip && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                    const source = sourcesById.get(activeClip.sourceId);
                    if (source) {
                        trimClip(
                            activeClip.id,
                            seekDelta < 0 ? 'start' : 'end',
                            (seekDelta < 0 ? activeClip.sourceStart : activeClip.sourceEnd) + seekDelta,
                        );
                    }
                    return;
                }
                seekTimeline(currentTime + seekDelta, true);
                return;
            }
            if ((event.key === 'Delete' || event.key === 'Backspace') && activeClipId) {
                event.preventDefault();
                event.stopImmediatePropagation();
                deleteActiveClip();
                return;
            }
            if (event.code === 'Space') {
                event.preventDefault();
                togglePlay();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => {
            window.removeEventListener('keydown', handleKeyDown, true);
        };
    }, [activeClip, activeClipId, clips, currentTime, deleteActiveClip, duration, handleWorkspaceZoom, parsed.workspaceOpen, reorderTimelineClips, restoreTimelineEdit, seekTimeline, selected, setPlayheadEdge, sourcesById, splitAtPlayhead, togglePlay, trimClip, workspacePixelsPerSecond]);

    const fitToViewport = useCallback(() => {
        if (!activeSource) return;
        const aspectRatio = activeSource.width > 0 && activeSource.height > 0
            ? activeSource.width / activeSource.height
            : 16 / 9;
        requestVideoTimelineFitView({
            nodeId: node.id,
            aspectRatio,
            previewWidthRatio: aspectRatio < 0.85 ? 0.55 : 0.78,
        });
    }, [activeSource, node.id]);

    const exportMergedTimeline = useCallback(async () => {
        if (exportControllerRef.current || !clips.length) return;
        setPlaying(false);
        videoRef.current?.pause();
        const controller = new AbortController();
        exportControllerRef.current = controller;
        setExporting(true);
        showAppToast('info', `正在合并 ${clips.length} 个时间线片段…`, 2400);
        try {
            const exportSources = parsed.sources.map((source) => {
                const resolved = sourcesById.get(source.id);
                const original = /^(https?:|file:|[A-Za-z]:[\\/]|\/)/i.test(source.url);
                return { ...resolved, ...source, url: original ? source.url : (resolved?.url || source.url) };
            });
            const outcome = await exportVideoTimeline({
                clips,
                sources: exportSources,
                suggestedName: node.nodeName || node.videoFileName || '剪辑时间线',
                muted: parsed.muted,
                objectFit: parsed.objectFit,
                signal: controller.signal,
            });
            if (!outcome.cancelled) showAppToast('success', `时间线已合并导出：${outcome.result.fileName}（${outcome.result.clipCount} 个片段）`, 4200);
        } catch (error) {
            if (!controller.signal.aborted) showAppToast('error', error instanceof Error ? error.message : String(error), 4200);
        } finally {
            exportControllerRef.current = null;
            setExporting(false);
        }
    }, [clips, node.nodeName, node.videoFileName, parsed.muted, parsed.objectFit, parsed.sources, sourcesById]);

    const handleDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        const file = event.dataTransfer.files?.[0];
        if (file) void commitFile(file);
    }, [commitFile]);

    const previewAspect = playbackSource && playbackSource.width > 0 && playbackSource.height > 0
        ? playbackSource.width / playbackSource.height
        : 16 / 9;
    const previewWidth = previewAspect < 0.85 ? '55%' : '78%';

    return (
        <div
            className={`video-timeline-node ${isDark ? 'is-dark' : 'is-light'} ${selected ? 'is-selected' : ''}`}
            style={{ '--video-timeline-preview-width': previewWidth } as CSSProperties}
            onPointerDownCapture={(event) => {
                const target = event.target as HTMLElement;
                if (target.closest('[data-video-timeline-workspace]')) return;
                onRequestSelect();
                if (target.closest('.video-timeline-clip, .video-timeline-player, .video-timeline-tools, .video-timeline-ruler, button')) {
                    return;
                }
                setActiveClipId(null);
                setPlaying(false);
                videoRef.current?.pause();
                if (parsed.previewOpen) {
                    updateTimelineSettings({ videoTimelinePreviewOpen: false });
                }
            }}
            onDrop={handleDrop}
            onDragOver={(event) => {
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = 'copy';
            }}
        >
            <input
                ref={inputRef}
                className="hidden"
                type="file"
                accept="video/*,image/*,.mp4,.webm,.mov,.avi,.mkv,.flv,.ogg,.m4v"
                onChange={onFileChange}
            />

            {!parsed.workspaceOpen && selected && playbackSource && parsed.previewOpen ? (
                <VideoTimelinePlayer
                    videoRef={videoRef}
                    mediaKind={playbackSource.kind === 'image' ? 'image' : 'video'}
                    src={playbackSource.previewUrl || playbackSource.url}
                    fallbackSrc={playbackSource.previewUrl ? playbackSource.url : undefined}
                    poster={playbackSource.posterUrl || node.videoPosterUrl}
                    aspectRatio={previewAspect}
                    currentTime={currentTime}
                    duration={duration}
                    playing={playing}
                    muted={parsed.muted}
                    objectFit={parsed.objectFit}
                    onLoadedMetadata={syncVideoToPendingTime}
                    onTimeUpdate={handleTimeUpdate}
                    onEnded={() => {
                        if (playingRef.current && activeClip) continueTimelinePlayback(activeClip.id);
                    }}
                    onTogglePlay={togglePlay}
                    onToggleMuted={() => {
                        const muted = !parsed.muted;
                        if (videoRef.current) videoRef.current.muted = muted;
                        updateTimelineSettings({ videoTimelineMuted: muted });
                    }}
                    onFitToViewport={fitToViewport}
                    onClose={() => {
                        setPlaying(false);
                        setHoverTime(null);
                        videoRef.current?.pause();
                        updateTimelineSettings({ videoTimelinePreviewOpen: false });
                    }}
                />
            ) : null}

            {clips.length === 0 ? (
                <div className="video-timeline-empty">
                    <span className="video-timeline-empty__ruler" aria-hidden>
                        {Array.from({ length: 10 }, (_, index) => (
                            <span key={index} style={{ left: `${index * 10}%` }}>
                                00:{String(index * 2).padStart(2, '0')}
                            </span>
                        ))}
                    </span>
                    <span className="video-timeline-empty__content">
                        <button
                            type="button"
                            className="video-timeline-empty__plus"
                            onClick={beginCanvasPick}
                            disabled={loading}
                            aria-label={tUi("从画布选取视频")}
                            title={tUi("从画布选取视频")}
                        >
                            {loading ? <Loader2 size={19} className="animate-spin" /> : <Plus size={20} />}
                        </button>
                        <span>{loading ? tUi("正在载入视频...") : tUi("轻点 + 在画布上选取视频")}</span>
                        <button type="button" className="video-timeline-empty__workspace" onClick={openWorkspace}>
                            {tUi("全部编辑")}</button>
                    </span>
                </div>
            ) : parsed.workspaceOpen ? (
                <div className="video-timeline-empty">
                    <span className="video-timeline-empty__content">{tUi("正在全部编辑")}</span>
                </div>
            ) : (
                <>
                    {selected ? <div className="video-timeline-tools nodrag nowheel nopan" data-video-timeline-interactive aria-label={tUi("时间线工具")}>
                        <button
                            type="button"
                            onClick={openWorkspace}
                            title={tUi("全部编辑")}
                            aria-label={tUi("全部编辑")}
                        >
                            <Expand size={24} strokeWidth={1.65} />
                        </button>
                        <button
                            type="button"
                            onClick={splitAtPlayhead}
                            disabled={!canSplitAtPlayhead}
                            title={canSplitAtPlayhead ? tUi("切割（C）") : tUi("切割位置小于1秒")}
                            aria-label={canSplitAtPlayhead ? tUi("切割") : tUi("切割位置小于1秒")}
                        >
                            <Scissors size={24} strokeWidth={1.65} />
                        </button>
                        <button
                            type="button"
                            onClick={exportMergedTimeline}
                            disabled={exporting}
                            title={tUi("导出合并时间线")}
                            aria-label={tUi("导出合并时间线")}
                        >
                            {exporting ? <Loader2 size={24} className="animate-spin" /> : <Download size={24} strokeWidth={1.65} />}
                        </button>
                    </div> : null}
                    <VideoTimelineTrack
                        clips={clips}
                        sources={sources}
                        thumbnails={thumbnails}
                        generatingIds={generatingIds}
                        activeClipId={selected ? activeClipId : null}
                        currentTime={currentTime}
                        pixelsPerSecond={pixelsPerSecond}
                        precise={precise}
                        playing={playing}
                        interactive={selected && displayQuality !== 'low'}
                        onSeek={commitSeek}
                        onScrubStart={beginScrub}
                        onScrub={previewSeek}
                        onHoverTime={handleHoverTime}
                        onSelectClip={setActiveClipId}
                        fallbackPoster={activeSource?.posterUrl || node.videoPosterUrl}
                        onZoom={handleTimelineZoom}
                        zoomMin={NODE_MIN_PPS}
                        zoomMax={MAX_PIXELS_PER_SECOND}
                        onTrimClip={trimClip}
                        onReorderClips={reorderTimelineClips}
                        onDeleteClip={deleteActiveClip}
                        onAddSource={beginCanvasPick}
                    />
                </>
            )}
            {parsed.workspaceOpen ? (
            <VideoTimelineWorkspace
                open
                pickingCanvas={canvasPickOpen}
                title={node.nodeName || tUi("时间线")}
                targetNodeId={node.id}
                nodes={nodes}
                sources={sources}
                clips={clips}
                duration={duration}
                pixelsPerSecond={workspacePixelsPerSecond}
                minPixelsPerSecond={WORKSPACE_MIN_PPS}
                maxPixelsPerSecond={WORKSPACE_MAX_PPS}
                canSplit={canSplitAtPlayhead}
                canTrimStart={canTrimStart}
                canTrimEnd={canTrimEnd}
                canDelete={Boolean(activeClip)}
                canUndo={editHistory.past.length > 0}
                canRedo={editHistory.future.length > 0}
                onUndo={() => restoreTimelineEdit('undo')}
                onRedo={() => restoreTimelineEdit('redo')}
                snapEnabled={!precise}
                muted={parsed.muted}
                exporting={exporting}
                onClose={closeWorkspace}
                onExport={exportMergedTimeline}
                onSplit={splitAtPlayhead}
                onTrimStart={() => setPlayheadEdge('start')}
                onTrimEnd={() => setPlayheadEdge('end')}
                onDelete={() => deleteActiveClip()}
                onToggleSnap={() => setPrecise((current) => !current)}
                onToggleMuted={() => {
                    const muted = !parsed.muted;
                    if (videoRef.current) videoRef.current.muted = muted;
                    updateTimelineSettings({ videoTimelineMuted: muted });
                }}
                onZoom={handleWorkspaceZoom}
                onAddFile={() => inputRef.current?.click()}
                onDropFile={(file) => void commitFile(file)}
                importing={loading}
                onPickCanvas={beginCanvasPick}
                onAddSource={handleCanvasSourcePick}
                onPreviewFullscreen={(toggle) => { previewFullscreenRef.current = toggle; }}
                preview={(
                    <VideoTimelinePlayer
                        videoRef={videoRef}
                        variant="workspace"
                        mediaKind={playbackSource?.kind === 'image' ? 'image' : 'video'}
                        src={playbackSource?.previewUrl || playbackSource?.url || ''}
                        fallbackSrc={playbackSource?.previewUrl ? playbackSource.url : undefined}
                        poster={playbackSource?.posterUrl || node.videoPosterUrl}
                        aspectRatio={previewAspect}
                        currentTime={currentTime}
                        duration={duration}
                        playing={playing}
                        muted={parsed.muted}
                        objectFit={parsed.objectFit}
                        onLoadedMetadata={syncVideoToPendingTime}
                        onTimeUpdate={handleTimeUpdate}
                        onEnded={() => {
                            if (playingRef.current && activeClip) continueTimelinePlayback(activeClip.id);
                        }}
                        onTogglePlay={togglePlay}
                        onToggleMuted={() => {
                            const muted = !parsed.muted;
                            if (videoRef.current) videoRef.current.muted = muted;
                            updateTimelineSettings({ videoTimelineMuted: muted });
                        }}
                        onFitToViewport={fitToViewport}
                        onClose={closeWorkspace}
                        onToggleFullscreen={() => previewFullscreenRef.current()}
                    />
                )}
                track={(
                    <VideoTimelineTrack
                        clips={clips}
                        sources={sources}
                        thumbnails={thumbnails}
                        generatingIds={generatingIds}
                        activeClipId={activeClipId}
                        currentTime={currentTime}
                        pixelsPerSecond={workspacePixelsPerSecond}
                        precise={precise}
                        playing={playing}
                        interactive
                        density="workspace"
                        zoomMin={WORKSPACE_MIN_PPS}
                        zoomMax={WORKSPACE_MAX_PPS}
                        onSeek={commitSeek}
                        onScrubStart={beginScrub}
                        onScrub={previewSeek}
                        onHoverTime={handleHoverTime}
                        onSelectClip={setActiveClipId}
                        fallbackPoster={activeSource?.posterUrl || node.videoPosterUrl}
                        onZoom={handleWorkspaceZoom}
                        onTrimClip={trimClip}
                        onReorderClips={reorderTimelineClips}
                        onDeleteClip={deleteActiveClip}
                        onAddSource={beginCanvasPick}
                        onDropAsset={(nodeId) => {
                            const existingSource = parsed.sources.find((source) => source.id === nodeId || source.sourceNodeId === nodeId);
                            if (existingSource) {
                                handleCanvasSourcePick(existingSource);
                                return;
                            }
                            const sourceNode = nodes.find((item) => item.id === nodeId);
                            if (!sourceNode) return;
                            void buildTimelineSource(
                                sourceNode,
                                document.querySelector<HTMLElement>(`.node-wrapper[data-node-id="${nodeId}"]`),
                            ).then(handleCanvasSourcePick).catch((error) => {
                                showAppToast('error', error instanceof Error ? error.message : '无法添加这个素材', 2600);
                            });
                        }}
                    />
                )}
            />
            ) : null}
            {canvasPickOpen ? (
                <>
                    {parsed.workspaceOpen ? null : (
                        <div className="video-timeline-pick-hint" aria-hidden>
                            <strong>{tUi("选择要添加的片段")}</strong>
                            <span><kbd>ESC</kbd>{tUi(" 退出")}</span>
                        </div>
                    )}
                    <VideoTimelineCanvasPicker
                        targetNodeId={node.id}
                        nodes={nodes}
                        onCancel={cancelCanvasPick}
                        onPick={handleCanvasSourcePick}
                    />
                </>
            ) : null}
            <span className="video-timeline-node__shortcut" aria-hidden>
                <Film size={11} />{tUi(" Space 播放 · Ctrl+B / C 切片 · Q/W 入出点 · N 吸附 · ←→ 1秒")}</span>
        </div>
    );
}

export default memo(VideoTimelineNodeInline, (previous, next) => (
    previous.node === next.node &&
    (previous.nodes === next.nodes || (!next.selected && !next.node.settings?.videoTimelineWorkspaceOpen)) &&
    previous.isDark === next.isDark &&
    previous.selected === next.selected &&
    previous.displayQuality === next.displayQuality &&
    previous.updateNode === next.updateNode &&
    previous.setConnections === next.setConnections &&
    previous.onDownloadFile === next.onDownloadFile
));
