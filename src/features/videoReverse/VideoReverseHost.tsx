import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { MediaAdjustPanelChrome } from '../../components/UI/mediaAdjust/MediaAdjustPanelChrome';
import { showAppToast } from '../../utils/appToastBridge';
import { convertReverseVideo, persistAndPlaceReverseVideo } from './convertReverseVideo';
import { MSG_CANCELLED, MSG_SUCCESS } from './reverseCore';
import {
    COARSE_STEP,
    FINE_STEP,
    MOVE_DEADZONE_PX,
    NUDGE_STEP,
    buildRulerTicks,
    dragDeltaToTime,
    durationOf,
    fitDuration,
    formatSeconds,
    formatTimecode,
    isOutsideRange,
    isRangeValid,
    keepFromStart,
    keepToEnd,
    readDurationFromEl,
    setEnd,
    setStart,
    snapTime,
    thumbCanvasSize,
    thumbCount,
    thumbTimestamps,
    toPercent,
    type TrimRange,
    type TrimState,
} from '../videoTrim/trimCore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const PLACE_OPTIONS = ['开头', '全片', '末尾'] as const;
const KEEP_OPTIONS = ['5秒', '15秒', '全部'] as const;
const STEP_OPTIONS = ['逐帧', '微调', '粗调'] as const;
const MIN_DURATION = 0.1;

type DragMode = 'start' | 'end' | 'move' | 'scrub';

function SlidingSegmentedRow({
    options,
    value,
    disabled,
    onChange,
}: {
    options: readonly string[];
    value: string;
    disabled?: boolean;
    onChange: (next: string) => void;
}) {
    useUiLanguage();
    const trackRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<{
        pointerId: number;
        startX: number;
        origin: number;
        segW: number;
        moved: boolean;
    } | null>(null);
    const [slide, setSlide] = useState<number | null>(null);
    const index = options.indexOf(value);
    const hasValue = index >= 0;
    const pos = slide ?? Math.max(0, index);
    const active = hasValue || slide != null ? Math.round(Math.min(options.length - 1, Math.max(0, pos))) : -1;
    const dragging = slide != null;

    const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || event.pointerId !== drag.pointerId) return;
        const track = trackRef.current;
        const next = drag.moved
            ? Math.round(
                  Math.min(options.length - 1, Math.max(0, drag.origin + (event.clientX - drag.startX) / drag.segW)),
              )
            : Math.min(
                  options.length - 1,
                  Math.max(0, Math.floor((event.clientX - (track?.getBoundingClientRect().left ?? 0) - 3) / drag.segW)),
              );
        dragRef.current = null;
        setSlide(null);
        if (!disabled) onChange(options[next]);
        track?.addEventListener(
            'click',
            (clickEvent) => {
                clickEvent.preventDefault();
                clickEvent.stopPropagation();
            },
            { capture: true, once: true },
        );
    };

    return (
        <div
            ref={trackRef}
            className={`relative flex min-w-0 flex-1 touch-none select-none items-center rounded-full bg-black/40 p-[3px] ${
                disabled ? 'pointer-events-none opacity-50' : dragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            onPointerDown={(event) => {
                if (disabled) return;
                const track = trackRef.current;
                if (!track) return;
                dragRef.current = {
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    origin: Math.max(0, index),
                    segW: (track.clientWidth - 6) / options.length,
                    moved: false,
                };
                track.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
                const drag = dragRef.current;
                if (!drag || event.pointerId !== drag.pointerId) return;
                const delta = event.clientX - drag.startX;
                if (!drag.moved && Math.abs(delta) < 5) return;
                drag.moved = true;
                setSlide(Math.min(options.length - 1, Math.max(0, drag.origin + delta / drag.segW)));
            }}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
        >
            {active >= 0 ? (
                <div
                    className="pointer-events-none absolute bottom-[3px] left-[3px] top-[3px] rounded-full bg-white/90 shadow-[0_1px_4px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-[8px]"
                    style={{
                        width: `calc((100% - 6px) / ${options.length})`,
                        transform: `translateX(${pos * 100}%)`,
                        transition: dragging ? 'none' : 'transform 320ms cubic-bezier(0.32, 0.72, 0, 1)',
                    }}
                />
            ) : null}
            {options.map((option, optionIndex) => (
                <button
                    key={option}
                    type="button"
                    className={`relative z-10 flex h-7 flex-1 items-center justify-center whitespace-nowrap rounded-full px-1 text-[11px] font-medium leading-none transition-colors duration-200 ${
                        optionIndex === active ? 'text-zinc-900' : 'text-white/50 hover:text-white/80'
                    }`}
                    onClick={() => !disabled && onChange(option)}
                >
                    {option}
                </button>
            ))}
        </div>
    );
}

function AdjustRow({ label, children }: { label: string; children: React.ReactNode }) {
    useUiLanguage();
    return (
        <div className="flex items-center gap-3">
            <div className="w-[4.25rem] shrink-0 text-[11px] text-white/45">{label}</div>
            {children}
        </div>
    );
}

function near(a: number, b: number, eps = 0.08) {
    return Math.abs(a - b) <= eps;
}

function keepLabelOf(range: TrimRange, total: number): string {
    const dur = durationOf(range);
    if (total > 0 && near(dur, total, 0.05)) return '全部';
    if (near(dur, 5)) return '5秒';
    if (near(dur, 15)) return '15秒';
    return '';
}

function placeLabelOf(range: TrimRange, total: number): string {
    if (!(total > 0)) return '';
    if (near(range.start, 0) && near(range.end, total, 0.05)) return '全片';
    if (near(range.start, 0)) return '开头';
    if (near(range.end, total, 0.05)) return '末尾';
    return '';
}

function stepSize(label: string): number {
    if (label === '粗调') return COARSE_STEP;
    if (label === '微调') return NUDGE_STEP;
    return FINE_STEP;
}

export type VideoReverseHostProps = {
    open: boolean;
    videoUrl: string;
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId?: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    onClose: () => void;
};

export function VideoReverseHost({
    open,
    videoUrl,
    sourceNode,
    nodes,
    generateId,
    setNodes,
    setSelectedNodeId,
    onClose,
}: VideoReverseHostProps) {
    useUiLanguage();
    const overlayRef = useRef<HTMLDivElement>(null);
    const previewRef = useRef<HTMLVideoElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const thumbJobRef = useRef(0);
    const playRafRef = useRef(0);
    const rangeRef = useRef<TrimRange>({ start: 0, end: 0 });
    const playheadRef = useRef(0);
    const dragRef = useRef<{
        mode: DragMode;
        startX: number;
        originStart: number;
        originEnd: number;
        activated: boolean;
    } | null>(null);
    const [meta, setMeta] = useState({ width: 0, height: 0, duration: 0 });
    const [range, setRange] = useState<TrimRange>({ start: 0, end: 0 });
    const [playhead, setPlayhead] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [thumbs, setThumbs] = useState<string[]>([]);
    const [trackWidth, setTrackWidth] = useState(0);
    const [hoverPct, setHoverPct] = useState<number | null>(null);
    const [dragMode, setDragMode] = useState<DragMode | ''>('');
    const [stepLabel, setStepLabel] = useState<(typeof STEP_OPTIONS)[number]>('逐帧');
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [progressText, setProgressText] = useState('');

    const total = meta.duration;
    const minDuration = Math.min(MIN_DURATION, total || MIN_DURATION);
    const maxDuration = total > 0 ? total : 60;
    const state = useMemo<TrimState>(
        () => ({ ...range, total, minDuration, maxDuration }),
        [range, total, minDuration, maxDuration],
    );
    const selected = durationOf(range);
    const keepCap = useMemo(() => {
        const label = keepLabelOf(range, total);
        if (label === '5秒') return Math.min(5, total || 5);
        if (label === '15秒') return Math.min(15, total || 15);
        if (label === '全部') return total || maxDuration;
        return selected > 0 ? selected : total || maxDuration;
    }, [range, total, maxDuration, selected]);
    const valid = total > 0 && isRangeValid(selected, minDuration, maxDuration);
    const outside = isOutsideRange(playhead, range);
    const startPct = toPercent(range.start, total);
    const endPct = toPercent(range.end, total);
    const playPct = toPercent(playhead, total);
    const ticks = useMemo(() => buildRulerTicks(total, trackWidth), [total, trackWidth]);

    rangeRef.current = range;
    playheadRef.current = playhead;

    const previewVideo = () => previewRef.current;

    const pausePreview = () => {
        const video = previewVideo();
        video?.pause();
        setPlaying(false);
        if (playRafRef.current) {
            cancelAnimationFrame(playRafRef.current);
            playRafRef.current = 0;
        }
    };

    const seekHost = (time: number) => {
        const video = previewVideo();
        const next = Math.max(0, Math.min(time, Math.max(0, (total || video?.duration || 0) - 0.001)));
        setPlayhead(next);
        if (video && Number.isFinite(next)) video.currentTime = next;
    };

    const applyRange = (next: TrimRange) => {
        setRange({
            start: Math.max(0, next.start),
            end: Math.max(next.start, next.end),
        });
    };

    useEffect(() => {
        if (!open) return;
        setRange({ start: 0, end: 0 });
        setPlayhead(0);
        setPlaying(false);
        setThumbs([]);
        setRunning(false);
        setProgress(0);
        setProgressText('');
        setMeta({ width: 0, height: 0, duration: 0 });
        setStepLabel('逐帧');
    }, [open, videoUrl]);

    useEffect(() => {
        if (!open) return;
        const host = overlayRef.current?.parentElement;
        host?.querySelectorAll('video').forEach((el) => {
            if (el !== previewRef.current) el.pause();
        });
    }, [open]);

    useLayoutEffect(() => {
        const track = trackRef.current;
        if (!track) return;
        const update = () => setTrackWidth(track.getBoundingClientRect().width);
        update();
        const ro = new ResizeObserver(update);
        ro.observe(track);
        return () => ro.disconnect();
    }, [open]);

    useEffect(() => {
        if (!open || !videoUrl || !(total > 0) || !(trackWidth > 0) || !meta.width || !meta.height) return;
        const job = ++thumbJobRef.current;
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.crossOrigin = videoUrl.startsWith('http') ? 'anonymous' : null;
        video.src = videoUrl;
        let cancelled = false;
        const run = async () => {
            try {
                await new Promise<void>((resolve, reject) => {
                    const timer = window.setTimeout(() => reject(new Error('timeout')), 8000);
                    video.onloadedmetadata = () => {
                        window.clearTimeout(timer);
                        resolve();
                    };
                    video.onerror = () => {
                        window.clearTimeout(timer);
                        reject(new Error('load error'));
                    };
                });
                if (cancelled || job !== thumbJobRef.current) return;
                const count = thumbCount(trackWidth, meta.width / meta.height);
                const size = thumbCanvasSize(meta.width, meta.height);
                const canvas = document.createElement('canvas');
                canvas.width = size.width;
                canvas.height = size.height;
                const ctx = canvas.getContext('2d');
                if (!ctx) return;
                const times = thumbTimestamps(count, total);
                for (let i = 0; i < times.length; i++) {
                    if (cancelled || job !== thumbJobRef.current) return;
                    await new Promise<void>((resolve, reject) => {
                        const timer = window.setTimeout(() => reject(new Error('seek timeout')), 3000);
                        video.onseeked = () => {
                            window.clearTimeout(timer);
                            resolve();
                        };
                        video.onerror = () => {
                            window.clearTimeout(timer);
                            reject(new Error('seek error'));
                        };
                        video.currentTime = times[i];
                    });
                    if (cancelled || job !== thumbJobRef.current) return;
                    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                    const url = canvas.toDataURL('image/jpeg', 0.6);
                    setThumbs((prev) => (i === 0 ? [url] : [...prev, url]));
                }
            } catch {
                if (job === thumbJobRef.current) setThumbs([]);
            } finally {
                video.removeAttribute('src');
                video.load();
                video.remove();
            }
        };
        void run();
        return () => {
            cancelled = true;
            thumbJobRef.current += 1;
        };
    }, [open, videoUrl, total, trackWidth, meta.width, meta.height]);

    const stopPlayLoop = () => {
        if (playRafRef.current) {
            cancelAnimationFrame(playRafRef.current);
            playRafRef.current = 0;
        }
    };

    const startPlayLoop = () => {
        stopPlayLoop();
        const tick = () => {
            const video = previewVideo();
            if (!video || video.paused) {
                setPlaying(false);
                playRafRef.current = 0;
                return;
            }
            const time = video.currentTime;
            const current = rangeRef.current;
            setPlayhead(time);
            if (time >= current.end - 0.01) {
                video.currentTime = current.start;
                setPlayhead(current.start);
            }
            playRafRef.current = requestAnimationFrame(tick);
        };
        playRafRef.current = requestAnimationFrame(tick);
    };

    const togglePlay = () => {
        const video = previewVideo();
        if (!video || running) return;
        if (!video.paused) {
            pausePreview();
            return;
        }
        const current = rangeRef.current;
        const head = playheadRef.current;
        const duration = readDurationFromEl(video) || total;
        if (duration > 0 && (head < current.start || head >= current.end - 0.01)) {
            video.currentTime = current.start;
            setPlayhead(current.start);
        }
        video.muted = true;
        video.playsInline = true;
        void video.play().then(() => {
            setPlaying(true);
            startPlayLoop();
        }).catch(() => {
            video.muted = true;
            void video.play().then(() => {
                setPlaying(true);
                startPlayLoop();
            }).catch(() => {
                setPlaying(false);
            });
        });
    };

    useEffect(() => () => stopPlayLoop(), []);

    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
                if (event.key === 'Escape') target.blur();
                return;
            }
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            let handled = true;
            const step = event.shiftKey ? COARSE_STEP : stepSize(stepLabel);
            const current = rangeRef.current;
            const head = playheadRef.current;
            const liveState = { ...state, ...current };
            switch (event.code) {
                case 'Space':
                    togglePlay();
                    break;
                case 'ArrowLeft':
                case 'Comma':
                    seekHost(head - step);
                    break;
                case 'ArrowRight':
                case 'Period':
                    seekHost(head + step);
                    break;
                case 'BracketLeft':
                case 'KeyI':
                    applyRange(setStart(head, liveState));
                    break;
                case 'BracketRight':
                case 'KeyO':
                    applyRange(setEnd(head, liveState));
                    break;
                case 'Home':
                    seekHost(current.start);
                    break;
                case 'End':
                    seekHost(current.end);
                    break;
                case 'Escape':
                    if (!running) onClose();
                    break;
                case 'Enter':
                    if (!event.isComposing && valid && !running) void startOrStop();
                    break;
                default:
                    handled = false;
            }
            if (handled) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, state.total, state.minDuration, state.maxDuration, stepLabel, valid, running]);

    const beginDrag = (mode: DragMode, event: React.PointerEvent) => {
        if (running || event.button !== 0 || !(total > 0)) return;
        event.preventDefault();
        event.stopPropagation();
        dragRef.current = {
            mode,
            startX: event.clientX,
            originStart: range.start,
            originEnd: range.end,
            activated: mode !== 'move',
        };
        setDragMode(mode);
        if (mode !== 'move') pausePreview();
        const onMove = (moveEvent: PointerEvent) => {
            const drag = dragRef.current;
            const track = trackRef.current;
            if (!drag || !track) return;
            const box = track.getBoundingClientRect();
            if (drag.mode === 'move' && !drag.activated) {
                if (Math.abs(moveEvent.clientX - drag.startX) < MOVE_DEADZONE_PX) return;
                drag.activated = true;
                pausePreview();
            }
            if (drag.mode === 'scrub' || drag.mode === 'start' || drag.mode === 'end') {
                let time = ((moveEvent.clientX - box.left) / box.width) * total;
                if (drag.mode !== 'scrub') {
                    time = snapTime(time, box.width, total, [playhead, 0, total], moveEvent.altKey);
                }
                if (drag.mode === 'scrub') seekHost(time);
                else if (drag.mode === 'start') applyRange(setStart(time, { ...state, start: drag.originStart, end: drag.originEnd }));
                else applyRange(setEnd(time, { ...state, start: drag.originStart, end: drag.originEnd }));
                return;
            }
            const span = drag.originEnd - drag.originStart;
            const delta = dragDeltaToTime(moveEvent.clientX - drag.startX, box.width, total);
            const start = Math.max(0, Math.min(drag.originStart + delta, total - span));
            applyRange({ start, end: start + span });
        };
        const onUp = (upEvent: PointerEvent) => {
            const drag = dragRef.current;
            const track = trackRef.current;
            if (drag?.mode === 'move' && !drag.activated && track) {
                const box = track.getBoundingClientRect();
                seekHost(((drag.startX - box.left) / box.width) * total);
            }
            dragRef.current = null;
            setDragMode('');
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            void upEvent;
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    const applyPlace = (label: string) => {
        if (!(total > 0)) return;
        const capState = { ...state, maxDuration: keepCap || total };
        if (label === '开头') applyRange(keepFromStart(capState));
        else if (label === '末尾') applyRange(keepToEnd(capState));
        else applyRange({ start: 0, end: total });
        seekHost(label === '末尾' ? Math.max(0, total - (keepCap || total)) : 0);
    };

    const applyKeep = (label: string) => {
        if (!(total > 0)) return;
        if (label === '全部') {
            applyRange({ start: 0, end: total });
            return;
        }
        applyRange(fitDuration(label === '5秒' ? 5 : 15, state));
    };

    const startOrStop = async () => {
        if (running) {
            abortRef.current?.abort();
            return;
        }
        if (!videoUrl || !generateId || !setNodes || !valid) {
            showAppToast('error', generateId && setNodes ? '请先框出有效区间' : '无法创建节点');
            return;
        }
        pausePreview();
        const controller = new AbortController();
        abortRef.current = controller;
        setRunning(true);
        setProgress(0);
        setProgressText('正在准备...');
        try {
            const confirmed = rangeRef.current;
            const result = await convertReverseVideo({
                videoUrl,
                sourceNode,
                start: confirmed.start,
                end: confirmed.end,
                width: meta.width,
                height: meta.height,
                signal: controller.signal,
                onProgress: ({ percent, text }) => {
                    setProgress((prev) => Math.max(prev, percent));
                    setProgressText(text);
                },
            });
            await persistAndPlaceReverseVideo({
                blob: result.blob,
                fileName: result.fileName,
                width: result.width || meta.width,
                height: result.height || meta.height,
                sourceNode,
                startTime: confirmed.start,
                endTime: confirmed.end,
                nodes,
                generateId,
                setNodes,
                setSelectedNodeId,
            });
            showAppToast('success', MSG_SUCCESS);
            onClose();
        } catch (err) {
            const cancelled = Boolean((err as { cancelled?: boolean })?.cancelled);
            showAppToast(
                cancelled ? 'info' : 'error',
                cancelled ? MSG_CANCELLED : err instanceof Error ? err.message : '视频倒序处理失败',
            );
        } finally {
            abortRef.current = null;
            setRunning(false);
        }
    };

    if (!open) return null;

    const hoverTime = hoverPct == null || !(total > 0) ? '' : formatTimecode((hoverPct / 100) * total);
    const dragTime = dragMode === 'start' ? formatTimecode(range.start) : dragMode === 'end' ? formatTimecode(range.end) : '';

    return (
        <>
            <div
                ref={overlayRef}
                className="nodrag nowheel pointer-events-auto absolute inset-0 z-40 overflow-hidden rounded-2xl"
                onPointerDown={(event) => event.stopPropagation()}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                    event.stopPropagation();
                    if (!running) togglePlay();
                }}
            >
                <video
                    ref={previewRef}
                    src={videoUrl}
                    muted
                    playsInline
                    preload="auto"
                    crossOrigin={videoUrl.startsWith('http') ? 'anonymous' : undefined}
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                    onLoadedMetadata={(event) => {
                        const video = event.currentTarget;
                        const duration = readDurationFromEl(video);
                        setMeta({
                            width: video.videoWidth || 0,
                            height: video.videoHeight || 0,
                            duration,
                        });
                        setRange((prev) => (prev.end > 0.02 ? prev : { start: 0, end: duration }));
                    }}
                    onPlay={() => {
                        setPlaying(true);
                        startPlayLoop();
                    }}
                    onPause={() => {
                        setPlaying(false);
                        stopPlayLoop();
                    }}
                />
                <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] tabular-nums text-white/90">
                    <span>{formatTimecode(playhead)}</span>
                    {outside ? <span className="text-white/45">{tUi("区间外")}</span> : null}
                </div>
                {!playing && !running ? (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-[#111] shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
                            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                                <path d="M8 5v14l11-7z" />
                            </svg>
                        </span>
                    </span>
                ) : null}
            </div>
            <div
                className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
                style={{ pointerEvents: 'auto' }}
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
            >
                <MediaAdjustPanelChrome
                    title={tUi("时序倒置")}
                    testId="video-reverse-panel"
                    dataAttr="data-video-reverse-panel"
                    width={436}
                    generatePlacement="footer"
                    bodyClassName="px-4 pb-3"
                    onClose={running ? undefined : onClose}
                    onGenerate={() => void startOrStop()}
                    generateTitle={running ? '停止时序倒置' : '确认时序倒置'}
                    footer={
                        running ? (
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-[11px] text-white/45">
                                        {progressText || tUi("正在准备...")}
                                    </div>
                                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                                        <div
                                            className="h-full rounded-full bg-white/80 transition-[width] duration-300"
                                            style={{ width: `${progress}%` }}
                                        />
                                    </div>
                                </div>
                                <span className="tabular-nums text-[11px] text-white/55">{progress}%</span>
                            </div>
                        ) : (
                            <div className="truncate text-center text-[11px] tabular-nums text-white/30">
                                {total > 0
                                    ? tUi("{0} → {1} · {2} · 倒放", formatTimecode(range.start), formatTimecode(range.end), formatSeconds(selected))
                                    : tUi("拖动入点 / 出点确定倒序区间")}
                            </div>
                        )
                    }
                >
                    <div className={`mb-3 ${running ? 'pointer-events-none opacity-60' : ''}`}>
                        <div className="relative mb-1 h-3.5">
                            {ticks.map((tick) => (
                                <span
                                    key={tick.key}
                                    className="absolute bottom-0 w-px bg-white/25"
                                    style={{
                                        left: `${tick.left}%`,
                                        height: tick.major ? 7 : 4,
                                        background: tick.major ? 'rgba(255,255,255,0.4)' : undefined,
                                    }}
                                >
                                    {tick.label ? (
                                        <span className="absolute bottom-2 left-0.5 whitespace-nowrap text-[9px] tabular-nums text-white/45">
                                            {tUi(tick.label)}
                                        </span>
                                    ) : null}
                                </span>
                            ))}
                        </div>
                        <div
                            ref={trackRef}
                            className={`relative h-14 overflow-hidden rounded-[10px] bg-black/35 ${
                                dragMode ? 'cursor-ew-resize' : 'cursor-crosshair'
                            }`}
                            onPointerDown={(event) => {
                                if ((event.target as HTMLElement).closest('[data-trim-handle], [data-trim-selection], [data-trim-playhead]')) {
                                    return;
                                }
                                beginDrag('scrub', event);
                            }}
                            onPointerMove={(event) => {
                                const box = trackRef.current?.getBoundingClientRect();
                                if (!box || dragMode) return;
                                setHoverPct(((event.clientX - box.left) / box.width) * 100);
                            }}
                            onPointerLeave={() => setHoverPct(null)}
                        >
                            <div className="pointer-events-none absolute inset-0 flex overflow-hidden">
                                {thumbs.length ? (
                                    thumbs.map((src, index) => (
                                        <img key={`${src}-${index}`} src={src} alt="" className="h-full min-w-0 flex-1 object-cover" />
                                    ))
                                ) : (
                                    <div className="h-full w-full bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.06)_0_12px,rgba(255,255,255,0.02)_12px_24px)]" />
                                )}
                            </div>
                            <div className="pointer-events-none absolute inset-y-0 left-0 bg-black/55" style={{ width: `${startPct}%` }} />
                            <div className="pointer-events-none absolute inset-y-0 right-0 bg-black/55" style={{ width: `${100 - endPct}%` }} />
                            <div
                                data-trim-selection=""
                                className={`absolute inset-y-0 z-[2] ${dragMode === 'move' ? 'cursor-grabbing' : 'cursor-grab'}`}
                                style={{
                                    left: `${startPct}%`,
                                    width: `${Math.max(0, endPct - startPct)}%`,
                                    boxShadow: valid
                                        ? 'inset 0 2px #fff, inset 0 -2px #fff'
                                        : 'inset 0 2px 0 rgba(248,113,113,0.85), inset 0 -2px 0 rgba(248,113,113,0.85)',
                                }}
                                onPointerDown={(event) => beginDrag('move', event)}
                            >
                                <div
                                    data-trim-handle="start"
                                    className="absolute bottom-0 top-0 z-10 flex w-3.5 -translate-x-1/2 items-center justify-center rounded-l-[7px] bg-white"
                                    style={{ left: 0 }}
                                    onPointerDown={(event) => beginDrag('start', event)}
                                >
                                    <span className="h-4 w-0.5 rounded-sm bg-black/35" />
                                </div>
                                <div
                                    data-trim-handle="end"
                                    className="absolute bottom-0 top-0 z-10 flex w-3.5 translate-x-1/2 items-center justify-center rounded-r-[7px] bg-white"
                                    style={{ right: 0 }}
                                    onPointerDown={(event) => beginDrag('end', event)}
                                >
                                    <span className="h-4 w-0.5 rounded-sm bg-black/35" />
                                </div>
                            </div>
                            {hoverPct != null && !dragMode ? (
                                <div
                                    className="pointer-events-none absolute inset-y-0 z-[8] w-px bg-white/45"
                                    style={{ left: `${hoverPct}%` }}
                                >
                                    <span className="absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-black/85 px-1.5 py-0.5 text-[10px] tabular-nums text-white">
                                        {hoverTime}
                                    </span>
                                </div>
                            ) : null}
                            {dragTime ? (
                                <div
                                    className="pointer-events-none absolute -top-5 z-20 -translate-x-1/2 rounded bg-black/85 px-1.5 py-0.5 text-[10px] tabular-nums text-white"
                                    style={{ left: `${dragMode === 'start' ? startPct : endPct}%` }}
                                >
                                    {dragTime}
                                </div>
                            ) : null}
                            <div
                                data-trim-playhead=""
                                className="pointer-events-none absolute bottom-0 top-[-10px] z-20 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_4px_rgba(0,0,0,0.4)]"
                                style={{ left: `${playPct}%` }}
                            >
                                <div
                                    className="pointer-events-auto absolute -top-0.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-[3px] bg-white"
                                    style={{ cursor: 'ew-resize' }}
                                    onPointerDown={(event) => beginDrag('scrub', event)}
                                />
                            </div>
                        </div>
                    </div>
                    <div className="flex flex-col gap-2">
                        <AdjustRow label={tUi("快捷定位")}>
                            <SlidingSegmentedRow
                                options={PLACE_OPTIONS}
                                value={placeLabelOf(range, total)}
                                disabled={running || !(total > 0)}
                                onChange={applyPlace}
                            />
                        </AdjustRow>
                        <AdjustRow label={tUi("保留时长")}>
                            <SlidingSegmentedRow
                                options={KEEP_OPTIONS}
                                value={keepLabelOf(range, total)}
                                disabled={running || !(total > 0)}
                                onChange={applyKeep}
                            />
                        </AdjustRow>
                        <AdjustRow label={tUi("步进精度")}>
                            <SlidingSegmentedRow
                                options={STEP_OPTIONS}
                                value={stepLabel}
                                disabled={running}
                                onChange={(label) => setStepLabel(label as (typeof STEP_OPTIONS)[number])}
                            />
                        </AdjustRow>
                    </div>
                </MediaAdjustPanelChrome>
            </div>
        </>
    );
}
