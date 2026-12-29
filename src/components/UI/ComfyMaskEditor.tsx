/**
 * ComfyUI 蒙版编辑器
 * 在图片上绘制蒙版，按 ComfyUI 格式（白=修改区域，黑=保留）导出为 RGBA PNG
 * LG_LoadImage 的 keep_alpha 会从 alpha 通道提取蒙版
 */

import React, { useCallback, useRef, useState, useEffect } from 'react';
import { Eraser, Pen, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 彩色合成保存时回传，用于拼装「去除某色区域」类提示词 */
export type ComfyMaskSaveMeta = { markColorNamesZh: string[] };

interface ComfyMaskEditorProps {
    imageUrl: string;
    onSave: (blob: Blob, meta?: ComfyMaskSaveMeta) => void;
    onClose: () => void;
    isDark?: boolean;
    /** 输出格式：comfy-alpha=alpha 蒙版；mask-png=黑白 mask；red-composite=原图+彩色涂抹合成整图（智能擦除/类似扩图单图提交） */
    outputType?: 'comfy-alpha' | 'mask-png' | 'red-composite';
    /** 初始画笔宽度（像素，以原图像素为单位） */
    initialBrushWidth?: number;
    /** 初始橡皮宽度（像素，以原图像素为单位） */
    initialEraserWidth?: number;
    /** 展示样式：full=带工具栏和底部按钮；canvas-only=只显示画布（用于嵌入到其它 UI） */
    variant?: 'full' | 'canvas-only';
    /** 可选：由外部控制的笔刷宽度（像素）；提供时内部滑杆不再修改宽度 */
    externalBrushWidth?: number;
    /**
     * 彩色合成（red-composite）时新笔触使用的 RGB；每笔会固化颜色，便于与 InputImageNode 的红/黄/蓝选择一致。
     */
    markColor?: { r: number; g: number; b: number };
}

interface Point {
    x: number;
    y: number;
}

interface Stroke {
    points: Point[];
    width: number;
    isEraser: boolean;
    /** 涂抹色（仅 red-composite）；缺省回退到 props.markColor */
    markRgb?: { r: number; g: number; b: number };
}

const ERASER_MARK_PALETTE: { r: number; g: number; b: number; zh: string }[] = [
    { r: 255, g: 0, b: 0, zh: '红色' },
    { r: 255, g: 220, b: 0, zh: '黄色' },
    { r: 0, g: 120, b: 255, zh: '蓝色' },
];

function colorDist2(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) {
    return (a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2;
}

function markRgbToZh(rgb: { r: number; g: number; b: number }): string {
    let best = ERASER_MARK_PALETTE[0];
    let bestD = Infinity;
    for (const p of ERASER_MARK_PALETTE) {
        const d = colorDist2(rgb, p);
        if (d < bestD) {
            bestD = d;
            best = p;
        }
    }
    return best.zh;
}

function collectUniqueMarkZh(strokes: Stroke[]): string[] {
    const set = new Set<string>();
    for (const s of strokes) {
        if (s.isEraser || !s.markRgb) continue;
        set.add(markRgbToZh(s.markRgb));
    }
    if (set.size === 0) set.add('红色');
    return Array.from(set);
}

function rgbaStroke(rgb: { r: number; g: number; b: number }, alpha: number) {
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

const BRUSH_WIDTH = 24;
const ERASER_WIDTH = 40;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 2;
const ZOOM_STEP = 0.25;

export const ComfyMaskEditor: React.FC<ComfyMaskEditorProps> = ({
    imageUrl,
    onSave,
    onClose,
    isDark = true,
    outputType = 'comfy-alpha',
    initialBrushWidth,
    initialEraserWidth,
    variant = 'full',
    externalBrushWidth,
    markColor = { r: 255, g: 0, b: 0 },
}) => {
    useUiLanguage();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    /** 缓存已解码底图，避免每笔触都 new Image + onload 造成闪动 */
    const baseImageRef = useRef<HTMLImageElement | null>(null);
    const onSaveRef = useRef(onSave);
    onSaveRef.current = onSave;
    const [strokes, setStrokes] = useState<Stroke[]>([]);
    const [isDrawing, setIsDrawing] = useState(false);
    const [isEraser, setIsEraser] = useState(false);
    const [brushWidth, setBrushWidth] = useState(initialBrushWidth ?? BRUSH_WIDTH);
    const [eraserWidth, setEraserWidth] = useState(initialEraserWidth ?? ERASER_WIDTH);
    const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
    const [zoom, setZoom] = useState(1);
    const lastPointRef = useRef<Point | null>(null);

    // 加载图片一次，写入缓存 ref + 尺寸
    useEffect(() => {
        baseImageRef.current = null;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            baseImageRef.current = img;
            setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
        };
        img.onerror = () => {
            baseImageRef.current = null;
            setImgSize({ w: 0, h: 0 });
        };
        img.src = imageUrl;
    }, [imageUrl]);

    const getCanvasCoords = useCallback(
        (e: React.MouseEvent | MouseEvent): Point | null => {
            const canvas = canvasRef.current;
            if (!canvas || imgSize.w === 0) return null;
            const rect = canvas.getBoundingClientRect();
            const displayX = e.clientX - rect.left;
            const displayY = e.clientY - rect.top;
            const x = (displayX / rect.width) * imgSize.w;
            const y = (displayY / rect.height) * imgSize.h;
            if (x < 0 || x > imgSize.w || y < 0 || y > imgSize.h) return null;
            return { x, y };
        },
        [imgSize]
    );

    const handlePointerDown = useCallback(
        (e: React.PointerEvent) => {
            e.preventDefault();
            e.stopPropagation();
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            const p = getCanvasCoords(e as unknown as React.MouseEvent);
            if (!p) return;
            setIsDrawing(true);
            lastPointRef.current = p;
            const width = isEraser ? eraserWidth : (externalBrushWidth ?? brushWidth);
            const base: Stroke = { points: [p], width, isEraser };
            if (outputType === 'red-composite' && !isEraser) {
                base.markRgb = { r: markColor.r, g: markColor.g, b: markColor.b };
            }
            setStrokes((prev) => [...prev, base]);
        },
        [getCanvasCoords, isEraser, eraserWidth, brushWidth, externalBrushWidth, outputType, markColor]
    );

    const handlePointerMove = useCallback(
        (e: React.PointerEvent) => {
            if (!isDrawing) return;
            e.preventDefault();
            const p = getCanvasCoords(e as unknown as React.MouseEvent);
            if (!p) return;
            const last = lastPointRef.current;
            if (last && (Math.abs(p.x - last.x) > 0.5 || Math.abs(p.y - last.y) > 0.5)) {
                setStrokes((prev) => {
                    const lastStroke = prev[prev.length - 1];
                    if (!lastStroke) return prev;
                    lastPointRef.current = p;
                    return [
                        ...prev.slice(0, -1),
                        { ...lastStroke, points: [...lastStroke.points, p] },
                    ];
                });
            }
        },
        [isDrawing, getCanvasCoords]
    );

    const handlePointerUp = useCallback((e: React.PointerEvent) => {
        (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
        setIsDrawing(false);
        lastPointRef.current = null;
    }, []);

    useEffect(() => {
        const onGlobalMouseUp = () => {
            setIsDrawing(false);
            lastPointRef.current = null;
        };
        window.addEventListener('mouseup', onGlobalMouseUp);
        return () => window.removeEventListener('mouseup', onGlobalMouseUp);
    }, []);

    // 绘制到 canvas（同步重绘：底图来自缓存，不重置 canvas 尺寸除非尺寸变化，减少闪动）
    useEffect(() => {
        const canvas = canvasRef.current;
        const img = baseImageRef.current;
        if (!canvas || !img || imgSize.w === 0) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (canvas.width !== imgSize.w || canvas.height !== imgSize.h) {
            canvas.width = imgSize.w;
            canvas.height = imgSize.h;
        }

        ctx.clearRect(0, 0, imgSize.w, imgSize.h);
        ctx.drawImage(img, 0, 0);

        if (outputType === 'red-composite') {
            const w = imgSize.w;
            const h = imgSize.h;
            const redC = document.createElement('canvas');
            redC.width = w;
            redC.height = h;
            const rc = redC.getContext('2d');
            if (rc) {
                rc.lineCap = 'round';
                rc.lineJoin = 'round';
                strokes.forEach((s) => {
                    rc.beginPath();
                    s.points.forEach((p, i) => (i === 0 ? rc.moveTo(p.x, p.y) : rc.lineTo(p.x, p.y)));
                    rc.lineWidth = s.width;
                    if (!s.isEraser) {
                        rc.globalCompositeOperation = 'source-over';
                        const rgb = s.markRgb ?? markColor;
                        rc.strokeStyle = rgbaStroke(rgb, 0.85);
                        rc.stroke();
                    } else {
                        rc.globalCompositeOperation = 'destination-out';
                        rc.strokeStyle = 'rgba(0, 0, 0, 1)';
                        rc.stroke();
                        rc.globalCompositeOperation = 'source-over';
                    }
                });
            }
            ctx.drawImage(redC, 0, 0);
            return;
        }

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        strokes.forEach((s) => {
            ctx.strokeStyle = s.isEraser ? 'black' : 'white';
            ctx.lineWidth = s.width;
            ctx.beginPath();
            s.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.stroke();
        });
    }, [imgSize, strokes, outputType, markColor]);

    const handleSave = useCallback(async () => {
        const { w, h } = imgSize;
        if (w === 0 || h === 0) return;

        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = w;
        maskCanvas.height = h;
        const mCtx = maskCanvas.getContext('2d');
        if (!mCtx) return;

        // 蒙版：黑底 + 白笔触（ComfyUI 格式：白=修改，黑=保留）
        mCtx.fillStyle = 'black';
        mCtx.fillRect(0, 0, w, h);
        mCtx.lineCap = 'round';
        mCtx.lineJoin = 'round';
        strokes.forEach((s) => {
            mCtx.strokeStyle = s.isEraser ? 'black' : 'white';
            mCtx.lineWidth = s.width;
            mCtx.beginPath();
            s.points.forEach((p, i) => (i === 0 ? mCtx.moveTo(p.x, p.y) : mCtx.lineTo(p.x, p.y)));
            mCtx.stroke();
        });

        if (outputType === 'mask-png') {
            maskCanvas.toBlob(
                (blob) => {
                    if (blob) onSaveRef.current(blob);
                },
                'image/png',
                0.95
            );
            return;
        }

        if (outputType === 'red-composite') {
            const img = baseImageRef.current;
            if (!img || img.naturalWidth === 0) return;
            const outC = document.createElement('canvas');
            outC.width = w;
            outC.height = h;
            const oCtx = outC.getContext('2d');
            if (!oCtx) return;
            oCtx.drawImage(img, 0, 0, w, h);
            const redC = document.createElement('canvas');
            redC.width = w;
            redC.height = h;
            const rc = redC.getContext('2d');
            if (!rc) return;
            rc.lineCap = 'round';
            rc.lineJoin = 'round';
            const namesZh = collectUniqueMarkZh(strokes);
            strokes.forEach((s) => {
                rc.beginPath();
                s.points.forEach((p, i) => (i === 0 ? rc.moveTo(p.x, p.y) : rc.lineTo(p.x, p.y)));
                rc.lineWidth = s.width;
                if (!s.isEraser) {
                    rc.globalCompositeOperation = 'source-over';
                    const rgb = s.markRgb ?? markColor;
                    rc.strokeStyle = rgbaStroke(rgb, 0.92);
                    rc.stroke();
                } else {
                    rc.globalCompositeOperation = 'destination-out';
                    rc.strokeStyle = 'rgba(0, 0, 0, 1)';
                    rc.stroke();
                    rc.globalCompositeOperation = 'source-over';
                }
            });
            oCtx.drawImage(redC, 0, 0);
            outC.toBlob(
                (blob) => {
                    if (blob) onSaveRef.current(blob, { markColorNamesZh: namesZh });
                },
                'image/png',
                0.95
            );
            return;
        }

        const maskData = mCtx.getImageData(0, 0, w, h);

        const outCanvas = document.createElement('canvas');
        outCanvas.width = w;
        outCanvas.height = h;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) return;

        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise<void>((resolve, reject) => {
            img.onload = () => {
                outCtx.drawImage(img, 0, 0);
                resolve();
            };
            img.onerror = reject;
            img.src = imageUrl;
        });

        const imgData = outCtx.getImageData(0, 0, w, h);
        for (let i = 0; i < imgData.data.length; i += 4) {
            const maskVal = maskData.data[i];
            imgData.data[i + 3] = 255 - maskVal;
        }
        outCtx.putImageData(imgData, 0, 0);

        outCanvas.toBlob(
            (blob) => {
                if (blob) onSaveRef.current(blob);
            },
            'image/png',
            0.95
        );
    }, [imageUrl, imgSize, strokes, outputType, markColor]);

    // canvas-only 模式：每次结束绘制后自动保存蒙版，让外部立刻可用
    useEffect(() => {
        if (variant !== 'canvas-only') return;
        if (isDrawing) return;
        if (!strokes.length) return;
        void handleSave();
    }, [variant, isDrawing, strokes, handleSave]);

    const handleClear = useCallback(() => setStrokes([]), []);

    // 仅画布模式：用于嵌入到现有图片视窗，不带任何 UI 外壳
    if (variant === 'canvas-only') {
        return (
            <div
                ref={containerRef}
                className="w-full h-full overflow-hidden"
            >
                <div
                    className="w-full h-full select-none touch-none"
                    style={{
                        width: '100%',
                        height: '100%',
                    }}
                >
                    <canvas
                        ref={canvasRef}
                        width={imgSize.w}
                        height={imgSize.h}
                        className="w-full h-full touch-none cursor-crosshair"
                        style={{ display: 'block' }}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerLeave={handlePointerUp}
                        onContextMenu={(e) => e.preventDefault()}
                    />
                </div>
            </div>
        );
    }

    return (
        <div className={`flex flex-col ${isDark ? 'bg-zinc-900 text-white' : 'bg-zinc-50 text-zinc-900'}`}>
            <div className={`p-3 border-b ${isDark ? 'border-white/30' : 'border-zinc-700/50'} flex items-center justify-between gap-2 flex-wrap`}>
                <span className="text-xs text-zinc-500">
                    {tUi("白色笔触 = 修改区域（蒙版格式：白=修改，黑=保留）")}</span>
                <div className="flex items-center gap-2 flex-wrap">
                    <button
                        type="button"
                        onClick={() => setIsEraser(false)}
                        className={`flex items-center gap-1 px-2 py-1 rounded text-xs ${
                            isDark
                                ? !isEraser
                                    ? 'border border-white/50 bg-transparent text-white'
                                    : 'border border-white/30 text-zinc-500 hover:bg-white/5 hover:text-white'
                                : !isEraser
                                    ? 'bg-zinc-600'
                                    : ''
                        }`}
                    >
                        <Pen size={14} />
                        {tUi("画笔")}</button>
                    <button
                        type="button"
                        onClick={() => setIsEraser(true)}
                        className={`flex items-center gap-1 px-2 py-1 rounded text-xs ${
                            isDark
                                ? isEraser
                                    ? 'border border-white/50 bg-transparent text-white'
                                    : 'border border-white/30 text-zinc-500 hover:bg-white/5 hover:text-white'
                                : isEraser
                                    ? 'bg-zinc-600'
                                    : ''
                        }`}
                    >
                        <Eraser size={14} />
                        {tUi("橡皮")}</button>
                    <button
                        type="button"
                        onClick={handleClear}
                        className={`flex items-center gap-1 px-2 py-1 rounded text-xs ${
                            isDark
                                ? 'border border-white/30 hover:bg-white/5 hover:text-white text-zinc-500'
                                : 'hover:bg-zinc-600'
                        }`}
                    >
                        <RotateCcw size={14} />
                        {tUi("清空")}</button>
                    <div className={`flex items-center gap-2 border-l ${isDark ? 'border-white/15' : 'border-zinc-600'} pl-2`}>
                        <span className="text-[10px] text-zinc-400">{tUi("笔刷")}</span>
                        <input
                            type="range"
                            min={6}
                            max={120}
                            step={1}
                            value={brushWidth}
                            onChange={(e) => setBrushWidth(Number(e.target.value))}
                            className="w-20 h-1.5 accent-zinc-500"
                        />
                        <span className="text-[10px] min-w-[2rem] text-right text-zinc-400">
                            {Math.round(brushWidth)}
                        </span>
                    </div>
                    <div className={`flex items-center gap-2 border-l ${isDark ? 'border-white/15' : 'border-zinc-600'} pl-2`}>
                        <button
                            type="button"
                            onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP))}
                            disabled={zoom <= ZOOM_MIN}
                            className={`p-1 rounded ${
                                isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-600'
                            } disabled:opacity-40`}
                            title={tUi("缩小")}
                        >
                            <ZoomOut size={14} />
                        </button>
                        <input
                            type="range"
                            min={ZOOM_MIN * 100}
                            max={ZOOM_MAX * 100}
                            value={zoom * 100}
                            onChange={(e) => setZoom(Number(e.target.value) / 100)}
                            className="w-20 h-1.5 accent-zinc-500"
                        />
                        <button
                            type="button"
                            onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP))}
                            disabled={zoom >= ZOOM_MAX}
                            className={`p-1 rounded ${
                                isDark ? 'hover:bg-white/5' : 'hover:bg-zinc-600'
                            } disabled:opacity-40`}
                            title={tUi("放大")}
                        >
                            <ZoomIn size={14} />
                        </button>
                        <span className="text-xs min-w-[2.5rem] text-center">{Math.round(zoom * 100)}%</span>
                    </div>
                </div>
            </div>
            <div
                ref={containerRef}
                className="flex-1 overflow-auto p-4 flex items-start justify-center min-h-[360px]"
                style={{ maxHeight: 560 }}
            >
                <div
                    className="inline-block select-none touch-none"
                    style={{
                        transform: `scale(${zoom})`,
                        transformOrigin: 'top left',
                        width: imgSize.w,
                        height: imgSize.h,
                    }}
                >
                    <canvas
                        ref={canvasRef}
                        width={imgSize.w}
                        height={imgSize.h}
                        className={`cursor-crosshair border touch-none ${isDark ? 'border-white/20' : 'border-zinc-600/50'}`}
                        style={{ display: 'block' }}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerLeave={handlePointerUp}
                        onContextMenu={(e) => e.preventDefault()}
                    />
                </div>
            </div>
            <div className={`p-3 border-t ${isDark ? 'border-white/30' : 'border-zinc-700/50'} flex justify-end gap-2`}>
                <button
                    type="button"
                    onClick={onClose}
                    className={`px-3 py-1.5 text-sm rounded border ${
                        isDark
                            ? 'border-white/30 hover:bg-white/5'
                            : 'border-zinc-600 hover:bg-zinc-700'
                    }`}
                >
                    {tUi("取消")}</button>
                <button
                    type="button"
                    onClick={handleSave}
                    className="px-3 py-1.5 text-sm rounded bg-green-600 hover:bg-green-500 text-white"
                >
                    {tUi("保存并替换图片")}</button>
            </div>
        </div>
    );
};
