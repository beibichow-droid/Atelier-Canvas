import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ChevronDown, ChevronRight, ChevronUp, Clapperboard, Diamond, Download, Eye, EyeOff, Link2, Minus, Pause, Play, Plus, Repeat2, Timer, UserRound } from 'lucide-react';
import { GenNodePortalDropdownMenu } from '../../../components/UI/GenNodePortalDropdownMenu';
import { DROPDOWN_OPTION_KEY_ATTR, DROPDOWN_OPTION_SELECTED_ATTR } from '../../../utils/dropdownScrollToSelected';
import { wouldCreateParentCycle } from '../objectHierarchy';
import { cameraChannelsOf, isCameraChannelOn, isObjectChannelOn, objectChannelsOf, sampleObjectChannel } from '../timelineChannels';
import { objectClips } from '../sceneVisibility';
import { POSE_PRESET_LABELS } from '../posePresets';
import type { CameraKeyframe, CameraKeyframeChannel, CharacterAnimationClip, DirectorTimeline, LayerClip, ObjectKeyframe, ObjectKeyframeChannel, PosePreset, SceneObject, Vec3 } from '../types';
import { ScrubNumber, ScrubVec3 } from './ScrubNumber';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


interface TimelineBarProps {
    timeline: DirectorTimeline;
    frame: number;
    totalFrames: number;
    playing: boolean;
    objects: SceneObject[];
    activeCameraId?: string | null;
    selectedObjectId?: string | null;
    height: number;
    collapsed?: boolean;
    onToggleCollapsed?: () => void;
    onFrame: (frame: number) => void;
    onTogglePlay: () => void;
    onMoveKeyframe: (kind: 'camera' | 'object', id: string, frame: number) => void;
    onDeleteKeyframe: (kind: 'camera' | 'object', id: string) => void;
    onDeleteKeyframes: (items: Array<{ kind: 'camera' | 'object'; id: string }>) => void;
    onToggleChannel: (layerId: string, kind: 'camera' | 'object', channel: string) => void;
    onUpdateObject: (id: string, patch: Partial<SceneObject>, transient?: boolean) => void;
    onSetParent?: (id: string, parentId: string | null) => void;
    onUpdateAnimationClip?: (id: string, patch: Partial<CharacterAnimationClip>) => void;
    onDeleteAnimationClip?: (id: string) => void;
    selectedAnimationClipId?: string | null;
    onSelectAnimationClip?: (id: string | null) => void;
    onResizeHeight: (height: number) => void;
    onSelectObject?: (id: string | null) => void;
    onToggleVisible?: (id: string) => void;
    onSetLayerSpan: (id: string, inFrame: number, outFrame: number, keyDelta?: number, clipId?: string) => void;
    onExportFrames: () => void;
    onExportVideo: () => void;
    exporting?: boolean;
    exportAbstractCharacters?: boolean;
    onToggleExportAbstract?: () => void;
    onCopyKeyframes: (items: Array<{ kind: 'camera' | 'object'; keyframe: CameraKeyframe | ObjectKeyframe }>) => void;
    onPasteKeyframes: () => void;
    onJumpKeyframe: (direction: -1 | 1) => void;
    onChange: (patch: Partial<DirectorTimeline>) => void;
    autoKeyframe?: boolean;
    onToggleAutoKeyframe?: () => void;
}

interface LayerDef {
    id: string;
    kind: 'camera' | 'object';
    label: string;
    color: string;
    object?: SceneObject;
    dots: Array<CameraKeyframe | ObjectKeyframe>;
    properties: Array<{ id: string; channelId?: string; label: string; value: string }>;
}

const SOURCE_W = 268;
const PARENT_W = 128;
const LEFT_W = SOURCE_W + PARENT_W;
const DRAG_PX = 4;
const LAYER_H = 36;
const PROP_H = 26;
const ANIMATION_H = 30;
const RULER_H = 32;
const WORK_AREA_H = 10;
const TRIM_EDGE_PX = 7;
const toHexColor = (value: string) => {
    if (/^#[0-9a-fA-F]{6}$/.test(value)) return value;
    if (/^#[0-9a-fA-F]{3}$/.test(value)) {
        const r = value[1]; const g = value[2]; const b = value[3];
        return `#${r}${r}${g}${g}${b}${b}`;
    }
    return '#6e7cf0';
};

const LayerColorSwatch = ({
    color,
    onLive,
    onCommit,
}: {
    color: string;
    onLive: (color: string) => void;
    onCommit: (color: string) => void;
}) => { useUiLanguage(); return ((
    <label
        className="relative grid h-3.5 w-3.5 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-[3px] ring-1 ring-black/50 hover:ring-white/50"
        style={{ background: color }}
        title={tUi("修改图层颜色")}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
    >
        <input
            type="color"
            value={toHexColor(color)}
            className="absolute -inset-1 h-5 w-5 cursor-pointer opacity-0"
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onInput={(event) => onLive((event.target as HTMLInputElement).value)}
            onChange={(event) => onCommit((event.target as HTMLInputElement).value)}
        />
    </label>
)); };

type TimelineDropdownOption = { value: string; label: string; icon?: React.ReactNode };

const DURATION_PRESETS = [5, 10, 15, 30, 45, 60, 90, 120, 180, 300];

/** 与模型类别一致的深色圆角 Portal 菜单，避免系统原生下拉在时间轴里突兀。 */
const TimelineDropdown = ({
    value,
    options,
    onChange,
    width,
    menuWidth,
    title,
    leading,
    custom,
}: {
    value: string;
    options: TimelineDropdownOption[];
    onChange: (value: string) => void;
    width: number;
    menuWidth?: number;
    title?: string;
    leading?: React.ReactNode;
    custom?: { min: number; max: number; step: number; suffix?: string; placeholder?: string };
}) => {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const [customDraft, setCustomDraft] = useState(value);
    const rootRef = useRef<HTMLDivElement>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const selected = options.find((option) => option.value === value) ?? options[0];

    useEffect(() => setOpen(false), [value]);
    useEffect(() => {
        if (open) setCustomDraft(value);
    }, [open, value]);
    useEffect(() => {
        if (!open) return;
        const close = (event: MouseEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-gen-node-portal-dropdown="true"]')) return;
            if (!rootRef.current?.contains(target)) setOpen(false);
        };
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', close);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', close);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    const commitCustom = () => {
        if (!custom) return;
        const parsed = Number(customDraft);
        if (!Number.isFinite(parsed)) return;
        const next = Math.max(custom.min, Math.min(custom.max, parsed));
        onChange(String(next));
        setOpen(false);
    };

    return (
        <div ref={rootRef} className="relative shrink-0" style={{ width }} onClick={(event) => event.stopPropagation()}>
            <button
                ref={buttonRef}
                type="button"
                title={title}
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => setOpen((current) => !current)}
                className={`flex h-5 w-full items-center gap-1 rounded border px-1.5 text-[9px] font-medium outline-none transition-colors ${open ? 'border-[#4db4ff]/60 bg-[#292929] text-white' : 'border-white/[0.08] bg-[#1b1b1b] text-zinc-200 hover:border-white/20 hover:bg-[#292929]'}`}
            >
                {leading ?? selected?.icon}
                <span className="min-w-0 flex-1 truncate text-left tabular-nums">{selected?.label ?? value}</span>
                <ChevronDown size={9} className={`shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            <GenNodePortalDropdownMenu
                open={open}
                anchorRef={buttonRef}
                isDark
                menuWidth={menuWidth}
                minWidth={Math.max(width, 96)}
                maxHeight={custom ? 320 : 260}
                placement="auto"
                scrollToSelectedKey={value}
            >
                {options.map((option) => {
                    const active = option.value === value;
                    return (
                        <button
                            key={option.value}
                            type="button"
                            role="option"
                            aria-selected={active}
                            {...{ [DROPDOWN_OPTION_SELECTED_ATTR]: active ? 'true' : 'false' }}
                            {...{ [DROPDOWN_OPTION_KEY_ATTR]: option.value }}
                            onClick={(event) => {
                                event.stopPropagation();
                                onChange(option.value);
                                setOpen(false);
                            }}
                            className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-[10px] font-medium transition-colors hover:bg-zinc-800 ${active ? 'bg-zinc-800 text-white' : 'text-zinc-300'}`}
                        >
                            {option.icon}
                            <span className="min-w-0 flex-1 truncate">{tUi(option.label)}</span>
                        </button>
                    );
                })}
                {custom && (
                    <div className="mt-0.5 border-t border-white/[0.08] px-1.5 pb-1.5 pt-1.5" onMouseDown={(event) => event.stopPropagation()}>
                        <div className="mb-1 text-[9px] text-zinc-500">{tUi("自定义")}{custom.suffix ? `（${custom.suffix}）` : ''}</div>
                        <form
                            className="flex items-center gap-1"
                            onSubmit={(event) => {
                                event.preventDefault();
                                commitCustom();
                            }}
                        >
                            <input
                                type="number"
                                min={custom.min}
                                max={custom.max}
                                step={custom.step}
                                value={customDraft}
                                placeholder={custom.placeholder}
                                onChange={(event) => setCustomDraft(event.target.value)}
                                onKeyDown={(event) => event.stopPropagation()}
                                className="h-6 min-w-0 flex-1 rounded border border-white/[0.1] bg-[#1b1b1b] px-1.5 text-[10px] tabular-nums text-zinc-100 outline-none [appearance:textfield] focus:border-[#4db4ff]/50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                            <button
                                type="submit"
                                className="h-6 shrink-0 rounded bg-white/[0.08] px-1.5 text-[9px] text-zinc-200 hover:bg-white/[0.14] hover:text-white"
                            >
                                {tUi("确定")}</button>
                        </form>
                    </div>
                )}
            </GenNodePortalDropdownMenu>
        </div>
    );
};

const fmtVec = (value: Vec3) => value.map((n) => (Number.isFinite(n) ? n.toFixed(1) : '0.0')).join(', ');

const formatTimecode = (frame: number, fps: number) => {
    const safeFps = Math.max(1, fps);
    const f = Math.max(0, Math.floor(frame));
    const h = Math.floor(f / (safeFps * 3600));
    const m = Math.floor(f / (safeFps * 60)) % 60;
    const s = Math.floor(f / safeFps) % 60;
    const ff = f % safeFps;
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(ff).padStart(2, '0')}`;
};

const frameToPct = (frame: number, viewStart: number, viewEnd: number) => (
    ((frame - viewStart) / Math.max(1, viewEnd - viewStart)) * 100
);

const clampPct = (value: number) => Math.max(0, Math.min(100, value));

const formatRulerLabel = (seconds: number, fps: number, majorStep: number) => {
    if (majorStep < 1) {
        const whole = Math.floor(seconds);
        const frames = Math.max(0, Math.round((seconds - whole) * fps));
        return `${String(whole).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
    }
    if (seconds >= 60) {
        const minutes = Math.floor(seconds / 60);
        return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
    }
    return `${Math.round(seconds)}s`;
};

export const TimelineBar = memo<TimelineBarProps>(({
    timeline, frame, totalFrames, playing, objects,
    selectedObjectId, height, collapsed = false, onToggleCollapsed, onFrame, onTogglePlay,
    onMoveKeyframe, onDeleteKeyframe, onDeleteKeyframes, onToggleChannel, onUpdateObject, onSetParent, onUpdateAnimationClip, onDeleteAnimationClip, selectedAnimationClipId, onSelectAnimationClip, onResizeHeight, onSelectObject, onToggleVisible,
    onSetLayerSpan, onExportFrames, onExportVideo, exporting, exportAbstractCharacters, onToggleExportAbstract, onCopyKeyframes, onPasteKeyframes, onJumpKeyframe, onChange,
    autoKeyframe = false, onToggleAutoKeyframe,
}) => {
    useUiLanguage();
    const areaRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<{
        startX: number;
        startFrame: number;
        moved: boolean;
        offset: number;
        orig: Record<string, { kind: 'camera' | 'object'; frame: number }>;
    } | null>(null);
    const scrubbingRef = useRef(false);
    const pendingFrameRef = useRef<number | null>(null);
    const scrubRafRef = useRef(0);
    const marqueeRef = useRef<{ x0: number; y0: number; x1: number; y1: number; additive: boolean } | null>(null);
    const selectedRef = useRef<Set<string>>(new Set());
    const resizeRef = useRef<{ y: number; height: number } | null>(null);
    const spanRef = useRef<{
        id: string;
        clipId: string;
        mode: 'in' | 'out' | 'move';
        startX: number;
        inFrame: number;
        outFrame: number;
        prevOut: number;
        nextIn: number;
        multiClip: boolean;
        moved: boolean;
    } | null>(null);
    const [spanLive, setSpanLive] = useState<{ id: string; clipId: string; inFrame: number; outFrame: number } | null>(null);
    const spanLiveRef = useRef(spanLive);
    spanLiveRef.current = spanLive;
    const animationDragRef = useRef<{
        id: string;
        mode: 'move' | 'start' | 'end';
        pointerId: number;
        startX: number;
        startFrame: number;
        durationFrames: number;
    } | null>(null);
    const [animationLive, setAnimationLive] = useState<{ id: string; startFrame: number; durationFrames: number } | null>(null);
    const animationLiveRef = useRef(animationLive);
    animationLiveRef.current = animationLive;
    const [displayFrame, setDisplayFrame] = useState(frame);
    const [previewOffset, setPreviewOffset] = useState(0);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const [propertyFilter, setPropertyFilter] = useState<Record<string, string[] | undefined>>({});
    const [selectedProp, setSelectedProp] = useState<{ layerId: string; propId: string } | null>(null);
    selectedRef.current = selected;

    const fps = timeline.fps ?? 24;
    const durationSeconds = timeline.durationSeconds ?? 15;
    const lastFrame = Math.max(0, totalFrames - 1);
    const [timelineZoom, setTimelineZoom] = useState(1);
    const [viewStartState, setViewStartState] = useState(0);
    const [laneWidth, setLaneWidth] = useState(900);
    const zoomRef = useRef(timelineZoom);
    const viewStartRef = useRef(viewStartState);
    const minimumViewFrames = Math.max(6, Math.round(fps * 0.5));
    const visibleFrames = Math.max(1, Math.min(Math.max(1, lastFrame), Math.max(minimumViewFrames, Math.max(1, lastFrame) / timelineZoom)));
    const viewStart = Math.max(0, Math.min(Math.max(0, lastFrame - visibleFrames), viewStartState));
    const viewEnd = Math.min(lastFrame, viewStart + visibleFrames);
    const viewSpan = Math.max(1, viewEnd - viewStart);
    const toPct = (value: number) => frameToPct(value, viewStart, viewEnd);
    zoomRef.current = timelineZoom;
    viewStartRef.current = viewStart;
    const workRef = useRef<{ mode: 'start' | 'end' | 'move'; startX: number; start: number; end: number } | null>(null);
    const [workLive, setWorkLive] = useState<{ start: number; end: number } | null>(null);
    const workLiveRef = useRef(workLive);
    workLiveRef.current = workLive;
    const workStart = Math.max(0, Math.min(lastFrame, Math.round(workLive?.start ?? timeline.workAreaStart ?? 0)));
    const workEnd = Math.max(workStart, Math.min(lastFrame, Math.round(workLive?.end ?? timeline.workAreaEnd ?? lastFrame)));

    useEffect(() => {
        if (!scrubbingRef.current) setDisplayFrame(frame);
    }, [frame]);

    useEffect(() => {
        const element = areaRef.current;
        if (!element || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() => {
            setLaneWidth(Math.max(120, element.getBoundingClientRect().width - LEFT_W));
        });
        observer.observe(element);
        setLaneWidth(Math.max(120, element.getBoundingClientRect().width - LEFT_W));
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const maxStart = Math.max(0, lastFrame - visibleFrames);
        if (viewStartRef.current > maxStart) setViewStartState(maxStart);
    }, [lastFrame, visibleFrames]);

    useEffect(() => {
        if (scrubbingRef.current || timelineZoom <= 1) return;
        if (frame < viewStart || frame > viewEnd) {
            setViewStartState(Math.max(0, Math.min(lastFrame - visibleFrames, frame - visibleFrames / 2)));
        }
    }, [frame, lastFrame, timelineZoom, viewEnd, viewStart, visibleFrames]);

    // 插入动画后自动展开对应角色，确保新片段立即可见并可继续组合编辑。
    useEffect(() => {
        const animatedIds = new Set((timeline.characterAnimationClips ?? []).map((clip) => clip.objectId));
        if (!animatedIds.size) return;
        setExpanded((prev) => {
            let changed = false;
            const next = { ...prev };
            animatedIds.forEach((id) => {
                if (!next[id]) { next[id] = true; changed = true; }
            });
            return changed ? next : prev;
        });
    }, [timeline.characterAnimationClips]);

    const zoomTimeline = (direction: 1 | -1) => {
        const factor = direction > 0 ? 1.5 : 1 / 1.5;
        const nextZoom = Math.max(1, Math.min(64, zoomRef.current * factor));
        if (Math.abs(nextZoom - zoomRef.current) < 0.001) return;
        const nextSpan = Math.max(1, Math.min(Math.max(1, lastFrame), Math.max(minimumViewFrames, Math.max(1, lastFrame) / nextZoom)));
        const nextStart = Math.max(0, Math.min(Math.max(0, lastFrame - nextSpan), displayFrame - nextSpan / 2));
        zoomRef.current = nextZoom;
        viewStartRef.current = nextStart;
        setTimelineZoom(nextZoom);
        setViewStartState(nextStart);
    };

    const clientXToFrame = (clientX: number) => {
        const rect = areaRef.current?.getBoundingClientRect();
        if (!rect) return 0;
        const laneW = rect.width - LEFT_W;
        if (laneW <= 0) return 0;
        const ratio = (clientX - rect.left - LEFT_W) / laneW;
        return Math.max(0, Math.min(totalFrames - 1, Math.round(viewStart + ratio * viewSpan)));
    };

    const beginAnimationDrag = (
        event: React.PointerEvent<HTMLElement>,
        clip: CharacterAnimationClip,
        mode: 'move' | 'start' | 'end',
    ) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        setSelectedProp(null);
        onSelectAnimationClip?.(clip.id);
        onSelectObject?.(clip.objectId);
        event.currentTarget.setPointerCapture(event.pointerId);
        animationDragRef.current = {
            id: clip.id,
            mode,
            pointerId: event.pointerId,
            startX: event.clientX,
            startFrame: clip.startFrame,
            durationFrames: clip.durationFrames,
        };
        const live = { id: clip.id, startFrame: clip.startFrame, durationFrames: clip.durationFrames };
        setAnimationLive(live);
        animationLiveRef.current = live;
        onSelectObject?.(clip.objectId);
    };

    const moveAnimationDrag = (event: React.PointerEvent<HTMLElement>) => {
        const drag = animationDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        const deltaFrames = Math.round(((event.clientX - drag.startX) / Math.max(1, laneWidth)) * viewSpan);
        let startFrame = drag.startFrame;
        let durationFrames = drag.durationFrames;
        if (drag.mode === 'move') {
            startFrame = Math.max(0, Math.min(Math.max(0, totalFrames - durationFrames), drag.startFrame + deltaFrames));
        } else if (drag.mode === 'start') {
            const endFrame = Math.min(totalFrames, drag.startFrame + drag.durationFrames);
            startFrame = Math.max(0, Math.min(endFrame - 1, drag.startFrame + deltaFrames));
            durationFrames = Math.max(1, endFrame - startFrame);
        } else {
            durationFrames = Math.max(1, Math.min(totalFrames - drag.startFrame, drag.durationFrames + deltaFrames));
        }
        const live = { id: drag.id, startFrame, durationFrames };
        setAnimationLive(live);
        animationLiveRef.current = live;
    };

    const endAnimationDrag = (event: React.PointerEvent<HTMLElement>) => {
        const drag = animationDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        const live = animationLiveRef.current;
        animationDragRef.current = null;
        setAnimationLive(null);
        animationLiveRef.current = null;
        if (live) onUpdateAnimationClip?.(live.id, { startFrame: live.startFrame, durationFrames: live.durationFrames });
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    };

    const emitFrame = (next: number) => {
        setDisplayFrame(next);
        pendingFrameRef.current = next;
        if (scrubRafRef.current) return;
        scrubRafRef.current = requestAnimationFrame(() => {
            scrubRafRef.current = 0;
            const queued = pendingFrameRef.current;
            if (queued != null) onFrame(queued);
        });
    };

    const beginScrub = (event: React.PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        scrubbingRef.current = true;
        emitFrame(clientXToFrame(event.clientX));
    };

    const moveScrub = (event: React.PointerEvent<HTMLElement>) => {
        if (!scrubbingRef.current) return;
        emitFrame(clientXToFrame(event.clientX));
    };

    const endScrub = (event: React.PointerEvent<HTMLElement>) => {
        if (!scrubbingRef.current) return;
        scrubbingRef.current = false;
        emitFrame(clientXToFrame(event.clientX));
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    };

    const previewWorkArea = (start: number, end: number) => {
        const nextStart = Math.max(0, Math.min(lastFrame, Math.round(start)));
        const nextEnd = Math.max(nextStart, Math.min(lastFrame, Math.round(end)));
        setWorkLive({ start: nextStart, end: nextEnd });
        workLiveRef.current = { start: nextStart, end: nextEnd };
    };

    const beginWorkArea = (mode: 'start' | 'end' | 'move') => (event: React.PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        workRef.current = { mode, startX: event.clientX, start: workStart, end: workEnd };
    };

    const moveWorkArea = (event: React.PointerEvent<HTMLElement>) => {
        const drag = workRef.current;
        if (!drag) return;
        const delta = clientXToFrame(event.clientX) - clientXToFrame(drag.startX);
        if (drag.mode === 'start') previewWorkArea(Math.min(drag.start + delta, drag.end), drag.end);
        else if (drag.mode === 'end') previewWorkArea(drag.start, Math.max(drag.end + delta, drag.start));
        else {
            const span = drag.end - drag.start;
            const nextStart = Math.max(0, Math.min(lastFrame - span, drag.start + delta));
            previewWorkArea(nextStart, nextStart + span);
        }
    };

    const endWorkArea = (event: React.PointerEvent<HTMLElement>) => {
        const live = workLiveRef.current;
        workRef.current = null;
        setWorkLive(null);
        workLiveRef.current = null;
        if (live) onChange({ workAreaStart: live.start, workAreaEnd: live.end });
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    };

    const beginLayerSpan = (event: React.PointerEvent<HTMLElement>, layer: LayerDef, clip: LayerClip, clips: LayerClip[]) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        onSelectAnimationClip?.(null);
        onSelectObject?.(layer.id);
        const rect = event.currentTarget.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const mode: 'in' | 'out' | 'move' = x <= TRIM_EDGE_PX ? 'in' : x >= rect.width - TRIM_EDGE_PX ? 'out' : 'move';
        const index = clips.findIndex((item) => item.id === clip.id);
        spanRef.current = {
            id: layer.id,
            clipId: clip.id,
            mode,
            startX: event.clientX,
            inFrame: clip.inFrame,
            outFrame: clip.outFrame,
            prevOut: clips[index - 1]?.outFrame ?? 0,
            nextIn: clips[index + 1]?.inFrame ?? totalFrames,
            multiClip: clips.length > 1,
            moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const previewLayerSpan = (id: string, clipId: string, inFrame: number, outFrame: number) => {
        const nextIn = Math.max(0, Math.min(lastFrame, Math.round(inFrame)));
        const nextOut = Math.max(nextIn + 1, Math.min(totalFrames, Math.round(outFrame)));
        const next = { id, clipId, inFrame: nextIn, outFrame: nextOut };
        setSpanLive(next);
        spanLiveRef.current = next;
    };

    const moveLayerSpan = (event: React.PointerEvent<HTMLElement>) => {
        const drag = spanRef.current;
        if (!drag) return;
        const delta = clientXToFrame(event.clientX) - clientXToFrame(drag.startX);
        if (delta !== 0) drag.moved = true;
        if (drag.mode === 'in') {
            previewLayerSpan(drag.id, drag.clipId, Math.min(Math.max(drag.inFrame + delta, drag.prevOut), drag.outFrame - 1), drag.outFrame);
        } else if (drag.mode === 'out') {
            previewLayerSpan(drag.id, drag.clipId, drag.inFrame, Math.max(Math.min(drag.outFrame + delta, drag.nextIn), drag.inFrame + 1));
        } else {
            const span = drag.outFrame - drag.inFrame;
            const nextIn = Math.max(drag.prevOut, Math.min(drag.nextIn - span, drag.inFrame + delta));
            previewLayerSpan(drag.id, drag.clipId, nextIn, nextIn + span);
        }
    };

    const endLayerSpan = (event: React.PointerEvent<HTMLElement>) => {
        const drag = spanRef.current;
        const live = spanLiveRef.current;
        spanRef.current = null;
        setSpanLive(null);
        spanLiveRef.current = null;
        if (drag?.moved && live && live.id === drag.id && live.clipId === drag.clipId) {
            const keyDelta = drag.mode === 'move' && !drag.multiClip ? live.inFrame - drag.inFrame : 0;
            onSetLayerSpan(drag.id, live.inFrame, live.outFrame, keyDelta, drag.clipId);
        }
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    };

    const beginResize = (event: React.PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        resizeRef.current = { y: event.clientY, height };
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const moveResize = (event: React.PointerEvent<HTMLElement>) => {
        if (!resizeRef.current) return;
        const next = resizeRef.current.height - (event.clientY - resizeRef.current.y);
        const host = event.currentTarget.closest('[data-director3d-workbench]');
        const limit = host instanceof HTMLElement ? Math.round(host.clientHeight * 0.62) : Math.round(window.innerHeight * 0.72);
        onResizeHeight(Math.max(148, Math.min(limit, next)));
    };

    const endResize = (event: React.PointerEvent<HTMLElement>) => {
        resizeRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    };

    const beginMarquee = (event: React.PointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        if ((event.target as HTMLElement).closest('[data-kf], [data-layer-clip]')) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        const box = { x0: event.clientX, y0: event.clientY, x1: event.clientX, y1: event.clientY, additive: event.shiftKey };
        marqueeRef.current = box;
        setMarquee(box);
    };

    const moveMarquee = (event: React.PointerEvent<HTMLElement>) => {
        if (!marqueeRef.current) return;
        marqueeRef.current = { ...marqueeRef.current, x1: event.clientX, y1: event.clientY };
        setMarquee(marqueeRef.current);
    };

    const endMarquee = (event: React.PointerEvent<HTMLElement>) => {
        const box = marqueeRef.current;
        marqueeRef.current = null;
        setMarquee(null);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        if (!box || !areaRef.current) return;
        const minX = Math.min(box.x0, box.x1);
        const maxX = Math.max(box.x0, box.x1);
        const minY = Math.min(box.y0, box.y1);
        const maxY = Math.max(box.y0, box.y1);
        if (maxX - minX < 4 && maxY - minY < 4) {
            if (!box.additive) setSelected(new Set());
            emitFrame(clientXToFrame(event.clientX));
            return;
        }
        const next = box.additive ? new Set(selectedRef.current) : new Set<string>();
        areaRef.current.querySelectorAll<HTMLElement>('[data-kf]').forEach((node) => {
            const rect = node.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            const y = rect.top + rect.height / 2;
            if (x >= minX && x <= maxX && y >= minY && y <= maxY) next.add(node.dataset.kf ?? '');
        });
        next.delete('');
        setSelected(next);
    };

    useEffect(() => () => {
        if (scrubRafRef.current) cancelAnimationFrame(scrubRafRef.current);
    }, []);

    const layers = useMemo<LayerDef[]>(() => {
        const cameraKfs = timeline.keyframes ?? [];
        const objectKfs = timeline.objectKeyframes ?? [];
        const cameras = objects.filter((item) => item.kind === 'camera');
        const rest = objects.filter((item) => item.kind !== 'camera' && item.kind !== 'crowd' && !(item.kind === 'character' && item.parentCrowdId));
        const keyedObjectIds = new Set(objectKfs.map((item) => item.objectId));
        const listed = new Set(rest.map((item) => item.id));
        const extra = [...keyedObjectIds]
            .filter((id) => !listed.has(id))
            .map((id) => objects.find((item) => item.id === id))
            .filter((item): item is SceneObject => Boolean(item));
        const sceneLayers: SceneObject[] = [...cameras, ...rest, ...extra];
        return sceneLayers.map((object) => {
            const kind: 'camera' | 'object' = object.kind === 'camera' ? 'camera' : 'object';
            const dots = kind === 'camera'
                ? cameraKfs.filter((item) => item.cameraId === object.id).sort((a, b) => a.frame - b.frame)
                : objectKfs.filter((item) => item.objectId === object.id).sort((a, b) => a.frame - b.frame);
            const properties = kind === 'camera'
                ? [
                    { id: 'position', channelId: 'position', label: '位置', value: fmtVec(object.position) },
                    // 摄像机旋转最终由注视点驱动；R 行映射到现有 lookAt 动画通道。
                    { id: 'rotation', channelId: 'lookAt', label: '旋转', value: fmtVec(object.rotation) },
                    { id: 'lookAt', channelId: 'lookAt', label: '朝向', value: fmtVec((object as Extract<SceneObject, { kind: 'camera' }>).lookAt) },
                    { id: 'fov', channelId: 'fov', label: 'FOV', value: `${Math.round((object as Extract<SceneObject, { kind: 'camera' }>).fov)}°` },
                ]
                : [
                    { id: 'position', channelId: 'position', label: '位置', value: fmtVec(object.position) },
                    { id: 'rotation', channelId: 'rotation', label: '旋转', value: fmtVec(object.rotation) },
                    { id: 'scale', channelId: 'scale', label: '缩放', value: fmtVec(('scale' in object && object.scale) ? object.scale : [1, 1, 1]) },
                    { id: 'opacity', channelId: 'opacity', label: '透明度', value: `${Math.round((object.opacity ?? 1) * 100)}%` },
                    ...(object.kind === 'character' ? [{
                        id: 'pose',
                        channelId: 'pose',
                        label: '姿势',
                        value: (() => {
                            const sampled = sampleObjectChannel(timeline, object.id, frame)?.pose ?? object.pose;
                            return POSE_PRESET_LABELS[sampled as PosePreset] ?? sampled;
                        })(),
                    }] : []),
                ];
            return {
                id: object.id,
                kind,
                label: object.name,
                color: object.labelColor ?? object.color ?? '#6e7cf0',
                object,
                dots,
                properties,
            };
        });
    }, [objects, timeline.keyframes, timeline.objectKeyframes, timeline.interpolation, frame]);

    const keyKindById = useMemo(() => {
        const map = new Map<string, 'camera' | 'object'>();
        layers.forEach((layer) => layer.dots.forEach((dot) => map.set(dot.id, layer.kind)));
        return map;
    }, [layers]);

    useEffect(() => {
        setExpanded((prev) => {
            const next = { ...prev };
            for (const layer of layers) {
                if (next[layer.id] === undefined) next[layer.id] = layer.dots.length > 0;
            }
            return next;
        });
    }, [layers]);

    useEffect(() => {
        const collectSelectedKeys = () => {
            const items: Array<{ kind: 'camera' | 'object'; keyframe: CameraKeyframe | ObjectKeyframe }> = [];
            layers.forEach((layer) => {
                layer.dots.forEach((dot) => {
                    if (!selectedRef.current.has(dot.id)) return;
                    items.push({ kind: layer.kind, keyframe: dot });
                });
            });
            return items;
        };
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
            const mod = event.ctrlKey || event.metaKey;
            const zoomIn = event.key === '+' || event.key === '=' || event.code === 'NumpadAdd';
            const zoomOut = event.key === '-' || event.key === '_' || event.code === 'NumpadSubtract';
            if (!mod && !event.altKey && (zoomIn || zoomOut)) {
                event.preventDefault();
                event.stopImmediatePropagation();
                zoomTimeline(zoomIn ? 1 : -1);
                return;
            }
            const shortcutProp: Record<string, string> = { p: 'position', s: 'scale', t: 'opacity', r: 'rotation' };
            const propId = !mod && !event.altKey ? shortcutProp[event.key.toLowerCase()] : undefined;
            if (propId && selectedObjectId && document.body.dataset.director3dControl !== '1') {
                const layer = layers.find((item) => item.id === selectedObjectId);
                const property = layer?.properties.find((item) => item.id === propId);
                if (layer && property) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    setExpanded((prev) => ({ ...prev, [layer.id]: true }));
                    setPropertyFilter((prev) => {
                        const current = prev[layer.id] ?? [];
                        const next = event.shiftKey ? [...new Set([...current, propId])] : [propId];
                        return { ...prev, [layer.id]: next };
                    });
                    setSelectedProp({ layerId: layer.id, propId });
                    return;
                }
            }
            if (mod && event.key.toLowerCase() === 'c') {
                const items = collectSelectedKeys();
                if (!items.length) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                onCopyKeyframes(items);
                return;
            }
            if (mod && event.key.toLowerCase() === 'v') {
                event.preventDefault();
                event.stopImmediatePropagation();
                onPasteKeyframes();
                return;
            }
            if (event.key !== 'Delete' && event.key !== 'Backspace') return;
            if (selectedRef.current.size === 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            const items = [...selectedRef.current]
                .map((id) => ({ id, kind: keyKindById.get(id) }))
                .filter((item): item is { id: string; kind: 'camera' | 'object' } => Boolean(item.kind));
            if (items.length) onDeleteKeyframes(items);
            setSelected(new Set());
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [keyKindById, layers, onCopyKeyframes, onDeleteKeyframes, onPasteKeyframes, selectedObjectId, zoomTimeline]);

    const beginDrag = (event: React.PointerEvent, kind: 'camera' | 'object', dot: CameraKeyframe | ObjectKeyframe) => {
        event.preventDefault();
        event.stopPropagation();
        const next = new Set(selectedRef.current);
        if (event.shiftKey) {
            if (next.has(dot.id)) next.delete(dot.id);
            else next.add(dot.id);
        } else if (!next.has(dot.id)) {
            next.clear();
            next.add(dot.id);
        }
        setSelected(next);
        const orig: Record<string, { kind: 'camera' | 'object'; frame: number }> = {};
        layers.forEach((layer) => {
            layer.dots.forEach((item) => {
                if (next.has(item.id)) orig[item.id] = { kind: layer.kind, frame: item.frame };
            });
        });
        if (!orig[dot.id]) orig[dot.id] = { kind, frame: dot.frame };
        dragRef.current = { startX: event.clientX, startFrame: dot.frame, moved: false, offset: 0, orig };
        setPreviewOffset(0);
    };

    useEffect(() => {
        const move = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag) return;
            const nf = clientXToFrame(event.clientX);
            if (Math.abs(event.clientX - drag.startX) > DRAG_PX) drag.moved = true;
            drag.offset = nf - drag.startFrame;
            setPreviewOffset(drag.offset);
        };
        const up = () => {
            const drag = dragRef.current;
            dragRef.current = null;
            setPreviewOffset(0);
            if (!drag?.moved) return;
            Object.entries(drag.orig).forEach(([id, item]) => {
                onMoveKeyframe(item.kind, id, Math.max(0, Math.min(totalFrames - 1, item.frame + drag.offset)));
            });
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    }, [onMoveKeyframe, totalFrames]);

    const playheadPct = toPct(displayFrame);
    const rulerMarks = useMemo(() => {
        const visibleSeconds = Math.max(1 / fps, viewSpan / fps);
        const targetStep = (visibleSeconds / Math.max(120, laneWidth)) * 86;
        const candidates = [1 / fps, 2 / fps, 4 / fps, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120];
        const majorStep = candidates.find((value) => value >= targetStep) ?? candidates[candidates.length - 1];
        const minorStep = Math.max(1 / fps, majorStep / (majorStep >= 1 ? 4 : 2));
        const startSeconds = viewStart / fps;
        const endSeconds = viewEnd / fps;
        const first = Math.ceil((startSeconds - 1e-6) / minorStep);
        const last = Math.floor((endSeconds + 1e-6) / minorStep);
        const marks = new Map<number, { frame: number; major: boolean; label: string }>();
        for (let index = first; index <= last; index += 1) {
            const seconds = index * minorStep;
            const markFrame = Math.round(seconds * fps);
            const majorRatio = seconds / majorStep;
            const major = Math.abs(majorRatio - Math.round(majorRatio)) < 0.001;
            marks.set(markFrame, {
                frame: markFrame,
                major,
                label: major ? formatRulerLabel(seconds, fps, majorStep) : '',
            });
        }
        return [...marks.values()];
    }, [fps, laneWidth, viewEnd, viewSpan, viewStart]);

    const diamond = (layer: LayerDef, dot: CameraKeyframe | ObjectKeyframe) => {
        const offset = selected.has(dot.id) || dragRef.current?.orig[dot.id] ? previewOffset : 0;
        const left = toPct(dot.frame + offset);
        if (left < -1 || left > 101) return null;
        const active = selected.has(dot.id) || dot.frame === displayFrame;
        return (
            <button
                key={dot.id}
                type="button"
                data-kf={dot.id}
                onPointerDown={(event) => beginDrag(event, layer.kind, dot)}
                onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); onDeleteKeyframe(layer.kind, dot.id); setSelected((prev) => { const next = new Set(prev); next.delete(dot.id); return next; }); }}
                className={`absolute top-1/2 z-20 h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-grab touch-none border ${active ? 'border-black/30 bg-cyan-300' : 'border-black/40 bg-zinc-100'}`}
                style={{ left: `${left}%` }}
                title={tUi("第 {0} 帧 · 拖动改时间 · Del 删除", dot.frame)}
            />
        );
    };

    const patchVec = (objectId: string, key: 'position' | 'rotation' | 'scale' | 'lookAt', value: Vec3, transient: boolean) => {
        onUpdateObject(objectId, { [key]: value } as Partial<SceneObject>, transient);
    };

    const laneClass = (selected: boolean) => (
        selected
            ? 'cursor-pointer bg-[#3a3a3a] text-white hover:bg-[#454545]'
            : 'cursor-pointer bg-[#2a2a2a] text-white hover:bg-[#3a3a3a]'
    );
    const workStartRawPct = toPct(workStart);
    const workEndRawPct = toPct(workEnd);
    const workStartPct = clampPct(workStartRawPct);
    const workEndPct = clampPct(workEndRawPct);
    const workWidthPct = Math.max(0, workEndPct - workStartPct);
    const areaRect = areaRef.current?.getBoundingClientRect();
    const marqueeStyle = marquee && areaRect ? {
        left: Math.min(marquee.x0, marquee.x1) - areaRect.left,
        top: Math.min(marquee.y0, marquee.y1) - areaRect.top,
        width: Math.abs(marquee.x1 - marquee.x0),
        height: Math.abs(marquee.y1 - marquee.y0),
    } : null;

    return (
        <div data-director-timeline data-collapsed={collapsed} className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex flex-col overflow-hidden border-t border-black/40 bg-[#1b1b1b] text-zinc-300" style={{ height }}>
            {!collapsed && <div
                className="absolute inset-x-0 top-0 z-50 h-1.5 cursor-ns-resize touch-none hover:bg-[#4db4ff]/40"
                onPointerDown={beginResize}
                onPointerMove={moveResize}
                onPointerUp={endResize}
                onPointerCancel={endResize}
                title={tUi("拖动调整时间轴高度")}
            />}
            <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-white/[0.06] bg-[#232323] px-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
                <button onClick={onTogglePlay} className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-100 outline-none hover:bg-white/[0.08] focus:outline-none" title={playing ? tUi("暂停 (空格)") : tUi("播放 (空格)")}>{playing ? <Pause size={13} /> : <Play size={13} />}</button>
                <button type="button" onClick={() => onJumpKeyframe(-1)} className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100" title={tUi("上一关键帧 (,)")}>‹</button>
                <button type="button" onClick={() => onJumpKeyframe(1)} className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100" title={tUi("下一关键帧 (.)")}>›</button>
                <span className="w-[88px] shrink-0 text-[11px] font-semibold tabular-nums text-[#4db4ff]">{formatTimecode(displayFrame, fps)}</span>
                <div className="mx-1 h-4 w-px bg-white/[0.08]" />
                {([['linear', '线性'], ['smooth', '平滑'], ['hold', '保持']] as const).map(([mode, label]) => (
                    <button key={mode} title={mode === 'hold' ? tUi("保持到下一关键帧") : tUi("机位在注视点周围环绕插值")} onClick={() => onChange({ interpolation: mode })} className={`h-6 shrink-0 rounded px-1.5 text-[9px] ${(timeline.interpolation ?? 'linear') === mode ? 'text-[#7ec8ff]' : 'text-zinc-500 hover:text-zinc-200'}`}>{label}</button>
                ))}
                <div className="mx-1 h-4 w-px bg-white/[0.08]" />
                <button type="button" disabled={exporting} onClick={onExportVideo} className="flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[9px] text-zinc-400 hover:text-purple-300 disabled:opacity-40" title={tUi("导出工作区域内的视频")}><Download size={11} />{exporting ? tUi("导出中") : tUi("视频")}</button>
                <button type="button" onClick={onToggleExportAbstract} className={`h-6 shrink-0 rounded px-1.5 text-[9px] ${exportAbstractCharacters ? 'text-cyan-200' : 'text-zinc-500 hover:text-zinc-200'}`} title={tUi("用胶囊人体替代精细角色，适合给视频生成做构图走位参考")}>{tUi("精简人体")}</button>
                <div className="mx-1 h-4 w-px bg-white/[0.08]" />
                <div className="flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[9px] text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-300" title={tUi("时间轴帧率")}>
                    <span>FPS</span>
                    <TimelineDropdown
                        value={String(fps)}
                        width={46}
                        menuWidth={88}
                        title={tUi("选择时间轴帧率")}
                        options={[...(![12, 15, 24, 25, 30, 48, 50, 60].includes(fps) ? [fps] : []), 12, 15, 24, 25, 30, 48, 50, 60]
                            .map((value) => ({ value: String(value), label: String(value) }))}
                        onChange={(value) => onChange({ fps: Number(value) })}
                    />
                </div>
                <div className="flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[9px] text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-300" title={tUi("时间轴总时长（秒）")}>
                    <span>{tUi("时长")}</span>
                    <TimelineDropdown
                        value={String(durationSeconds)}
                        width={54}
                        menuWidth={128}
                        title={tUi("选择或自定义时间轴时长")}
                        options={[
                            ...(!DURATION_PRESETS.includes(durationSeconds) ? [durationSeconds] : []),
                            ...DURATION_PRESETS,
                        ].map((seconds) => ({ value: String(seconds), label: `${seconds}s` }))}
                        custom={{ min: 0.5, max: 600, step: 0.5, suffix: '秒', placeholder: '秒' }}
                        onChange={(value) => {
                            const next = Number(value);
                            if (Number.isFinite(next) && next > 0) onChange({ durationSeconds: Math.max(0.5, Math.min(600, next)) });
                        }}
                    />
                </div>
                <div className="mx-1 h-4 w-px bg-white/[0.08]" />
                {onToggleAutoKeyframe && (
                    <button
                        type="button"
                        title={autoKeyframe ? tUi("自动关键帧（开）：导演/机位视角移动、摆姿、角色操控会自动打 K；走/跑/蹲记入姿势通道") : tUi("自动关键帧（关）：仅手动 K")}
                        onClick={onToggleAutoKeyframe}
                        className={`ml-0.5 flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[9px] ${autoKeyframe ? 'bg-cyan-400/15 text-cyan-200' : 'text-zinc-500 hover:text-zinc-200'}`}
                    >
                        <Diamond size={11} className={autoKeyframe ? 'fill-cyan-300 text-cyan-300' : ''} />{tUi("自动K")}</button>
                )}
                <span className="ml-auto shrink-0 text-[9px] tabular-nums text-zinc-500">{displayFrame} / {Math.max(0, totalFrames - 1)}</span>
                <div className="ml-1 flex h-6 shrink-0 items-center rounded border border-white/[0.08] bg-black/20">
                    <button type="button" onClick={() => zoomTimeline(-1)} className="grid h-5 w-5 place-items-center text-zinc-500 hover:text-zinc-100" title={tUi("缩小时间轴 (-)")}><Minus size={10} /></button>
                    <span className="w-9 text-center text-[8px] tabular-nums text-zinc-500">{Math.round(timelineZoom * 100)}%</span>
                    <button type="button" onClick={() => zoomTimeline(1)} className="grid h-5 w-5 place-items-center text-zinc-500 hover:text-zinc-100" title={tUi("放大时间轴 (+)")}><Plus size={10} /></button>
                </div>
                </div>
                {onToggleCollapsed && <button type="button" onClick={onToggleCollapsed}
                    aria-expanded={!collapsed} aria-label={collapsed ? tUi("展开时间轴") : tUi("收起时间轴")}
                    title={collapsed ? tUi("展开时间轴") : tUi("收起时间轴")}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100 focus-visible:outline focus-visible:outline-1 focus-visible:outline-cyan-300/60">
                    {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>}
            </div>

            <div ref={areaRef} style={collapsed ? { display: 'none' } : undefined} className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <div className="sticky top-0 z-30 flex border-b border-black/50 bg-[#2a2a2a]" style={{ height: RULER_H }}>
                    <div className="flex shrink-0 border-r border-black/50" style={{ width: LEFT_W }}>
                        <div className="flex items-center justify-between border-r border-black/40 px-2" style={{ width: SOURCE_W }}>
                            <span className="text-[10px] font-semibold tabular-nums text-[#4db4ff]">{formatTimecode(displayFrame, fps)}</span>
                            <span className="text-[9px] text-zinc-500">{tUi("图层")}</span>
                        </div>
                        <div className="flex items-center justify-center gap-1 text-[9px] text-zinc-500" style={{ width: PARENT_W }}>
                            <Link2 size={10} />{tUi("父级和链接")}</div>
                    </div>
                    <div className="relative min-w-0 flex-1 touch-none overflow-hidden">
                        <div className="absolute inset-x-0 top-0 cursor-ew-resize" style={{ height: RULER_H - WORK_AREA_H }} onPointerDown={beginScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={endScrub}>
                            {rulerMarks.map((mark) => (
                                <span
                                    key={mark.frame}
                                    className={`pointer-events-none absolute bottom-0 border-l ${mark.major ? 'h-[15px] border-white/35' : 'h-[7px] border-white/20'}`}
                                    style={{ left: `${toPct(mark.frame)}%` }}
                                >
                                    {mark.major && <span className="absolute -top-[5px] left-1 whitespace-nowrap text-[9px] tabular-nums text-zinc-400">{mark.label}</span>}
                                </span>
                            ))}
                        </div>
                        <div className="absolute inset-x-0 bottom-0" style={{ height: WORK_AREA_H }}>
                            <div className="absolute inset-y-0 left-0 bg-[#121212]" style={{ width: `${workStartPct}%` }} />
                            <div className="absolute inset-y-0 bg-[#4a4a4a]" style={{ left: `${workStartPct}%`, width: `${workWidthPct}%` }} />
                            <div className="absolute inset-y-0 right-0 bg-[#121212]" style={{ width: `${100 - workEndPct}%` }} />
                            <div
                                className="absolute inset-y-[2px] cursor-grab rounded-[1px] bg-[#d2d2d2] hover:bg-[#ececec]"
                                style={{ left: `${workStartPct}%`, width: `${workWidthPct}%` }}
                                onPointerDown={beginWorkArea('move')}
                                onPointerMove={moveWorkArea}
                                onPointerUp={endWorkArea}
                                onPointerCancel={endWorkArea}
                                title={tUi("工作区域")}
                            />
                            <button
                                type="button"
                                title={tUi("工作区域开始")}
                                className="absolute top-0 z-10 h-full w-1.5 -translate-x-1/2 cursor-ew-resize bg-[#4db4ff]"
                                style={{ left: `${workStartPct}%`, display: workStartRawPct >= 0 && workStartRawPct <= 100 ? undefined : 'none' }}
                                onPointerDown={beginWorkArea('start')}
                                onPointerMove={moveWorkArea}
                                onPointerUp={endWorkArea}
                                onPointerCancel={endWorkArea}
                            />
                            <button
                                type="button"
                                title={tUi("工作区域结尾")}
                                className="absolute top-0 z-10 h-full w-1.5 -translate-x-1/2 cursor-ew-resize bg-[#4db4ff]"
                                style={{ left: `${workEndPct}%`, display: workEndRawPct >= 0 && workEndRawPct <= 100 ? undefined : 'none' }}
                                onPointerDown={beginWorkArea('end')}
                                onPointerMove={moveWorkArea}
                                onPointerUp={endWorkArea}
                                onPointerCancel={endWorkArea}
                            />
                        </div>
                        <span className="pointer-events-none absolute top-0 z-20 -translate-x-1/2" style={{ left: `${playheadPct}%` }}>
                            <span className="block h-0 w-0 border-x-[6px] border-t-[9px] border-x-transparent border-t-[#4db4ff]" />
                        </span>
                    </div>
                </div>

                {layers.length === 0 && (
                    <div className="grid h-16 place-items-center text-[10px] text-zinc-600">{tUi("场景里还没有可显示的图层")}</div>
                )}

                {layers.map((layer, index) => {
                    const isSelected = layer.id === selectedObjectId;
                    const dimmed = !isSelected;
                    const open = Boolean(expanded[layer.id]);
                    const visible = layer.object?.visible !== false;
                    const hasKeys = layer.dots.length > 0;
                    const object = layer.object;
                    const clips = object ? objectClips(object, totalFrames) : [];
                    const filteredIds = propertyFilter[layer.id];
                    const visibleProperties = filteredIds?.length
                        ? layer.properties.filter((property) => filteredIds.includes(property.id))
                        : layer.properties;
                    const animationClips = object?.kind === 'character'
                        ? (timeline.characterAnimationClips ?? [])
                            .filter((clip) => clip.objectId === object.id)
                            .sort((a, b) => a.startFrame - b.startFrame)
                        : [];
                    return (
                        <div key={layer.id} data-layer-row={layer.id}>
                            <div
                                className={`flex border-b border-black/40 ${laneClass(isSelected)}`}
                                style={{ height: LAYER_H }}
                                onClick={() => {
                                    setSelectedProp(null);
                                    onSelectAnimationClip?.(null);
                                    onSelectObject?.(layer.id);
                                }}
                            >
                                <div className="flex shrink-0 border-r border-black/40" style={{ width: LEFT_W }}>
                                    <div className="flex items-center gap-1 border-r border-black/30 px-1.5" style={{ width: SOURCE_W }}>
                                        <button type="button" className="grid h-4 w-4 place-items-center text-white/80 hover:text-white" onClick={(event) => {
                                            event.stopPropagation();
                                            setExpanded((prev) => ({ ...prev, [layer.id]: !open }));
                                            if (!open) setPropertyFilter((prev) => ({ ...prev, [layer.id]: undefined }));
                                        }}>
                                            {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                                        </button>
                                        <button type="button" className="grid h-4 w-4 place-items-center text-white/80 hover:text-white" onClick={(event) => { event.stopPropagation(); onToggleVisible?.(layer.id); }} title={visible ? tUi("隐藏") : tUi("显示")}>
                                            {visible ? <Eye size={11} /> : <EyeOff size={11} />}
                                        </button>
                                        <span className="w-3 text-center text-[9px] tabular-nums text-white/70">{index + 1}</span>
                                        <LayerColorSwatch
                                            color={layer.color}
                                            onLive={(color) => onUpdateObject(layer.id, { labelColor: color } as Partial<SceneObject>, true)}
                                            onCommit={(color) => onUpdateObject(layer.id, { labelColor: color } as Partial<SceneObject>, false)}
                                        />
                                        {layer.kind === 'camera' ? <Camera size={11} className="shrink-0 text-white" /> : <UserRound size={11} className="shrink-0 text-white" />}
                                        <button type="button" className="min-w-0 flex-1 truncate text-left text-[11px] font-medium text-white" onClick={(event) => { event.stopPropagation(); setSelectedProp(null); onSelectAnimationClip?.(null); onSelectObject?.(layer.id); }}>{layer.label}</button>
                                        <Timer size={11} className={hasKeys ? 'shrink-0 text-[#4db4ff]' : 'shrink-0 text-white/45'} />
                                    </div>
                                    <div className="flex items-center justify-center px-1" style={{ width: PARENT_W }}>
                                        {object && onSetParent && (
                                            <TimelineDropdown
                                                value={object.parentId ?? ''}
                                                width={PARENT_W - 8}
                                                menuWidth={190}
                                                title={tUi("选择父级；子级会继承父级的移动、旋转和缩放")}
                                                leading={<Link2 size={10} className={object.parentId ? 'text-[#7ec8ff]' : 'text-zinc-600'} />}
                                                options={[
                                                    { value: '', label: '无' },
                                                    ...layers
                                                        .filter((candidate) => candidate.id !== layer.id && !wouldCreateParentCycle(objects, layer.id, candidate.id))
                                                        .map((candidate, candidateIndex) => ({
                                                            value: candidate.id,
                                                            label: `${candidateIndex + 1}. ${candidate.label}`,
                                                            icon: candidate.kind === 'camera' ? <Camera size={10} /> : <UserRound size={10} />,
                                                        })),
                                                ]}
                                                onChange={(parentId) => onSetParent(layer.id, parentId || null)}
                                            />
                                        )}
                                    </div>
                                </div>
                                <div
                                    className="relative min-w-0 flex-1 cursor-crosshair touch-none overflow-hidden"
                                    onPointerDown={(event) => {
                                        onSelectAnimationClip?.(null);
                                        onSelectObject?.(layer.id);
                                        beginMarquee(event);
                                    }}
                                    onPointerMove={moveMarquee}
                                    onPointerUp={endMarquee}
                                    onPointerCancel={endMarquee}
                                >
                                    {clips.map((clip) => {
                                        const live = spanLive?.id === layer.id && spanLive.clipId === clip.id ? spanLive : null;
                                        const inFrame = live?.inFrame ?? clip.inFrame;
                                        const outFrame = live?.outFrame ?? clip.outFrame;
                                        const inRawPct = toPct(inFrame);
                                        const outRawPct = toPct(outFrame);
                                        if (outRawPct < 0 || inRawPct > 100) return null;
                                        const inPct = clampPct(inRawPct);
                                        const outPct = clampPct(outRawPct);
                                        return (
                                            <div
                                                key={clip.id}
                                                data-layer-clip={clip.id}
                                                className="absolute inset-y-[7px] cursor-grab rounded-[4px] active:cursor-grabbing"
                                                style={{
                                                    background: layer.color,
                                                    opacity: isSelected ? 1 : dimmed ? 0.38 : 0.9,
                                                    filter: dimmed ? 'grayscale(0.55) brightness(0.72)' : undefined,
                                                    left: `${inPct}%`,
                                                    width: `${Math.max(1.2, outPct - inPct)}%`,
                                                }}
                                                title={tUi("拖动边缘裁剪，拖动色块移动")}
                                                onPointerDown={(event) => beginLayerSpan(event, layer, clip, clips)}
                                                onPointerMove={moveLayerSpan}
                                                onPointerUp={endLayerSpan}
                                                onPointerCancel={endLayerSpan}
                                            >
                                                <span className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize rounded-l-[3px] hover:bg-white/40" />
                                                <span className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-ew-resize rounded-r-[3px] hover:bg-white/40" />
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                            {open && object && visibleProperties.map((prop) => {
                                const channelId = prop.channelId ?? prop.id;
                                const channelOn = layer.kind === 'camera'
                                    ? isCameraChannelOn(timeline, layer.id, channelId as CameraKeyframeChannel)
                                    : isObjectChannelOn(timeline, layer.id, channelId as ObjectKeyframeChannel);
                                const propDots = layer.dots.filter((dot) => (
                                    layer.kind === 'camera'
                                        ? cameraChannelsOf(dot as CameraKeyframe).includes(channelId as CameraKeyframeChannel)
                                        : objectChannelsOf(dot as ObjectKeyframe).includes(channelId as ObjectKeyframeChannel)
                                ));
                                const propSelected = selectedProp?.layerId === layer.id && selectedProp.propId === prop.id;
                                return (
                                    <div
                                        key={prop.id}
                                        className={`flex cursor-pointer border-b border-black/30 ${propSelected ? 'bg-[#3a3a3a] text-white' : 'bg-[#242424] text-white hover:bg-[#333333]'}`}
                                        style={{ height: PROP_H }}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setSelectedProp({ layerId: layer.id, propId: prop.id });
                                            onSelectAnimationClip?.(null);
                                            onSelectObject?.(layer.id);
                                        }}
                                    >
                                        <div className="flex shrink-0 border-r border-black/40" style={{ width: LEFT_W }}>
                                            <div className="flex items-center gap-1.5 border-r border-black/30 pl-9 pr-2" style={{ width: SOURCE_W }}>
                                            <button
                                                type="button"
                                                title={channelOn ? tUi("关闭动画（删除该属性全部关键帧）") : tUi("启用动画并在当前时间打关键帧")}
                                                onClick={() => onToggleChannel(layer.id, layer.kind, channelId)}
                                                className={`grid h-4 w-4 place-items-center ${channelOn ? 'text-[#4db4ff]' : 'text-white/40 hover:text-white'}`}
                                            >
                                                <Timer size={10} />
                                            </button>
                                            <span className="w-10 shrink-0 text-[10px] text-white">{tUi(prop.label)}</span>
                                            {prop.id === 'scale' && 'scale' in object && (
                                                <button
                                                    type="button"
                                                    title={object.uniformScale !== false ? tUi("等比缩放（开）") : tUi("等比缩放（关）")}
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        const next = object.uniformScale === false;
                                                        const patch: Partial<SceneObject> = { uniformScale: next };
                                                        if (next && object.scale) {
                                                            const avg = Number((((object.scale[0] + object.scale[1] + object.scale[2]) / 3) || 1).toFixed(2));
                                                            (patch as { scale: Vec3 }).scale = [avg, avg, avg];
                                                        }
                                                        onUpdateObject(object.id, patch, false);
                                                    }}
                                                    className={`mr-0.5 grid h-4 w-4 shrink-0 place-items-center rounded ${object.uniformScale !== false ? 'text-[#7ec8ff]' : 'text-zinc-600 hover:text-zinc-300'}`}
                                                >
                                                    <Link2 size={10} />
                                                </button>
                                            )}
                                            {prop.id === 'fov' && object.kind === 'camera' ? (
                                                <span className="min-w-0 flex-1 truncate text-right text-[10px] tabular-nums text-[#7ec8ff]">
                                                    <ScrubNumber
                                                        value={object.fov}
                                                        suffix="°"
                                                        step={0.2}
                                                        onLive={(fov) => onUpdateObject(object.id, { fov } as Partial<SceneObject>, true)}
                                                        onCommit={(fov) => onUpdateObject(object.id, { fov: Math.max(10, Math.min(120, fov)) } as Partial<SceneObject>, false)}
                                                    />
                                                </span>
                                            ) : prop.id === 'opacity' ? (
                                                <span className="min-w-0 flex-1 truncate text-right text-[10px] tabular-nums text-[#7ec8ff]">
                                                    <ScrubNumber
                                                        value={(object.opacity ?? 1) * 100}
                                                        suffix="%"
                                                        step={1}
                                                        onLive={(opacity) => onUpdateObject(object.id, { opacity: Math.max(0, Math.min(100, opacity)) / 100 } as Partial<SceneObject>, true)}
                                                        onCommit={(opacity) => onUpdateObject(object.id, { opacity: Math.max(0, Math.min(100, opacity)) / 100 } as Partial<SceneObject>, false)}
                                                    />
                                                </span>
                                            ) : prop.id === 'pose' ? (
                                                <span className="min-w-0 flex-1 truncate text-right text-[10px] tabular-nums text-[#7ec8ff]">{prop.value}</span>
                                            ) : (
                                                <span className="min-w-0 flex-1">
                                                    <ScrubVec3
                                                        value={
                                                            prop.id === 'lookAt' && object.kind === 'camera' ? object.lookAt
                                                                : prop.id === 'scale' && 'scale' in object && object.scale ? object.scale
                                                                    : prop.id === 'rotation' ? object.rotation
                                                                        : object.position
                                                        }
                                                        uniform={prop.id === 'scale' && object.uniformScale !== false}
                                                        onLive={(value) => patchVec(object.id, prop.id as 'position' | 'rotation' | 'scale' | 'lookAt', value, true)}
                                                        onCommit={(value) => patchVec(object.id, prop.id as 'position' | 'rotation' | 'scale' | 'lookAt', value, false)}
                                                    />
                                                </span>
                                            )}
                                            </div>
                                            <div className="shrink-0" style={{ width: PARENT_W }} />
                                        </div>
                                        <div
                                            className="relative min-w-0 flex-1 cursor-crosshair touch-none overflow-hidden"
                                            onPointerDown={(event) => {
                                                onSelectAnimationClip?.(null);
                                                onSelectObject?.(layer.id);
                                                beginMarquee(event);
                                            }}
                                            onPointerMove={moveMarquee}
                                            onPointerUp={endMarquee}
                                            onPointerCancel={endMarquee}
                                        >
                                            {propDots.map((dot) => diamond(layer, dot))}
                                        </div>
                                    </div>
                                );
                            })}
                            {open && object?.kind === 'character' && animationClips.map((clip) => {
                                const live = animationLive?.id === clip.id ? animationLive : null;
                                const startFrame = live?.startFrame ?? clip.startFrame;
                                const durationFrames = live?.durationFrames ?? clip.durationFrames;
                                const startRawPct = toPct(startFrame);
                                const endRawPct = toPct(startFrame + durationFrames);
                                const startPct = clampPct(startRawPct);
                                const endPct = clampPct(endRawPct);
                                const nativeFrames = Math.max(1, clip.sourceDurationSeconds * fps);
                                const speed = nativeFrames / Math.max(1, durationFrames);
                                const clipSelected = selectedAnimationClipId === clip.id;
                                return (
                                    <div
                                        key={clip.id}
                                        className={`flex cursor-pointer border-b border-black/30 ${clipSelected ? 'bg-[#3a3a3a] text-white' : 'bg-[#242424] text-white hover:bg-[#333333]'}`}
                                        style={{ height: ANIMATION_H }}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setSelectedProp(null);
                                            onSelectAnimationClip?.(clip.id);
                                            onSelectObject?.(layer.id);
                                        }}
                                    >
                                        <div className="flex shrink-0 border-r border-black/40" style={{ width: LEFT_W }}>
                                            <div className="flex min-w-0 items-center gap-1.5 border-r border-black/30 pl-9 pr-2" style={{ width: SOURCE_W }}>
                                                <Clapperboard size={11} className="shrink-0 text-[#a79cff]" />
                                                <span className="shrink-0 text-[9px] text-zinc-500">{tUi("动画")}</span>
                                                <span className="min-w-0 flex-1 truncate text-[10px] font-medium text-zinc-100" title={clip.name}>{clip.name}</span>
                                                <span className="flex shrink-0 items-center gap-0.5 rounded bg-[#7164d8]/20 px-1 py-0.5 text-[8px] text-[#bdb5ff]">
                                                    {clip.mode === 'loop' ? <Repeat2 size={8} /> : <Play size={8} />}
                                                    {clip.mode === 'loop' ? tUi("循环") : tUi("单次")}
                                                </span>
                                            </div>
                                            <div className="shrink-0" style={{ width: PARENT_W }} />
                                        </div>
                                        <div className="relative min-w-0 flex-1 overflow-hidden bg-[#1d1d22]">
                                            {endRawPct >= 0 && startRawPct <= 100 && (
                                                <div
                                                    className="absolute inset-y-[4px] z-10 cursor-grab select-none overflow-hidden rounded-[3px] border border-[#b8b0ff]/45 bg-[#7367d8] shadow-[0_1px_5px_rgba(0,0,0,0.35)] active:cursor-grabbing"
                                                    style={{ left: `${startPct}%`, width: `${Math.max(1.4, endPct - startPct)}%` }}
                                                    title={tUi("{0} · {1} · {2}×\n拖动片段移动；拖动两端改变动画速度；右键删除", clip.name, clip.mode === 'loop' ? '循环播放' : '单次播放', speed.toFixed(2))}
                                                    onPointerDown={(event) => beginAnimationDrag(event, clip, 'move')}
                                                    onPointerMove={moveAnimationDrag}
                                                    onPointerUp={endAnimationDrag}
                                                    onPointerCancel={endAnimationDrag}
                                                    onContextMenu={(event) => {
                                                        event.preventDefault();
                                                        event.stopPropagation();
                                                        onDeleteAnimationClip?.(clip.id);
                                                    }}
                                                >
                                                    <span
                                                        className="absolute inset-y-0 left-0 z-20 w-2 cursor-ew-resize border-l-2 border-[#ddd9ff] bg-white/5 hover:bg-white/25"
                                                        onPointerDown={(event) => beginAnimationDrag(event, clip, 'start')}
                                                        onPointerMove={moveAnimationDrag}
                                                        onPointerUp={endAnimationDrag}
                                                        onPointerCancel={endAnimationDrag}
                                                    />
                                                    <span className="pointer-events-none absolute inset-x-2 top-0 flex h-full min-w-0 items-center gap-1 px-1 text-[9px] text-white">
                                                        <span className="min-w-0 flex-1 truncate font-medium">{clip.name}</span>
                                                        <span className="shrink-0 tabular-nums text-white/75">{speed.toFixed(2)}×</span>
                                                    </span>
                                                    <span
                                                        className="absolute inset-y-0 right-0 z-20 w-2 cursor-ew-resize border-r-2 border-[#ddd9ff] bg-white/5 hover:bg-white/25"
                                                        onPointerDown={(event) => beginAnimationDrag(event, clip, 'end')}
                                                        onPointerMove={moveAnimationDrag}
                                                        onPointerUp={endAnimationDrag}
                                                        onPointerCancel={endAnimationDrag}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    );
                })}

                <div
                    className="min-h-12 flex-1"
                    onPointerDown={() => { onSelectAnimationClip?.(null); onSelectObject?.(null); }}
                />

                <div
                    className="pointer-events-none absolute z-[12] overflow-hidden"
                    style={{ left: LEFT_W, right: 0, top: RULER_H, bottom: 0 }}
                >
                    <div className="absolute inset-y-0 left-0 bg-[#0a0a0a]/72" style={{ width: `${workStartPct}%` }} />
                    <div
                        className="absolute inset-y-0 bg-white/[0.06]"
                        style={{ left: `${workStartPct}%`, width: `${workWidthPct}%` }}
                    />
                    <div className="absolute inset-y-0 right-0 bg-[#0a0a0a]/72" style={{ width: `${100 - workEndPct}%` }} />
                </div>
                <div className="pointer-events-none absolute z-40 w-px bg-[#4db4ff]" style={{ left: `calc(${LEFT_W}px + (100% - ${LEFT_W}px) * ${playheadPct / 100})`, top: RULER_H, bottom: 0 }} />
                {marqueeStyle && (
                    <div className="pointer-events-none absolute z-50 border border-white/80 bg-white/[0.08]" style={marqueeStyle} />
                )}
            </div>
        </div>
    );
});

TimelineBar.displayName = 'TimelineBar';
