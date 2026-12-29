import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Plus } from 'lucide-react';
import { createPortal } from 'react-dom';
import {
    clipDuration,
    formatTimelineTime,
    layoutTimelineClips,
    playheadSeekDelta,
    resolveRulerDuration,
    resolveRulerSteps,
    timelineDuration,
} from './timelineMath';
import {
    nextWheelZoom,
    shouldFollowPlayhead,
    viewportTimeWindow,
    windowedFilmstripTiles,
    windowedItems,
    windowedRulerTicks,
} from './timelineViewport';
import { cssScaleX, localXFromClientX } from './timelinePointer';
import type { VideoTimelineClip, VideoTimelineSource, VideoTimelineThumbnail } from './types';
import { useTimelineDrag } from './useTimelineDrag';
import { TIMELINE_ASSET_DND } from './VideoTimelineCanvasPicker';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface VideoTimelineTrackProps {
    clips: VideoTimelineClip[];
    sources: VideoTimelineSource[];
    thumbnails: Record<string, VideoTimelineThumbnail[]>;
    generatingIds?: string[];
    activeClipId: string | null;
    currentTime: number;
    pixelsPerSecond: number;
    precise?: boolean;
    playing?: boolean;
    interactive?: boolean;
    fallbackPoster?: string;
    onSeek: (time: number, openPreview?: boolean) => void;
    onScrubStart?: () => void;
    onScrub?: (time: number) => void;
    onHoverTime: (time: number | null) => void;
    onSelectClip: (clipId: string) => void;
    onZoom: (pixelsPerSecond: number) => void;
    onTrimClip: (clipId: string, edge: 'start' | 'end', sourceTime: number) => void;
    onReorderClips: (clipId: string, toIndex: number) => void;
    onDeleteClip?: (clipId: string) => void;
    onAddSource: () => void;
    density?: 'node' | 'workspace';
    onDropAsset?: (nodeId: string) => void;
    zoomMin?: number;
    zoomMax?: number;
}

const MIN_TIMELINE_HORIZON_SECONDS = 60;
const WORKSPACE_ADD_PAD_PX = 64;
const MIN_WORKSPACE_SURFACE_PX = 960;

function closestThumbnail(
    thumbnails: VideoTimelineThumbnail[],
    time: number,
): VideoTimelineThumbnail | undefined {
    let best: VideoTimelineThumbnail | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const thumbnail of thumbnails) {
        const distance = Math.abs(thumbnail.time - time);
        if (distance < bestDistance) {
            best = thumbnail;
            bestDistance = distance;
        }
    }
    return best;
}

export function VideoTimelineTrack({
    clips,
    sources,
    thumbnails,
    generatingIds = [],
    activeClipId,
    currentTime,
    pixelsPerSecond,
    precise = false,
    playing = false,
    interactive = true,
    fallbackPoster,
    onSeek,
    onScrubStart,
    onScrub,
    onHoverTime,
    onSelectClip,
    onZoom,
    onTrimClip,
    onReorderClips,
    onDeleteClip,
    onAddSource,
    density = 'node',
    onDropAsset,
    zoomMin = 12,
    zoomMax = 960,
}: VideoTimelineTrackProps) {
    useUiLanguage();
    const viewportRef = useRef<HTMLDivElement>(null);
    const worldRef = useRef<HTMLDivElement>(null);
    const playheadRef = useRef<HTMLDivElement>(null);
    const zoomRef = useRef(pixelsPerSecond);
    const renderedZoomRef = useRef(pixelsPerSecond);
    const zoomAnchorRef = useRef<{ time: number; x: number } | null>(null);
    const onZoomRef = useRef(onZoom);
    const zoomMinRef = useRef(zoomMin);
    const zoomMaxRef = useRef(zoomMax);
    const hoverRafRef = useRef(0);
    const zoomRafRef = useRef(0);
    const pendingZoomRef = useRef<{ next: number; origin: number; cursorX: number } | null>(null);
    const [hoverIndicatorTime, setHoverIndicatorTime] = useState<number | null>(null);
    const [viewWindow, setViewWindow] = useState({ start: 0, end: 0 });
    const [clipMenu, setClipMenu] = useState<{ id: string; x: number; y: number } | null>(null);
    const clipMenuRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!clipMenu) return;
        clipMenuRef.current?.querySelector('button')?.focus();
        const dismiss = (event: PointerEvent) => {
            if (!clipMenuRef.current?.contains(event.target as Node)) setClipMenu(null);
        };
        const dismissByKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopImmediatePropagation();
            setClipMenu(null);
        };
        window.addEventListener('pointerdown', dismiss, true);
        window.addEventListener('keydown', dismissByKey, true);
        return () => {
            window.removeEventListener('pointerdown', dismiss, true);
            window.removeEventListener('keydown', dismissByKey, true);
        };
    }, [clipMenu]);
    useLayoutEffect(() => {
        const viewport = viewportRef.current;
        const previousZoom = renderedZoomRef.current;
        if (viewport && previousZoom !== pixelsPerSecond) {
            const playheadX = currentTime * previousZoom - viewport.scrollLeft;
            const anchorX = playheadX >= 0 && playheadX <= viewport.clientWidth ? playheadX : viewport.clientWidth / 2;
            const anchor = zoomAnchorRef.current ?? {
                time: (viewport.scrollLeft + anchorX) / previousZoom,
                x: anchorX,
            };
            viewport.scrollLeft = Math.max(0, anchor.time * pixelsPerSecond - anchor.x);
            zoomAnchorRef.current = null;
        }
        renderedZoomRef.current = pixelsPerSecond;
    }, [currentTime, pixelsPerSecond]);
    useEffect(() => { zoomRef.current = pixelsPerSecond; }, [pixelsPerSecond]);
    useEffect(() => { onZoomRef.current = onZoom; }, [onZoom]);
    useEffect(() => { zoomMinRef.current = zoomMin; }, [zoomMin]);
    useEffect(() => { zoomMaxRef.current = zoomMax; }, [zoomMax]);

    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        let frame = 0;
        const publishWindow = () => {
            frame = 0;
            const next = viewportTimeWindow(viewport.scrollLeft, viewport.clientWidth, zoomRef.current);
            setViewWindow((current) => (
                Math.abs(current.start - next.start) < 0.02 && Math.abs(current.end - next.end) < 0.02
                    ? current
                    : next
            ));
        };
        const schedule = () => {
            if (frame !== 0) return;
            frame = window.requestAnimationFrame(publishWindow);
        };
        viewport.addEventListener('scroll', schedule, { passive: true });
        const observer = new ResizeObserver(schedule);
        observer.observe(viewport);
        schedule();
        return () => {
            if (frame !== 0) window.cancelAnimationFrame(frame);
            viewport.removeEventListener('scroll', schedule);
            observer.disconnect();
        };
    }, [pixelsPerSecond]);

    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            event.stopPropagation();
            const scaleX = cssScaleX(viewport);
            const cursorX = localXFromClientX(viewport, event.clientX);
            if (event.ctrlKey || event.metaKey) {
                const origin = pendingZoomRef.current?.origin ?? zoomRef.current;
                const next = nextWheelZoom(
                    pendingZoomRef.current?.next ?? origin,
                    event.deltaY,
                    zoomMinRef.current,
                    zoomMaxRef.current,
                    event.deltaMode,
                );
                pendingZoomRef.current = { next, origin, cursorX };
                if (zoomRafRef.current !== 0) return;
                zoomRafRef.current = window.requestAnimationFrame(() => {
                    zoomRafRef.current = 0;
                    const pending = pendingZoomRef.current;
                    pendingZoomRef.current = null;
                    if (!pending) return;
                    zoomAnchorRef.current = { time: (viewport.scrollLeft + pending.cursorX) / pending.origin, x: pending.cursorX };
                    onZoomRef.current(pending.next);
                });
                return;
            }
            viewport.scrollLeft += (event.deltaX + event.deltaY) / Math.max(scaleX, 0.0001);
        };
        viewport.addEventListener('wheel', onWheel, { passive: false, capture: true });
        return () => {
            if (zoomRafRef.current !== 0) window.cancelAnimationFrame(zoomRafRef.current);
            zoomRafRef.current = 0;
            viewport.removeEventListener('wheel', onWheel, { capture: true });
        };
    }, []);

    const sourcesById = useMemo(() => new Map(sources.map((source) => [source.id, source])), [sources]);
    const sourceDurations = useMemo(
        () => new Map(sources.map((source) => [source.id, source.duration])),
        [sources],
    );
    const generatingSet = useMemo(() => new Set(generatingIds), [generatingIds]);
    const duration = timelineDuration(clips);
    const isWorkspace = density === 'workspace';
    const addPadSeconds = isWorkspace ? WORKSPACE_ADD_PAD_PX / Math.max(pixelsPerSecond, 1) : 0;
    const step = useMemo(() => resolveRulerSteps(pixelsPerSecond), [pixelsPerSecond]);
    const displayDuration = isWorkspace
        ? resolveRulerDuration(
            duration + addPadSeconds,
            Math.max(viewWindow.end, MIN_WORKSPACE_SURFACE_PX / Math.max(pixelsPerSecond, 1)),
            step.labelStep,
        )
        : Math.max(MIN_TIMELINE_HORIZON_SECONDS, duration);
    const worldWidth = Math.max(1, displayDuration * pixelsPerSecond);
    const ticks = useMemo(
        () => windowedRulerTicks(displayDuration, step.labelStep, step.minorStep, viewWindow.start, viewWindow.end),
        [displayDuration, step.labelStep, step.minorStep, viewWindow.end, viewWindow.start],
    );

    const {
        displayClips,
        insertIndex,
        snappedTime,
        snapKind,
        dragging,
        beginSeek,
        beginTrim,
    } = useTimelineDrag({
        worldRef,
        viewportRef,
        clips,
        sourceDurations,
        pixelsPerSecond,
        playheadTime: currentTime,
        precise,
        onSeek,
        onScrubStart,
        onScrub: (time) => {
            if (playheadRef.current) {
                playheadRef.current.style.transform = `translate3d(${Math.max(0, time) * pixelsPerSecond}px,0,0)`;
            }
            onScrub?.(time);
        },
        onSelectClip,
        onHoverTime,
        onTrimCommit: onTrimClip,
        onReorderCommit: onReorderClips,
    });

    const clipLayouts = useMemo(() => layoutTimelineClips(displayClips), [displayClips]);
    const visibleLayouts = useMemo(
        () => (viewWindow.end <= 0
            ? clipLayouts
            : windowedItems(clipLayouts, viewWindow.start, viewWindow.end, (item) => ({
                start: item.start,
                end: item.start + item.duration,
            }))),
        [clipLayouts, viewWindow.end, viewWindow.start],
    );

    useEffect(() => {
        if (!playing || dragging) return;
        const viewport = viewportRef.current;
        if (!viewport) return;
        const playheadPixels = currentTime * pixelsPerSecond;
        if (shouldFollowPlayhead(playheadPixels, viewport.scrollLeft, viewport.clientWidth)) {
            viewport.scrollLeft = Math.max(0, playheadPixels - viewport.clientWidth * 0.35);
        }
    }, [currentTime, dragging, pixelsPerSecond, playing]);

    const hoverTimeFromClientX = (clientX: number): number | null => {
        if (duration <= 0 || dragging || !interactive) return null;
        const world = worldRef.current;
        if (!world) return null;
        const x = localXFromClientX(world, clientX);
        if (x < 0) return null;
        return Math.max(0, Math.min(duration - 0.001, x / pixelsPerSecond));
    };

    const publishHover = (time: number | null) => {
        if (hoverRafRef.current !== 0) {
            (publishHover as { pending?: number | null }).pending = time;
            return;
        }
        hoverRafRef.current = window.requestAnimationFrame(() => {
            hoverRafRef.current = 0;
            const next = (publishHover as { pending?: number | null }).pending ?? time;
            (publishHover as { pending?: number | null }).pending = undefined;
            setHoverIndicatorTime(next);
            onHoverTime(next);
        });
        (publishHover as { pending?: number | null }).pending = time;
    };

    const playheadPx = Math.min(duration, currentTime) * pixelsPerSecond;
    const hoverPx = hoverIndicatorTime != null ? hoverIndicatorTime * pixelsPerSecond : null;
    const snapPx = snappedTime != null ? snappedTime * pixelsPerSecond : null;
    const insertPx = insertIndex != null
        ? (clipLayouts[insertIndex]?.start ?? duration) * pixelsPerSecond
        : null;

    return (
        <>
        <div
            ref={viewportRef}
            className={`video-timeline-track__viewport nowheel ${density === 'workspace' ? 'is-workspace' : ''}`}
            data-timeline-track-canvas="true"
            onDragOver={(event) => {
                if (!onDropAsset || !event.dataTransfer.types.includes(TIMELINE_ASSET_DND)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
                event.currentTarget.setAttribute('data-asset-drop-active', 'true');
            }}
            onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node)) return;
                event.currentTarget.removeAttribute('data-asset-drop-active');
            }}
            onDrop={(event) => {
                event.currentTarget.removeAttribute('data-asset-drop-active');
                const nodeId = event.dataTransfer.getData(TIMELINE_ASSET_DND);
                if (!nodeId || !onDropAsset) return;
                event.preventDefault();
                onDropAsset(nodeId);
            }}
        >
            <div
                ref={worldRef}
                className="video-timeline-track__world"
                style={{ width: worldWidth, minWidth: '100%' }}
                onPointerDown={(event) => {
                    if ((event.target as HTMLElement).closest('.video-timeline-clip, .video-timeline-add, .video-timeline-clip__trim, .video-timeline-ruler')) return;
                    setHoverIndicatorTime(null);
                    onHoverTime(null);
                    if (interactive && isWorkspace) beginSeek(event);
                }}
                onPointerMove={(event) => {
                    publishHover(hoverTimeFromClientX(event.clientX));
                }}
                onPointerLeave={() => {
                    if (dragging) return;
                    if (hoverRafRef.current !== 0) {
                        window.cancelAnimationFrame(hoverRafRef.current);
                        hoverRafRef.current = 0;
                    }
                    setHoverIndicatorTime(null);
                    onHoverTime(null);
                }}
            >
                <div
                    className="video-timeline-ruler"
                    data-video-timeline-interactive
                    data-timeline-track-interaction-zone="true"
                    aria-hidden
                    onPointerDown={(event) => beginSeek(event)}
                >
                    <span className="video-timeline-ruler__extend" />
                    {ticks.map((tick) => (
                        <span
                            key={tick.time}
                            className={`video-timeline-ruler__tick ${tick.major ? 'is-major' : ''}`}
                            style={{ left: isWorkspace ? `${tick.time * pixelsPerSecond}px` : `${tick.pct}%` }}
                        >
                            {tick.major ? (
                                <span className="video-timeline-ruler__label">{formatTimelineTime(Math.round(tick.time))}</span>
                            ) : null}
                        </span>
                    ))}
                </div>

                <div className="video-timeline-clips">
                    {visibleLayouts.map(({ clip, clipIndex, start, duration: clipSpan }) => {
                        const source = sourcesById.get(clip.sourceId);
                        const selected = activeClipId === clip.id;
                        const widthPct = displayDuration > 0 ? (clipSpan / displayDuration) * 100 : 0;
                        const leftPct = displayDuration > 0 ? (start / displayDuration) * 100 : 0;
                        const sourceThumbnails = thumbnails[clip.sourceId] || [];
                        const previewHeight = density === 'workspace' ? 56 : 48;
                        const aspect = source && source.width > 0 && source.height > 0 ? source.width / source.height : 16 / 9;
                        const fromSourceOrigin = source?.kind !== 'image';
                        const tiles = windowedFilmstripTiles({
                            clipStart: start,
                            clipDuration: clipSpan,
                            sourceStart: fromSourceOrigin ? clip.sourceStart : 0,
                            viewStart: viewWindow.start,
                            viewEnd: viewWindow.end,
                            pixelsPerSecond,
                            tileWidth: previewHeight * aspect,
                        });
                        const generating = generatingSet.has(clip.sourceId);
                        const posterUrl = sourceThumbnails[0]?.url || source?.posterUrl || fallbackPoster;
                        const trimming = selected && (dragging === 'start' || dragging === 'end');
                        const reordering = selected && dragging === 'reorder';
                        const trimByKey = (event: ReactKeyboardEvent, edge: 'start' | 'end') => {
                            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                            event.preventDefault();
                            event.stopPropagation();
                            if (event.repeat) return;
                            const step = event.key === 'ArrowLeft' ? -0.1 : 0.1;
                            onTrimClip(clip.id, edge, (edge === 'start' ? clip.sourceStart : clip.sourceEnd) + step);
                        };
                        return (
                            <div
                                key={clip.id}
                                className={[
                                    'video-timeline-clip',
                                    density === 'workspace' ? 'is-workspace' : 'is-node',
                                    selected ? 'is-active' : '',
                                    reordering ? 'is-dragging' : '',
                                    trimming ? 'is-trimming' : '',
                                ].filter(Boolean).join(' ')}
                                data-video-timeline-interactive
                                data-timeline-clip-id={clip.id}
                                data-visual-index={clipIndex + 1}
                                data-timeline-dragging={reordering ? 'true' : undefined}
                                data-timeline-trimming={trimming ? dragging : undefined}
                                style={isWorkspace
                                    ? { left: start * pixelsPerSecond, width: Math.max(2, clipSpan * pixelsPerSecond) }
                                    : { left: `${leftPct}%`, width: `${widthPct}%` }}
                            >
                                {density === 'node' ? <span className="video-timeline-clip__drag-placeholder" aria-hidden /> : null}
                                <button
                                    type="button"
                                    className="video-timeline-clip__surface"
                                    aria-label={tUi(source?.kind === 'image' ? "图片片段 {0}，时长 {1} 秒" : "视频片段 {0}，时长 {1} 秒", clipIndex + 1, clipSpan.toFixed(1))}
                                    aria-pressed={interactive ? selected : undefined}
                                    tabIndex={0}
                                    onPointerDown={(event) => beginSeek(event, clip, clipIndex)}
                                    onContextMenu={(event) => {
                                        if (!onDeleteClip) return;
                                        event.preventDefault();
                                        event.stopPropagation();
                                        onSelectClip(clip.id);
                                        setClipMenu({ id: clip.id, x: event.clientX, y: event.clientY });
                                    }}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            onSelectClip(clip.id);
                                            onSeek(start, true);
                                        }
                                    }}
                                >
                                    <div
                                        className={`video-timeline-clip__filmstrip ${generating ? 'is-loading' : ''} ${interactive ? '' : 'is-passive'}`}
                                        style={{
                                            transform: `translate3d(${-tiles.offsetPixels}px,0,0)`,
                                            ...(!interactive && posterUrl ? { backgroundImage: `url("${posterUrl}")` } : {}),
                                        }}
                                    >
                                        {interactive
                                            ? Array.from({ length: tiles.count }, (_, offset) => {
                                                const tileIndex = tiles.startIndex + offset;
                                                const sourceTime = fromSourceOrigin
                                                    ? (tileIndex + 0.5) * tiles.displayTileWidth / pixelsPerSecond
                                                    : clip.sourceStart + clipDuration(clip) * ((tileIndex + 0.5) / tiles.tileCount);
                                                const thumbnail = closestThumbnail(sourceThumbnails, sourceTime);
                                                const imageUrl = thumbnail?.url || source?.posterUrl || fallbackPoster;
                                                const tileStyle = {
                                                    left: `${tileIndex * tiles.displayTileWidth}px`,
                                                    width: `${tiles.displayTileWidth}px`,
                                                };
                                                return imageUrl ? (
                                                    <img
                                                        key={tileIndex}
                                                        className="video-timeline-clip__tile"
                                                        src={imageUrl}
                                                        alt=""
                                                        draggable={false}
                                                        loading="lazy"
                                                        decoding="async"
                                                        style={tileStyle}
                                                    />
                                                ) : (
                                                    <span key={tileIndex} className="video-timeline-clip__placeholder" style={tileStyle} />
                                                );
                                            })
                                            : null}
                                        {generating ? <span className="video-timeline-clip__shimmer" /> : null}
                                    </div>
                                    <span className="video-timeline-clip__duration">{formatTimelineTime(clipSpan)}</span>
                                    <span className="video-timeline-clip__stroke" aria-hidden />
                                    {selected ? <span className="video-timeline-clip__selection" aria-hidden /> : null}
                                    {source ? <span className="sr-only">{source.fileName}</span> : null}
                                </button>
                                {interactive && selected ? (
                                    <>
                                        <span
                                            className="video-timeline-clip__trim is-left"
                                            role="slider"
                                            tabIndex={0}
                                            aria-label={tUi("调整片段起点")}
                                            aria-keyshortcuts="ArrowLeft ArrowRight"
                                            aria-valuenow={clip.sourceStart}
                                            onPointerDown={(event) => beginTrim(event, clip, clipIndex, 'start')}
                                            onKeyDown={(event) => trimByKey(event, 'start')}
                                        />
                                        <span
                                            className="video-timeline-clip__trim is-right"
                                            role="slider"
                                            tabIndex={0}
                                            aria-label={tUi("调整片段终点")}
                                            aria-keyshortcuts="ArrowLeft ArrowRight"
                                            aria-valuenow={clip.sourceEnd}
                                            onPointerDown={(event) => beginTrim(event, clip, clipIndex, 'end')}
                                            onKeyDown={(event) => trimByKey(event, 'end')}
                                        />
                                    </>
                                ) : null}
                            </div>
                        );
                    })}
                    <button
                        type="button"
                        className="video-timeline-add"
                        data-video-timeline-interactive
                        style={isWorkspace
                            ? { left: duration * pixelsPerSecond }
                            : { left: `${displayDuration > 0 ? (duration / displayDuration) * 100 : 0}%` }}
                        aria-label={tUi("添加素材到时间线")}
                        title={tUi("添加素材到时间线")}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={onAddSource}
                    >
                        <Plus size={16} />
                    </button>
                </div>

                {insertPx != null ? (
                    <div className="video-timeline-insert" style={{ left: insertPx }} aria-hidden />
                ) : null}
                {snapPx != null && !precise ? (
                    <div
                        className="video-timeline-snap"
                        data-timeline-snap-target-kind={snapKind ?? undefined}
                        style={{ left: snapPx }}
                        aria-hidden
                    />
                ) : null}
                <div
                    ref={playheadRef}
                    className="video-timeline-playhead"
                    data-timeline-snapped={snapKind === 'playhead' ? 'true' : undefined}
                    style={{ transform: `translate3d(${playheadPx}px,0,0)` }}
                    role={isWorkspace ? 'slider' : undefined}
                    tabIndex={isWorkspace && interactive && duration > 0 ? 0 : undefined}
                    aria-disabled={duration <= 0 || undefined}
                    aria-label={isWorkspace ? tUi("播放头") : undefined}
                    aria-valuemin={0}
                    aria-valuemax={duration}
                    aria-valuenow={currentTime}
                    aria-valuetext={formatTimelineTime(currentTime)}
                    aria-keyshortcuts={isWorkspace ? 'ArrowLeft ArrowRight ArrowUp ArrowDown Home End PageUp PageDown' : undefined}
                    onKeyDown={(event) => {
                        const delta = playheadSeekDelta(event);
                        if (delta == null && event.key !== 'Home' && event.key !== 'End') return;
                        event.preventDefault();
                        event.stopPropagation();
                        onSeek(event.key === 'Home' ? 0 : event.key === 'End' ? duration : currentTime + (delta ?? 0), true);
                    }}
                    onPointerDown={(event) => {
                        if (!interactive) return;
                        event.stopPropagation();
                        beginSeek(event);
                    }}
                >
                    <span className="video-timeline-playhead__line" aria-hidden />
                    <span className="video-timeline-playhead__thumb" aria-hidden />
                    {isWorkspace ? null : <em>{formatTimelineTime(currentTime, precise)}</em>}
                </div>
                {hoverPx != null ? (
                    <div
                        className="video-timeline-hoverhead"
                        data-visible="true"
                        style={{ left: hoverPx }}
                        aria-hidden
                    >
                        {isWorkspace ? null : (
                            <>
                                <span />
                                <em>
                                    {formatTimelineTime(hoverIndicatorTime ?? 0, precise)}
                                    {precise ? tUi(" 精确") : ''}
                                </em>
                            </>
                        )}
                    </div>
                ) : null}
            </div>
        </div>
        {clipMenu ? createPortal(
            <div ref={clipMenuRef} className="video-timeline-clip-menu" data-timeline-clip-menu role="menu"
                style={{ left: Math.min(clipMenu.x, window.innerWidth - 168), top: Math.min(clipMenu.y, window.innerHeight - 52) }}
                onPointerDown={(event) => event.stopPropagation()}
                onContextMenu={(event) => event.preventDefault()}>
                <button type="button" role="menuitem" onClick={() => { onDeleteClip?.(clipMenu.id); setClipMenu(null); }}>
                    {tUi("删除片段")}<kbd>Delete</kbd>
                </button>
            </div>, document.body,
        ) : null}
        </>
    );
}
