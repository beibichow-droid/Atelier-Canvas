import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Pause, Play, Scan, Scissors, SkipBack, Upload, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { AspectRatio, CameraKeyframe, DirectorTimeline } from '../../director3d/types';
import { formatTimecode, rulerStepSeconds, segmentKeyframes, shotEdgeLimits, type PrevisShotSegment } from '../previsTimelineModel';
import { tUi } from '../../../i18n/uiLanguage';

export const PREVIS_TIMELINE_HEIGHT = 52 + 132 + 12;
const NAME_COLUMN = 120;
const ASPECTS: AspectRatio[] = ['16:9', '9:16', '1:1', '4:3', '2.39:1'];

interface Props {
    timeline: DirectorTimeline;
    totalFrames: number;
    frame: number;
    playing: boolean;
    segments: PrevisShotSegment[];
    thumbnails: Record<string, string>;
    activeSegmentKey: string | null;
    selectedKeyframeId: string | null;
    aspectRatio: AspectRatio;
    cameraView: boolean;
    exporting: boolean;
    onFrame: (frame: number) => void;
    onTogglePlay: () => void;
    onRewind: () => void;
    onToggleCameraView: () => void;
    onAspectRatio: (ratio: AspectRatio) => void;
    onSelectSegment: (segment: PrevisShotSegment) => void;
    onSelectKeyframe: (keyframe: CameraKeyframe) => void;
    onMoveKeyframe: (id: string, frame: number) => void;
    onSplitShot: (segment: PrevisShotSegment, frame: number) => void;
    /** 拖动镜头边界松手后提交：index 是镜头序号，frame 是新的切点 */
    onResizeShot: (index: number, edge: 'start' | 'end', frame: number) => void;
    onVisibleWidth: (pxPerFrame: number) => void;
    onExport: (kind: 'frame' | 'shots' | 'video') => void;
    onClose: () => void;
}

/** 底部时间线：播放控制 + 时间尺 + 镜头组合缩略图带 + 镜头关键帧菱形行。 */
export function PrevisTimeline(props: Props) {
    const { timeline, totalFrames, frame, playing, segments, thumbnails, activeSegmentKey, selectedKeyframeId, aspectRatio, cameraView, exporting } = props;
    const fps = timeline.fps || 24;
    const scrollRef = useRef<HTMLDivElement>(null);
    const [trackWidth, setTrackWidth] = useState(800);
    const [zoom, setZoom] = useState(1);
    const [aspectOpen, setAspectOpen] = useState(false);
    const [exportOpen, setExportOpen] = useState(false);
    const [edgeDrag, setEdgeDrag] = useState<{ index: number; edge: 'start' | 'end'; frame: number } | null>(null);
    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const sync = () => setTrackWidth(Math.max(200, el.clientWidth - 24));
        sync();
        const observer = new ResizeObserver(sync);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    const contentWidth = Math.round(trackWidth * zoom);
    const pxPerFrame = contentWidth / Math.max(1, totalFrames);
    const trackFrames = (frames: number) => Math.max(contentWidth, Math.round(frames * pxPerFrame));
    useEffect(() => { props.onVisibleWidth(pxPerFrame); }, [pxPerFrame]);
    const toPx = (f: number) => 12 + f * pxPerFrame;
    const toFrame = (clientX: number) => {
        const rect = scrollRef.current!.getBoundingClientRect();
        return Math.round((clientX - rect.left + scrollRef.current!.scrollLeft - 12) / pxPerFrame);
    };
    const scrub = (event: React.PointerEvent) => {
        event.preventDefault();
        props.onFrame(toFrame(event.clientX));
        const move = (ev: PointerEvent) => props.onFrame(toFrame(ev.clientX));
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    // 播放时自动跟随播放头
    useEffect(() => {
        const el = scrollRef.current;
        if (!el || !playing) return;
        const x = toPx(frame);
        if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = x - 40;
    }, [frame, playing]);
    const step = rulerStepSeconds(pxPerFrame * fps);
    const ticks = useMemo(() => Array.from({ length: Math.floor(timeline.durationSeconds / step) + 1 }, (_, i) => i * step), [timeline.durationSeconds, step]);
    const activeSegment = segments.find(s => s.key === activeSegmentKey) ?? null;
    // 播放头严格落在某段内部（两端各留 1 帧）才能分割。
    const splitTarget = segments.find(s => frame > s.startFrame && frame < s.endFrame - 1) ?? null;
    const resizeEdge = (event: React.PointerEvent, index: number, edge: 'start' | 'end') => {
        event.stopPropagation();
        event.preventDefault();
        const segment = segments[index];
        const limits = shotEdgeLimits(segments, index, edge, fps);
        if (!segment || !limits) return;
        const startX = event.clientX;
        const base = edge === 'start' ? segment.startFrame : segment.endFrame;
        let cut = base;
        setEdgeDrag({ index, edge, frame: base });
        const move = (ev: PointerEvent) => {
            cut = Math.max(limits.min, Math.min(limits.max, Math.round(base + (ev.clientX - startX) / pxPerFrame)));
            setEdgeDrag({ index, edge, frame: cut });
            props.onFrame(Math.max(0, Math.min(totalFrames - 1, cut - (edge === 'end' ? 1 : 0))));
        };
        const up = () => {
            window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
            setEdgeDrag(null);
            if (cut !== base) props.onResizeShot(index, edge, cut);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    // 拖动中先按切点预览两侧镜头的宽度，松手才写入场景。
    const displaySpan = (segment: PrevisShotSegment) => {
        if (!edgeDrag) return [segment.startFrame, segment.endFrame] as const;
        const cutLeft = edgeDrag.edge === 'start' ? edgeDrag.index - 1 : edgeDrag.index;
        if (segment.index === cutLeft) return [segment.startFrame, edgeDrag.frame] as const;
        if (segment.index === cutLeft + 1) return [edgeDrag.frame, segment.endFrame] as const;
        return [segment.startFrame, segment.endFrame] as const;
    };
    // 拖长最后一段时，轨道跟着变宽。
    const dragTailFrames = edgeDrag && edgeDrag.edge === 'end' && edgeDrag.index === segments.length - 1 ? edgeDrag.frame : 0;
    const keyframes = (timeline.keyframes ?? []).filter(k => segments.some(s => s.cameraId === k.cameraId));
    const dragKey = (event: React.PointerEvent, keyframe: CameraKeyframe) => {
        event.stopPropagation();
        props.onSelectKeyframe(keyframe);
        const startX = event.clientX;
        const base = keyframe.frame;
        let last = base;
        const move = (ev: PointerEvent) => { last = Math.max(0, Math.min(totalFrames - 1, Math.round(base + (ev.clientX - startX) / pxPerFrame))); props.onFrame(last); };
        const up = () => {
            window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
            if (last !== base) props.onMoveKeyframe(keyframe.id, last);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    return (
        <div className="previs-timeline" onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
            <div className="previs-timeline-bar">
                <button type="button" className="previs-timeline-chip" aria-pressed={cameraView} onClick={props.onToggleCameraView}>
                    <Scan size={14} strokeWidth={1} />{tUi(cameraView ? '退出机位视角' : '进入机位视角')}
                </button>
                <div style={{ position: 'relative' }}>
                    <button type="button" className="previs-timeline-chip" onClick={() => setAspectOpen(v => !v)} aria-haspopup="menu" aria-expanded={aspectOpen}>
                        {aspectRatio === 'auto' ? '16:9' : aspectRatio}<ChevronDown size={12} strokeWidth={1} />
                    </button>
                    {aspectOpen ? (
                        <div className="previs-stage-panel" role="menu" style={{ bottom: 40, left: 0, width: 120, padding: 4 }}>
                            {ASPECTS.map(ratio => <button key={ratio} type="button" role="menuitemradio" aria-checked={ratio === aspectRatio} className="previs-menu-item"
                                onClick={() => { props.onAspectRatio(ratio); setAspectOpen(false); }}>{ratio}</button>)}
                        </div>
                    ) : null}
                </div>
                <div className="previs-timeline-bar-center">
                    <button type="button" className="previs-icon-btn" onClick={props.onRewind} aria-label={tUi('回到开头')}><SkipBack size={16} strokeWidth={1.25} /></button>
                    <button type="button" className="previs-play" onClick={props.onTogglePlay} aria-label={tUi(playing ? '暂停' : '播放')} title={tUi('播放 / 暂停 (空格)')}>
                        {playing ? <Pause size={16} fill="currentColor" strokeWidth={0} /> : <Play size={16} fill="currentColor" strokeWidth={0} />}
                    </button>
                    <span className="previs-timecode">{formatTimecode(frame, fps)} <span>/ {formatTimecode(totalFrames, fps)}</span></span>
                </div>
                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button type="button" className="previs-icon-btn" title={tUi('在播放头处分割镜头')} aria-label={tUi('在播放头处分割镜头')}
                        disabled={!splitTarget} onClick={() => { if (splitTarget) props.onSplitShot(splitTarget, frame); }}><Scissors size={15} strokeWidth={1.25} /></button>
                    <div className="previs-zoom">
                        <ZoomOut size={14} strokeWidth={1} />
                        <input type="range" min={1} max={6} step={0.1} value={zoom} onChange={e => setZoom(Number(e.target.value))} aria-label={tUi('时间线缩放')} />
                        <ZoomIn size={14} strokeWidth={1} />
                    </div>
                    <div style={{ position: 'relative' }}>
                        <button type="button" className="previs-timeline-chip" disabled={exporting} onClick={() => setExportOpen(v => !v)} aria-haspopup="menu" aria-expanded={exportOpen}>
                            <Upload size={14} strokeWidth={1} />{tUi(exporting ? '导出中…' : '导出到画布')}
                        </button>
                        {exportOpen ? (
                            <div className="previs-stage-panel" role="menu" style={{ bottom: 40, right: 0, width: 220, padding: 4 }}>
                                <button type="button" role="menuitem" className="previs-menu-item" onClick={() => { setExportOpen(false); props.onExport('frame'); }}>{tUi('当前画面')}<small>{tUi('1 张图')}</small></button>
                                <button type="button" role="menuitem" className="previs-menu-item" disabled={!segments.length} onClick={() => { setExportOpen(false); props.onExport('shots'); }}>{tUi('每个镜头首帧')}<small>{tUi('{0} 张图', segments.length)}</small></button>
                                <button type="button" role="menuitem" className="previs-menu-item" onClick={() => { setExportOpen(false); props.onExport('video'); }}>{tUi('整条预演视频')}<small>{Math.round(timeline.durationSeconds)}s</small></button>
                            </div>
                        ) : null}
                    </div>
                    <button type="button" className="previs-icon-btn" onClick={props.onClose} aria-label={tUi('收起时间线')}><X size={16} strokeWidth={1.25} /></button>
                </div>
            </div>
            <div className="previs-timeline-body">
                <div className="previs-timeline-names">
                    <div />
                    <div className="previs-timeline-name">{tUi('镜头组合')}<small>{tUi('{0} 个镜头 · {1}s', segments.length, timeline.durationSeconds.toFixed(1))}</small></div>
                    <div className="previs-timeline-name">{tUi('镜头关键帧')}</div>
                </div>
                <div ref={scrollRef} className="previs-timeline-scroll">
                    <div className="previs-timeline-track" style={{ width: trackFrames(dragTailFrames) + 24 }}>
                        <div className="previs-ruler" onPointerDown={scrub}>
                            {ticks.map(t => <span key={t} className="previs-ruler-tick" style={{ left: toPx(t * fps) }}>{Number.isInteger(t) ? `${t}s` : `${t.toFixed(1)}s`}</span>)}
                        </div>
                        <div className="previs-shot-row">
                            {segments.map(segment => {
                                const [spanStart, spanEnd] = displaySpan(segment);
                                const left = toPx(spanStart);
                                const width = Math.max(4, (spanEnd - spanStart) * pxPerFrame - 2);
                                const images = Object.entries(thumbnails).filter(([key]) => key.startsWith(segment.key + '@')).sort((a, b) => Number(a[0].split('@')[1]) - Number(b[0].split('@')[1]));
                                return (
                                    <div key={segment.key} role="button" tabIndex={0} className="previs-shot" aria-selected={segment.key === activeSegmentKey}
                                        data-dragging={edgeDrag ? true : undefined}
                                        style={{ left, width }} onClick={() => props.onSelectSegment(segment)} onKeyDown={e => { if (e.key === 'Enter') props.onSelectSegment(segment); }}
                                        title={`${segment.name} · ${((spanEnd - spanStart) / fps).toFixed(1)}s`}>
                                        {images.map(([key, url]) => <img key={key} src={url} alt="" />)}
                                        <span className="previs-shot-tag"><b>{String(segment.index + 1).padStart(2, '0')}</b><span>{segment.name}</span></span>
                                        {segment.index > 0 ? <span className="previs-shot-edge is-start" onPointerDown={e => resizeEdge(e, segment.index, 'start')} onClick={e => e.stopPropagation()} role="separator" aria-label={tUi('拖动调整与上一镜头的切点')} title={tUi('拖动调整切点')} /> : null}
                                        <span className="previs-shot-edge is-end" onPointerDown={e => resizeEdge(e, segment.index, 'end')} onClick={e => e.stopPropagation()} role="separator"
                                            aria-label={tUi(segment.index === segments.length - 1 ? '拖动调整镜头时长' : '拖动调整与下一镜头的切点')} title={tUi(segment.index === segments.length - 1 ? '拖动调整时长' : '拖动调整切点')} />
                                    </div>
                                );
                            })}
                        </div>
                        <div className="previs-key-row" onPointerDown={scrub}>
                            {keyframes.map(keyframe => {
                                const inActive = activeSegment ? segmentKeyframes(timeline, activeSegment).some(k => k.id === keyframe.id) : true;
                                return <button key={keyframe.id} type="button" className="previs-key" data-other={!inActive} aria-selected={keyframe.id === selectedKeyframeId}
                                    style={{ left: toPx(keyframe.frame) }} onPointerDown={e => dragKey(e, keyframe)}
                                    aria-label={tUi('关键帧 {0}s', (keyframe.frame / fps).toFixed(2))} title={`${(keyframe.frame / fps).toFixed(2)}s`} />;
                            })}
                        </div>
                        <div className="previs-playhead" style={{ left: toPx(frame) }} />
                    </div>
                </div>
            </div>
        </div>
    );
}

export { NAME_COLUMN as PREVIS_TIMELINE_NAME_COLUMN };
