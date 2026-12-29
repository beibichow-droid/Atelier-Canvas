import React, { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { PLAN_VIEW, type PlanViewMarker } from '../planViewTheme';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type PlanViewSnapshot = {
    zoom: number;
    markers: PlanViewMarker[];
};

export type PlanGroundPoint = { x: number; z: number };

interface PlanViewOverlayProps {
    enabled: boolean;
    getSnapshot: () => PlanViewSnapshot;
    screenToGround: (clientX: number, clientY: number) => PlanGroundPoint | null;
    onSelect: (id: string) => void;
    onCameraMove: (id: string, ground: PlanGroundPoint, transient: boolean) => void;
    onCameraLook: (id: string, ground: PlanGroundPoint, transient: boolean) => void;
    onCameraFov: (id: string, fov: number, transient: boolean) => void;
}

const CAMERA_LENS = 'M 5 -4.9 L 13.2 -9 A 1.8 1.8 0 0 1 15.8 -7.4 V 7.4 A 1.8 1.8 0 0 1 13.2 9 L 5 4.9 Z';
const CAMERA_BODY = 'M -10 -8 H 3 A 3 3 0 0 1 6 -5 V 5 A 3 3 0 0 1 3 8 H -10 A 3 3 0 0 1 -13 5 V -5 A 3 3 0 0 1 -10 -8 Z';

const fovGeometry = (fovDeg: number, radius: number) => {
    const half = (fovDeg * Math.PI) / 360;
    const left = { x: -Math.sin(half) * radius, y: -Math.cos(half) * radius };
    const right = { x: Math.sin(half) * radius, y: -Math.cos(half) * radius };
    const large = fovDeg > 180 ? 1 : 0;
    return {
        left,
        right,
        path: `M 0 0 L ${left.x} ${left.y} A ${radius} ${radius} 0 ${large} 1 ${right.x} ${right.y} Z`,
    };
};

const handleAlong = (point: { x: number; y: number }, distance: number) => {
    const length = Math.hypot(point.x, point.y);
    const scale = length > 1e-4 ? distance / length : 0;
    return {
        x: point.x * scale,
        y: point.y * scale,
        angle: Math.atan2(point.y, point.x) * (180 / Math.PI),
    };
};

const labelWidthFor = (text: string) => {
    let width = 20;
    for (const char of text) width += /[\u4e00-\u9fff]/.test(char) ? 11 : 6.5;
    return Math.max(56, Math.min(168, Math.ceil(width)));
};

const DirectionArrow = ({
    color,
    selected,
    interactive,
    onPointerDown,
}: {
    color: string;
    selected: boolean;
    interactive?: boolean;
    onPointerDown?: (event: React.PointerEvent) => void;
}) => {
    useUiLanguage();
    const size = PLAN_VIEW.marker.direction.size;
    const y = PLAN_VIEW.marker.direction.y;
    const outer = size + 1.45;
    return (
        <g
            className="plan-view-marker-rotator"
            opacity={selected ? 1 : 0.34}
            style={{ cursor: interactive ? 'grab' : undefined }}
            onPointerDown={interactive ? onPointerDown : undefined}
        >
            <path d={`M 0 ${y - outer - 6} L ${-outer - 8} ${y + 8} L ${outer + 8} ${y + 8} Z`} fill="transparent" pointerEvents={interactive ? 'auto' : 'none'} />
            <path d={`M 0 ${y - outer} L ${-outer} ${y} L ${outer} ${y} Z`} fill={PLAN_VIEW.color.active} opacity={selected ? 1 : 0} />
            <path d={`M 0 ${y - size} L ${-size} ${y} L ${size} ${y} Z`} fill={color} />
        </g>
    );
};

const FovHandle = ({
    color,
    geometry,
    onPointerDown,
}: {
    color: string;
    geometry: { x: number; y: number; angle: number };
    onPointerDown: (event: React.PointerEvent) => void;
}) => {
    useUiLanguage();
    const { handleWidth, handleHeight, hitWidth, hitHeight } = PLAN_VIEW.marker.camera;
    return (
        <g transform={`translate(${geometry.x} ${geometry.y}) rotate(${geometry.angle})`} style={{ cursor: 'ew-resize' }} onPointerDown={onPointerDown}>
            <rect x={-hitWidth / 2} y={-hitHeight / 2} width={hitWidth} height={hitHeight} rx={hitHeight / 2} fill="transparent" />
            <rect
                x={-handleWidth / 2}
                y={-handleHeight / 2}
                width={handleWidth}
                height={handleHeight}
                rx={handleHeight / 2}
                fill={color}
                stroke="rgba(8,10,12,0.78)"
                strokeWidth={1}
                style={{ filter: PLAN_VIEW.shadow.marker }}
            />
            <line x1={-handleWidth / 2 + 4} y1={0} x2={handleWidth / 2 - 4} y2={0} stroke="rgba(8,10,12,0.78)" strokeWidth={1.2} strokeLinecap="round" />
        </g>
    );
};

const CameraMarker = ({
    marker,
    liveFov,
    onSelect,
    onMove,
    onRotate,
    onFov,
}: {
    marker: PlanViewMarker;
    liveFov?: number;
    onSelect: () => void;
    onMove: (event: React.PointerEvent) => void;
    onRotate: (event: React.PointerEvent) => void;
    onFov: (event: React.PointerEvent) => void;
}) => {
    useUiLanguage();
    const fov = liveFov ?? marker.fov ?? 35;
    const selected = marker.selected;
    const nameLabel = marker.name.trim() || '机位';
    const nameWidth = labelWidthFor(nameLabel);
    const color = selected ? PLAN_VIEW.color.active : marker.color;
    const outline = selected ? PLAN_VIEW.color.active : 'rgba(8,10,12,0.78)';
    const radius = selected ? PLAN_VIEW.marker.camera.fovEditRadius : PLAN_VIEW.marker.camera.fovShortRadius;
    const fan = fovGeometry(fov, radius);
    const leftHandle = handleAlong(fan.left, PLAN_VIEW.marker.camera.handleDistance);
    const rightHandle = handleAlong(fan.right, PLAN_VIEW.marker.camera.handleDistance);
    const gradientId = `plan-fov-${marker.id}`;
    const scale = PLAN_VIEW.marker.visualScale;

    return (
        <g transform={`translate(${marker.x} ${marker.y})`} style={{ pointerEvents: 'auto' }}>
            <g transform={`rotate(${marker.yawDeg}) scale(${scale})`}>
                <defs>
                    <radialGradient id={gradientId} cx="0" cy="0" r={radius} gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor={color} stopOpacity={selected ? 0.24 : 0.34} />
                        <stop offset="46%" stopColor={color} stopOpacity={selected ? 0.12 : 0.17} />
                        <stop offset="100%" stopColor={color} stopOpacity={0} />
                    </radialGradient>
                </defs>
                <path d={fan.path} fill={`url(#${gradientId})`} pointerEvents="none" />
                {selected && (
                    <g>
                        <line x1={0} y1={0} x2={fan.left.x} y2={fan.left.y} stroke={color} strokeWidth={0.8} strokeLinecap="round" pointerEvents="none" />
                        <line x1={0} y1={0} x2={fan.right.x} y2={fan.right.y} stroke={color} strokeWidth={0.8} strokeLinecap="round" pointerEvents="none" />
                        <FovHandle color={color} geometry={leftHandle} onPointerDown={onFov} />
                        <FovHandle color={color} geometry={rightHandle} onPointerDown={onFov} />
                    </g>
                )}
                <DirectionArrow color={color} selected={selected} interactive={selected} onPointerDown={onRotate} />
                <g transform={`rotate(-90) scale(${PLAN_VIEW.marker.camera.glyphScale})`} onPointerDown={onMove} style={{ cursor: 'grab' }}>
                    <circle r={24} fill="transparent" onPointerDown={onSelect} />
                    <path d={CAMERA_LENS} fill={color} stroke={outline} strokeWidth={1.2} />
                    <path d={CAMERA_BODY} fill={color} stroke={outline} strokeWidth={1.2} />
                    {selected && (
                        <g pointerEvents="none" style={{ filter: PLAN_VIEW.shadow.selected }}>
                            <path d={CAMERA_LENS} fill="none" stroke={PLAN_VIEW.color.active} strokeWidth={1.55} />
                            <path d={CAMERA_BODY} fill="none" stroke={PLAN_VIEW.color.active} strokeWidth={1.55} />
                        </g>
                    )}
                </g>
            </g>
            {selected && (
                <g transform="translate(0 34)" pointerEvents="none">
                    <rect x={-nameWidth / 2} y={-10} width={nameWidth} height={20} rx={10} fill={PLAN_VIEW.color.markerCore} stroke={PLAN_VIEW.color.active} strokeWidth={1} />
                    <text x={0} y={1} textAnchor="middle" dominantBaseline="middle" fill={PLAN_VIEW.color.active} fontSize={10} fontWeight={600}>
                        {nameLabel}
                    </text>
                </g>
            )}
        </g>
    );
};

const ChromeButton = ({
    label,
    children,
    onClick,
    onHold,
}: {
    label: string;
    children: React.ReactNode;
    onClick?: () => void;
    onHold?: () => void;
}) => {
    useUiLanguage();
    const holdRef = useRef<number | null>(null);
    const stop = () => {
        if (holdRef.current != null) {
            window.cancelAnimationFrame(holdRef.current);
            holdRef.current = null;
        }
    };
    const start = () => {
        if (!onHold) return;
        stop();
        const tick = () => {
            onHold();
            holdRef.current = window.requestAnimationFrame(tick);
        };
        holdRef.current = window.requestAnimationFrame(tick);
    };
    useEffect(() => stop, []);
    return (
        <button
            type="button"
            title={label}
            aria-label={label}
            onClick={(event) => { onClick?.(); if (event.detail === 0) onHold?.(); }}
            onPointerDown={(event) => {
                if (!onHold || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                start();
            }}
            onPointerUp={stop}
            onPointerCancel={stop}
            onLostPointerCapture={stop}
            className="grid h-7 w-7 place-items-center rounded-md text-zinc-300 transition hover:bg-white/[0.07] hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-cyan-300/60"
        >
            {children}
        </button>
    );
};

export const PlanViewControls = ({ getZoom, onRotate, onZoom, onReset }: {
    getZoom: () => number;
    onRotate: (direction: 1 | -1) => void;
    onZoom: (direction: 1 | -1) => void;
    onReset: () => void;
}) => {
    useUiLanguage();
    const [zoom, setZoom] = useState(getZoom);
    useEffect(() => {
        let frame = 0;
        const tick = () => { setZoom(getZoom()); frame = requestAnimationFrame(tick); };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [getZoom]);
    return (
        <div className="mt-2 border-t border-white/[0.06] pt-2">
            <div className="px-2 pb-1 text-[10px] text-zinc-500">{tUi("俯视视角")}</div>
            <div className="flex items-center justify-between">
                <ChromeButton label={tUi("向左旋转俯视图")} onHold={() => onRotate(-1)}><Undo2 size={14} /></ChromeButton>
                <ChromeButton label={tUi("向右旋转俯视图")} onHold={() => onRotate(1)}><RotateCw size={14} /></ChromeButton>
                <ChromeButton label={tUi("缩小")} onClick={() => onZoom(-1)}><ZoomOut size={14} /></ChromeButton>
                <span className="min-w-8 text-center text-[10px] tabular-nums text-zinc-400">{zoom.toFixed(1)}x</span>
                <ChromeButton label={tUi("放大")} onClick={() => onZoom(1)}><ZoomIn size={14} /></ChromeButton>
                <ChromeButton label={tUi("重置俯视图")} onClick={onReset}><RotateCcw size={14} /></ChromeButton>
            </div>
        </div>
    );
};

export const PlanViewOverlay = ({
    enabled,
    getSnapshot,
    screenToGround,
    onSelect,
    onCameraMove,
    onCameraLook,
    onCameraFov,
}: PlanViewOverlayProps) => {
    useUiLanguage();
    const [snapshot, setSnapshot] = useState<PlanViewSnapshot>({ zoom: 1, markers: [] });
    const [liveFov, setLiveFov] = useState<{ id: string; fov: number } | null>(null);
    const dragRef = useRef<{
        pointerId: number;
        id: string;
        kind: 'move' | 'rotate' | 'fov';
        origin?: PlanGroundPoint;
    } | null>(null);

    useEffect(() => {
        if (!enabled) return undefined;
        let frame = 0;
        const tick = () => {
            setSnapshot(getSnapshot());
            frame = window.requestAnimationFrame(tick);
        };
        frame = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(frame);
    }, [enabled, getSnapshot]);

    useEffect(() => {
        const finish = (event: PointerEvent, commit: boolean) => {
            const drag = dragRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
            const ground = screenToGround(event.clientX, event.clientY);
            if (commit && ground) {
                if (drag.kind === 'move') onCameraMove(drag.id, ground, false);
                if (drag.kind === 'rotate') onCameraLook(drag.id, ground, false);
                if (drag.kind === 'fov' && liveFov) onCameraFov(drag.id, liveFov.fov, false);
            }
            dragRef.current = null;
            setLiveFov(null);
        };
        const onMove = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
            const ground = screenToGround(event.clientX, event.clientY);
            if (drag.kind === 'move' && ground) {
                onCameraMove(drag.id, ground, true);
                return;
            }
            if (drag.kind === 'rotate' && ground) {
                onCameraLook(drag.id, ground, true);
                return;
            }
            const marker = snapshot.markers.find((item) => item.id === drag.id);
            if (!marker) return;
            const fov = fovFromPointer(marker, event.clientX, event.clientY);
            setLiveFov({ id: drag.id, fov });
            onCameraFov(drag.id, fov, true);
        };
        const onUp = (event: PointerEvent) => finish(event, true);
        const onCancel = (event: PointerEvent) => finish(event, false);
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onCancel, true);
        return () => {
            window.removeEventListener('pointermove', onMove, true);
            window.removeEventListener('pointerup', onUp, true);
            window.removeEventListener('pointercancel', onCancel, true);
        };
    }, [liveFov, onCameraFov, onCameraLook, onCameraMove, screenToGround, snapshot.markers]);

    const beginDrag = (
        event: React.PointerEvent,
        marker: PlanViewMarker,
        kind: 'move' | 'rotate' | 'fov',
    ) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        onSelect(marker.id);
        const origin = screenToGround(event.clientX, event.clientY);
        dragRef.current = { pointerId: event.pointerId, id: marker.id, kind, origin: origin ?? undefined };
        event.currentTarget.setPointerCapture?.(event.pointerId);
    };

    const fovFromPointer = (marker: PlanViewMarker, clientX: number, clientY: number) => {
        const host = document.querySelector('[data-testid="workspace-plan-view-surface"]') as HTMLElement | null;
        const rect = host?.getBoundingClientRect();
        if (!rect) return marker.fov ?? 35;
        const localX = clientX - rect.left - marker.x;
        const localY = clientY - rect.top - marker.y;
        const yaw = (marker.yawDeg * Math.PI) / 180;
        const lx = localX * Math.cos(-yaw) - localY * Math.sin(-yaw);
        const ly = localX * Math.sin(-yaw) + localY * Math.cos(-yaw);
        const half = Math.abs(Math.atan2(lx, -ly));
        return Math.max(12, Math.min(120, (half * 360) / Math.PI));
    };

    if (!enabled) return null;

    const cameras = snapshot.markers.filter((marker) => marker.kind === 'camera');

    return (
        <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden" data-testid="workspace-plan-view-surface">
            <svg className="absolute inset-0 h-full w-full" overflow="visible">
                {cameras.map((marker) => (
                    <CameraMarker
                        key={marker.id}
                        marker={marker}
                        liveFov={liveFov?.id === marker.id ? liveFov.fov : undefined}
                        onSelect={() => onSelect(marker.id)}
                        onMove={(event) => beginDrag(event, marker, 'move')}
                        onRotate={(event) => beginDrag(event, marker, 'rotate')}
                        onFov={(event) => beginDrag(event, marker, 'fov')}
                    />
                ))}
            </svg>
        </div>
    );
};
