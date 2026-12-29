/**
 * 涂鸦画板节点（简化版）
 * 涂鸦绘画、画笔/橡皮擦、背景色选择，导出为图片发送到画布。无输出连接点。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eraser, PenTool, ChevronDown, ChevronRight, Palette } from 'lucide-react';
import type { CanvasNode, StrokeData } from '../../types';
import { drawCanvasToImage } from '../../utils/canvasExporter';
import { createNode } from '../../utils/nodeFactory';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const TOOLBAR_H = 40;
const BRUSH_SIZE_MIN = 2;
const BRUSH_SIZE_MAX = 32;
const DEFAULT_BRUSH_SIZE = 4;
const DEFAULT_COLOR = '#000000';

type ToolMode = 'pen' | 'eraser';

// 确保为 #rrggbb 格式，供 input[type=color] 使用
function toHexColor(s: string): string {
    if (/^#[0-9A-Fa-f]{6}$/.test(s)) return s;
    if (/^#[0-9A-Fa-f]{3}$/.test(s)) {
        const r = s[1] + s[1], g = s[2] + s[2], b = s[3] + s[3];
        return `#${r}${g}${b}`;
    }
    return DEFAULT_COLOR;
}

export interface DoodleCanvasNodeInlineProps {
    node: CanvasNode;
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    nodes: CanvasNode[];
    generateId: () => string;
    /** 绘制中时调用，用于禁用边缘拉伸/拖拽避免脱手 */
    onDrawingChange?: (drawing: boolean) => void;
}

export const DoodleCanvasNodeInline: React.FC<DoodleCanvasNodeInlineProps> = ({
    node,
    isDark,
    updateNode,
    setNodes,
    nodes,
    generateId,
    onDrawingChange,
}) => {
    useUiLanguage();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const isDrawingRef = useRef(false);
    const currentPathRef = useRef<{ x: number; y: number }[]>([]);

    const strokes = (node.settings?.doodleStrokes as StrokeData[] | undefined) || [];
    const rawBrushSize = (node.settings?.doodleBrushSize as number) ?? DEFAULT_BRUSH_SIZE;
    const brushSize = Math.max(BRUSH_SIZE_MIN, Math.min(BRUSH_SIZE_MAX, rawBrushSize));
    const brushColor = (node.settings?.doodleBrushColor as string) ?? DEFAULT_COLOR;
    const backgroundColor = (node.settings?.doodleBackgroundColor as string) ?? (isDark ? '#171717' : '#fafafa');
    const toolMode = (node.settings?.doodleToolMode as ToolMode) ?? 'pen';

    const [currentStroke, setCurrentStroke] = useState<StrokeData | null>(null);
    const [bgColorOpen, setBgColorOpen] = useState(false);

    const canvasW = Math.max(80, node.width);
    const canvasH = Math.max(80, node.height - TOOLBAR_H);

    // 自动调整节点宽度以适应工具栏
    useEffect(() => {
        const toolbar = toolbarRef.current;
        if (!toolbar) return;
        
        // 使用 ResizeObserver 监听工具栏内容变化
        const resizeObserver = new ResizeObserver(() => {
            const toolbarScrollWidth = toolbar.scrollWidth;
            const toolbarClientWidth = toolbar.clientWidth;
            
            // 如果工具栏内容溢出，增加节点宽度
            if (toolbarScrollWidth > toolbarClientWidth + 10) {
                const neededWidth = Math.min(toolbarScrollWidth + 40, 900); // 最大900px
                if (neededWidth > node.width) {
                    updateNode(node.id, { width: neededWidth });
                }
            }
        });
        
        resizeObserver.observe(toolbar);
        
        return () => {
            resizeObserver.disconnect();
        };
    }, [node.id, node.width, updateNode, bgColorOpen, toolMode]);

    const persistStrokes = useCallback(
        (newStrokes: StrokeData[]) => {
            updateNode(node.id, {
                settings: { ...node.settings, doodleStrokes: newStrokes },
            });
        },
        [node.id, node.settings, updateNode]
    );

    const getPoint = useCallback(
        (e: React.MouseEvent | React.TouchEvent): { x: number; y: number } | null => {
            const rect = canvasRef.current?.getBoundingClientRect();
            if (!rect) return null;
            const clientX = 'touches' in e ? e.touches[0]?.clientX : e.clientX;
            const clientY = 'touches' in e ? e.touches[0]?.clientY : e.clientY;
            if (clientX == null || clientY == null) return null;
            const scaleX = canvasW / rect.width;
            const scaleY = canvasH / rect.height;
            return {
                x: (clientX - rect.left) * scaleX,
                y: (clientY - rect.top) * scaleY,
            };
        },
        [canvasW, canvasH]
    );

    const drawAll = useCallback(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;

        ctx.fillStyle = backgroundColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const allStrokes = currentStroke ? [...strokes, currentStroke] : strokes;
        allStrokes.forEach((s) => {
            if (s.points.length < 2) return;
            ctx.beginPath();
            ctx.strokeStyle = s.color;
            ctx.lineWidth = s.width;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.globalAlpha = s.opacity ?? 1;
            const ox = s.x ?? 0;
            const oy = s.y ?? 0;
            s.points.forEach((p, i) => {
                const x = ox + p.x;
                const y = oy + p.y;
                i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
            });
            ctx.stroke();
        });
        ctx.globalAlpha = 1;
    }, [strokes, currentStroke, backgroundColor]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const w = canvasW;
        const h = canvasH;
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        drawAll();
    }, [canvasW, canvasH, drawAll]);

    const effectiveStrokeColor = toolMode === 'eraser' ? backgroundColor : brushColor;

    const handlePointerStart = useCallback(
        (e: React.MouseEvent | React.TouchEvent) => {
            e.preventDefault();
            const p = getPoint(e);
            if (!p) return;
            isDrawingRef.current = true;
            onDrawingChange?.(true);
            currentPathRef.current = [p];
            setCurrentStroke({
                id: `doodle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                points: [p],
                color: effectiveStrokeColor,
                width: toolMode === 'eraser' ? Math.max(brushSize * 2, 16) : brushSize,
                opacity: 1,
                x: 0,
                y: 0,
                rotation: 0,
                scale: 1,
            });
        },
        [getPoint, effectiveStrokeColor, brushSize, toolMode, onDrawingChange]
    );

    const handlePointerMove = useCallback(
        (e: React.MouseEvent | React.TouchEvent) => {
            if (!isDrawingRef.current) return;
            const p = getPoint(e);
            if (!p) return;
            currentPathRef.current.push(p);
            setCurrentStroke((prev) =>
                prev ? { ...prev, points: [...currentPathRef.current] } : null
            );
        },
        [getPoint]
    );

    const handlePointerEnd = useCallback(() => {
        if (!isDrawingRef.current) return;
        isDrawingRef.current = false;
        onDrawingChange?.(false);
        const path = currentPathRef.current;
        if (path.length >= 2) {
            const stroke: StrokeData = {
                id: `doodle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                points: path,
                color: effectiveStrokeColor,
                width: toolMode === 'eraser' ? Math.max(brushSize * 2, 16) : brushSize,
                opacity: 1,
                x: 0,
                y: 0,
                rotation: 0,
                scale: 1,
            };
            persistStrokes([...strokes, stroke]);
        }
        setCurrentStroke(null);
        currentPathRef.current = [];
    }, [strokes, effectiveStrokeColor, brushSize, toolMode, persistStrokes, onDrawingChange]);

    useEffect(() => {
        const onUp = () => {
            if (isDrawingRef.current) {
                isDrawingRef.current = false;
                onDrawingChange?.(false);
                const path = currentPathRef.current;
                if (path.length >= 2) {
                    const stroke: StrokeData = {
                        id: `doodle-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                        points: path,
                        color: effectiveStrokeColor,
                        width: toolMode === 'eraser' ? Math.max(brushSize * 2, 16) : brushSize,
                        opacity: 1,
                        x: 0,
                        y: 0,
                        rotation: 0,
                        scale: 1,
                    };
                    persistStrokes([...strokes, stroke]);
                }
                setCurrentStroke(null);
                currentPathRef.current = [];
            }
        };
        window.addEventListener('mouseup', onUp);
        window.addEventListener('touchend', onUp);
        return () => {
            window.removeEventListener('mouseup', onUp);
            window.removeEventListener('touchend', onUp);
        };
    }, [effectiveStrokeColor, brushSize, toolMode, strokes, persistStrokes, onDrawingChange]);

    const handleExport = useCallback(async () => {
        const allStrokes = currentStroke ? [...strokes, currentStroke] : strokes;
        if (allStrokes.length === 0) return;
        const canvasData = {
            strokes: allStrokes,
            textElements: [],
            images: [],
            layers: [],
            backgroundColor,
            aspectRatio: '1:1',
            width: canvasW,
            height: canvasH,
        };
        try {
            const dataUrl = await drawCanvasToImage(
                canvasData as any,
                canvasW,
                canvasH,
                false,
                true
            );
            if (!dataUrl) return;
            const response = await fetch(dataUrl);
            const blob = await response.blob();
            if (!blob?.size) return;

            const { calcInputImageNodeDisplaySize } = await import('../../utils/imageOptimizer');
            const {
                buildDoodleInputImageBaseSettings,
                persistDoodleBlobToInputImageNode,
            } = await import('../../utils/doodleInputImageExport');
            const { OSS_UPLOADING_SETTING_KEY } = await import('../../utils/globalOssMaterial');
            const { isGlobalOssUploadEnabled } = await import('../../utils/mediaHostingOss');

            const wPx = canvasW;
            const hPx = canvasH;
            const displaySize = calcInputImageNodeDisplaySize(wPx, hPx);
            const baseSettings = buildDoodleInputImageBaseSettings(blob, wPx, hPx);
            const worldX = node.x + node.width + 60;
            const worldY = node.y;
            const newId = generateId();

            setNodes((prev) => {
                const newNode = createNode(
                    newId,
                    'input-image',
                    worldX,
                    worldY,
                    '涂鸦画板',
                    undefined,
                    prev,
                );
                newNode.width = displaySize.width;
                newNode.height = displaySize.height;
                newNode.settings = isGlobalOssUploadEnabled()
                    ? { ...baseSettings, [OSS_UPLOADING_SETTING_KEY]: true }
                    : baseSettings;
                return [...prev, newNode];
            });

            await persistDoodleBlobToInputImageNode({
                blob,
                nodeId: newId,
                wPx,
                hPx,
                setNodes,
                baseSettings,
                assetId: `doodle_export_${newId}`,
                ossFileName: `doodle_export_${newId}.png`,
                sourceLabel: 'file://doodle-export',
            });
        } catch (err) {
            console.error('[DoodleCanvasNodeInline] 导出失败:', err);
        }
    }, [strokes, currentStroke, canvasW, canvasH, backgroundColor, node.id, node.x, node.width, node.y, generateId, setNodes]);

    const setBrushSize = (size: number) => {
        updateNode(node.id, { settings: { ...node.settings, doodleBrushSize: size } });
    };
    const setBrushColor = (color: string) => {
        updateNode(node.id, { settings: { ...node.settings, doodleBrushColor: color } });
    };
    const setBackgroundColor = (color: string) => {
        updateNode(node.id, { settings: { ...node.settings, doodleBackgroundColor: color } });
    };
    const setToolMode = (mode: ToolMode) => {
        updateNode(node.id, { settings: { ...node.settings, doodleToolMode: mode } });
    };

    const hasContent = strokes.length > 0 || currentStroke != null;

    return (
        <div
            ref={containerRef}
            className={`relative w-full h-full flex flex-col rounded-2xl overflow-hidden ${isDark ? 'bg-[#1f1f1f]' : 'bg-zinc-100'}`}
        >
            <div
                className="flex-1 min-h-0 relative"
                style={{ touchAction: 'none' }}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
            >
                <canvas
                    ref={canvasRef}
                    width={canvasW}
                    height={canvasH}
                    className="absolute inset-0 w-full h-full block"
                    style={{ touchAction: 'none', cursor: toolMode === 'eraser' ? 'cell' : 'crosshair' }}
                    onMouseDown={handlePointerStart}
                    onMouseMove={handlePointerMove}
                    onMouseLeave={handlePointerEnd}
                    onMouseUp={handlePointerEnd}
                    onTouchStart={handlePointerStart}
                    onTouchMove={handlePointerMove}
                    onTouchEnd={handlePointerEnd}
                />
            </div>

            <div
                ref={toolbarRef}
                className={`flex-shrink-0 flex flex-wrap items-center gap-2 px-2 py-1.5 border-t min-h-[40px] ${isDark ? 'bg-[#1f1f1f]/95 border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}
            >
                <div
                    className="flex items-center gap-1.5 shrink-0 min-w-0 flex-wrap"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center gap-0.5">
                        <button
                            type="button"
                            title={tUi("画笔")}
                            onClick={(e) => { e.stopPropagation(); setToolMode('pen'); }}
                            className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${toolMode === 'pen' ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white') : isDark ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700' : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300'}`}
                        >
                            <PenTool size={14} />
                        </button>
                        <button
                            type="button"
                            title={tUi("橡皮擦")}
                            onClick={(e) => { e.stopPropagation(); setToolMode('eraser'); }}
                            className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${toolMode === 'eraser' ? (isDark ? 'bg-blue-600 text-white' : 'bg-black text-white') : isDark ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700' : 'bg-zinc-200 text-zinc-600 hover:bg-zinc-300'}`}
                        >
                            <Eraser size={14} />
                        </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                        <span className={`text-[10px] shrink-0 w-6 text-right ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`} title={toolMode === 'eraser' ? tUi("橡皮擦 {0}px", Math.max(brushSize * 2, 16)) : tUi("画笔 {0}px", brushSize)}>
                            {toolMode === 'eraser' ? Math.max(brushSize * 2, 16) : brushSize}px
                        </span>
                        <input
                            type="range"
                            min={BRUSH_SIZE_MIN}
                            max={BRUSH_SIZE_MAX}
                            value={brushSize}
                            onChange={(e) => { e.stopPropagation(); setBrushSize(Number(e.target.value)); }}
                            onClick={(e) => e.stopPropagation()}
                            title={toolMode === 'eraser' ? tUi("橡皮擦大小") : tUi("画笔大小")}
                            className={`w-20 h-1.5 rounded-full appearance-none cursor-pointer accent-blue-500 ${isDark ? 'bg-zinc-700' : 'bg-zinc-300'}`}
                        />
                    </div>
                    {toolMode === 'pen' && (
                        <label className="flex items-center gap-1 cursor-pointer" title={tUi("画笔颜色（自由选色）")}>
                            <input
                                type="color"
                                value={toHexColor(brushColor)}
                                onChange={(e) => { e.stopPropagation(); setBrushColor(e.target.value); }}
                                onClick={(e) => e.stopPropagation()}
                                className="w-6 h-6 rounded border border-zinc-500 cursor-pointer bg-transparent overflow-hidden"
                                style={{ padding: 0 }}
                            />
                        </label>
                    )}
                    <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>|</span>
                    <div className="flex items-center gap-0.5">
                        <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setBgColorOpen((o) => !o); }}
                            title={tUi("画布背景色（自由选色）")}
                            className={`flex items-center gap-0.5 px-1.5 py-0.5 rounded border ${
                                isDark
                                    ? `hover:bg-zinc-800 border-transparent ${bgColorOpen ? 'bg-zinc-800' : ''}`
                                    : `border-black bg-black text-white hover:bg-zinc-800 ${bgColorOpen ? 'bg-zinc-800' : ''}`
                            }`}
                        >
                            {bgColorOpen ? <ChevronDown size={12} className={isDark ? 'text-zinc-400' : 'text-white'} /> : <ChevronRight size={12} className={isDark ? 'text-zinc-400' : 'text-white'} />}
                            <Palette size={12} className={isDark ? 'text-zinc-400' : 'text-white'} />
                            <span className={`text-[10px] ${isDark ? 'text-zinc-500' : 'text-white'}`}>{tUi("背景")}</span>
                            <div
                                className={`w-4 h-4 rounded border shrink-0 ${backgroundColor === '#ffffff' || backgroundColor === '#fafafa' || backgroundColor === '#fef3c7' ? 'border-zinc-400' : 'border-transparent'}`}
                                style={{ backgroundColor }}
                            />
                        </button>
                        {bgColorOpen && (
                            <label className="flex items-center gap-1 cursor-pointer" title={tUi("背景色（自由选色）")}>
                                <span className="text-[10px] text-zinc-500">{tUi("选色")}</span>
                                <input
                                    type="color"
                                    value={toHexColor(backgroundColor)}
                                    onChange={(e) => { e.stopPropagation(); setBackgroundColor(e.target.value); }}
                                    onClick={(e) => e.stopPropagation()}
                                    className="w-6 h-6 rounded border border-zinc-500 cursor-pointer bg-transparent overflow-hidden"
                                    style={{ padding: 0 }}
                                />
                            </label>
                        )}
                    </div>
                </div>
                <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleExport(); }}
                    disabled={!hasContent}
                    title={hasContent ? tUi("导出到画布") : tUi("请先绘制")}
                    className={`shrink-0 flex items-center gap-1 px-2 py-1 rounded text-xs ml-auto ${
                        hasContent
                            ? (isDark ? 'bg-blue-600 text-white hover:bg-blue-500' : 'bg-black text-white hover:bg-zinc-800')
                            : isDark ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed' : 'bg-zinc-200 text-zinc-400 cursor-not-allowed'
                    }`}
                >
                    <Download size={14} />
                    {tUi("导出")}</button>
            </div>
        </div>
    );
};

export default DoodleCanvasNodeInline;
