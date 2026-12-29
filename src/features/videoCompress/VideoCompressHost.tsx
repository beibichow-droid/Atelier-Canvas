import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { MediaAdjustPanelChrome } from '../../components/UI/mediaAdjust/MediaAdjustPanelChrome';
import { showAppToast } from '../../utils/appToastBridge';
import { convertCompressVideo, persistAndPlaceCompressVideo } from './convertCompressVideo';
import {
    DEFAULT_FPS_KEY,
    DEFAULT_PRESET,
    FPS_LABELS,
    HD_PRESET_LABELS,
    SD_PRESET_LABELS,
    deriveView,
    formatFps,
    fpsKeyByLabel,
    isFpsDisabled,
    isPresetDisabled,
    normalizeFps,
    presetByLabel,
} from './compressCore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function SlidingSegmentedRow({
    options,
    value,
    disabled,
    disabledOf,
    onChange,
}: {
    options: readonly string[];
    value: string;
    disabled?: boolean;
    disabledOf?: (option: string) => boolean;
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

    const pick = (next: string) => {
        if (disabled || disabledOf?.(next)) return;
        onChange(next);
    };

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
        pick(options[next]);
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
            {options.map((option, optionIndex) => {
                const optionDisabled = Boolean(disabledOf?.(option));
                return (
                    <button
                        key={option}
                        type="button"
                        disabled={optionDisabled}
                        className={`relative z-10 flex h-7 flex-1 items-center justify-center whitespace-nowrap rounded-full px-1 text-[11px] font-medium leading-none transition-colors duration-200 ${
                            optionIndex === active
                                ? 'text-zinc-900'
                                : optionDisabled
                                  ? 'text-white/20'
                                  : 'text-white/50 hover:text-white/80'
                        }`}
                        onClick={() => pick(option)}
                    >
                        {option}
                    </button>
                );
            })}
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

async function probeFpsFromVideo(video: HTMLVideoElement): Promise<number> {
    const request = video.requestVideoFrameCallback?.bind(video);
    if (!request) return 0;
    return new Promise((resolve) => {
        const times: number[] = [];
        let settled = false;
        const finish = () => {
            if (settled) return;
            settled = true;
            if (times.length < 3) {
                resolve(0);
                return;
            }
            const dts: number[] = [];
            for (let i = 1; i < times.length; i++) {
                const d = times[i] - times[i - 1];
                if (d > 0.001) dts.push(d);
            }
            if (!dts.length) {
                resolve(0);
                return;
            }
            dts.sort((a, b) => a - b);
            resolve(normalizeFps(1 / dts[Math.floor(dts.length / 2)]));
        };
        const onFrame: VideoFrameRequestCallback = (_now, meta) => {
            times.push(meta.mediaTime);
            if (times.length >= 12 || (times[times.length - 1] - times[0]) > 0.5) {
                finish();
                return;
            }
            request(onFrame);
        };
        request(onFrame);
        window.setTimeout(finish, 900);
    });
}

export type VideoCompressHostProps = {
    open: boolean;
    videoUrl: string;
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId?: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    onClose: () => void;
};

export function VideoCompressHost({
    open,
    videoUrl,
    sourceNode,
    nodes,
    generateId,
    setNodes,
    setSelectedNodeId,
    onClose,
}: VideoCompressHostProps) {
    useUiLanguage();
    const previewRef = useRef<HTMLVideoElement>(null);
    const abortRef = useRef<AbortController | null>(null);
    const probingRef = useRef(false);
    const [playing, setPlaying] = useState(false);
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [progressText, setProgressText] = useState('');
    const [presetKey, setPresetKey] = useState(DEFAULT_PRESET);
    const [fpsKey, setFpsKey] = useState(DEFAULT_FPS_KEY);
    const [source, setSource] = useState({ width: 0, height: 0 });
    const [sourceFps, setSourceFps] = useState(0);

    const view = useMemo(
        () => deriveView({ source, sourceFps, presetKey, fpsKey }),
        [source, sourceFps, presetKey, fpsKey],
    );

    useEffect(() => {
        if (!open) {
            abortRef.current?.abort();
            abortRef.current = null;
            setRunning(false);
            setPlaying(false);
            setProgress(0);
            setProgressText('');
            setPresetKey(DEFAULT_PRESET);
            setFpsKey(DEFAULT_FPS_KEY);
            setSource({ width: 0, height: 0 });
            setSourceFps(0);
        }
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const video = previewRef.current;
        if (!video) return;
        video.pause();
        setPlaying(false);
    }, [open, videoUrl]);

    useEffect(() => {
        if (!view.presetDisabled) return;
        setPresetKey(DEFAULT_PRESET);
    }, [view.presetDisabled, presetKey]);

    useEffect(() => {
        const opt = { key: fpsKey, fps: fpsKey === 'keep' ? undefined : Number(fpsKey), label: '' };
        if (isFpsDisabled(opt, sourceFps)) setFpsKey(DEFAULT_FPS_KEY);
    }, [fpsKey, sourceFps]);

    const togglePlay = () => {
        const video = previewRef.current;
        if (!video || running) return;
        if (video.paused) void video.play();
        else video.pause();
    };

    const startOrStop = async () => {
        if (running) {
            abortRef.current?.abort();
            return;
        }
        if (!view.plan || !generateId || !setNodes) {
            showAppToast('error', view.plan ? '无法创建节点' : '请选择有效的压缩分辨率');
            return;
        }
        previewRef.current?.pause();
        const controller = new AbortController();
        abortRef.current = controller;
        setRunning(true);
        setProgress(0);
        setProgressText('正在准备...');
        try {
            const result = await convertCompressVideo({
                videoUrl,
                sourceNode,
                width: view.plan.width,
                height: view.plan.height,
                fps: view.fps,
                signal: controller.signal,
                onProgress: ({ percent, text }) => {
                    setProgress((prev) => Math.max(prev, percent));
                    setProgressText(text);
                },
            });
            await persistAndPlaceCompressVideo({
                blob: result.blob,
                fileName: result.fileName,
                width: result.width || view.plan.width,
                height: result.height || view.plan.height,
                sourceNode,
                presetKey,
                fps: view.fps,
                nodes,
                generateId,
                setNodes,
                setSelectedNodeId,
            });
            showAppToast('success', '视频压缩成功，已添加为新节点');
            onClose();
        } catch (err) {
            const cancelled = Boolean((err as { cancelled?: boolean })?.cancelled);
            showAppToast(
                cancelled ? 'info' : 'error',
                cancelled ? '已取消视频压缩' : err instanceof Error ? err.message : '视频压缩失败',
            );
        } finally {
            abortRef.current = null;
            setRunning(false);
        }
    };

    if (!open) return null;

    const hdLabel = HD_PRESET_LABELS.includes(view.preset?.label as (typeof HD_PRESET_LABELS)[number])
        ? (view.preset?.label as string)
        : '';
    const sdLabel = SD_PRESET_LABELS.includes(view.preset?.label as (typeof SD_PRESET_LABELS)[number])
        ? (view.preset?.label as string)
        : '';
    const fpsLabel = FPS_LABELS.find((label) => fpsKeyByLabel(label) === fpsKey) || '原帧率';

    return (
        <>
            <div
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
                        setSource({
                            width: video.videoWidth || 0,
                            height: video.videoHeight || 0,
                        });
                        void (async () => {
                            probingRef.current = true;
                            try {
                                await video.play();
                                const fps = await probeFpsFromVideo(video);
                                video.pause();
                                if (fps) setSourceFps(fps);
                            } catch {
                                video.pause();
                            } finally {
                                probingRef.current = false;
                                setPlaying(false);
                            }
                        })();
                    }}
                    onPlay={() => {
                        if (!probingRef.current) setPlaying(true);
                    }}
                    onPause={() => {
                        if (!probingRef.current) setPlaying(false);
                    }}
                />
                {source.width > 0 ? (
                    <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] tabular-nums text-white/90">
                        {source.width}×{source.height}
                        {sourceFps ? ` · ${formatFps(sourceFps)} fps` : ''}
                    </div>
                ) : null}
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
                    title={tUi("视频压缩")}
                    testId="video-compress-panel"
                    dataAttr="data-video-compress-panel"
                    width={436}
                    generatePlacement="footer"
                    bodyClassName="px-4 pb-3"
                    onClose={running ? undefined : onClose}
                    onGenerate={() => void startOrStop()}
                    generateTitle={running ? '停止压缩' : '确认压缩'}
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
                            <div className="min-w-0">
                                <div className="truncate text-[11px] tabular-nums text-white/55">
                                    {view.plan
                                        ? `${view.plan.width}×${view.plan.height} · ${view.plan.percent}%`
                                        : tUi("正在解析视频…")}
                                </div>
                                {view.chip ? (
                                    <div
                                        className={`mt-0.5 truncate text-[10px] ${
                                            view.exceedsLimit ? 'text-[#ffb4a8]' : 'text-[#7be3a0]'
                                        }`}
                                    >
                                        {view.chip}
                                    </div>
                                ) : null}
                            </div>
                        )
                    }
                >
                    <div className={`flex flex-col gap-2 ${running ? 'pointer-events-none opacity-60' : ''}`}>
                        <AdjustRow label={tUi("目标分辨率")}>
                            <SlidingSegmentedRow
                                options={HD_PRESET_LABELS}
                                value={hdLabel}
                                disabled={running || !source.width}
                                disabledOf={(label) => {
                                    const preset = presetByLabel(label);
                                    return preset ? isPresetDisabled(preset, view.sourceMinSide) : true;
                                }}
                                onChange={(label) => {
                                    const preset = presetByLabel(label);
                                    if (preset) setPresetKey(preset.key);
                                }}
                            />
                        </AdjustRow>
                        <AdjustRow label={tUi("标清档")}>
                            <SlidingSegmentedRow
                                options={SD_PRESET_LABELS}
                                value={sdLabel}
                                disabled={running || !source.width}
                                disabledOf={(label) => {
                                    const preset = presetByLabel(label);
                                    return preset ? isPresetDisabled(preset, view.sourceMinSide) : true;
                                }}
                                onChange={(label) => {
                                    const preset = presetByLabel(label);
                                    if (preset) setPresetKey(preset.key);
                                }}
                            />
                        </AdjustRow>
                        <AdjustRow label={tUi("目标帧率")}>
                            <SlidingSegmentedRow
                                options={FPS_LABELS}
                                value={fpsLabel}
                                disabled={running}
                                disabledOf={(label) => {
                                    const key = fpsKeyByLabel(label);
                                    const opt = { key, fps: key === 'keep' ? undefined : Number(key), label };
                                    return isFpsDisabled(opt, sourceFps);
                                }}
                                onChange={(label) => setFpsKey(fpsKeyByLabel(label))}
                            />
                        </AdjustRow>
                    </div>
                </MediaAdjustPanelChrome>
            </div>
        </>
    );
}
