import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
    Brush,
    Check,
    Crop,
    Eraser,
    Eye,
    EyeOff,
    Hand,
    ImagePlus,
    Lasso,
    Maximize,
    Minus,
    PenTool,
    Plus,
    SquareDashed,
    Trash2,
    X,
} from 'lucide-react';
import { tUi } from '../../i18n/uiLanguage';
import {
    boundsFromPoints,
    formatPhysicalSizeCm,
    simplifyFreehandPoints,
    type MapBorderCanvasState,
    type MapBorderPatchLayer,
    type MapBorderPoint,
    type MapBorderRect,
    type MapBorderRegion,
    type MapBorderTool,
} from './mapBorderExpand';
import { loadImageElement } from './mapBorderExpandRuntime';

type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
type ExpandHandle = 'top' | 'bottom' | 'left' | 'right';
type Camera = { x: number; y: number; zoom: number };

interface DragState {
    kind:
        | 'pan'
        | 'create-region'
        | 'lasso-region'
        | 'move-region'
        | 'resize-region'
        | 'move-vertex'
        | 'expand-canvas'
        | 'paint-mask';
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startCamera: Camera;
    startPoint: MapBorderPoint;
    regionId?: string;
    originRect?: MapBorderRect;
    originPoints?: MapBorderPoint[];
    vertexIndex?: number;
    latestRect?: MapBorderRect;
    latestPoints?: MapBorderPoint[];
    resizeHandle?: ResizeHandle;
    expandHandle?: ExpandHandle;
}

export interface MapBorderStageProps {
    baseCanvas: HTMLCanvasElement | null;
    canvasState: MapBorderCanvasState | null;
    patches: MapBorderPatchLayer[];
    regions: MapBorderRegion[];
    selectedRegionId: string;
    activePatchId: string;
    tool: MapBorderTool;
    brushSize: number;
    brushFeather: number;
    aspectLock: string;
    showRegions: boolean;
    disabled: boolean;
    generatingRegionId: string | null;
    onToolChange: (tool: MapBorderTool) => void;
    onToggleShowRegions: () => void;
    onBrushSizeChange: (size: number) => void;
    onBrushFeatherChange: (feather: number) => void;
    onSelectRegion: (id: string) => void;
    /** 接收矩形或自由钢笔/套索多边形；若越界会自动向外扩展画布。 */
    onCreateRegion: (rect: MapBorderRect, points?: MapBorderPoint[]) => void;
    onUpdateRegion: (id: string, rect: MapBorderRect, points?: MapBorderPoint[]) => void;
    onCommitRegionRect: (id: string, rect: MapBorderRect, points?: MapBorderPoint[]) => void;
    onDeleteRegion: (id: string) => void;
    onExpandCanvas: (delta: { top?: number; right?: number; bottom?: number; left?: number }) => void;
    onUpdatePatchMask: (patchId: string, maskDataUrl: string) => void;
    onPushUndo: () => void;
    onUpload: () => void;
}

const HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

function parseAspectRatio(token: string): number | null {
    if (!token || token === 'free') return null;
    const [w, h] = token.split(':').map(Number);
    return w > 0 && h > 0 ? w / h : null;
}

function snapValue(v: number, gridSnap: number): number {
    const step = gridSnap > 0 ? gridSnap : 1;
    return Math.round(v / step) * step;
}

function pointsToSvgAttr(points: readonly MapBorderPoint[], scale: number): string {
    return points.map((p) => `${(p.x * scale).toFixed(1)},${(p.y * scale).toFixed(1)}`).join(' ');
}

export default function MapBorderStage({
    baseCanvas,
    canvasState,
    patches,
    regions,
    selectedRegionId,
    activePatchId,
    tool,
    brushSize,
    brushFeather,
    aspectLock,
    showRegions,
    disabled,
    generatingRegionId,
    onToolChange,
    onToggleShowRegions,
    onBrushSizeChange,
    onBrushFeatherChange,
    onSelectRegion,
    onCreateRegion,
    onUpdateRegion,
    onCommitRegionRect,
    onDeleteRegion,
    onExpandCanvas,
    onUpdatePatchMask,
    onPushUndo,
    onUpload,
}: MapBorderStageProps) {
    const stageRef = useRef<HTMLDivElement>(null);
    const frameRef = useRef<HTMLDivElement>(null);
    const displayCanvasRef = useRef<HTMLCanvasElement>(null);
    const maskCanvasCache = useRef(new Map<string, HTMLCanvasElement>());

    const [viewport, setViewport] = useState({ width: 720, height: 500 });
    const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
    const cameraRef = useRef(camera);
    cameraRef.current = camera;

    const [spacePressed, setSpacePressed] = useState(false);
    const [cursorPos, setCursorPos] = useState<MapBorderPoint | null>(null);
    const [draftRect, setDraftRect] = useState<MapBorderRect | null>(null);
    const [penPoints, setPenPoints] = useState<MapBorderPoint[]>([]);
    const [lassoPoints, setLassoPoints] = useState<MapBorderPoint[]>([]);
    const [expandPreview, setExpandPreview] = useState<{
        top: number;
        right: number;
        bottom: number;
        left: number;
    } | null>(null);
    const dragRef = useRef<DragState | null>(null);
    const patchImageCache = useRef(new Map<string, HTMLImageElement>());

    const docW = canvasState?.width || 1;
    const docH = canvasState?.height || 1;
    const fit = useMemo(
        () => Math.max(0.05, Math.min((viewport.width - 110) / docW, (viewport.height - 130) / docH, 2)),
        [viewport.width, viewport.height, docW, docH],
    );
    const scale = fit * camera.zoom;

    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const update = () => setViewport({ width: el.clientWidth || 720, height: el.clientHeight || 500 });
        update();
        const observer = new ResizeObserver(update);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        setCamera({ x: 0, y: 0, zoom: 1 });
        setPenPoints([]);
        setLassoPoints([]);
        maskCanvasCache.current.clear();
    }, [baseCanvas]);

    // Clear in-progress pen draft if user switches away from pen tool
    useEffect(() => {
        if (tool !== 'pen' && penPoints.length > 0) {
            setPenPoints([]);
            setExpandPreview(null);
        }
    }, [tool, penPoints.length]);

    useEffect(() => {
        const liveIds = new Set(patches.map((p) => p.id));
        for (const key of maskCanvasCache.current.keys()) {
            if (!liveIds.has(key)) maskCanvasCache.current.delete(key);
        }
    }, [patches]);

    // Render composite preview canvas (base + visible patches with opacity & soft masks)
    useEffect(() => {
        const display = displayCanvasRef.current;
        if (!display || !baseCanvas || !canvasState) return;
        let cancelled = false;

        const render = async () => {
            const previewScale = Math.min(1, 2048 / Math.max(canvasState.width, canvasState.height));
            const pw = Math.max(1, Math.round(canvasState.width * previewScale));
            const ph = Math.max(1, Math.round(canvasState.height * previewScale));
            if (display.width !== pw || display.height !== ph) {
                display.width = pw;
                display.height = ph;
            }
            const ctx = display.getContext('2d');
            if (!ctx) return;
            ctx.clearRect(0, 0, pw, ph);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(
                baseCanvas,
                canvasState.baseX * previewScale,
                canvasState.baseY * previewScale,
                canvasState.baseWidth * previewScale,
                canvasState.baseHeight * previewScale,
            );

            for (const patch of patches) {
                if (!patch.visible || patch.opacity <= 0) continue;
                let img = patchImageCache.current.get(patch.dataUrl);
                if (!img) {
                    img = await loadImageElement(patch.dataUrl);
                    if (cancelled) return;
                    patchImageCache.current.set(patch.dataUrl, img);
                }
                const dx = patch.x * previewScale;
                const dy = patch.y * previewScale;
                const dw = patch.width * previewScale;
                const dh = patch.height * previewScale;

                if (patch.maskDataUrl) {
                    const maskImg = await loadImageElement(patch.maskDataUrl);
                    if (cancelled) return;
                    const temp = document.createElement('canvas');
                    temp.width = Math.max(1, Math.round(dw));
                    temp.height = Math.max(1, Math.round(dh));
                    const tctx = temp.getContext('2d');
                    if (tctx) {
                        tctx.drawImage(img, 0, 0, temp.width, temp.height);
                        tctx.globalCompositeOperation = 'destination-in';
                        tctx.drawImage(maskImg, 0, 0, temp.width, temp.height);
                        ctx.save();
                        ctx.globalAlpha = Math.max(0, Math.min(1, patch.opacity));
                        ctx.drawImage(temp, dx, dy, dw, dh);
                        ctx.restore();
                    }
                    temp.width = temp.height = 1;
                } else {
                    ctx.save();
                    ctx.globalAlpha = Math.max(0, Math.min(1, patch.opacity));
                    ctx.drawImage(img, dx, dy, dw, dh);
                    ctx.restore();
                }
            }
        };

        void render();
        return () => {
            cancelled = true;
        };
    }, [baseCanvas, canvasState, patches]);

    const applyZoom = useCallback((factor: number, originX = 0, originY = 0) => {
        setCamera((prev) => {
            const nextZoom = Math.max(0.15, Math.min(12, prev.zoom * factor));
            const ratio = nextZoom / prev.zoom;
            return {
                x: originX - (originX - prev.x) * ratio,
                y: originY - (originY - prev.y) * ratio,
                zoom: nextZoom,
            };
        });
    }, []);

    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const onWheel = (event: WheelEvent) => {
            if (!canvasState || (event.target as HTMLElement).closest('button,input,select')) return;
            event.preventDefault();
            const rect = el.getBoundingClientRect();
            const delta = Math.max(
                -260,
                Math.min(260, event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1)),
            );
            applyZoom(
                Math.exp(-delta * 0.0022),
                event.clientX - rect.left - rect.width / 2,
                event.clientY - rect.top - rect.height / 2,
            );
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [canvasState, applyZoom]);

    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (target && /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return;
            if (e.code === 'Space' && !e.repeat) setSpacePressed(true);
        };
        const up = (e: KeyboardEvent) => {
            if (e.code === 'Space') setSpacePressed(false);
        };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        return () => {
            window.removeEventListener('keydown', down);
            window.removeEventListener('keyup', up);
        };
    }, []);

    const clientToUnclampedDocPoint = useCallback(
        (clientX: number, clientY: number) => {
            const frame = frameRef.current;
            if (!frame || !canvasState) return { x: 0, y: 0 };
            const rect = frame.getBoundingClientRect();
            const x = ((clientX - rect.left) / Math.max(1, rect.width)) * canvasState.width;
            const y = ((clientY - rect.top) / Math.max(1, rect.height)) * canvasState.height;
            return { x: Math.round(x), y: Math.round(y) };
        },
        [canvasState],
    );

    const syncOutOfBoundsGhost = useCallback((rect: MapBorderRect, state: MapBorderCanvasState) => {
        const left = rect.x < 0 ? Math.ceil(-rect.x) : 0;
        const top = rect.y < 0 ? Math.ceil(-rect.y) : 0;
        const right = rect.x + rect.width > state.width ? Math.ceil(rect.x + rect.width - state.width) : 0;
        const bottom = rect.y + rect.height > state.height ? Math.ceil(rect.y + rect.height - state.height) : 0;
        if (left || top || right || bottom) {
            setExpandPreview({ top, right, bottom, left });
        } else {
            setExpandPreview(null);
        }
    }, []);

    const closePenPath = useCallback(
        (pts: MapBorderPoint[]) => {
            if (pts.length < 3) return;
            const bounds = boundsFromPoints(pts);
            if (bounds.width >= 20 && bounds.height >= 20) {
                onCreateRegion(bounds, pts);
            }
            setPenPoints([]);
            setExpandPreview(null);
        },
        [onCreateRegion],
    );

    const ensurePatchMaskCanvas = useCallback(async (patch: MapBorderPatchLayer) => {
        let cached = maskCanvasCache.current.get(patch.id);
        if (cached && cached.width === patch.width && cached.height === patch.height) return cached;
        cached = document.createElement('canvas');
        cached.width = Math.max(1, Math.round(patch.width));
        cached.height = Math.max(1, Math.round(patch.height));
        const ctx = cached.getContext('2d');
        if (ctx) {
            if (patch.maskDataUrl) {
                const img = await loadImageElement(patch.maskDataUrl);
                ctx.drawImage(img, 0, 0, cached.width, cached.height);
            } else {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, cached.width, cached.height);
            }
        }
        maskCanvasCache.current.set(patch.id, cached);
        return cached;
    }, []);

    const stampPatchMask = useCallback(
        async (patch: MapBorderPatchLayer, docPt: MapBorderPoint, eraseMode: boolean) => {
            const maskCanvas = await ensurePatchMaskCanvas(patch);
            const ctx = maskCanvas.getContext('2d');
            if (!ctx) return;
            const lx = docPt.x - patch.x;
            const ly = docPt.y - patch.y;
            const radius = Math.max(2, brushSize / 2);
            const soft = Math.max(0, Math.min(radius, (brushFeather / 100) * radius));

            ctx.save();
            ctx.globalCompositeOperation = eraseMode ? 'destination-out' : 'source-over';
            const grad = ctx.createRadialGradient(lx, ly, Math.max(0, radius - soft), lx, ly, radius);
            if (eraseMode) {
                grad.addColorStop(0, 'rgba(0,0,0,0.92)');
                grad.addColorStop(1, 'rgba(0,0,0,0)');
            } else {
                grad.addColorStop(0, 'rgba(255,255,255,0.92)');
                grad.addColorStop(1, 'rgba(255,255,255,0)');
            }
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(lx, ly, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            onUpdatePatchMask(patch.id, maskCanvas.toDataURL('image/png'));
        },
        [brushSize, brushFeather, ensurePatchMaskCanvas, onUpdatePatchMask],
    );

    const activePatch = useMemo(() => patches.find((p) => p.id === activePatchId) || null, [patches, activePatchId]);

    const isNearPenStart = useMemo(() => {
        if (tool !== 'pen' || penPoints.length < 3 || !cursorPos) return false;
        const first = penPoints[0];
        return Math.hypot((cursorPos.x - first.x) * scale, (cursorPos.y - first.y) * scale) <= 14;
    }, [tool, penPoints, cursorPos, scale]);

    const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!canvasState || !baseCanvas || disabled) return;
        if (
            (event.target as HTMLElement).closest(
                '.mbe-stage-tools, .mbe-stage-hud, .mbe-brush-bar, .mbe-pen-bar, .mbe-region-delete, .mbe-handle, .mbe-vertex-handle',
            )
        ) {
            return;
        }
        if (event.button === 2) {
            event.preventDefault();
            if (tool === 'pen' && penPoints.length > 0) {
                const popped = penPoints.slice(0, -1);
                setPenPoints(popped);
                if (popped.length) syncOutOfBoundsGhost(boundsFromPoints(popped), canvasState);
                else setExpandPreview(null);
            }
            return;
        }
        if (event.button !== 0 && event.button !== 1) return;

        const effectiveTool: MapBorderTool = event.button === 1 || spacePressed ? 'pan' : tool;
        event.preventDefault();
        stageRef.current?.focus({ preventScroll: true });

        const rawPt = clientToUnclampedDocPoint(event.clientX, event.clientY);
        const pt = {
            x: snapValue(rawPt.x, canvasState.gridSnap),
            y: snapValue(rawPt.y, canvasState.gridSnap),
        };

        if (effectiveTool === 'pan') {
            stageRef.current?.setPointerCapture(event.pointerId);
            dragRef.current = {
                kind: 'pan',
                pointerId: event.pointerId,
                startClientX: event.clientX,
                startClientY: event.clientY,
                startCamera: cameraRef.current,
                startPoint: pt,
            };
            return;
        }

        if (effectiveTool === 'pen') {
            // Double-click or clicking start anchor closes the polygon!
            if (penPoints.length >= 3) {
                const first = penPoints[0];
                const distPx = Math.hypot((pt.x - first.x) * scale, (pt.y - first.y) * scale);
                if (distPx <= 14 || event.detail >= 2) {
                    closePenPath(penPoints);
                    return;
                }
            }
            const nextPts = [...penPoints, pt];
            setPenPoints(nextPts);
            syncOutOfBoundsGhost(boundsFromPoints(nextPts), canvasState);
            return;
        }

        if (effectiveTool === 'lasso') {
            stageRef.current?.setPointerCapture(event.pointerId);
            const initial = [pt];
            dragRef.current = {
                kind: 'lasso-region',
                pointerId: event.pointerId,
                startClientX: event.clientX,
                startClientY: event.clientY,
                startCamera: cameraRef.current,
                startPoint: pt,
                latestPoints: initial,
            };
            setLassoPoints(initial);
            return;
        }

        if (effectiveTool === 'erase' || effectiveTool === 'restore') {
            if (!activePatch) return;
            onPushUndo();
            stageRef.current?.setPointerCapture(event.pointerId);
            dragRef.current = {
                kind: 'paint-mask',
                pointerId: event.pointerId,
                startClientX: event.clientX,
                startClientY: event.clientY,
                startCamera: cameraRef.current,
                startPoint: pt,
            };
            void stampPatchMask(activePatch, pt, effectiveTool === 'erase');
            return;
        }

        if (effectiveTool === 'select') {
            stageRef.current?.setPointerCapture(event.pointerId);
            dragRef.current = {
                kind: 'create-region',
                pointerId: event.pointerId,
                startClientX: event.clientX,
                startClientY: event.clientY,
                startCamera: cameraRef.current,
                startPoint: pt,
            };
            setDraftRect({ x: pt.x, y: pt.y, width: 1, height: 1 });
        }
    };

    const startRegionMove = (event: ReactPointerEvent, region: MapBorderRegion) => {
        if ((event.target as HTMLElement).closest('.mbe-region-delete, .mbe-handle, .mbe-vertex-handle')) return;
        if (disabled || !canvasState || event.button !== 0 || spacePressed) return;
        // While actively drawing a pen path or using lasso/erase/pan, let clicks pass to the drawing tool
        if (tool === 'erase' || tool === 'restore' || tool === 'pan' || tool === 'lasso') return;
        if (tool === 'pen' && penPoints.length > 0) return;
        event.stopPropagation();
        event.preventDefault();
        onSelectRegion(region.id);
        onPushUndo();
        stageRef.current?.setPointerCapture(event.pointerId);
        const origin = { x: region.x, y: region.y, width: region.width, height: region.height };
        const originPts = region.points ? region.points.map((p) => ({ ...p })) : undefined;
        dragRef.current = {
            kind: 'move-region',
            pointerId: event.pointerId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            startCamera: cameraRef.current,
            startPoint: clientToUnclampedDocPoint(event.clientX, event.clientY),
            regionId: region.id,
            originRect: origin,
            originPoints: originPts,
            latestRect: origin,
            latestPoints: originPts,
        };
    };

    const startRegionResize = (event: ReactPointerEvent, region: MapBorderRegion, handle: ResizeHandle) => {
        if (disabled || !canvasState || event.button !== 0) return;
        event.stopPropagation();
        event.preventDefault();
        onSelectRegion(region.id);
        onPushUndo();
        stageRef.current?.setPointerCapture(event.pointerId);
        const origin = { x: region.x, y: region.y, width: region.width, height: region.height };
        dragRef.current = {
            kind: 'resize-region',
            pointerId: event.pointerId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            startCamera: cameraRef.current,
            startPoint: clientToUnclampedDocPoint(event.clientX, event.clientY),
            regionId: region.id,
            originRect: origin,
            latestRect: origin,
            resizeHandle: handle,
        };
    };

    const startVertexDrag = (event: ReactPointerEvent, region: MapBorderRegion, vertexIndex: number) => {
        if (disabled || !canvasState || event.button !== 0 || !region.points) return;
        event.stopPropagation();
        event.preventDefault();
        // Double-click a vertex (when > 3 points) to remove it cleanly
        if (event.detail >= 2 && region.points.length > 3) {
            onPushUndo();
            const nextPts = region.points.filter((_, idx) => idx !== vertexIndex);
            onCommitRegionRect(region.id, boundsFromPoints(nextPts), nextPts);
            return;
        }
        onSelectRegion(region.id);
        onPushUndo();
        stageRef.current?.setPointerCapture(event.pointerId);
        const originPts = region.points.map((p) => ({ ...p }));
        dragRef.current = {
            kind: 'move-vertex',
            pointerId: event.pointerId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            startCamera: cameraRef.current,
            startPoint: clientToUnclampedDocPoint(event.clientX, event.clientY),
            regionId: region.id,
            originRect: { x: region.x, y: region.y, width: region.width, height: region.height },
            originPoints: originPts,
            latestPoints: originPts,
            vertexIndex,
        };
    };

    const startCanvasExpand = (event: ReactPointerEvent, handle: ExpandHandle) => {
        if (disabled || !canvasState || event.button !== 0) return;
        event.stopPropagation();
        event.preventDefault();
        stageRef.current?.setPointerCapture(event.pointerId);
        dragRef.current = {
            kind: 'expand-canvas',
            pointerId: event.pointerId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            startCamera: cameraRef.current,
            startPoint: clientToUnclampedDocPoint(event.clientX, event.clientY),
            expandHandle: handle,
        };
        setExpandPreview({ top: 0, right: 0, bottom: 0, left: 0 });
    };

    const handleStagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (canvasState) {
            setCursorPos(clientToUnclampedDocPoint(event.clientX, event.clientY));
        }
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId || !canvasState) return;

        if (drag.kind === 'pan') {
            setCamera({
                ...drag.startCamera,
                x: drag.startCamera.x + (event.clientX - drag.startClientX),
                y: drag.startCamera.y + (event.clientY - drag.startClientY),
            });
            return;
        }

        if (drag.kind === 'paint-mask' && activePatch) {
            const pt = clientToUnclampedDocPoint(event.clientX, event.clientY);
            void stampPatchMask(activePatch, pt, tool === 'erase');
            return;
        }

        if (drag.kind === 'lasso-region') {
            const pt = clientToUnclampedDocPoint(event.clientX, event.clientY);
            const list = drag.latestPoints || [drag.startPoint];
            const last = list[list.length - 1];
            const minStep = Math.max(4, Math.round(6 / Math.max(0.15, scale)));
            if (Math.hypot(pt.x - last.x, pt.y - last.y) >= minStep) {
                const next = [...list, pt];
                drag.latestPoints = next;
                setLassoPoints(next);
                syncOutOfBoundsGhost(boundsFromPoints(next), canvasState);
            }
            return;
        }

        if (drag.kind === 'create-region') {
            const pt = clientToUnclampedDocPoint(event.clientX, event.clientY);
            const ratio = parseAspectRatio(aspectLock);
            let x2 = pt.x;
            let y2 = pt.y;
            if (ratio) {
                const dx = x2 - drag.startPoint.x;
                const dySign = Math.sign(y2 - drag.startPoint.y || 1);
                y2 = drag.startPoint.y + dySign * Math.round(Math.abs(dx) / ratio);
            }
            const x = snapValue(Math.min(drag.startPoint.x, x2), canvasState.gridSnap);
            const y = snapValue(Math.min(drag.startPoint.y, y2), canvasState.gridSnap);
            const w = Math.max(16, snapValue(Math.abs(x2 - drag.startPoint.x), canvasState.gridSnap));
            const h = Math.max(16, snapValue(Math.abs(y2 - drag.startPoint.y), canvasState.gridSnap));
            const nextRect = { x, y, width: w, height: h };
            drag.latestRect = nextRect;
            setDraftRect(nextRect);
            syncOutOfBoundsGhost(nextRect, canvasState);
            return;
        }

        if (drag.kind === 'move-region' && drag.regionId && drag.originRect) {
            const dx = snapValue(Math.round((event.clientX - drag.startClientX) / scale), canvasState.gridSnap);
            const dy = snapValue(Math.round((event.clientY - drag.startClientY) / scale), canvasState.gridSnap);
            if (drag.originPoints && drag.originPoints.length >= 3) {
                const movedPts = drag.originPoints.map((p) => ({ x: p.x + dx, y: p.y + dy }));
                const nextRect = boundsFromPoints(movedPts);
                drag.latestPoints = movedPts;
                drag.latestRect = nextRect;
                onUpdateRegion(drag.regionId, nextRect, movedPts);
                syncOutOfBoundsGhost(nextRect, canvasState);
            } else {
                const nextRect = {
                    x: drag.originRect.x + dx,
                    y: drag.originRect.y + dy,
                    width: drag.originRect.width,
                    height: drag.originRect.height,
                };
                drag.latestRect = nextRect;
                onUpdateRegion(drag.regionId, nextRect);
                syncOutOfBoundsGhost(nextRect, canvasState);
            }
            return;
        }

        if (drag.kind === 'move-vertex' && drag.regionId && drag.originPoints && drag.vertexIndex !== undefined) {
            const pt = clientToUnclampedDocPoint(event.clientX, event.clientY);
            const snappedPt = { x: snapValue(pt.x, canvasState.gridSnap), y: snapValue(pt.y, canvasState.gridSnap) };
            const nextPts = drag.originPoints.map((p, idx) => (idx === drag.vertexIndex ? snappedPt : p));
            const nextRect = boundsFromPoints(nextPts);
            drag.latestPoints = nextPts;
            drag.latestRect = nextRect;
            onUpdateRegion(drag.regionId, nextRect, nextPts);
            syncOutOfBoundsGhost(nextRect, canvasState);
            return;
        }

        if (drag.kind === 'resize-region' && drag.regionId && drag.originRect && drag.resizeHandle) {
            const dx = Math.round((event.clientX - drag.startClientX) / scale);
            const dy = Math.round((event.clientY - drag.startClientY) / scale);
            const h = drag.resizeHandle;
            let x0 = drag.originRect.x;
            let y0 = drag.originRect.y;
            let x1 = drag.originRect.x + drag.originRect.width;
            let y1 = drag.originRect.y + drag.originRect.height;

            if (h.includes('w')) x0 = Math.min(x1 - 32, snapValue(x0 + dx, canvasState.gridSnap));
            if (h.includes('e')) x1 = Math.max(x0 + 32, snapValue(x1 + dx, canvasState.gridSnap));
            if (h.includes('n')) y0 = Math.min(y1 - 32, snapValue(y0 + dy, canvasState.gridSnap));
            if (h.includes('s')) y1 = Math.max(y0 + 32, snapValue(y1 + dy, canvasState.gridSnap));

            const nextRect = { x: x0, y: y0, width: Math.max(32, x1 - x0), height: Math.max(32, y1 - y0) };
            drag.latestRect = nextRect;
            onUpdateRegion(drag.regionId, nextRect);
            syncOutOfBoundsGhost(nextRect, canvasState);
            return;
        }

        if (drag.kind === 'expand-canvas' && drag.expandHandle) {
            const dxDoc = Math.round((event.clientX - drag.startClientX) / scale);
            const dyDoc = Math.round((event.clientY - drag.startClientY) / scale);
            const snap = (v: number) => Math.round(v / 16) * 16;
            const next = { top: 0, right: 0, bottom: 0, left: 0 };
            if (drag.expandHandle === 'left') next.left = Math.max(-canvasState.width + 64, snap(-dxDoc));
            if (drag.expandHandle === 'right') next.right = Math.max(-canvasState.width + 64, snap(dxDoc));
            if (drag.expandHandle === 'top') next.top = Math.max(-canvasState.height + 64, snap(-dyDoc));
            if (drag.expandHandle === 'bottom') next.bottom = Math.max(-canvasState.height + 64, snap(dyDoc));
            setExpandPreview(next);
        }
    };

    const finishDrag = (cancel = false) => {
        const drag = dragRef.current;
        if (!drag) return;
        dragRef.current = null;
        if (stageRef.current?.hasPointerCapture(drag.pointerId)) {
            stageRef.current.releasePointerCapture(drag.pointerId);
        }

        if (drag.kind === 'create-region') {
            const rect = drag.latestRect || draftRect;
            if (!cancel && rect && rect.width >= 24 && rect.height >= 24) {
                onCreateRegion(rect);
            }
            setDraftRect(null);
            setExpandPreview(null);
            return;
        }

        if (drag.kind === 'lasso-region') {
            const raw = drag.latestPoints || lassoPoints;
            if (!cancel && raw.length >= 3) {
                const tolerance = Math.max(4, Math.round(8 / Math.max(0.2, scale)));
                const simplified = simplifyFreehandPoints(raw, tolerance);
                const pts = simplified.length >= 3 ? simplified : raw.slice(0, 3);
                const bounds = boundsFromPoints(pts);
                if (bounds.width >= 24 && bounds.height >= 24) {
                    onCreateRegion(bounds, pts);
                }
            }
            setLassoPoints([]);
            setExpandPreview(null);
            return;
        }

        if ((drag.kind === 'move-region' || drag.kind === 'resize-region' || drag.kind === 'move-vertex') && drag.regionId) {
            if (cancel && drag.originRect) {
                onUpdateRegion(drag.regionId, drag.originRect, drag.originPoints);
            } else if (drag.latestRect) {
                onCommitRegionRect(drag.regionId, drag.latestRect, drag.latestPoints);
            }
            setExpandPreview(null);
            return;
        }

        if (drag.kind === 'expand-canvas') {
            if (!cancel && expandPreview) {
                const changed =
                    expandPreview.top !== 0 ||
                    expandPreview.right !== 0 ||
                    expandPreview.bottom !== 0 ||
                    expandPreview.left !== 0;
                if (changed) onExpandCanvas(expandPreview);
            }
            setExpandPreview(null);
        }
    };

    const selectedRegion = useMemo(
        () => regions.find((r) => r.id === selectedRegionId) || null,
        [regions, selectedRegionId],
    );

    const isExpandedCanvas =
        !!canvasState &&
        (canvasState.baseX !== 0 ||
            canvasState.baseY !== 0 ||
            canvasState.baseWidth !== canvasState.width ||
            canvasState.baseHeight !== canvasState.height);

    const previewWidth = canvasState
        ? canvasState.width + (expandPreview ? expandPreview.left + expandPreview.right : 0)
        : 0;
    const previewHeight = canvasState
        ? canvasState.height + (expandPreview ? expandPreview.top + expandPreview.bottom : 0)
        : 0;

    return (
        <div
            ref={stageRef}
            className={`mbe-stage mbe-tool-${spacePressed ? 'pan' : tool}`}
            tabIndex={0}
            aria-label={tUi('地图延展重绘交互画布')}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={() => finishDrag(false)}
            onPointerCancel={() => finishDrag(true)}
            onLostPointerCapture={() => finishDrag(true)}
            onKeyDown={(e) => {
                if (e.key === 'Escape') {
                    finishDrag(true);
                    if (penPoints.length) {
                        setPenPoints([]);
                        setExpandPreview(null);
                    }
                    return;
                }
                if (tool === 'pen' && penPoints.length > 0) {
                    if (e.key === 'Enter' && penPoints.length >= 3) {
                        e.preventDefault();
                        closePenPath(penPoints);
                        return;
                    }
                    if (e.key === 'Backspace') {
                        e.preventDefault();
                        const popped = penPoints.slice(0, -1);
                        setPenPoints(popped);
                        if (canvasState && popped.length) syncOutOfBoundsGhost(boundsFromPoints(popped), canvasState);
                        else setExpandPreview(null);
                        return;
                    }
                }
                if ((e.key === 'Delete' || e.key === 'Backspace') && selectedRegionId && !disabled) {
                    e.preventDefault();
                    onDeleteRegion(selectedRegionId);
                }
            }}
        >
            {!baseCanvas || !canvasState ? (
                <button type="button" className="mbe-empty" onClick={onUpload} disabled={disabled}>
                    <span className="mbe-empty-icon">
                        <ImagePlus size={32} strokeWidth={1.35} />
                    </span>
                    <strong>{tUi('导入一张游戏地图，开始四周无缝延展与局部重绘')}</strong>
                    <small>{tUi('支持矩形框选、钢笔逐点勾边与自由套索 · 选区拉出画面边缘自动扩展画布')}</small>
                </button>
            ) : (
                <>
                    <div
                        ref={frameRef}
                        className="mbe-canvas-frame im-bg-checker"
                        style={{
                            width: docW * scale,
                            height: docH * scale,
                            transform: `translate(-50%, -50%) translate(${camera.x}px, ${camera.y}px)`,
                        }}
                    >
                        <canvas ref={displayCanvasRef} className="mbe-canvas-el" />

                        {showRegions && isExpandedCanvas && (
                            <div
                                className="mbe-base-outline"
                                style={{
                                    left: `${(canvasState.baseX / docW) * 100}%`,
                                    top: `${(canvasState.baseY / docH) * 100}%`,
                                    width: `${(canvasState.baseWidth / docW) * 100}%`,
                                    height: `${(canvasState.baseHeight / docH) * 100}%`,
                                }}
                            >
                                <span>
                                    {tUi('原图')} {canvasState.baseWidth}×{canvasState.baseHeight}
                                </span>
                            </div>
                        )}

                        {/* Live Auto-Expand Ghost Preview */}
                        {expandPreview && (
                            <div
                                className="mbe-expand-ghost"
                                style={{
                                    left: -expandPreview.left * scale,
                                    top: -expandPreview.top * scale,
                                    width: Math.max(16, previewWidth * scale),
                                    height: Math.max(16, previewHeight * scale),
                                }}
                            >
                                <span>
                                    {tUi('自动扩布至')} {previewWidth} × {previewHeight} px
                                    {expandPreview.left ? ` · 左+${expandPreview.left}` : ''}
                                    {expandPreview.right ? ` · 右+${expandPreview.right}` : ''}
                                    {expandPreview.top ? ` · 上+${expandPreview.top}` : ''}
                                    {expandPreview.bottom ? ` · 下+${expandPreview.bottom}` : ''}
                                </span>
                            </div>
                        )}

                        {/* Draggable Canvas Expansion Handles */}
                        {tool === 'expand' && !disabled && (
                            <>
                                {(['top', 'right', 'bottom', 'left'] as const).map((edge) => (
                                    <button
                                        key={edge}
                                        type="button"
                                        className={`mbe-expand-handle is-${edge}`}
                                        aria-label={tUi(`拖拽扩展画布${edge}`)}
                                        title={tUi('按住向外拖拽扩展透明画布，向内拖拽裁切')}
                                        onPointerDown={(e) => startCanvasExpand(e, edge)}
                                    />
                                ))}
                            </>
                        )}

                        {/* SVG Layer for Polygon Selections, In-Progress Pen Path, and Freehand Lasso */}
                        <svg className="mbe-svg-overlay" width={docW * scale} height={docH * scale}>
                            {/* Completed Freeform Polygon Regions */}
                            {showRegions && regions.map((region) => {
                                if (!region.points || region.points.length < 3) return null;
                                const isSelected = region.id === selectedRegionId;
                                const isDone = region.status === 'done';
                                const isGenerating = generatingRegionId === region.id;
                                return (
                                    <g key={region.id}>
                                        <polygon
                                            points={pointsToSvgAttr(region.points, scale)}
                                            className={`mbe-poly-shape${isSelected ? ' is-selected' : ''}${isDone ? ' is-done' : ''}${isGenerating ? ' is-generating' : ''}`}
                                            onPointerDown={(e) => startRegionMove(e, region)}
                                        />
                                    </g>
                                );
                            })}

                            {/* In-Progress Pen Tool Path */}
                            {penPoints.length > 0 && (
                                <g className="mbe-pen-preview">
                                    {penPoints.length >= 2 && (
                                        <polyline
                                            points={pointsToSvgAttr(penPoints, scale)}
                                            className="mbe-pen-line"
                                        />
                                    )}
                                    {cursorPos && (
                                        <line
                                            x1={penPoints[penPoints.length - 1].x * scale}
                                            y1={penPoints[penPoints.length - 1].y * scale}
                                            x2={(isNearPenStart ? penPoints[0].x : cursorPos.x) * scale}
                                            y2={(isNearPenStart ? penPoints[0].y : cursorPos.y) * scale}
                                            className="mbe-pen-rubber"
                                        />
                                    )}
                                    {penPoints.map((pt, idx) => (
                                        <circle
                                            key={idx}
                                            cx={pt.x * scale}
                                            cy={pt.y * scale}
                                            r={idx === 0 && isNearPenStart ? 7 : 4.5}
                                            className={`mbe-pen-dot${idx === 0 ? ' is-start' : ''}${idx === 0 && isNearPenStart ? ' is-snap' : ''}`}
                                        />
                                    ))}
                                </g>
                            )}

                            {/* In-Progress Freehand Lasso Stroke */}
                            {lassoPoints.length >= 2 && (
                                <polygon
                                    points={pointsToSvgAttr(lassoPoints, scale)}
                                    className="mbe-lasso-preview"
                                />
                            )}
                        </svg>

                        {/* Regions Badges, Rect Boxes & Editable Polygon Anchor Vertices */}
                        {showRegions && regions.map((region, index) => {
                            const isSelected = region.id === selectedRegionId;
                            const isGenerating = generatingRegionId === region.id;
                            const isPoly = !!region.points && region.points.length >= 3;
                            const isOutpaint =
                                region.x < canvasState.baseX ||
                                region.y < canvasState.baseY ||
                                region.x + region.width > canvasState.baseX + canvasState.baseWidth ||
                                region.y + region.height > canvasState.baseY + canvasState.baseHeight;

                            if (isPoly) {
                                return (
                                    <div key={region.id} className="mbe-poly-chrome">
                                        {/* Floating Badge at top-left of polygon */}
                                        <div
                                            className={`mbe-region-badge mbe-poly-badge${region.status === 'done' ? ' is-done' : ''}`}
                                            style={{
                                                left: region.x * scale,
                                                top: region.y * scale - 24,
                                            }}
                                            onPointerDown={(e) => startRegionMove(e, region)}
                                        >
                                            <strong>#{index + 1}</strong>
                                            <span>
                                                {region.width}×{region.height}px
                                            </span>
                                            <em>{isOutpaint ? tUi('边界延展') : tUi('自由选区')}</em>
                                            {!disabled && (
                                                <button
                                                    type="button"
                                                    className="mbe-region-delete"
                                                    aria-label={tUi('删除选区')}
                                                    title={tUi('删除此选区')}
                                                    onPointerDown={(e) => e.stopPropagation()}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onDeleteRegion(region.id);
                                                    }}
                                                >
                                                    <Trash2 size={12} />
                                                </button>
                                            )}
                                        </div>

                                        {/* Draggable Anchor Vertices when Polygon is Selected */}
                                        {isSelected &&
                                            !disabled &&
                                            (tool === 'select' || tool === 'pen' || tool === 'lasso') &&
                                            penPoints.length === 0 &&
                                            region.points!.map((pt, vIdx) => (
                                                <span
                                                    key={vIdx}
                                                    className="mbe-vertex-handle"
                                                    title={tUi('拖动微调锚点，双击移除多余锚点')}
                                                    style={{
                                                        left: pt.x * scale,
                                                        top: pt.y * scale,
                                                    }}
                                                    onPointerDown={(e) => startVertexDrag(e, region, vIdx)}
                                                />
                                            ))}
                                    </div>
                                );
                            }

                            return (
                                <div
                                    key={region.id}
                                    className={`mbe-region${isSelected ? ' is-selected' : ''}${isGenerating ? ' is-generating' : ''}${region.status === 'done' ? ' is-done' : ''}`}
                                    style={{
                                        left: region.x * scale,
                                        top: region.y * scale,
                                        width: region.width * scale,
                                        height: region.height * scale,
                                    }}
                                    onPointerDown={(e) => startRegionMove(e, region)}
                                >
                                    <div className="mbe-region-badge">
                                        <strong>#{index + 1}</strong>
                                        <span>
                                            {region.width}×{region.height}px
                                        </span>
                                        <em>{isOutpaint ? tUi('边界延展') : tUi('像素锁定')}</em>
                                        {!disabled && (
                                            <button
                                                type="button"
                                                className="mbe-region-delete"
                                                aria-label={tUi('删除选区')}
                                                title={tUi('删除此选区')}
                                                onPointerDown={(e) => e.stopPropagation()}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onDeleteRegion(region.id);
                                                }}
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                        )}
                                    </div>
                                    {isGenerating && <div className="mbe-region-scan" />}
                                    {isSelected && !disabled && tool === 'select' && (
                                        <>
                                            {HANDLES.map((handle) => (
                                                <span
                                                    key={handle}
                                                    className={`mbe-handle is-${handle}`}
                                                    onPointerDown={(e) => startRegionResize(e, region, handle)}
                                                />
                                            ))}
                                        </>
                                    )}
                                </div>
                            );
                        })}

                        {/* Active Creating Draft Rect */}
                        {draftRect && (
                            <div
                                className="mbe-region is-draft"
                                style={{
                                    left: draftRect.x * scale,
                                    top: draftRect.y * scale,
                                    width: draftRect.width * scale,
                                    height: draftRect.height * scale,
                                }}
                            >
                                <div className="mbe-region-badge">
                                    <span>
                                        {draftRect.width}×{draftRect.height}px
                                        {expandPreview ? ` · ${tUi('松手自动扩布')}` : ` · ${canvasState.dpi} DPI`}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Floating PS-style Tool Dock */}
                    <div className="mbe-stage-tools" role="toolbar" aria-label={tUi('画布编辑工具')}>
                        {(
                            [
                                ['select', '矩形框选 (M)', SquareDashed],
                                ['pen', '钢笔自由选区 (P · 逐点勾边)', PenTool],
                                ['lasso', '套索自由选区 (L · 一笔勾勒)', Lasso],
                                ['expand', '四周扩布 (C)', Crop],
                                ['pan', '平移画布 (空格)', Hand],
                                ['erase', '补丁软橡皮擦 (E)', Eraser],
                                ['restore', '补丁恢复画笔 (B)', Brush],
                            ] as const
                        ).map(([id, label, Icon]) => (
                            <button
                                key={id}
                                type="button"
                                aria-label={tUi(label)}
                                title={tUi(label)}
                                aria-pressed={tool === id}
                                disabled={disabled || ((id === 'erase' || id === 'restore') && !activePatch)}
                                onClick={() => onToolChange(id)}
                            >
                                <Icon size={15} />
                            </button>
                        ))}
                        <i />
                        <button
                            type="button"
                            aria-label={tUi(showRegions ? '隐藏选区框与辅助线 (H)' : '显示选区框与辅助线 (H)')}
                            title={tUi(showRegions ? '隐藏选区框，纯净预览生成效果 (H)' : '显示选区框与辅助线 (H)')}
                            aria-pressed={!showRegions}
                            onClick={onToggleShowRegions}
                        >
                            {showRegions ? <Eye size={15} /> : <EyeOff size={15} />}
                        </button>
                        <i />
                        <button
                            type="button"
                            aria-label={tUi('缩小')}
                            title={tUi('缩小')}
                            onClick={() => applyZoom(0.8)}
                        >
                            <Minus size={14} />
                        </button>
                        <button
                            type="button"
                            className="mbe-zoom-readout"
                            title={tUi('点击切换 100% 原始像素')}
                            onClick={() => setCamera({ x: 0, y: 0, zoom: Math.max(0.15, 1 / fit) })}
                        >
                            {Math.round(scale * 100)}%
                        </button>
                        <button
                            type="button"
                            aria-label={tUi('放大')}
                            title={tUi('放大')}
                            onClick={() => applyZoom(1.25)}
                        >
                            <Plus size={14} />
                        </button>
                        <button
                            type="button"
                            aria-label={tUi('适应画布')}
                            title={tUi('适应画布')}
                            onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}
                        >
                            <Maximize size={14} />
                        </button>
                    </div>

                    {/* In-Progress Pen Action Bar */}
                    {tool === 'pen' && penPoints.length > 0 && (
                        <div className="mbe-pen-bar">
                            <span>
                                {tUi('钢笔路径')} ({penPoints.length} {tUi('点')}) ·{' '}
                                {penPoints.length < 3 ? tUi('继续点击添加锚点') : tUi('点击起点 / 双击 / Enter 闭合')}
                            </span>
                            {penPoints.length >= 3 && (
                                <button
                                    type="button"
                                    className="mbe-pen-close-btn"
                                    onClick={() => closePenPath(penPoints)}
                                >
                                    <Check size={12} />
                                    {tUi('闭合')}
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => {
                                    setPenPoints([]);
                                    setExpandPreview(null);
                                }}
                            >
                                <X size={12} />
                                {tUi('取消')}
                            </button>
                        </div>
                    )}

                    {/* Soft Brush Controls Bar when in PS Eraser/Restore Mode */}
                    {(tool === 'erase' || tool === 'restore') && activePatch && (
                        <div className="mbe-brush-bar">
                            <span>
                                {tool === 'erase' ? tUi('软橡皮擦修边') : tUi('恢复补丁像素')} · {activePatch.name}
                            </span>
                            <label>
                                {tUi('笔刷')} {brushSize}px
                                <input
                                    type="range"
                                    min={8}
                                    max={240}
                                    value={brushSize}
                                    onChange={(e) => onBrushSizeChange(Number(e.target.value))}
                                />
                            </label>
                            <label>
                                {tUi('羽化')} {brushFeather}%
                                <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    value={brushFeather}
                                    onChange={(e) => onBrushFeatherChange(Number(e.target.value))}
                                />
                            </label>
                        </div>
                    )}

                    {/* Bottom Pixel & DPI Real-time HUD */}
                    <div className="mbe-stage-hud">
                        <span>
                            {tUi('画布')} <strong>{canvasState.width} × {canvasState.height} px</strong>
                            {isExpandedCanvas && (
                                <em>
                                    {' '}({tUi('原图')} {canvasState.baseWidth}×{canvasState.baseHeight})
                                </em>
                            )}
                        </span>
                        <span className="mbe-hud-sep">·</span>
                        <span>
                            <strong>{canvasState.dpi} DPI</strong>{' '}
                            ({formatPhysicalSizeCm(canvasState.width, canvasState.dpi)}×
                            {formatPhysicalSizeCm(canvasState.height, canvasState.dpi)} cm)
                        </span>
                        {selectedRegion && (
                            <>
                                <span className="mbe-hud-sep">·</span>
                                <span className="mbe-hud-region">
                                    {selectedRegion.label}: <strong>{selectedRegion.width}×{selectedRegion.height}px</strong>{' '}
                                    ({formatPhysicalSizeCm(selectedRegion.width, canvasState.dpi)}×
                                    {formatPhysicalSizeCm(selectedRegion.height, canvasState.dpi)}cm)
                                </span>
                            </>
                        )}
                        {cursorPos && (
                            <span className="mbe-hud-cursor">
                                X:{cursorPos.x} Y:{cursorPos.y}
                            </span>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}
