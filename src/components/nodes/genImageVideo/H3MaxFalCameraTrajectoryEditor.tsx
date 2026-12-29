import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasNode } from '../../../types';
import { GenNodePortalDropdownMenu } from '../../UI/GenNodePortalDropdownMenu';
import { SlidingSegmentedRow } from '../../UI/SlidingSegmentedRow';
import { H3MaxFalCameraOrbitScene } from './H3MaxFalCameraOrbitScene';
import {
    AZIMUTH_ANCHORS,
    ELEVATION_ANCHORS,
    ZOOM_ANCHORS,
    azimuthDelta,
    azimuthDialRange,
    dialAngleFromPointer,
    dialPoint,
    isPinnedKeyframe,
    nearestAnchor,
    nearestKeyframeIndex,
    timeStepOf,
    turnsBadge,
} from '../../../utils/falCameraMotionLib';
import {
    MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY,
    MINIMAX_H3_MAX_FAL_CAMERA_MAX_KEYFRAMES,
    MINIMAX_H3_MAX_FAL_CAMERA_MIN_KEYFRAMES,
    MINIMAX_H3_MAX_FAL_CAMERA_PRESETS,
    MINIMAX_H3_MAX_FAL_CAMERA_RANGES,
    MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY,
    applyMiniMaxH3MaxFalCameraPreset,
    interpolateMiniMaxH3MaxFalCameraPose,
    normalizeMiniMaxH3MaxFalCameraTrajectory,
    resampleMiniMaxH3MaxFalCameraTrajectory,
    resolveMiniMaxH3MaxFalCameraDistanceRange,
    resolveMiniMaxH3MaxFalCameraHoldEnd,
    resolveMiniMaxH3MaxFalCameraPresetId,
    resolveMiniMaxH3MaxFalCameraTrajectory,
    resolveMiniMaxH3MaxFalDuration,
    sanitizeMiniMaxH3MaxFalCameraTrajectory,
    upsertMiniMaxH3MaxFalCameraKeyframe,
    type MiniMaxH3MaxFalCameraKeyframe,
} from '../../../utils/minimaxH3MaxFal';
import { saveModelSettings, type ModelSettings } from '../../../utils/modelSettingsMemory';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type Props = {
    nodeId: string;
    isDark: boolean;
    settings: Record<string, unknown>;
    currentModel: string;
    sourceImage?: string | null;
    activeDropdown: { nodeId: string; type: string } | null;
    setActiveDropdown: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
    updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
};

function commitTrajectory(
    nodeId: string,
    settings: Record<string, unknown>,
    currentModel: string,
    frames: MiniMaxH3MaxFalCameraKeyframe[],
    updateNode: Props['updateNode'],
) {
    const next = sanitizeMiniMaxH3MaxFalCameraTrajectory(frames);
    updateNode(nodeId, {
        settings: {
            ...settings,
            [MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY]: next,
        } as CanvasNode['settings'],
    });
    saveModelSettings(currentModel, {
        h3MaxFalCameraTrajectory: next,
    } as ModelSettings);
    return next;
}

function formatClock(seconds: number): string {
    const safe = Math.max(0, seconds);
    const m = Math.floor(safe / 60);
    const s = safe - m * 60;
    return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

const ZOOM_DISTANCE: Record<string, number> = {
    '0': 2,
    '5': 1,
    '10': 0.35,
};

const AZIMUTH_ZH: Record<string, string> = {
    Front: '正面',
    'Front R': '右前',
    Right: '右侧',
    'Back R': '右后',
    Back: '背面',
    'Back L': '左后',
    Left: '左侧',
    'Front L': '左前',
};

const ELEVATION_ZH: Record<number, string> = {
    [-30]: '低角',
    0: '平视',
    30: '抬高',
    60: '俯视',
    90: '顶视',
};

function turnsLabel(azimuth: number): string | null {
    const badge = turnsBadge(azimuth);
    if (!badge) return null;
    return badge.replace(' turns', ' 圈').replace(' turn', ' 圈');
}

function AzimuthDial({
    value,
    isDark,
    onChange,
}: {
    value: number;
    isDark: boolean;
    onChange: (next: number) => void;
}) {
    useUiLanguage();
    const wrap = ((value % 360) + 360) % 360;
    const [hx, hy] = dialPoint(wrap, 30);
    const [sx, sy] = dialPoint(0, 30);
    const largeArc = wrap > 180 ? 1 : 0;
    const stroke = isDark ? '#f4f4f5' : '#52525b';
    const track = isDark ? 'rgba(255,255,255,0.18)' : 'rgba(24,24,27,0.16)';
    return (
        <div className="flex flex-col items-center gap-1">
            <button
                type="button"
                className="relative h-[76px] w-[76px] shrink-0"
                onPointerDown={(e) => {
                    e.stopPropagation();
                    const el = e.currentTarget;
                    let current = value;
                    const move = (ev: PointerEvent) => {
                        const theta = dialAngleFromPointer(ev.clientX, ev.clientY, el.getBoundingClientRect());
                        current = Number(
                            (current + azimuthDelta(((current % 360) + 360) % 360, theta)).toFixed(2),
                        );
                        onChange(current);
                    };
                    const up = () => {
                        window.removeEventListener('pointermove', move);
                        window.removeEventListener('pointerup', up);
                    };
                    window.addEventListener('pointermove', move);
                    window.addEventListener('pointerup', up);
                    move(e.nativeEvent);
                }}
            >
                <svg viewBox="0 0 76 76" className="h-full w-full">
                    <circle cx="38" cy="38" r="30" fill="none" stroke={track} strokeWidth="2.5" />
                    {AZIMUTH_ANCHORS.map((anchor) => {
                        const [x1, y1] = dialPoint(anchor.value, 25);
                        const [x2, y2] = dialPoint(anchor.value, 29);
                        return (
                            <line
                                key={anchor.value}
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={anchor.value === 0 ? stroke : track}
                                strokeWidth={anchor.value === 0 ? 2.2 : 1.2}
                            />
                        );
                    })}
                    {wrap > 0.5 && (
                        <path
                            d={`M ${sx} ${sy} A 30 30 0 ${largeArc} 1 ${hx} ${hy}`}
                            fill="none"
                            stroke={stroke}
                            strokeWidth="2.5"
                            strokeLinecap="round"
                        />
                    )}
                    <circle cx="38" cy="38" r="3" fill={stroke} />
                    <circle cx={hx} cy={hy} r="4" fill={isDark ? '#f4f4f5' : '#3f3f46'} />
                </svg>
            </button>
            <span className={`text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                {AZIMUTH_ZH[nearestAnchor(value, AZIMUTH_ANCHORS, true).short] || tUi("正面")}
            </span>
        </div>
    );
}

export function H3MaxFalCameraTrajectoryEditor({
    nodeId,
    isDark,
    settings,
    currentModel,
    sourceImage,
    activeDropdown,
    setActiveDropdown,
    updateNode,
}: Props) {
    useUiLanguage();
    const durationSec = resolveMiniMaxH3MaxFalDuration(String(settings.duration || '5s'));
    const frames = useMemo(
        () => resolveMiniMaxH3MaxFalCameraTrajectory(settings),
        [settings[MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY]],
    );
    const presetId = resolveMiniMaxH3MaxFalCameraPresetId(frames, durationSec);
    const open =
        activeDropdown?.nodeId === nodeId && activeDropdown?.type === 'h3-max-fal-camera';
    const buttonRef = useRef<HTMLButtonElement>(null);
    const frameBtnRef = useRef<HTMLButtonElement>(null);
    const maxDistRef = useRef(2);
    const [baseline, setBaseline] = useState<MiniMaxH3MaxFalCameraKeyframe[] | null>(null);
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [playhead, setPlayhead] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [frameOpen, setFrameOpen] = useState(false);
    const playRef = useRef<number | null>(null);
    const playheadRef = useRef(0);
    playheadRef.current = playhead;

    const distanceRange = resolveMiniMaxH3MaxFalCameraDistanceRange(frames, maxDistRef.current);
    maxDistRef.current = distanceRange.max;
    const holdEnd = resolveMiniMaxH3MaxFalCameraHoldEnd(durationSec);
    const displayPose = useMemo(
        () => interpolateMiniMaxH3MaxFalCameraPose(frames, playhead),
        [frames, playhead],
    );
    const hitIndex = nearestKeyframeIndex(frames, playhead, MINIMAX_H3_MAX_FAL_CAMERA_RANGES.time);
    const azRange = azimuthDialRange(MINIMAX_H3_MAX_FAL_CAMERA_RANGES.azimuth);
    const turns = turnsLabel(displayPose.azimuth);
    const zoneLabel =
        hitIndex === 0
            ? '片头保持到第 1 帧'
            : hitIndex === frames.length - 1
              ? '末尾保持到结束'
              : hitIndex >= 0
                ? `关键帧 ${hitIndex + 1}：拖相机改这一帧`
                : '拖相机可在此刻插入关键帧';

    useEffect(() => {
        setSelectedIndex((i) => Math.max(0, Math.min(frames.length - 1, i)));
    }, [frames.length]);

    useEffect(() => {
        if (!open) {
            setFrameOpen(false);
            setPlaying(false);
            setBaseline(null);
            return;
        }
        const next = normalizeMiniMaxH3MaxFalCameraTrajectory(
            settings[MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY],
            durationSec,
        );
        const raw = settings[MINIMAX_H3_MAX_FAL_CAMERA_TRAJECTORY_KEY];
        const same =
            Array.isArray(raw) &&
            raw.length === next.length &&
            next.every((frame, i) => {
                const item = raw[i] as MiniMaxH3MaxFalCameraKeyframe;
                return (
                    item &&
                    Math.abs(item.time - frame.time) < 1e-6 &&
                    item.azimuth === frame.azimuth &&
                    item.elevation === frame.elevation &&
                    item.distance === frame.distance
                );
            });
        if (!same) commitTrajectory(nodeId, settings, currentModel, next, updateNode);
        setBaseline((prev) => prev ?? next.map((frame) => ({ ...frame })));
    }, [open, durationSec]);

    useEffect(() => {
        if (!playing) return undefined;
        const started = performance.now();
        const startT = playheadRef.current;
        const tick = (now: number) => {
            const next = Math.min(1, startT + (now - started) / 1000 / durationSec);
            playheadRef.current = next;
            setPlayhead(next);
            if (next >= 1) {
                setPlaying(false);
                return;
            }
            playRef.current = requestAnimationFrame(tick);
        };
        playRef.current = requestAnimationFrame(tick);
        return () => {
            if (playRef.current != null) cancelAnimationFrame(playRef.current);
        };
    }, [playing, durationSec]);

    const writeFrames = (next: MiniMaxH3MaxFalCameraKeyframe[], index = selectedIndex) => {
        const committed = commitTrajectory(nodeId, settings, currentModel, next, updateNode);
        setSelectedIndex(Math.max(0, Math.min(committed.length - 1, index)));
        return committed;
    };

    const upsertAtPlayhead = (patch: Partial<Omit<MiniMaxH3MaxFalCameraKeyframe, 'time'>>) => {
        setPlaying(false);
        const { frames: next, index } = upsertMiniMaxH3MaxFalCameraKeyframe(
            frames,
            playhead,
            patch,
            durationSec,
        );
        writeFrames(next, index);
    };

    const applyPreset = (id: string) => {
        const next = applyMiniMaxH3MaxFalCameraPreset(id, durationSec, frames);
        writeFrames(next, 0);
        setPlayhead(0);
        setPlaying(false);
    };

    const presetLabel =
        MINIMAX_H3_MAX_FAL_CAMERA_PRESETS.find((preset) => preset.id === presetId)?.label ||
        `${frames.length}K`;

    return (
        <div className="relative" data-gen-dropdown-type="h3-max-fal-camera">
            <button
                ref={buttonRef}
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    setActiveDropdown(open ? null : { nodeId, type: 'h3-max-fal-camera' });
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${
                    isDark
                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                        : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                }`}
                title={tUi("Fal 相机运动：拖相机打关键帧，最后 1 秒保持末帧")}
            >
                {tUi("机位: {0}", presetLabel)}
            </button>
            <GenNodePortalDropdownMenu
                open={open}
                anchorRef={buttonRef}
                isDark={isDark}
                menuWidth={560}
                maxHeight={680}
                placement="auto"
                align="center"
                className={`p-3 ${isDark ? '!bg-[#2a2a2a]' : '!bg-zinc-200'}`}
                onWheel={(e) => e.stopPropagation()}
            >
                <div className="mb-2 flex items-center gap-2">
                    <div className={`text-[12px] font-medium ${isDark ? 'text-white' : 'text-zinc-800'}`}>
                        {tUi("相机运动")}</div>
                    <button
                        type="button"
                        className={`ml-auto rounded-full border px-2 py-0.5 text-[10px] ${
                            isDark
                                ? 'border-white/20 text-zinc-200 hover:bg-white/5'
                                : 'border-zinc-400 text-zinc-700 hover:bg-zinc-300'
                        }`}
                        onClick={() => {
                            const restored = normalizeMiniMaxH3MaxFalCameraTrajectory(
                                MINIMAX_H3_MAX_FAL_CAMERA_DEFAULT_TRAJECTORY,
                                durationSec,
                            );
                            writeFrames(restored, 0);
                            setBaseline(restored.map((frame) => ({ ...frame })));
                            setPlayhead(0);
                            setPlaying(false);
                        }}
                    >
                        {tUi("重置")}</button>
                </div>
                <SlidingSegmentedRow
                    isDark={isDark}
                    tone="gen"
                    size="sm"
                    wheel
                    ariaLabel={tUi("机位预设")}
                    className="mb-2"
                    options={MINIMAX_H3_MAX_FAL_CAMERA_PRESETS.map((preset) => ({
                        value: preset.id,
                        label: preset.label.replace('一圈', '圈').replace('位右旋', '旋'),
                    }))}
                    value={presetId || ''}
                    onChange={applyPreset}
                />
                <H3MaxFalCameraOrbitScene
                    frames={frames}
                    selectedIndex={selectedIndex}
                    displayPose={displayPose}
                    distanceRange={distanceRange}
                    sourceImage={sourceImage || undefined}
                    isDark={isDark}
                    onSelectIndex={(i) => {
                        setSelectedIndex(i);
                        setPlayhead(frames[i]?.time ?? 0);
                        setPlaying(false);
                    }}
                    onUpsertPose={upsertAtPlayhead}
                />
                <p className={`mt-1.5 text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                    {tUi("拖相机改机位 · 滚轮调距离 · 拖背景环视 / 缩放")}</p>
                <div className="mt-2 flex items-center gap-2">
                    <span className={`min-w-0 flex-1 truncate text-[10px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                        {tUi(zoneLabel)}
                    </span>
                    <div className="relative shrink-0">
                        <button
                            ref={frameBtnRef}
                            type="button"
                            data-gen-dropdown-type="h3-max-fal-camera-frames"
                            className={`node-dropdown-button flex items-center gap-1 px-2 py-1 rounded text-[10px] border ${
                                isDark
                                    ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                                    : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                            }`}
                            onClick={(e) => {
                                e.stopPropagation();
                                setFrameOpen((v) => !v);
                            }}
                            onMouseDown={(e) => e.stopPropagation()}
                        >
                            {frames.length}{tUi(" 帧")}</button>
                        <GenNodePortalDropdownMenu
                            open={frameOpen}
                            anchorRef={frameBtnRef}
                            isDark={isDark}
                            minWidth={88}
                            maxHeight={256}
                            placement="auto"
                            className={isDark ? '' : '!bg-zinc-200'}
                        >
                            {Array.from(
                                {
                                    length:
                                        MINIMAX_H3_MAX_FAL_CAMERA_MAX_KEYFRAMES -
                                        MINIMAX_H3_MAX_FAL_CAMERA_MIN_KEYFRAMES +
                                        1,
                                },
                                (_, i) => MINIMAX_H3_MAX_FAL_CAMERA_MIN_KEYFRAMES + i,
                            ).map((n) => (
                                <button
                                    key={n}
                                    type="button"
                                    onClick={() => {
                                        const next = resampleMiniMaxH3MaxFalCameraTrajectory(
                                            frames,
                                            n,
                                            durationSec,
                                        );
                                        writeFrames(next, 0);
                                        setPlayhead(0);
                                        setPlaying(false);
                                        setFrameOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left transition-colors ${
                                        isDark
                                            ? 'hover:bg-zinc-800 text-zinc-300'
                                            : 'hover:bg-zinc-300 text-zinc-700'
                                    } ${
                                        n === frames.length
                                            ? isDark
                                                ? 'bg-zinc-800'
                                                : 'bg-zinc-300'
                                            : ''
                                    }`}
                                >
                                    <span className="text-xs font-medium whitespace-nowrap leading-none">
                                        {n}{tUi(" 帧")}</span>
                                </button>
                            ))}
                        </GenNodePortalDropdownMenu>
                    </div>
                    <button
                        type="button"
                        disabled={
                            frames.length <= MINIMAX_H3_MAX_FAL_CAMERA_MIN_KEYFRAMES ||
                            isPinnedKeyframe(selectedIndex, frames.length)
                        }
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                            frames.length <= MINIMAX_H3_MAX_FAL_CAMERA_MIN_KEYFRAMES ||
                            isPinnedKeyframe(selectedIndex, frames.length)
                                ? 'opacity-30'
                                : isDark
                                  ? 'text-zinc-300 hover:bg-white/10'
                                  : 'text-zinc-600 hover:bg-zinc-100'
                        }`}
                        onClick={() => {
                            const next = frames.filter((_, i) => i !== selectedIndex);
                            writeFrames(next, Math.max(0, selectedIndex - 1));
                        }}
                    >
                        {tUi("删除")}</button>
                </div>
                <div className="mt-1.5">
                    <div
                        className="relative h-10 cursor-pointer"
                        onPointerDown={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const t = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                            setPlayhead(t);
                            setPlaying(false);
                            const nearest = nearestKeyframeIndex(
                                frames,
                                t,
                                MINIMAX_H3_MAX_FAL_CAMERA_RANGES.time,
                            );
                            if (nearest >= 0) setSelectedIndex(nearest);
                        }}
                    >
                        <div
                            className={`absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full ${
                                isDark ? 'bg-white/10' : 'bg-zinc-200'
                            }`}
                        />
                        <div
                            className={`absolute top-1/2 h-1 -translate-y-1/2 rounded-full ${
                                isDark ? 'bg-white/25' : 'bg-zinc-400/70'
                            }`}
                            style={{
                                left: `${frames[0].time * 100}%`,
                                width: `${Math.max(0, (frames[frames.length - 1].time - frames[0].time) * 100)}%`,
                            }}
                        />
                        {frames.map((frame, i) => {
                            const pinned = isPinnedKeyframe(i, frames.length);
                            return (
                                <button
                                    key={`${frame.time}-${i}`}
                                    type="button"
                                    className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rotate-45 ${
                                        i === selectedIndex
                                            ? isDark
                                                ? 'bg-white'
                                                : 'bg-zinc-700'
                                            : isDark
                                              ? 'bg-zinc-500'
                                              : 'bg-zinc-400'
                                    }`}
                                    style={{ left: `${frame.time * 100}%` }}
                                    onPointerDown={(e) => {
                                        e.stopPropagation();
                                        setSelectedIndex(i);
                                        setPlayhead(frame.time);
                                        setPlaying(false);
                                        if (pinned) return;
                                        const track = e.currentTarget.parentElement;
                                        if (!track) return;
                                        const move = (ev: PointerEvent) => {
                                            const rect = track.getBoundingClientRect();
                                            const raw = (ev.clientX - rect.left) / rect.width;
                                            const step = timeStepOf(MINIMAX_H3_MAX_FAL_CAMERA_RANGES.time);
                                            const lo = frames[i - 1].time + step;
                                            const hi = frames[i + 1].time - step;
                                            const nextTime = Number(
                                                Math.max(lo, Math.min(hi, raw)).toFixed(4),
                                            );
                                            const next = frames.map((item, idx) =>
                                                idx === i ? { ...item, time: nextTime } : item,
                                            );
                                            writeFrames(next, i);
                                            setPlayhead(nextTime);
                                        };
                                        const up = () => {
                                            window.removeEventListener('pointermove', move);
                                            window.removeEventListener('pointerup', up);
                                        };
                                        window.addEventListener('pointermove', move);
                                        window.addEventListener('pointerup', up);
                                    }}
                                />
                            );
                        })}
                        <span
                            className={`pointer-events-none absolute top-1/2 h-4 w-px -translate-x-1/2 -translate-y-1/2 ${
                                isDark ? 'bg-white' : 'bg-zinc-700'
                            }`}
                            style={{ left: `${playhead * 100}%` }}
                        />
                    </div>
                    <div className={`flex justify-between text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        <span>0:00</span>
                        <span>{formatClock(durationSec)}</span>
                    </div>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                    <button
                        type="button"
                        className={`rounded-full px-2.5 py-1 text-[11px] ${
                            isDark ? 'bg-white/10 text-white' : 'bg-zinc-100 text-zinc-800'
                        }`}
                        onClick={() => {
                            if (playhead >= 1) setPlayhead(0);
                            setPlaying((v) => !v);
                        }}
                    >
                        {playing ? tUi("暂停") : tUi("播放")}
                    </button>
                    <span className={`text-[10px] tabular-nums ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                        {formatClock(playhead * durationSec)} / {formatClock(durationSec)}
                    </span>
                    <span className={`ml-auto text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {tUi("可用至 ")}{holdEnd.toFixed(2)}
                    </span>
                </div>
                <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
                    <AzimuthDial
                        value={displayPose.azimuth}
                        isDark={isDark}
                        onChange={(azimuth) => upsertAtPlayhead({ azimuth })}
                    />
                    <div className="space-y-2">
                        <label className={`flex items-center gap-2 text-[10px] ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                            <span className="w-10 shrink-0">{tUi("方位")}</span>
                            <input
                                type="range"
                                min={azRange.min}
                                max={azRange.max}
                                step={azRange.step}
                                value={Math.max(azRange.min, Math.min(azRange.max, displayPose.azimuth))}
                                className={`min-w-0 flex-1 ${isDark ? 'accent-zinc-200' : 'accent-zinc-500'}`}
                                onChange={(e) => upsertAtPlayhead({ azimuth: Number(e.target.value) })}
                            />
                            <span className="w-12 text-right tabular-nums">{Math.round(displayPose.azimuth)}°</span>
                        </label>
                        {turns && (
                            <div className={`-mt-1 text-right text-[9px] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                {turns}
                            </div>
                        )}
                        <div className={`flex justify-end gap-1 text-[9px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                            {ELEVATION_ANCHORS.map((anchor) => (
                                <button
                                    key={anchor.value}
                                    type="button"
                                    className={`rounded px-1 ${
                                        isDark ? 'hover:bg-white/10 hover:text-white' : 'hover:bg-zinc-300 hover:text-zinc-800'
                                    }`}
                                    onClick={() => upsertAtPlayhead({ elevation: anchor.value })}
                                >
                                    {ELEVATION_ZH[anchor.value] || anchor.short}
                                </button>
                            ))}
                        </div>
                        <label className={`flex items-center gap-2 text-[10px] ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                            <span className="w-10 shrink-0">{tUi("仰角")}</span>
                            <input
                                type="range"
                                min={-90}
                                max={90}
                                step={1}
                                value={displayPose.elevation}
                                className={`min-w-0 flex-1 ${isDark ? 'accent-zinc-200' : 'accent-zinc-500'}`}
                                onChange={(e) => upsertAtPlayhead({ elevation: Number(e.target.value) })}
                            />
                            <span className="w-12 text-right tabular-nums">{Math.round(displayPose.elevation)}°</span>
                        </label>
                        <label className={`flex items-center gap-2 text-[10px] ${isDark ? 'text-zinc-300' : 'text-zinc-600'}`}>
                            <span className="w-10 shrink-0">{tUi("缩放")}</span>
                            <input
                                type="range"
                                min={distanceRange.min}
                                max={distanceRange.max}
                                step={distanceRange.step}
                                value={Math.max(
                                    distanceRange.min,
                                    Math.min(distanceRange.max, displayPose.distance),
                                )}
                                className={`min-w-0 flex-1 ${isDark ? 'accent-zinc-200' : 'accent-zinc-500'}`}
                                onChange={(e) => upsertAtPlayhead({ distance: Number(e.target.value) })}
                            />
                            <span className="w-12 text-right tabular-nums">{displayPose.distance.toFixed(2)}</span>
                        </label>
                        <div className="flex justify-end gap-1">
                            {ZOOM_ANCHORS.map((anchor) => (
                                <button
                                    key={anchor.value}
                                    type="button"
                                    className={`rounded px-1.5 py-0.5 text-[9px] ${
                                        isDark
                                            ? 'text-zinc-400 hover:bg-white/10 hover:text-white'
                                            : 'text-zinc-500 hover:bg-zinc-300 hover:text-zinc-800'
                                    }`}
                                    onClick={() =>
                                        upsertAtPlayhead({
                                            distance: ZOOM_DISTANCE[String(anchor.value)] ?? 1,
                                        })
                                    }
                                >
                                    {anchor.short === 'Wide' ? tUi("广") : anchor.short === 'Medium' ? tUi("中") : tUi("近")}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </GenNodePortalDropdownMenu>
        </div>
    );
}
