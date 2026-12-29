import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { MediaAdjustPanelChrome } from '../../components/UI/mediaAdjust/MediaAdjustPanelChrome';
import { showAppToast } from '../../utils/appToastBridge';
import { describeLocalInferenceFailure } from '../../utils/originCleanImage';
import {
    DEPTH_PRESETS,
    DURATION_WARN_SEC,
    isDepthPresetDisabled,
    type DepthPresetKey,
} from './depthPresets';
import {
    convertDepthVideo,
    persistDepthVideoForInputImage,
    placeDepthVideoNode,
    resolveDepthVideoSource,
} from './convertDepthVideo';
import { hasCachedDepthModel } from './loadDepthModel';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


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
    const index = Math.max(0, options.indexOf(value));
    const pos = slide ?? index;
    const active = Math.round(Math.min(options.length - 1, Math.max(0, pos)));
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
                    origin: index,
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
            <div
                className="pointer-events-none absolute bottom-[3px] left-[3px] top-[3px] rounded-full bg-white/90 shadow-[0_1px_4px_rgba(0,0,0,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-[8px]"
                style={{
                    width: `calc((100% - 6px) / ${options.length})`,
                    transform: `translateX(${pos * 100}%)`,
                    transition: dragging ? 'none' : 'transform 320ms cubic-bezier(0.32, 0.72, 0, 1)',
                }}
            />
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

function AdjustRow({
    label,
    children,
}: {
    label: string;
    children: React.ReactNode;
}) {
    useUiLanguage();
    return (
        <div className="flex items-center gap-3">
            <div className="w-[4.25rem] shrink-0 text-[11px] text-white/45">{label}</div>
            {children}
        </div>
    );
}

export type VideoDepthDialogProps = {
    open: boolean;
    videoUrl: string;
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId?: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    onClose: () => void;
};

export function VideoDepthDialog({
    open,
    videoUrl,
    sourceNode,
    nodes,
    generateId,
    setNodes,
    setSelectedNodeId,
    onClose,
}: VideoDepthDialogProps) {
    useUiLanguage();
    const abortRef = useRef<AbortController | null>(null);
    const [meta, setMeta] = useState({ width: 0, height: 0, duration: 0 });
    const [preset, setPreset] = useState<DepthPresetKey>('source');
    const [invert, setInvert] = useState(false);
    const [smooth, setSmooth] = useState(true);
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [progressText, setProgressText] = useState('');
    const [backend, setBackend] = useState('');
    const [modelReady, setModelReady] = useState(false);
    const srcMin = meta.width && meta.height ? Math.min(meta.width, meta.height) : 0;

    const presetOptions = useMemo(
        () => DEPTH_PRESETS.filter((item) => !isDepthPresetDisabled(item, srcMin)).map((item) => item.label),
        [srcMin],
    );
    const presetLabel = DEPTH_PRESETS.find((item) => item.key === preset)?.label || DEPTH_PRESETS[0].label;

    useEffect(() => {
        if (!open) return;
        setPreset('source');
        setInvert(false);
        setSmooth(true);
        setRunning(false);
        setProgress(0);
        setProgressText('');
        setBackend('');
        setMeta({ width: 0, height: 0, duration: 0 });
        void hasCachedDepthModel().then(setModelReady);
    }, [open, videoUrl]);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        let video: HTMLVideoElement | null = null;
        let revoke: (() => void) | null = null;
        void (async () => {
            try {
                const resolved = await resolveDepthVideoSource(sourceNode, videoUrl);
                if (cancelled) {
                    resolved.revoke?.();
                    return;
                }
                revoke = resolved.revoke;
                video = document.createElement('video');
                video.muted = true;
                video.playsInline = true;
                video.preload = 'metadata';
                video.onloadedmetadata = () => {
                    if (cancelled || !video) return;
                    setMeta({
                        width: video.videoWidth || 0,
                        height: video.videoHeight || 0,
                        duration: Number.isFinite(video.duration) ? video.duration : 0,
                    });
                };
                video.onerror = () => {
                    if (!cancelled) setMeta({ width: 0, height: 0, duration: 0 });
                };
                video.src = resolved.url;
            } catch {
                if (!cancelled) setMeta({ width: 0, height: 0, duration: 0 });
            }
        })();
        return () => {
            cancelled = true;
            if (video) {
                video.removeAttribute('src');
                video.load();
                video.remove();
            }
            revoke?.();
        };
    }, [open, videoUrl, sourceNode]);

    const gpuCapable = typeof navigator !== 'undefined' && !!(navigator as Navigator & { gpu?: unknown }).gpu;
    const engineLabel =
        backend === 'webgpu'
            ? 'WebGPU 硬件加速'
            : backend === 'wasm'
              ? 'CPU 推理（较慢）'
              : gpuCapable
                ? 'WebGPU 可用'
                : 'CPU 推理';

    const startOrStop = async () => {
        if (running) {
            abortRef.current?.abort();
            return;
        }
        if (!videoUrl || !generateId || !setNodes) {
            showAppToast('error', generateId && setNodes ? '无法解析视频地址' : '无法创建节点');
            return;
        }
        const controller = new AbortController();
        abortRef.current = controller;
        setRunning(true);
        setProgress(0);
        setProgressText('正在准备...');
        try {
            const result = await convertDepthVideo({
                videoUrl,
                sourceNode,
                preset,
                invert,
                smooth,
                signal: controller.signal,
                onBackend: setBackend,
                onProgress: ({ percent, text }) => {
                    setProgress(percent);
                    setProgressText(text);
                },
            });
            const persisted = await persistDepthVideoForInputImage(result.blob, {
                sourceNodeId: sourceNode.id,
                width: result.width,
                height: result.height,
                fileName: result.fileName,
            });
            await placeDepthVideoNode({
                sourceNode,
                persisted,
                width: result.width,
                height: result.height,
                nodes,
                generateId,
                setNodes,
                setSelectedNodeId,
            });
            setModelReady(true);
            showAppToast('success', '深度提取成功，已添加为新节点');
            onClose();
        } catch (err) {
            const cancelled = Boolean((err as { cancelled?: boolean })?.cancelled);
            const message = cancelled
                ? '已取消深度提取'
                : describeLocalInferenceFailure(err, '深度提取失败');
            showAppToast(cancelled ? 'info' : 'error', message);
        } finally {
            abortRef.current = null;
            setRunning(false);
        }
    };

    if (!open) return null;

    return (
        <MediaAdjustPanelChrome
            title={tUi("深度提取")}
            testId="video-depth-panel"
            dataAttr="data-video-depth-panel"
            width={436}
            generatePlacement="footer"
            bodyClassName="px-4 pb-3"
            onClose={running ? undefined : onClose}
            onGenerate={() => void startOrStop()}
            generateTitle={running ? '停止转换' : '开始转换'}
            footer={
                running ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-[11px] text-white/45">{progressText || tUi("正在准备...")}</div>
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
                    <div className="truncate text-center text-[11px] text-white/30">
                        {modelReady
                            ? tUi("模型已就绪，可直接转换")
                            : tUi("本地逐帧推理，首次约需下载 26MB 模型")}
                    </div>
                )
            }
        >
            <div className="flex flex-col gap-2">
                <AdjustRow label={tUi("源视频")}>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-[11px] text-white/70">
                        <span className="tabular-nums">
                            {meta.width ? `${meta.width} × ${meta.height}` : tUi("读取中…")}
                        </span>
                        {meta.duration > 0 ? (
                            <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-white/45">
                                {meta.duration.toFixed(1)}s
                            </span>
                        ) : null}
                        {meta.duration > DURATION_WARN_SEC ? (
                            <span className="rounded-full bg-amber-400/15 px-1.5 py-0.5 text-amber-200/90">
                                {tUi("较长")}</span>
                        ) : null}
                    </div>
                </AdjustRow>
                <AdjustRow label={tUi("输出分辨率")}>
                    <SlidingSegmentedRow
                        options={presetOptions}
                        value={presetOptions.includes(presetLabel) ? presetLabel : presetOptions[0]}
                        disabled={running}
                        onChange={(label) => {
                            const next = DEPTH_PRESETS.find((item) => item.label === label);
                            if (next) setPreset(next.key);
                        }}
                    />
                </AdjustRow>
                <AdjustRow label={tUi("深度映射")}>
                    <SlidingSegmentedRow
                        options={['近白远黑', '近黑远白']}
                        value={invert ? '近黑远白' : '近白远黑'}
                        disabled={running}
                        onChange={(label) => setInvert(label === '近黑远白')}
                    />
                </AdjustRow>
                <AdjustRow label={tUi("时域平滑")}>
                    <SlidingSegmentedRow
                        options={['开启', '关闭']}
                        value={smooth ? '开启' : '关闭'}
                        disabled={running}
                        onChange={(label) => setSmooth(label === '开启')}
                    />
                </AdjustRow>
                <AdjustRow label={tUi("推理引擎")}>
                    <div className="min-w-0 flex-1 text-[11px] text-white/50">{tUi(engineLabel)}</div>
                </AdjustRow>
            </div>
        </MediaAdjustPanelChrome>
    );
}
