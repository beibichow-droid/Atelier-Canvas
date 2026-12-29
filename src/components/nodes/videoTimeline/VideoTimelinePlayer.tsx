import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { Focus, Maximize2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { formatTimelineTime, formatTimelineTimecode } from './timelineMath';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface VideoTimelinePlayerProps {
    videoRef: MutableRefObject<HTMLVideoElement | null>;
    src: string;
    fallbackSrc?: string;
    poster?: string;
    aspectRatio: number;
    currentTime: number;
    duration: number;
    playing: boolean;
    muted: boolean;
    objectFit: 'contain' | 'cover';
    mediaKind?: 'video' | 'image';
    onLoadedMetadata: () => void;
    onTimeUpdate: () => void;
    onEnded: () => void;
    onTogglePlay: () => void;
    onToggleMuted: () => void;
    onFitToViewport: () => void;
    onClose: () => void;
    onToggleFullscreen?: () => void;
    variant?: 'float' | 'workspace';
}

export function VideoTimelinePlayer({
    videoRef,
    src,
    fallbackSrc,
    poster,
    aspectRatio,
    currentTime,
    duration,
    playing,
    muted,
    objectFit,
    mediaKind = 'video',
    onLoadedMetadata,
    onTimeUpdate,
    onEnded,
    onTogglePlay,
    onToggleMuted,
    onFitToViewport,
    onClose,
    onToggleFullscreen,
    variant = 'float',
}: VideoTimelinePlayerProps) {
    useUiLanguage();
    const playerRef = useRef<HTMLDivElement | null>(null);
    const [useFallback, setUseFallback] = useState(false);
    useEffect(() => setUseFallback(false), [src]);
    const playbackSrc = useFallback && fallbackSrc ? fallbackSrc : src;
    const isImage = mediaKind === 'image';
    const toggleFullscreen = () => {
        if (onToggleFullscreen) {
            onToggleFullscreen();
            return;
        }
        if (document.fullscreenElement) {
            void document.exitFullscreen();
            return;
        }
        void playerRef.current?.requestFullscreen();
    };

    const media = !playbackSrc ? (
        <div className="video-timeline-workspace__preview-empty">{tUi("没有媒体可供预览")}</div>
    ) : isImage ? (
        <img
            className="video-timeline-player__video"
            style={{ objectFit: variant === 'workspace' ? 'contain' : objectFit }}
            src={playbackSrc}
            alt=""
            draggable={false}
            onClick={(event) => {
                event.stopPropagation();
                onTogglePlay();
            }}
        />
    ) : (
        <video
            ref={videoRef}
            className="video-timeline-player__video"
            style={{ objectFit: variant === 'workspace' ? 'contain' : objectFit }}
            src={playbackSrc}
            poster={poster}
            muted={muted}
            playsInline
            preload="metadata"
            onLoadedMetadata={onLoadedMetadata}
            onTimeUpdate={onTimeUpdate}
            onEnded={onEnded}
            onError={() => {
                if (!useFallback && fallbackSrc && fallbackSrc !== src) setUseFallback(true);
            }}
            onClick={(event) => {
                event.stopPropagation();
                onTogglePlay();
            }}
        />
    );

    const currentLabel = variant === 'workspace' ? formatTimelineTimecode(currentTime) : formatTimelineTime(currentTime, true);
    const durationLabel = variant === 'workspace' ? formatTimelineTimecode(duration) : formatTimelineTime(duration);
    const transport = (
        <>
            <button
                type="button"
                className="video-timeline-player__icon"
                aria-label={playing ? tUi("暂停") : tUi("播放")}
                title={playing ? tUi("暂停（Space）") : tUi("播放（Space）")}
                disabled={!playbackSrc || duration <= 0}
                onClick={onTogglePlay}
            >
                {playing
                    ? <Pause size={variant === 'workspace' ? 24 : 16} fill="currentColor" />
                    : <Play size={variant === 'workspace' ? 24 : 16} fill="currentColor" />}
            </button>
            <span className="video-timeline-player__time">
                <strong>{currentLabel}</strong>
                <span> / {durationLabel}</span>
            </span>
        </>
    );
    const controls = (
        <div className="video-timeline-player__controls" role="group" aria-label={tUi("播放控制")}>
            {variant === 'workspace' ? <span className="video-timeline-player__transport">{transport}</span> : transport}
            {variant === 'workspace' ? (
                <span className="video-timeline-player__trail">
                    <button
                        type="button"
                        className="video-timeline-player__icon"
                        aria-label={muted ? tUi("取消静音") : tUi("静音")}
                        onClick={onToggleMuted}
                    >
                        {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    </button>
                    <button
                        type="button"
                        className="video-timeline-player__icon"
                        aria-label={tUi("全屏")}
                        title={tUi("全屏")}
                        onClick={toggleFullscreen}
                    >
                        <Maximize2 size={15} />
                    </button>
                </span>
            ) : (
                <>
                    <span className="video-timeline-player__spacer" />
                    <button
                        type="button"
                        className="video-timeline-player__icon"
                        aria-label={tUi("放大工作区到当前剪辑时间线")}
                        title={tUi("放大工作区到当前剪辑时间线")}
                        onClick={onFitToViewport}
                    >
                        <Focus size={15} />
                    </button>
                    <button
                        type="button"
                        className="video-timeline-player__icon"
                        aria-label={tUi("全屏")}
                        title={tUi("全屏")}
                        onClick={toggleFullscreen}
                    >
                        <Maximize2 size={15} />
                    </button>
                </>
            )}
        </div>
    );

    return (
        <div
            ref={playerRef}
            className={`video-timeline-player nowheel nopan ${variant === 'workspace' ? 'is-workspace nodrag' : ''}`}
            data-video-timeline-interactive={variant === 'workspace' ? true : undefined}
            style={variant === 'workspace' ? undefined : { aspectRatio: String(aspectRatio > 0 ? aspectRatio : 16 / 9) }}
            onDoubleClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (variant === 'workspace') toggleFullscreen();
                else onFitToViewport();
            }}
            onMouseDown={(event) => {
                if (variant === 'workspace' || (event.target as HTMLElement).closest('button')) {
                    event.stopPropagation();
                }
            }}
        >
            {variant === 'workspace' ? (
                <>
                    <div className="video-timeline-player__letterbox">
                        <div className="video-timeline-player__stage">{media}</div>
                    </div>
                    {controls}
                </>
            ) : (
                <>
                    {media}
                    <div className="video-timeline-player__shade" />
                    <button
                        type="button"
                        className="video-timeline-player__icon video-timeline-player__mute"
                        aria-label={muted ? tUi("取消静音") : tUi("静音")}
                        title={muted ? tUi("取消静音") : tUi("静音")}
                        onClick={onToggleMuted}
                    >
                        {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                    </button>
                    <button
                        type="button"
                        className="video-timeline-player__icon video-timeline-player__close"
                        aria-label={tUi("关闭")}
                        title={tUi("关闭")}
                        onClick={onClose}
                    >
                        <X size={16} />
                    </button>
                    {controls}
                </>
            )}
        </div>
    );
}
