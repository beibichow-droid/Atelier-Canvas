import React, {
    forwardRef,
    useCallback,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { isCanvasViewInteracting } from '../../utils/canvasDragState';
import { Loader2, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import './SimpleVideoPlayer.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export type SimpleVideoPlayerProps = {
    src: string;
    poster?: string;
    className?: string;
    videoClassName?: string;
    defaultMuted?: boolean;
    /** 为 true 时底部播放控制条默认显示（否则仅悬停/播放中显示） */
    defaultControlsVisible?: boolean;
    preload?: 'none' | 'metadata' | 'auto';
    autoPlay?: boolean;
    /** 画布悬停统一控制恢复；冻结器不能跳过悬停命中直接恢复。 */
    canvasHoverPlayback?: boolean;
    loop?: boolean;
    /** 卸载时主动清空 src，释放 WebView 视频缓冲。 */
    releaseOnUnmount?: boolean;
    playsInline?: boolean;
    /**
     * 透传给 <video>：用于节点拖拽/下载/灯箱等既有交互兼容
     */
    onMouseDown?: React.MouseEventHandler<HTMLVideoElement>;
    onClick?: React.MouseEventHandler<HTMLVideoElement>;
    onDoubleClick?: React.MouseEventHandler<HTMLVideoElement>;
    onPlay?: React.ReactEventHandler<HTMLVideoElement>;
    onPause?: React.ReactEventHandler<HTMLVideoElement>;
    onLoadedData?: React.ReactEventHandler<HTMLVideoElement>;
    onLoadedMetadata?: React.ReactEventHandler<HTMLVideoElement>;
    onCanPlay?: React.ReactEventHandler<HTMLVideoElement>;
    /** 视频加载失败回调（blob: 失效等场景用于重建播放地址） */
    onError?: React.ReactEventHandler<HTMLVideoElement>;
    /** 失败条上的「重新加载」。传入后由父层换地址，不再对当前 src 调 load()。 */
    onRetry?: () => void;
    /**
     * 传入后显示「截取当前帧」胶囊按钮（回调收到内部 video 元素）
     */
    onExtractCurrentFrame?: (video: HTMLVideoElement) => void | Promise<void>;
    isExtractingCurrentFrame?: boolean;
    trailingControls?: React.ReactNode;
    /** 拉片切片：只播放 [start, end) 区间 */
    clipStartSec?: number;
    clipEndSec?: number;
    /** 选中节点时：空格播放/暂停，左右方向键快退/快进 5 秒 */
    keyboardActive?: boolean;
    /** 暂停时居中大播放钮（对齐 qiaodomayi VideoRender） */
    showCenterPlayButton?: boolean;
    /** 选中节点移出预览区时不暂停、控制条因 playing 保持可见 */
    selected?: boolean;
    /** 父层已判定指针在预览上（播放器后挂载时补上漏掉的 pointerenter） */
    hovered?: boolean;
    /** 画面穿透，只拦控制条：轻壳仍可拖节点 */
    pointerPassthrough?: boolean;
};

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

/** m:ss，分钟不补零；未知时长用 --:-- */
function formatClock(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const t = Math.floor(seconds);
    const m = Math.floor(t / 60);
    const r = t % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
}

function totalLabel(duration: number): string {
    return duration > 0 ? formatClock(duration) : '--:--';
}

function timeText(current: number, duration: number): string {
    return `${formatClock(current)} / ${totalLabel(duration)}`;
}

function volumeTrackStyle(volume: number, muted: boolean): React.CSSProperties {
    const pct = muted ? 0 : Math.round(clamp(volume, 0, 1) * 100);
    return {
        background: `linear-gradient(to right, rgba(255,255,255,.95) ${pct}%, rgba(255,255,255,.28) ${pct}%)`,
    };
}

export const SimpleVideoPlayer = forwardRef<HTMLVideoElement, SimpleVideoPlayerProps>(function SimpleVideoPlayer(
    {
        src,
        poster,
        className,
        videoClassName,
        defaultMuted = true,
        defaultControlsVisible = false,
        preload = 'metadata',
        autoPlay = false,
        canvasHoverPlayback = false,
        loop = false,
        releaseOnUnmount = false,
        playsInline = true,
        onMouseDown,
        onClick,
        onDoubleClick,
        onPlay,
        onPause,
        onLoadedData,
        onLoadedMetadata,
        onCanPlay,
        onError,
        onRetry,
        onExtractCurrentFrame,
        isExtractingCurrentFrame = false,
        trailingControls,
        clipStartSec,
        clipEndSec,
        keyboardActive = false,
        showCenterPlayButton = false,
        selected = false,
        hovered = false,
        pointerPassthrough = false,
    },
    ref,
) {
    useUiLanguage();
    const rootRef = useRef<HTMLDivElement | null>(null);
    const innerRef = useRef<HTMLVideoElement | null>(null);
    useImperativeHandle(ref, () => innerRef.current as HTMLVideoElement, []);

    const clip = useMemo(() => {
        const start = Number.isFinite(clipStartSec) ? Math.max(0, Number(clipStartSec)) : 0;
        const end = Number.isFinite(clipEndSec) && Number(clipEndSec) > start + 0.05
            ? Number(clipEndSec)
            : null;
        return { start, end, active: start > 0.02 || end != null };
    }, [clipStartSec, clipEndSec]);

    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isMuted, setIsMuted] = useState(defaultMuted);
    const [volume, setVolume] = useState(1);
    const [hovering, setHovering] = useState(false);
    const [hoverVolume, setHoverVolume] = useState(false);
    const [draggingVolume, setDraggingVolume] = useState(false);
    const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
    const [slowLoad, setSlowLoad] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);

    const fillRef = useRef<HTMLDivElement | null>(null);
    const timeRef = useRef<HTMLSpanElement | null>(null);
    const selectedRef = useRef(selected);
    selectedRef.current = selected;
    const releasingRef = useRef(false);

    const liveTime = innerRef.current && Number.isFinite(innerRef.current.currentTime)
        ? innerRef.current.currentTime
        : currentTime;
    const clipSpan = clip.end != null
        ? Math.max(0.001, clip.end - clip.start)
        : Math.max(0.001, duration - clip.start);
    const displayTime = clip.active ? Math.max(0, liveTime - clip.start) : liveTime;
    const displayDuration = clip.active ? clipSpan : duration;

    const paintTimeUi = useCallback((time: number, total: number) => {
        const spanStart = clip.active ? clip.start : 0;
        const spanEnd = clip.end != null ? clip.end : total;
        const span = Math.max(0.001, spanEnd - spanStart);
        const shown = clip.active ? Math.max(0, time - clip.start) : time;
        const shownDur = clip.active ? span : total;
        const pct = shownDur > 0 ? clamp((shown / shownDur) * 100, 0, 100) : 0;
        const root = rootRef.current;
        const controlsOpen = !!root && (
            root.classList.contains('is-controls-visible') ||
            root.classList.contains('is-playing')
        );
        if (!controlsOpen) return;
        if (fillRef.current) fillRef.current.style.width = `${pct}%`;
        if (timeRef.current) timeRef.current.textContent = timeText(shown, shownDur);
    }, [clip]);

    const enforceClipWindow = useCallback((video: HTMLVideoElement) => {
        if (!clip.active) return;
        if (video.currentTime < clip.start) {
            video.currentTime = clip.start;
            return;
        }
        if (clip.end != null && video.currentTime >= clip.end - 0.04) {
            if (loop) {
                video.currentTime = clip.start;
                return;
            }
            video.pause();
            video.currentTime = clip.end;
        }
    }, [clip, loop]);

    useEffect(() => {
        const v = innerRef.current;
        if (!v) return;
        v.muted = defaultMuted;
        setIsMuted(defaultMuted);
    }, [defaultMuted, src]);

    useEffect(() => {
        const v = innerRef.current;
        if (!v) return;
        if (!autoPlay) {
            if (!canvasHoverPlayback && !v.paused && selectedRef.current) return;
            if (!v.paused) v.pause();
            return;
        }
        v.muted = true;
        let cancelled = false;
        let fallbackTimer = 0;
        let seekStarted = false;

        const startPlay = () => {
            if (cancelled || !autoPlay) return;
            if (v.dataset.userControlled === 'true' && v.dataset.userPlaying === 'false') return;
            if (rootRef.current?.closest('.node-wrapper') && isCanvasViewInteracting()) return;
            v.muted = true;
            void v.play().catch(() => {});
        };

        const seekThenPlay = () => {
            if (cancelled || !autoPlay) return;
            if (clip.active) {
                const outside =
                    v.currentTime < clip.start - 0.02 ||
                    (clip.end != null && v.currentTime >= clip.end - 0.05);
                if (outside || v.currentTime < clip.start) {
                    if (seekStarted) return;
                    seekStarted = true;
                    const onSeeked = () => {
                        v.removeEventListener('seeked', onSeeked);
                        startPlay();
                    };
                    v.addEventListener('seeked', onSeeked);
                    try {
                        v.currentTime = clip.start;
                    } catch {
                        startPlay();
                        return;
                    }
                    fallbackTimer = window.setTimeout(() => {
                        v.removeEventListener('seeked', onSeeked);
                        startPlay();
                    }, 450);
                    return;
                }
            }
            startPlay();
        };

        const onPlaying = () => enforceClipWindow(v);
        if (v.readyState >= 1) seekThenPlay();
        v.addEventListener('loadedmetadata', seekThenPlay);
        v.addEventListener('canplay', seekThenPlay);
        v.addEventListener('playing', onPlaying);
        return () => {
            cancelled = true;
            if (fallbackTimer) window.clearTimeout(fallbackTimer);
            v.removeEventListener('loadedmetadata', seekThenPlay);
            v.removeEventListener('canplay', seekThenPlay);
            v.removeEventListener('playing', onPlaying);
        };
    }, [autoPlay, canvasHoverPlayback, src, clip.active, clip.start, clip.end, enforceClipWindow]);

    useEffect(() => {
        if (selected) return;
        const v = innerRef.current;
        if (!v || autoPlay || hovering) return;
        if (!v.paused) v.pause();
    }, [selected, autoPlay, hovering]);

    useEffect(() => {
        if (!releaseOnUnmount) return;
        const video = innerRef.current;
        return () => {
            if (!video) return;
            releasingRef.current = true;
            try {
                video.pause();
                video.removeAttribute('src');
                video.load();
            } catch {
                /* ignore */
            }
        };
    }, [releaseOnUnmount]);

    useEffect(() => {
        setHovering(false);
        setHoverVolume(false);
        setDraggingVolume(false);
        setDuration(0);
        setCurrentTime(0);
        setIsPlaying(false);
        setLoadState('loading');
        setSlowLoad(false);
    }, [src]);

    useEffect(() => {
        if (loadState !== 'loading' || (preload === 'none' && !autoPlay && !isPlaying)) return;
        const timer = window.setTimeout(() => setSlowLoad(true), 15_000);
        return () => window.clearTimeout(timer);
    }, [src, loadState, loadAttempt, preload, autoPlay, isPlaying]);

    useEffect(() => {
        if (hovered || autoPlay) setHovering(true);
    }, [hovered, autoPlay]);

    useEffect(() => {
        const el = rootRef.current;
        if (el?.matches(':hover')) setHovering(true);
    }, [src, hovered, autoPlay]);

    const syncFromVideo = useCallback((video: HTMLVideoElement) => {
        const nextDuration = Number.isFinite(video.duration) ? video.duration : 0;
        const nextTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        setDuration(nextDuration);
        setCurrentTime(nextTime);
        setIsMuted(Boolean(video.muted));
        setIsPlaying(!video.paused);
        if (video.readyState >= 2 || (video.readyState >= 1 && nextDuration > 0)) {
            setLoadState('ready');
            setSlowLoad(false);
        }
        paintTimeUi(nextTime, nextDuration);
    }, [paintTimeUi]);

    const syncTimeFromVideo = useCallback((video: HTMLVideoElement) => {
        enforceClipWindow(video);
        const t = video.currentTime;
        if (Number.isFinite(t)) {
            setCurrentTime(t);
            paintTimeUi(t, Number.isFinite(video.duration) ? video.duration : duration);
        }
    }, [enforceClipWindow, paintTimeUi, duration]);

    const paintPlaybackFrame = useCallback((video: HTMLVideoElement) => {
        enforceClipWindow(video);
        if (!Number.isFinite(video.currentTime)) return;
        paintTimeUi(video.currentTime, Number.isFinite(video.duration) ? video.duration : duration);
    }, [enforceClipWindow, paintTimeUi, duration]);

    useLayoutEffect(() => {
        const video = innerRef.current;
        if (video) paintPlaybackFrame(video);
    });

    useEffect(() => {
        const v = innerRef.current;
        if (!v || !clip.active) return;
        if (v.paused && (v.currentTime < clip.start || (clip.end != null && v.currentTime >= clip.end))) {
            v.currentTime = clip.start;
            setCurrentTime(clip.start);
            paintTimeUi(clip.start, Number.isFinite(v.duration) ? v.duration : duration);
        }
    }, [clip.active, clip.start, clip.end, paintTimeUi, duration]);

    const seekByDelta = useCallback((delta: number) => {
        const v = innerRef.current;
        if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
        const spanStart = clip.active ? clip.start : 0;
        const spanEnd = clip.end != null ? clip.end : v.duration;
        const next = Math.min(spanEnd, Math.max(spanStart, v.currentTime + delta));
        v.currentTime = next;
        setCurrentTime(next);
        paintTimeUi(next, v.duration);
    }, [clip, paintTimeUi]);

    const handleTogglePlayback = useCallback(async () => {
        const v = innerRef.current;
        if (!v) return;
        try {
            if (v.paused) {
                v.dataset.userControlled = 'true';
                v.dataset.userPlaying = 'true';
                // A failed media element keeps its error until load() is called.
                if (v.error || v.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
                    setLoadState('loading');
                    setSlowLoad(false);
                    v.load();
                }
                if (clip.active) {
                    if (v.currentTime < clip.start || (clip.end != null && v.currentTime >= clip.end - 0.05)) {
                        v.currentTime = clip.start;
                        setCurrentTime(clip.start);
                    }
                }
                await v.play();
            } else {
                v.dataset.userControlled = 'true';
                v.dataset.userPlaying = 'false';
                v.pause();
            }
        } catch {
            // 忽略：浏览器策略可能阻止 autoplay/play
        }
    }, [clip]);

    const retryPlayback = useCallback(() => {
        const video = innerRef.current;
        if (!video) return;
        setLoadState('loading');
        setSlowLoad(false);
        video.load();
        void handleTogglePlayback();
    }, [handleTogglePlayback]);

    useEffect(() => {
        if (!keyboardActive) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (
                target &&
                (target.closest('input, textarea, select, [contenteditable="true"]') ||
                    target.isContentEditable)
            ) {
                return;
            }
            if (event.key === ' ' || event.code === 'Space') {
                event.preventDefault();
                void handleTogglePlayback();
                return;
            }
            if (event.key === 'ArrowLeft') {
                event.preventDefault();
                seekByDelta(-5);
                return;
            }
            if (event.key === 'ArrowRight') {
                event.preventDefault();
                seekByDelta(5);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [keyboardActive, handleTogglePlayback, seekByDelta]);

    const handleToggleMuted = useCallback(() => {
        const v = innerRef.current;
        if (!v) return;
        v.muted = !v.muted;
        if (!v.muted && v.volume <= 0) {
            v.volume = volume > 0 ? volume : 1;
            setVolume(v.volume);
        }
        setIsMuted(Boolean(v.muted));
    }, [volume]);

    const applyVolumeInput = useCallback((raw: number) => {
        const v = innerRef.current;
        const next = clamp(Number(raw) / 100, 0, 1);
        const muted = next === 0;
        setVolume(next);
        setIsMuted(muted);
        if (!v) return;
        v.volume = next;
        v.muted = muted;
    }, []);

    const isScrubbingRef = useRef(false);
    const scrubElRef = useRef<HTMLDivElement | null>(null);

    const seekByClientX = useCallback((clientX: number) => {
        const v = innerRef.current;
        const el = scrubElRef.current;
        if (!v || !el || !Number.isFinite(v.duration) || v.duration <= 0) return;
        const rect = el.getBoundingClientRect();
        if (!rect.width) return;
        const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
        const spanStart = clip.active ? clip.start : 0;
        const spanEnd = clip.end != null ? clip.end : v.duration;
        const next = spanStart + ratio * Math.max(0.001, spanEnd - spanStart);
        v.currentTime = next;
        setCurrentTime(next);
        paintTimeUi(next, v.duration);
    }, [clip, paintTimeUi]);

    useEffect(() => {
        const onMove = (e: PointerEvent) => {
            if (!isScrubbingRef.current) return;
            e.preventDefault();
            seekByClientX(e.clientX);
        };
        const onUp = (e: PointerEvent) => {
            if (!isScrubbingRef.current) return;
            e.preventDefault();
            isScrubbingRef.current = false;
        };
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp, { passive: false });
        window.addEventListener('pointercancel', onUp, { passive: false });
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
    }, [seekByClientX]);

    const handleProgressPointerDown = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            isScrubbingRef.current = true;
            scrubElRef.current = e.currentTarget;
            try {
                e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
                /* ignore */
            }
            seekByClientX(e.clientX);
        },
        [seekByClientX],
    );

    const handleExtract = useCallback(async () => {
        const v = innerRef.current;
        if (!v) return;
        if (!onExtractCurrentFrame) return;
        await onExtractCurrentFrame(v);
    }, [onExtractCurrentFrame]);

    const handlePreviewEnter = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === 'touch') return;
        setHovering(true);
    }, []);

    const handlePreviewLeave = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        if (e.pointerType === 'touch') return;
        if (e.currentTarget.matches(':hover')) return;
        setHovering(false);
        setHoverVolume(false);
    }, []);

    const showControls =
        defaultControlsVisible || hovering || hovered || isPlaying || autoPlay;

    return (
        <div
            ref={rootRef}
            className={`simple-video-player group bg-transparent${isPlaying ? ' is-playing' : ''}${showControls ? ' is-controls-visible' : ''}${pointerPassthrough ? ' is-pointer-passthrough' : ''} ${className || ''}`}
            onPointerEnter={handlePreviewEnter}
            onPointerLeave={handlePreviewLeave}
            onMouseEnter={() => setHovering(true)}
            onMouseLeave={(e) => {
                if (e.currentTarget.matches(':hover')) return;
                setHovering(false);
                setHoverVolume(false);
            }}
            onFocusCapture={() => setHovering(true)}
            onBlurCapture={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setHovering(false);
                }
            }}
            onPointerDown={(e) => {
                const t = e.target as Element | null;
                if (t?.closest?.('[data-simple-video-controls]')) {
                    e.stopPropagation();
                }
            }}
            onMouseDown={(e) => {
                const t = e.target as HTMLElement;
                if (t.closest('[data-simple-video-controls]')) {
                    e.stopPropagation();
                }
            }}
        >
            {showCenterPlayButton && !isPlaying ? (
                <button
                    type="button"
                    data-simple-video-center-play
                    className="absolute inset-0 z-[6] flex items-center justify-center bg-transparent"
                    aria-label="play"
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleTogglePlayback();
                    }}
                >
                    <Play size={56} className="text-neutral-100 drop-shadow-md" fill="currentColor" />
                </button>
            ) : null}

            <video
                ref={innerRef}
                data-canvas-hover-playback={canvasHoverPlayback || undefined}
                src={src}
                poster={poster}
                className={`h-full w-full cursor-grab object-contain ${videoClassName || ''}`}
                draggable={false}
                playsInline={playsInline}
                controls={false}
                controlsList="nodownload nofullscreen noremoteplayback noplaybackrate"
                disablePictureInPicture
                preload={preload}
                autoPlay={autoPlay && !clip.active && !canvasHoverPlayback}
                loop={loop && !clip.active}
                muted={defaultMuted}
                onLoadStart={() => {
                    setLoadAttempt((value) => value + 1);
                    setLoadState('loading');
                    setSlowLoad(false);
                }}
                onEmptied={(e) => syncFromVideo(e.currentTarget)}
                onDurationChange={(e) => syncFromVideo(e.currentTarget)}
                onLoadedData={(e) => {
                    syncFromVideo(e.currentTarget);
                    onLoadedData?.(e);
                }}
                onLoadedMetadata={(e) => {
                    if (clip.active) e.currentTarget.currentTime = clip.start;
                    syncFromVideo(e.currentTarget);
                    onLoadedMetadata?.(e);
                }}
                onCanPlay={(e) => {
                    syncFromVideo(e.currentTarget);
                    onCanPlay?.(e);
                }}
                onTimeUpdate={(e) => paintPlaybackFrame(e.currentTarget)}
                onPlay={(e) => {
                    const video = e.currentTarget;
                    if (clip.active && video.currentTime < clip.start - 0.02) {
                        video.currentTime = clip.start;
                    }
                    enforceClipWindow(video);
                    setIsPlaying(true);
                    onPlay?.(e);
                }}
                onPause={(e) => {
                    syncTimeFromVideo(e.currentTarget);
                    setIsPlaying(false);
                    onPause?.(e);
                }}
                onVolumeChange={(e) => {
                    const video = e.currentTarget;
                    setIsMuted(Boolean(video.muted));
                    if (Number.isFinite(video.volume)) setVolume(video.volume);
                }}
                onMouseDown={onMouseDown}
                onClick={onClick}
                onDoubleClick={onDoubleClick}
                onError={(e) => {
                    if (releasingRef.current) return;
                    setLoadState('error');
                    setIsPlaying(false);
                    onError?.(e);
                }}
            />

            {showControls && (loadState === 'error' || slowLoad) ? (
                <div className="absolute bottom-11 inset-x-2 z-20 flex items-center justify-center gap-2 rounded-lg bg-black/70 px-2 py-1 text-xs text-white pointer-events-auto nodrag"
                    role="status" onPointerDown={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
                    <span>{tUi(loadState === 'error' ? '视频加载失败' : '视频加载较慢')}</span>
                    <button type="button" className="shrink-0 underline" onClick={(e) => {
                        e.stopPropagation();
                        if (onRetry) {
                            onRetry();
                            return;
                        }
                        retryPlayback();
                    }}>{tUi('重新加载')}</button>
                </div>
            ) : null}

            <div
                    data-simple-video-controls
                    className="video-hover-controls nodrag"
                    role="group"
                    aria-label={tUi("视频播放控制")}
                    style={{ display: showControls ? 'flex' : 'none' }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                >
                    <button
                        type="button"
                        className="video-hover-action"
                        title={isPlaying ? tUi("暂停") : tUi("播放")}
                        aria-label={isPlaying ? tUi("暂停") : tUi("播放")}
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            void handleTogglePlayback();
                        }}
                    >
                        {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                    </button>

                    <div
                        ref={scrubElRef}
                        role="slider"
                        aria-label={tUi("播放进度")}
                        aria-valuemin={0}
                        aria-valuemax={displayDuration || 0}
                        aria-valuenow={displayTime}
                        aria-valuetext={timeText(displayTime, displayDuration)}
                        className="video-progress-track nodrag"
                        onPointerDown={handleProgressPointerDown}
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <div ref={fillRef} className="video-progress-fill" />
                    </div>

                    <span ref={timeRef} className="video-hover-time">
                        {timeText(displayTime, displayDuration)}
                    </span>

                    <div
                        className="video-volume-wrap"
                        onMouseEnter={() => setHoverVolume(true)}
                        onMouseLeave={() => {
                            if (!draggingVolume) setHoverVolume(false);
                        }}
                    >
                        {hoverVolume || draggingVolume ? (
                            <div className="video-volume-popup">
                                <div className="video-volume-popup-inner nodrag">
                                    <input
                                        type="range"
                                        className="video-volume-slider nodrag"
                                        min={0}
                                        max={100}
                                        step={1}
                                        value={isMuted ? 0 : Math.round(volume * 100)}
                                        style={volumeTrackStyle(volume, isMuted)}
                                        aria-label={tUi("音量")}
                                        onPointerDown={(e) => {
                                            e.stopPropagation();
                                            setDraggingVolume(true);
                                        }}
                                        onPointerUp={() => setDraggingVolume(false)}
                                        onPointerCancel={() => setDraggingVolume(false)}
                                        onClick={(e) => e.stopPropagation()}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onChange={(e) => applyVolumeInput(Number(e.target.value))}
                                    />
                                </div>
                            </div>
                        ) : null}
                        <button
                            type="button"
                            className="video-hover-action"
                            title={isMuted ? tUi("取消静音") : tUi("静音")}
                            aria-label={isMuted ? tUi("取消静音") : tUi("静音")}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleToggleMuted();
                            }}
                        >
                            {isMuted || volume <= 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                        </button>
                    </div>

                    {onExtractCurrentFrame ? (
                        <button
                            type="button"
                            disabled={isExtractingCurrentFrame}
                            className="video-hover-action video-hover-text-btn"
                            title={tUi("截取当前帧")}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                void handleExtract();
                            }}
                        >
                            {isExtractingCurrentFrame ? <Loader2 size={12} className="animate-spin" /> : tUi("截取当前帧")}
                        </button>
                    ) : null}

                    {trailingControls}
                </div>
        </div>
    );
});
