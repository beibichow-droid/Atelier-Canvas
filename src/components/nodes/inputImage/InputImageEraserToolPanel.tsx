import { EditImageModelOptions } from './editor/EditImageModelOptions';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ArrowUp,
    Brush,
    ChevronDown,
    Cloud,
    Eraser,
    Image as ImageIcon,
    Loader2,
    RectangleHorizontal,
    RotateCcw,
    RotateCw,
    X,
} from 'lucide-react';
import { asElementRef } from '../../../utils/asElementRef';
import {
    DROPDOWN_OPTION_SELECTED_ATTR,
} from '../../../utils/dropdownScrollToSelected';
import {
    getMediaHostingNodeToggleLabel,
    getMediaHostingNodeToggleTitle,
} from '../../../utils/mediaHostingOss';
import { saveModelSettings } from '../../../utils/modelSettingsMemory';
import { ModelBrandLogo } from '../../UI/ModelBrandLogo';
import { PlatformGroupPicker } from '../../UI/PlatformGroupPicker';
import { GenModelChannelBar, GenModelChannelRail, GenModelChannelSubBar } from '../genImageVideo/GenModelChannelBar';
import { useModelChannelStyle } from '../../../utils/modelChannelStyle';
import { formatGenModelChannelLabel, useGenModelChannelFilter } from '../genImageVideo/useGenModelChannelFilter';
import { resolveGenModelChannel } from '../../../utils/genModelChannel';
import { collectNonEmptyChannelValues } from '../../../utils/modelChannelVisibility';
import { EditImagePortalMenu } from './inputImageEditImagePrimitives';
import type { InputImageEraserToolbarApi } from './inputImageEraserToolbarApi';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type EraserMode = 'brush' | 'rectangle' | 'erase';
type Point = { x: number; y: number };
type StrokeOperation = {
    kind: 'stroke';
    action: 'add' | 'subtract';
    points: Point[];
    width: number;
};
type RectangleOperation = {
    kind: 'rectangle';
    action: 'add';
    start: Point;
    end: Point;
};
type MaskOperation = StrokeOperation | RectangleOperation;

export type InputImageEraserToolPanelProps = {
    api: InputImageEraserToolbarApi;
};

const checkerColors = ['#d5d2ca', '#f2efe8'] as const;

/** 对齐扩图底栏 / 图二：描边胶囊 */
function eraserDropdownBtnClass(isDark: boolean, open = false): string {
    return `node-dropdown-button flex items-center gap-1.5 h-7 px-2.5 rounded-[9px] text-[11px] font-medium border whitespace-nowrap transition-colors ${
        open
            ? isDark
                ? 'bg-white/12 text-white border-white/45'
                : 'bg-black/10 text-zinc-950 border-zinc-400'
            : isDark
              ? 'bg-transparent hover:bg-white/5 text-white border-white/30 hover:border-white/45'
              : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
    }`;
}

function paintStroke(
    ctx: CanvasRenderingContext2D,
    points: Point[],
    width: number,
) {
    if (!points.length) return;
    ctx.beginPath();
    if (points.length === 1) {
        ctx.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
    }
    ctx.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
        ctx.lineTo(points[index].x, points[index].y);
    }
    ctx.lineWidth = width;
    ctx.stroke();
}

function renderMask(
    canvas: HTMLCanvasElement,
    operations: MaskOperation[],
) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    operations.forEach((operation) => {
        ctx.globalCompositeOperation =
            operation.action === 'subtract' ? 'destination-out' : 'source-over';
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#fff';
        if (operation.kind === 'stroke') {
            paintStroke(ctx, operation.points, operation.width);
            return;
        }
        const x = Math.min(operation.start.x, operation.end.x);
        const y = Math.min(operation.start.y, operation.end.y);
        const width = Math.abs(operation.end.x - operation.start.x);
        const height = Math.abs(operation.end.y - operation.start.y);
        ctx.fillRect(x, y, width, height);
    });
    ctx.globalCompositeOperation = 'source-over';
}

function maskHasVisiblePixels(mask: HTMLCanvasElement) {
    const probe = document.createElement('canvas');
    probe.width = 48;
    probe.height = 48;
    const probeCtx = probe.getContext('2d', { willReadFrequently: true });
    if (!probeCtx) return false;
    probeCtx.drawImage(mask, 0, 0, probe.width, probe.height);
    const pixels = probeCtx.getImageData(0, 0, probe.width, probe.height).data;
    for (let index = 3; index < pixels.length; index += 4) {
        if (pixels[index] > 4) return true;
    }
    return false;
}

function getCanvasPoint(canvas: HTMLCanvasElement, clientX: number, clientY: number): Point {
    const rect = canvas.getBoundingClientRect();
    return {
        x: ((clientX - rect.left) / Math.max(rect.width, 1)) * canvas.width,
        y: ((clientY - rect.top) / Math.max(rect.height, 1)) * canvas.height,
    };
}

function getCanvasLocalCursor(
    canvas: HTMLCanvasElement,
    clientX: number,
    clientY: number,
    brushWidth: number,
): { x: number; y: number; diameter: number } {
    const rect = canvas.getBoundingClientRect();
    const localWidth = canvas.clientWidth || rect.width;
    const localHeight = canvas.clientHeight || rect.height;
    return {
        x: ((clientX - rect.left) / Math.max(rect.width, 1)) * localWidth,
        y: ((clientY - rect.top) / Math.max(rect.height, 1)) * localHeight,
        diameter: Math.max(6, (brushWidth * localWidth) / Math.max(canvas.width, 1)),
    };
}

export function InputImageEraserToolPanel({ api }: InputImageEraserToolPanelProps) {
    useUiLanguage();
    const isSplitChannelStyle = useModelChannelStyle() === 'split';
    const {
        imageUrl,
        isDark,
        node,
        updateNode,
        setActiveDropdown,
        suppressDropdownCloseBriefly,
        setIsEraserToolOpen,
        setIsEraserPainting,
        setEraserMaskBlob,
        eraserActiveNodeId,
        eraserImageConfigList,
        eraserModelBtnRef,
        eraserModelConfig,
        isEraserModelDropdownOpen,
        eraserModelId,
        applyEraserModelSelection,
        getEraserModelDisplayName,
        eraserModelMenuRef,
        eraserModelDropdownMenuWidth,
        eraserGlobalOssEnabled,
        eraserOssConfigured,
        eraserMediaHostingProvider,
        eraserGenUseAliyunOss,
        setEraserGenUseAliyunOss,
        nodeSettingsRef,
        showEraserThirdPartyPlatformUi,
        eraserPlatformGroup,
        eraserResolution,
        setEraserResolution,
        eraserResolutionOptions,
        eraserResolutionBtnRef,
        isEraserResolutionDropdownOpen,
        eraserResolutionMenuRef,
        eraserBrushWidth,
        setEraserBrushWidth,
        eraseError,
        eraserMaskBlob,
        isErasing,
        handleEraseUse,
    } = api;
    const {
        visibleModels: channelEraserConfigs,
        selectedChannel: eraserChannel,
        onSelectChannel: onSelectEraserChannel,
        menuWidth: eraserChannelMenuWidth,
        activeGatewayHidden: eraserActiveGatewayHidden,
    } = useGenModelChannelFilter(eraserImageConfigList);
    const eraserNonEmptyChannelValues = useMemo(
        () => collectNonEmptyChannelValues(eraserImageConfigList, resolveGenModelChannel),
        [eraserImageConfigList],
    );
    const eraserTriggerLabel = eraserModelConfig
        ? formatGenModelChannelLabel(eraserModelConfig)
        : 'Model';

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const imageRef = useRef<HTMLImageElement | null>(null);
    const exportSequenceRef = useRef(0);
    const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
    const [imageError, setImageError] = useState<string | null>(null);
    const [mode, setMode] = useState<EraserMode>('brush');
    const [operations, setOperations] = useState<MaskOperation[]>([]);
    const [redoOperations, setRedoOperations] = useState<MaskOperation[]>([]);
    const [draftOperation, setDraftOperation] = useState<MaskOperation | null>(null);
    const [cursor, setCursor] = useState<{ x: number; y: number; diameter: number } | null>(null);

    const closeWorkspace = useCallback(() => {
        exportSequenceRef.current += 1;
        setActiveDropdown?.((current) =>
            current?.nodeId === `${node.id}-eraser` ? null : current,
        );
        setEraserMaskBlob(null);
        setIsEraserPainting(false);
        setIsEraserToolOpen(false);
    }, [node.id, setActiveDropdown, setEraserMaskBlob, setIsEraserPainting, setIsEraserToolOpen]);

    useEffect(() => {
        imageRef.current = null;
        setImageSize({ width: 0, height: 0 });
        setImageError(null);
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => {
            imageRef.current = image;
            setImageSize({ width: image.naturalWidth, height: image.naturalHeight });
        };
        image.onerror = () => setImageError('擦除画布加载失败，请重新打开工具');
        image.src = imageUrl;
        return () => {
            image.onload = null;
            image.onerror = null;
        };
    }, [imageUrl]);

    const renderedOperations = useMemo(
        () => (draftOperation ? [...operations, draftOperation] : operations),
        [draftOperation, operations],
    );

    useEffect(() => {
        const canvas = canvasRef.current;
        const image = imageRef.current;
        if (!canvas || !image || !imageSize.width || !imageSize.height) return;
        if (canvas.width !== imageSize.width || canvas.height !== imageSize.height) {
            canvas.width = imageSize.width;
            canvas.height = imageSize.height;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

        if (!renderedOperations.length) return;
        const mask = document.createElement('canvas');
        mask.width = canvas.width;
        mask.height = canvas.height;
        renderMask(mask, renderedOperations);

        const checker = document.createElement('canvas');
        checker.width = canvas.width;
        checker.height = canvas.height;
        const checkerCtx = checker.getContext('2d');
        if (!checkerCtx) return;
        const cell = Math.max(5, Math.round(canvas.width / 64));
        const tile = document.createElement('canvas');
        tile.width = cell * 2;
        tile.height = cell * 2;
        const tileCtx = tile.getContext('2d');
        if (!tileCtx) return;
        tileCtx.fillStyle = checkerColors[0];
        tileCtx.fillRect(0, 0, tile.width, tile.height);
        tileCtx.fillStyle = checkerColors[1];
        tileCtx.fillRect(0, 0, cell, cell);
        tileCtx.fillRect(cell, cell, cell, cell);
        const pattern = checkerCtx.createPattern(tile, 'repeat');
        if (!pattern) return;
        checkerCtx.fillStyle = pattern;
        checkerCtx.fillRect(0, 0, checker.width, checker.height);
        checkerCtx.globalCompositeOperation = 'destination-in';
        checkerCtx.drawImage(mask, 0, 0);
        checkerCtx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 0.88;
        ctx.drawImage(checker, 0, 0);
        ctx.globalAlpha = 1;
    }, [imageSize, renderedOperations]);

    useEffect(() => {
        const image = imageRef.current;
        if (!image || !imageSize.width || !imageSize.height) return;
        const sequence = ++exportSequenceRef.current;
        if (!operations.length) {
            setEraserMaskBlob(null);
            return;
        }

        const mask = document.createElement('canvas');
        mask.width = imageSize.width;
        mask.height = imageSize.height;
        renderMask(mask, operations);
        if (!maskHasVisiblePixels(mask)) {
            setEraserMaskBlob(null);
            return;
        }

        const output = document.createElement('canvas');
        output.width = imageSize.width;
        output.height = imageSize.height;
        const outputCtx = output.getContext('2d');
        if (!outputCtx) return;
        outputCtx.drawImage(image, 0, 0, output.width, output.height);

        const mark = document.createElement('canvas');
        mark.width = output.width;
        mark.height = output.height;
        const markCtx = mark.getContext('2d');
        if (!markCtx) return;
        markCtx.fillStyle = 'rgba(255, 0, 0, 0.92)';
        markCtx.fillRect(0, 0, mark.width, mark.height);
        markCtx.globalCompositeOperation = 'destination-in';
        markCtx.drawImage(mask, 0, 0);
        outputCtx.drawImage(mark, 0, 0);

        output.toBlob((blob) => {
            if (sequence !== exportSequenceRef.current) return;
            setEraserMaskBlob(blob);
        }, 'image/png');
    }, [imageSize, operations, setEraserMaskBlob]);

    const commitDraft = useCallback(() => {
        setDraftOperation((draft) => {
            if (!draft) return null;
            const valid =
                draft.kind === 'stroke'
                    ? draft.points.length > 0
                    : Math.abs(draft.end.x - draft.start.x) > 2 &&
                      Math.abs(draft.end.y - draft.start.y) > 2;
            if (valid) {
                setOperations((current) => [...current, draft]);
                setRedoOperations([]);
            }
            return null;
        });
    }, []);

    const handlePointerDown = useCallback(
        (event: React.PointerEvent<HTMLCanvasElement>) => {
            if (event.button !== 0 || !imageSize.width || isErasing) return;
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            const point = getCanvasPoint(event.currentTarget, event.clientX, event.clientY);
            if (mode === 'rectangle') {
                setDraftOperation({ kind: 'rectangle', action: 'add', start: point, end: point });
                return;
            }
            setDraftOperation({
                kind: 'stroke',
                action: mode === 'erase' ? 'subtract' : 'add',
                points: [point],
                width: eraserBrushWidth,
            });
        },
        [eraserBrushWidth, imageSize.width, isErasing, mode],
    );

    const updateCursor = useCallback(
        (event: React.PointerEvent<HTMLCanvasElement>) => {
            if (mode === 'rectangle') {
                setCursor(null);
                return;
            }
            setCursor(
                getCanvasLocalCursor(
                    event.currentTarget,
                    event.clientX,
                    event.clientY,
                    eraserBrushWidth,
                ),
            );
        },
        [eraserBrushWidth, mode],
    );

    const handlePointerMove = useCallback(
        (event: React.PointerEvent<HTMLCanvasElement>) => {
            updateCursor(event);
            event.preventDefault();
            // React 会在事件处理结束后清空 currentTarget；先同步完成坐标换算，
            // 不要在状态更新函数里继续读取 event.currentTarget。
            const point = getCanvasPoint(event.currentTarget, event.clientX, event.clientY);
            setDraftOperation((draft) => {
                if (!draft) return null;
                if (draft.kind === 'rectangle') return { ...draft, end: point };
                const last = draft.points[draft.points.length - 1];
                if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.8) return draft;
                return { ...draft, points: [...draft.points, point] };
            });
        },
        [updateCursor],
    );

    const handlePointerUp = useCallback(
        (event: React.PointerEvent<HTMLCanvasElement>) => {
            event.preventDefault();
            event.stopPropagation();
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
            }
            commitDraft();
        },
        [commitDraft],
    );

    const undo = useCallback(() => {
        setOperations((current) => {
            if (!current.length) return current;
            const removed = current[current.length - 1];
            setRedoOperations((redo) => [...redo, removed]);
            return current.slice(0, -1);
        });
    }, []);

    const redo = useCallback(() => {
        setRedoOperations((current) => {
            if (!current.length) return current;
            const restored = current[current.length - 1];
            setOperations((items) => [...items, restored]);
            return current.slice(0, -1);
        });
    }, []);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, select, textarea')) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                closeWorkspace();
                return;
            }
            if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
            event.preventDefault();
            if (event.shiftKey) redo();
            else undo();
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [closeWorkspace, redo, undo]);

    const toggleDropdown = useCallback(
        (type: string) => {
            if (!setActiveDropdown) return;
            setActiveDropdown((prev) => {
                const open = prev?.nodeId === eraserActiveNodeId && prev?.type === type;
                if (!open) suppressDropdownCloseBriefly();
                return open ? null : { nodeId: eraserActiveNodeId, type };
            });
        },
        [eraserActiveNodeId, setActiveDropdown, suppressDropdownCloseBriefly],
    );

    const interactiveStop = {
        onClick: (event: React.MouseEvent) => event.stopPropagation(),
        onMouseDown: (event: React.MouseEvent) => event.stopPropagation(),
        onPointerDown: (event: React.PointerEvent) => event.stopPropagation(),
    };

    return (
        <div
            className="pointer-events-none absolute inset-0 z-[95] overflow-visible"
            data-eraser-tool-panel
            data-qiaodoumayi-eraser-workspace
        >
            <div data-eraser-preview className="pointer-events-auto absolute inset-0 overflow-hidden rounded-2xl bg-zinc-950">
                <canvas
                    ref={canvasRef}
                    className={`block h-full w-full touch-none select-none ${mode === 'rectangle' ? 'cursor-crosshair' : 'cursor-none'}`}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    onPointerLeave={(event) => {
                        setCursor(null);
                        if (draftOperation && !event.currentTarget.hasPointerCapture(event.pointerId)) {
                            commitDraft();
                        }
                    }}
                    onContextMenu={(event) => event.preventDefault()}
                />
                {!imageSize.width && !imageError ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/70 text-zinc-400">
                        <Loader2 size={22} className="animate-spin" />
                    </div>
                ) : null}
                {imageError ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/80 px-5 text-center text-xs text-red-300">
                        {imageError}
                    </div>
                ) : null}
                {cursor && mode !== 'rectangle' ? (
                    <span
                        className="pointer-events-none absolute rounded-full border border-white/90 bg-black/10 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
                        style={{
                            width: cursor.diameter,
                            height: cursor.diameter,
                            left: cursor.x - cursor.diameter / 2,
                            top: cursor.y - cursor.diameter / 2,
                        }}
                    />
                ) : null}
            </div>

            {/* 功能栏：抬到节点「Image / 分辨率」标签行之上，避免压住标题 */}
            <div
                data-eraser-brush-toolbar
                className={`pointer-events-auto absolute bottom-[calc(100%+40px)] left-1/2 flex h-[58px] -translate-x-1/2 items-center gap-1 rounded-full border p-2 ${
                    isDark
                        ? 'border-white/10 bg-[#1c1c1c] text-zinc-100'
                        : 'border-black/10 bg-white text-zinc-900'
                }`}
                {...interactiveStop}
            >
                <button
                    type="button"
                    aria-label={tUi("退出擦除")}
                    title={tUi("退出擦除 (Esc)")}
                    onClick={closeWorkspace}
                    className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                        isDark
                            ? 'text-zinc-500 hover:bg-white/10 hover:text-zinc-100'
                            : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900'
                    }`}
                >
                    <X size={18} />
                </button>
                <span className={`mx-1 h-6 w-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />
                <div className={`flex items-center gap-1 rounded-full p-1 ${isDark ? 'bg-white/[0.06]' : 'bg-zinc-100'}`}>
                    {([
                        ['brush', '画笔', Brush],
                        ['rectangle', '矩形选区', RectangleHorizontal],
                        ['erase', '擦除蒙版', Eraser],
                    ] as const).map(([value, label, Icon]) => (
                        <button
                            key={value}
                            type="button"
                            aria-label={label}
                            title={label}
                            aria-pressed={mode === value}
                            onClick={() => setMode(value)}
                            className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                                mode === value
                                    ? isDark
                                        ? 'bg-white/20 text-white'
                                        : 'bg-zinc-900 text-white'
                                    : isDark
                                      ? 'text-zinc-400 hover:bg-white/10 hover:text-white'
                                      : 'text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900'
                            }`}
                        >
                            <Icon size={17} />
                        </button>
                    ))}
                </div>
                <span className={`mx-1 h-6 w-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />
                <div className="flex h-8 items-center gap-2 px-1">
                    <span className="flex h-6 w-6 rotate-90 items-center justify-center" aria-hidden>
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                            <path
                                d="M4 12 C8 6, 14 20, 20 12"
                                stroke="currentColor"
                                strokeWidth={Math.max(2, Math.min(5, eraserBrushWidth / 12))}
                                strokeLinecap="round"
                            />
                        </svg>
                    </span>
                    <input
                        aria-label={tUi("笔刷大小")}
                        title={tUi("笔刷大小 {0}", eraserBrushWidth)}
                        type="range"
                        min={8}
                        max={120}
                        step={1}
                        value={eraserBrushWidth}
                        onChange={(event) => setEraserBrushWidth(Number(event.target.value))}
                        className="qiaodoumayi-eraser-range h-1.5 w-24 cursor-pointer accent-white"
                    />
                </div>
                <span className={`mx-1 h-6 w-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />
                <button
                    type="button"
                    aria-label={tUi("撤销")}
                    title={tUi("撤销 (Ctrl+Z)")}
                    disabled={!operations.length}
                    onClick={undo}
                    className={`flex h-8 w-8 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-25 ${
                        isDark
                            ? 'text-zinc-400 hover:bg-white/10 hover:text-white'
                            : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                    }`}
                >
                    <RotateCcw size={16} />
                </button>
                <button
                    type="button"
                    aria-label={tUi("重做")}
                    title={tUi("重做 (Ctrl+Shift+Z)")}
                    disabled={!redoOperations.length}
                    onClick={redo}
                    className={`flex h-8 w-8 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-25 ${
                        isDark
                            ? 'text-zinc-400 hover:bg-white/10 hover:text-white'
                            : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                    }`}
                >
                    <RotateCw size={16} />
                </button>
            </div>

            {/* 底栏：图二描边胶囊菜单选择 */}
            <div
                data-eraser-composer
                className={`pointer-events-auto absolute left-1/2 top-[calc(100%+8px)] flex min-h-[44px] w-max min-w-full max-w-[min(720px,calc(100vw-24px))] -translate-x-1/2 items-center gap-1.5 rounded-full border px-2.5 py-2 text-zinc-100 shadow-[0_10px_35px_rgba(0,0,0,0.4)] backdrop-blur-xl ${
                    isDark ? 'border-white/10 bg-[#151515]/95' : 'border-zinc-200 bg-white/95 text-zinc-800'
                }`}
                data-model-select-area
                {...interactiveStop}
            >
                <span
                    className={`min-w-24 flex-1 truncate pr-1 text-xs ${
                        isDark ? 'text-zinc-500' : 'text-zinc-400'
                    }`}
                >
                    {tUi("绘制蒙版以擦除")}</span>
                <div className="eraser-toolbar-params flex shrink-0 flex-nowrap items-center gap-1.5 overflow-visible">
                    {!eraserGlobalOssEnabled && eraserOssConfigured ? (
                        <button
                            type="button"
                            aria-label={getMediaHostingNodeToggleLabel(eraserMediaHostingProvider)}
                            title={getMediaHostingNodeToggleTitle(eraserMediaHostingProvider)}
                            aria-pressed={eraserGenUseAliyunOss}
                            onClick={() => {
                                const next = !eraserGenUseAliyunOss;
                                setEraserGenUseAliyunOss(next);
                                updateNode(node.id, {
                                    settings: {
                                        ...(nodeSettingsRef.current || {}),
                                        genUseAliyunOss: next,
                                    },
                                });
                            }}
                            className={`${eraserDropdownBtnClass(isDark, eraserGenUseAliyunOss)} ${
                                eraserGenUseAliyunOss
                                    ? isDark
                                        ? '!border-sky-300/40 !bg-sky-400/15 !text-sky-200'
                                        : '!border-sky-400/50 !bg-sky-50 !text-sky-700'
                                    : ''
                            }`}
                        >
                            <Cloud size={13} />
                        </button>
                    ) : null}
                    {showEraserThirdPartyPlatformUi ? (
                        <div className="shrink-0">
                            <PlatformGroupPicker
                                platformGroup={eraserPlatformGroup}
                                modelName={eraserModelConfig?.modelName || eraserModelId}
                                modelId={eraserModelId}
                                modelConfigId={eraserModelId}
                                uiResolution={eraserResolution}
                                isDark={isDark}
                                nodeSettings={node.settings as Record<string, unknown> | undefined}
                                updateNode={updateNode}
                                onGroupChange={(group) => {
                                    updateNode(node.id, {
                                        settings: {
                                            ...(node.settings || {}),
                                            eraserPlatformGroup: group,
                                        },
                                    });
                                }}
                                compact
                                buttonVariant="square"
                                menuPlacement="above"
                            />
                        </div>
                    ) : null}
                    {eraserImageConfigList.length ? (
                        <div className="relative max-w-[10rem] shrink-0 overflow-visible">
                            <button
                                ref={asElementRef(eraserModelBtnRef)}
                                type="button"
                                title={eraserModelConfig ? eraserTriggerLabel : tUi("擦除模型")}
                                aria-label={tUi("擦除模型")}
                                data-qiaodoumayi-gen-model="true"
                                onPointerDown={(event) => {
                                    if (event.button !== 0) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    toggleDropdown('eraser-model');
                                }}
                                onMouseDown={(event) => event.stopPropagation()}
                                className={eraserDropdownBtnClass(isDark, isEraserModelDropdownOpen)}
                            >
                                <ModelBrandLogo
                                    modelId={eraserModelId}
                                    kind="image"
                                    isDark={isDark}
                                    config={eraserModelConfig}
                                    size={13}
                                    fallback={
                                        <ImageIcon size={13} className="shrink-0 block" aria-hidden />
                                    }
                                />
                                <span className="min-w-0 max-w-[7rem] truncate font-semibold leading-none">
                                    {tUi(eraserTriggerLabel)}
                                </span>
                                <ChevronDown
                                    size={12}
                                    className={`shrink-0 opacity-70 transition-transform ${
                                        isEraserModelDropdownOpen ? 'rotate-180' : ''
                                    }`}
                                />
                            </button>
                            <EditImagePortalMenu
                                open={Boolean(setActiveDropdown && isEraserModelDropdownOpen)}
                                anchorRef={eraserModelBtnRef}
                                isDark={isDark}
                                placement="above"
                                menuMinWidth={Math.max(eraserModelDropdownMenuWidth, eraserChannelMenuWidth)}
                                dataPortalAttr="data-eraser-tool-panel"
                                className="max-h-[360px] p-1 rh-scroll-minimal custom-scrollbar"
                                sidebar={isSplitChannelStyle ? (
                                    <GenModelChannelRail
                                        isDark={isDark}
                                        selected={eraserChannel}
                                        onSelect={onSelectEraserChannel}
                                        nonEmptyChannelValues={eraserNonEmptyChannelValues}
                                    />
                                ) : undefined}
                                header={isSplitChannelStyle ? (
                                    <GenModelChannelSubBar
                                        isDark={isDark}
                                        selected={eraserChannel}
                                    />
                                ) : (
                                    <GenModelChannelBar
                                        isDark={isDark}
                                        selected={eraserChannel}
                                        onSelect={onSelectEraserChannel}
                                        nonEmptyChannelValues={eraserNonEmptyChannelValues}
                                    />
                                )}
                            >
                                <div ref={asElementRef(eraserModelMenuRef)}>
                                    <EditImageModelOptions configs={channelEraserConfigs} selectedId={eraserModelId} isDark={isDark} variant="eraser"
                                        label={config => formatGenModelChannelLabel(config) || getEraserModelDisplayName(config)}
                                        emptyText={eraserActiveGatewayHidden ? tUi('当前网关已隐藏，请先切换至其他可见网关') : undefined}
                                        onSelect={id => { applyEraserModelSelection(id); setActiveDropdown?.(null); }} />
                                </div>
                            </EditImagePortalMenu>
                        </div>
                    ) : null}
                    {/* 智适应：不展示比例 / PRO，仅保留分辨率 */}
                    {eraserResolutionOptions.length ? (
                        <div className="relative shrink-0 overflow-visible">
                            <button
                                ref={asElementRef(eraserResolutionBtnRef)}
                                type="button"
                                aria-label={tUi("输出分辨率")}
                                title={tUi("输出分辨率")}
                                onPointerDown={(event) => {
                                    if (event.button !== 0) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    toggleDropdown('eraser-resolution');
                                }}
                                onMouseDown={(event) => event.stopPropagation()}
                                className={eraserDropdownBtnClass(
                                    isDark,
                                    isEraserResolutionDropdownOpen,
                                )}
                            >
                                <span>
                                    {eraserResolution || eraserResolutionOptions[0] || 'Auto'}
                                </span>
                                <ChevronDown
                                    size={12}
                                    className={`shrink-0 opacity-70 transition-transform ${
                                        isEraserResolutionDropdownOpen ? 'rotate-180' : ''
                                    }`}
                                />
                            </button>
                            <EditImagePortalMenu
                                open={Boolean(
                                    setActiveDropdown && isEraserResolutionDropdownOpen,
                                )}
                                anchorRef={eraserResolutionBtnRef}
                                isDark={isDark}
                                placement="above"
                                align="center"
                                menuMinWidth={44}
                                dataPortalAttr="data-eraser-tool-panel"
                                className="w-max max-h-64 overflow-y-auto p-1 rh-scroll-minimal custom-scrollbar"
                            >
                                <div ref={asElementRef(eraserResolutionMenuRef)} className="w-full">
                                    {eraserResolutionOptions.map((value) => (
                                        <button
                                            key={value}
                                            type="button"
                                            {...(eraserResolution === value
                                                ? {
                                                      [DROPDOWN_OPTION_SELECTED_ATTR]:
                                                          'true' as const,
                                                  }
                                                : {})}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                setEraserResolution(value);
                                                saveModelSettings(eraserModelId, {
                                                    resolution: value,
                                                    aspectRatio: 'Auto',
                                                });
                                                setActiveDropdown?.(null);
                                            }}
                                            className={`w-full flex items-center justify-center px-2 py-1.5 rounded text-center text-xs transition-colors ${
                                                isDark
                                                    ? 'hover:bg-zinc-800 text-zinc-300'
                                                    : 'hover:bg-zinc-100 text-zinc-700'
                                            } ${eraserResolution === value ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}
                                        >
                                            {value || 'Auto'}
                                        </button>
                                    ))}
                                </div>
                            </EditImagePortalMenu>
                        </div>
                    ) : null}
                </div>
                <button
                    type="button"
                    aria-label={tUi("开始擦除")}
                    title={!eraserMaskBlob ? tUi("请先绘制擦除区域") : tUi("开始擦除")}
                    disabled={!eraserMaskBlob || isErasing || !imageSize.width}
                    onClick={() => void handleEraseUse()}
                    className={`ml-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-35 ${
                        isDark
                            ? 'bg-white text-black hover:bg-zinc-200'
                            : 'bg-zinc-900 text-white hover:bg-black'
                    }`}
                >
                    {isErasing ? <Loader2 size={16} className="animate-spin" /> : <ArrowUp size={17} />}
                </button>
                {eraseError ? (
                    <div className="absolute left-2 right-2 top-[calc(100%+6px)] rounded-lg border border-red-400/20 bg-red-950/90 px-3 py-2 text-xs text-red-200 shadow-xl">
                        {eraseError}
                    </div>
                ) : null}
            </div>
        </div>
    );
}
