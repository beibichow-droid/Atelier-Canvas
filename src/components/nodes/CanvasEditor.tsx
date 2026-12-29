// 画板编辑器组件
// 复用 huaban/components/FrameNode.tsx 的绘制逻辑，适配到节点内部显示

import React, { useRef, useEffect, useState, useCallback } from 'react';
import type { CanvasData, StrokeData, TextData, ImageData, ShapeData, StickFigureData } from '../../types';
import { ShapeRenderer } from './ShapeRenderer';
import { StickFigureRenderer, createDefaultStickFigure } from './StickFigureRenderer';

// 工具类型（从 huaban/types.ts 复用）
export enum ToolType {
    SELECT = 'SELECT',
    HAND = 'HAND',
    PEN = 'PEN',
    ERASER = 'ERASER',
    TEXT = 'TEXT',
    MASK_PEN = 'MASK_PEN',
    SHAPE = 'SHAPE', // 【新增】几何图形工具
    STICK_FIGURE = 'STICK_FIGURE', // 【新增】火柴人工具
}

export interface BrushSettings {
    color: string;
    width: number;
    opacity: number;
}

export interface EraserSettings {
    size: number; // 橡皮擦大小
}

export interface TextSettings {
    color: string;
    fontFamily: 'sans' | 'serif' | 'mono' | 'script';
    fontSize: 'S' | 'M' | 'L' | 'XL';
    align: 'left' | 'center' | 'right';
    opacity: number;
}

// 【新增】几何图形设置
export interface ShapeSettings {
    type: 'rectangle' | 'circle' | 'triangle' | 'line';
    color: string;
    fillMode: 'stroke' | 'fill';
    strokeWidth: number;
    opacity: number;
}

// 【新增】火柴人设置
export interface StickFigureSettings {
    color: string;
    strokeWidth: number;
    opacity: number;
}

interface CanvasEditorProps {
    width: number;
    height: number;
    canvasData: CanvasData;
    onUpdate: (updates: Partial<CanvasData>) => void;
    isDark: boolean;
    activeTool: ToolType;
    brushSettings: BrushSettings;
    textSettings: TextSettings;
    eraserSettings: EraserSettings; // 【新增】橡皮擦设置
    shapeSettings?: ShapeSettings; // 【新增】几何图形设置
    stickFigureSettings?: StickFigureSettings; // 【新增】火柴人设置
    viewZoom: number;
    activeLayerId?: string; // 【新增】当前活动图层ID
    onSelectLayer?: (layerId: string | null) => void; // 【新增】选中图层的回调
    onSelectImage?: (imageId: string | null) => void; // 【新增】选中图片时回调，供父组件显示旋转/翻转工具栏
    /** 仅当所属画板节点处于选中态时响应 Del，避免误删画板内容而拦掉其它节点删除 */
    keyboardActive?: boolean;
}

export const CanvasEditor: React.FC<CanvasEditorProps> = React.memo(({
    width,
    height,
    canvasData,
    onUpdate,
    isDark,
    activeTool,
    brushSettings,
    textSettings,
    eraserSettings,
    shapeSettings = { type: 'rectangle', color: '#3b82f6', fillMode: 'stroke', strokeWidth: 2, opacity: 1 }, // 默认值
    stickFigureSettings = { color: '#000000', strokeWidth: 2, opacity: 1 }, // 默认值
    viewZoom,
    activeLayerId, // 【新增】当前活动图层ID
    onSelectLayer, // 【新增】选中图层的回调
    onSelectImage, // 【新增】选中图片时回调
    keyboardActive = true,
}: CanvasEditorProps) => {
    const svgRef = useRef<SVGSVGElement>(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [isErasing, setIsErasing] = useState(false);
    const [currentPoints, setCurrentPoints] = useState<{x: number, y: number}[]>([]);
    const [editingTextId, setEditingTextId] = useState<string | null>(null);
    const textAreaRef = useRef<HTMLTextAreaElement>(null);
    
    const [elementDrag, setElementDrag] = useState<{
        type: 'text' | 'image' | 'stroke';
        id: string;
        startX: number;
        startY: number;
        initialX: number;
        initialY: number;
    } | null>(null);
    
    const [elementResize, setElementResize] = useState<{
        id: string;
        handle: string;
        startX: number;
        startY: number;
        initial: {
            x: number;
            y: number;
            w?: number;
            h?: number;
            contentW?: number;
            contentH?: number;
            contentX?: number;
            contentY?: number;
        };
    } | null>(null);
    
    const [selectedStrokeId, setSelectedStrokeId] = useState<string | null>(null);
    const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
    // 记录最近一次交互的文本，作为 Del 删除的兜底目标
    const lastActiveTextIdRef = useRef<string | null>(null);
    // 记录当前鼠标悬停的文本，作为删除兜底（选中状态丢失时仍可删）
    const hoveredTextIdRef = useRef<string | null>(null);
    const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
    const [editingTextValue, setEditingTextValue] = useState<string>(''); // 【新增】文本编辑值状态
    
    // 【新增】选中图片变化时通知父组件（用于显示旋转/翻转工具栏）
    useEffect(() => {
        onSelectImage?.(selectedImageId);
    }, [selectedImageId, onSelectImage]);
    
    // 【新增】几何图形和火柴人的状态
    const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
    const [selectedStickFigureId, setSelectedStickFigureId] = useState<string | null>(null);
    const [isDrawingShape, setIsDrawingShape] = useState(false);
    const [shapeStartPos, setShapeStartPos] = useState<{x: number, y: number} | null>(null);
    const [currentShape, setCurrentShape] = useState<ShapeData | null>(null);
    const [draggedJoint, setDraggedJoint] = useState<{figureId: string, jointName: string} | null>(null);
    
    // 【优化】图片拖拽时仅更新本地偏移，松手再写回数据，并用 RAF 节流，减少卡顿
    const [imageDragOffset, setImageDragOffset] = useState<{ dx: number; dy: number } | null>(null);
    const imageDragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
    const imageDragRafRef = useRef<number | null>(null);
    
    // 【新增】橡皮擦光标位置
    const [eraserCursorPos, setEraserCursorPos] = useState<{x: number, y: number} | null>(null);

    // 获取鼠标位置（相对于画布）
    const getMousePos = useCallback((e: React.MouseEvent<SVGElement | HTMLElement> | MouseEvent) => {
        const rect = svgRef.current?.getBoundingClientRect();
        if (!rect) return { x: 0, y: 0 };
        return { x: (e.clientX - rect.left) / viewZoom, y: (e.clientY - rect.top) / viewZoom };
    }, [viewZoom]);

    // 字体族映射
    const getFontFamily = useCallback((family: string) => {
        switch (family) {
            case 'serif': return 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif';
            case 'mono': return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';
            case 'script': return '"Comic Sans MS", "Chalkboard SE", "Comic Neue", cursive';
            case 'sans': default: return 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
        }
    }, []);

    // 字体大小映射
    const getFontSize = useCallback((size: string, scale: number = 1.0) => {
        let baseSize: number;
        switch (size) {
            case 'XL': baseSize = 36; break; // 36px
            case 'L': baseSize = 24; break;   // 24px
            case 'S': baseSize = 14; break;   // 14px
            case 'M': default: baseSize = 16; break; // 16px
        }
        return `${baseSize * scale}px`;
    }, []);

    // 鼠标按下处理
    const handleMouseDown = useCallback((e: React.MouseEvent<SVGElement | HTMLElement>) => {
        e.stopPropagation(); // 阻止冒泡，避免影响画布拖动
        
        if (activeTool === ToolType.PEN || activeTool === ToolType.MASK_PEN) {
            setIsDrawing(true);
            setCurrentPoints([getMousePos(e)]);
        } else if (activeTool === ToolType.ERASER) {
            setIsErasing(true);
        } else if (activeTool === ToolType.SHAPE && shapeSettings) {
            // 【新增】开始绘制几何图形
            const pos = getMousePos(e);
            setIsDrawingShape(true);
            setShapeStartPos(pos);
            const newShape: ShapeData = {
                id: Date.now().toString(),
                type: shapeSettings.type,
                x: pos.x,
                y: pos.y,
                width: 0,
                height: 0,
                color: shapeSettings.color,
                fillMode: shapeSettings.fillMode,
                strokeWidth: shapeSettings.strokeWidth,
                opacity: shapeSettings.opacity,
                rotation: 0,
                layerId: activeLayerId, // 【新增】添加图层ID
            };
            setCurrentShape(newShape);
        } else if (activeTool === ToolType.STICK_FIGURE && stickFigureSettings) {
            // 空白处单击仅取消选中；空白处双击才创建新火柴人（避免挡住下层后无法再次落笔创建）
            if (e.detail === 1) {
                setSelectedStickFigureId(null);
                return;
            }
            if (e.detail !== 2) return;

            const pos = getMousePos(e);
            const newStickFigure = createDefaultStickFigure(pos.x, pos.y);
            newStickFigure.color = stickFigureSettings.color;
            newStickFigure.strokeWidth = stickFigureSettings.strokeWidth;
            newStickFigure.opacity = stickFigureSettings.opacity;
            newStickFigure.layerId = activeLayerId; // 【新增】添加图层ID
            onUpdate({
                stickFigures: [...(canvasData.stickFigures || []), newStickFigure],
            });
            setSelectedStickFigureId(newStickFigure.id);
        } else if (activeTool === ToolType.TEXT) {
            e.preventDefault(); // 【修复】阻止默认行为，确保可以正常输入
            const pos = getMousePos(e);
            const newId = Date.now().toString();
            const initialContent = '输入文本';
            const newText: TextData = {
                id: newId,
                x: pos.x,
                y: pos.y,
                content: initialContent,
                color: textSettings.color,
                fontSize: textSettings.fontSize,
                fontFamily: textSettings.fontFamily,
                align: textSettings.align,
                opacity: textSettings.opacity,
                scale: 1.0, // 【新增】默认缩放比例
                layerId: activeLayerId, // 【新增】添加图层ID
            };
            onUpdate({
                textElements: [...canvasData.textElements, newText],
            });
            setSelectedTextId(newId);
            lastActiveTextIdRef.current = newId;
            setEditingTextId(newId);
            setEditingTextValue(initialContent); // 【修复】立即设置编辑值，确保可以输入
        } else if (activeTool === ToolType.SELECT) {
            setSelectedStrokeId(null);
            setSelectedTextId(null);
            setSelectedImageId(null);
            setSelectedShapeId(null);
            setSelectedStickFigureId(null);
        }
    }, [activeTool, getMousePos, textSettings, shapeSettings, stickFigureSettings, canvasData.textElements, canvasData.stickFigures, onUpdate]);

    // 元素鼠标按下处理
    const handleElementMouseDown = useCallback((
        e: React.MouseEvent,
        type: 'text' | 'image' | 'stroke',
        id: string,
        x: number,
        y: number
    ) => {
        e.stopPropagation(); // 阻止冒泡
        
        if (activeTool === ToolType.SELECT || activeTool === ToolType.HAND || activeTool === ToolType.TEXT) {
            if (type === 'image') {
                setSelectedImageId(id);
                setSelectedTextId(null);
                setSelectedStrokeId(null);
                // 【新增】选中图片所属的图层
                const img = canvasData.images.find(i => i.id === id);
                if (img?.layerId && onSelectLayer) {
                    onSelectLayer(img.layerId);
                }
            } else if (type === 'text') {
                setSelectedTextId(id);
                lastActiveTextIdRef.current = id;
                setSelectedImageId(null);
                setSelectedStrokeId(null);
                // 【新增】选中文本所属的图层
                const txt = canvasData.textElements.find(t => t.id === id);
                if (txt?.layerId && onSelectLayer) {
                    onSelectLayer(txt.layerId);
                }
            } else if (type === 'stroke') {
                setSelectedStrokeId(id);
                setSelectedTextId(null);
                setSelectedImageId(null);
                // 【新增】选中笔触所属的图层
                const stroke = canvasData.strokes.find(s => s.id === id);
                if (stroke?.layerId && onSelectLayer) {
                    onSelectLayer(stroke.layerId);
                }
            }

            // 文字工具：空白处点击由 SVG 创建新文本；已有文本单击拖动、双击进入编辑（第二次 mousedown 不启动拖拽）
            const skipDragForTextDoubleClick = type === 'text' && e.detail >= 2;
            const allowDragWithTextTool =
                activeTool !== ToolType.TEXT ||
                (type === 'text' && editingTextId !== id);

            if (!skipDragForTextDoubleClick && allowDragWithTextTool) {
                setElementDrag({
                    type,
                    id,
                    startX: e.clientX,
                    startY: e.clientY,
                    initialX: x,
                    initialY: y,
                });
                if (type === 'image') {
                    imageDragOffsetRef.current = { dx: 0, dy: 0 };
                    setImageDragOffset({ dx: 0, dy: 0 });
                }
            }
        }
    }, [activeTool, editingTextId, canvasData.images, canvasData.textElements, canvasData.strokes, onSelectLayer]);
    
    // 图片拉伸开始处理
    const handleImageResizeStart = useCallback((
        e: React.MouseEvent,
        id: string,
        handle: string,
        currImg: ImageData
    ) => {
        e.stopPropagation();
        e.preventDefault();
        setElementResize({
            id,
            handle,
            startX: e.clientX,
            startY: e.clientY,
            initial: {
                x: currImg.x,
                y: currImg.y,
                w: currImg.width,
                h: currImg.height,
                contentW: currImg.contentWidth,
                contentH: currImg.contentHeight,
                contentX: currImg.contentX,
                contentY: currImg.contentY,
            },
        });
    }, []);

    // 鼠标移动和抬起处理
    useEffect(() => {
        const handleMove = (e: MouseEvent) => {
            if (isDrawing) {
                setCurrentPoints(prev => [...prev, getMousePos(e)]);
                return;
            }

            if (isErasing) {
                const pos = getMousePos(e);
                const eraserRadius = eraserSettings.size;
                
                // 【优化】分割笔触而不是删除整条
                const newStrokes: StrokeData[] = [];
                
                canvasData.strokes.forEach(stroke => {
                    // 检查哪些点在橡皮擦范围内
                    const pointsToKeep: boolean[] = stroke.points.map(p => {
                        const absX = stroke.x + p.x;
                        const absY = stroke.y + p.y;
                        const dist = Math.sqrt(Math.pow(absX - pos.x, 2) + Math.pow(absY - pos.y, 2));
                        return dist >= eraserRadius + (stroke.width / 2);
                    });
                    
                    // 如果所有点都保留，直接添加整条笔触
                    if (pointsToKeep.every(keep => keep)) {
                        newStrokes.push(stroke);
                        return;
                    }
                    
                    // 如果所有点都被擦除，跳过这条笔触
                    if (pointsToKeep.every(keep => !keep)) {
                        return;
                    }
                    
                    // 分割笔触：找到连续保留的点段
                    let currentSegment: {x: number, y: number}[] = [];
                    
                    for (let i = 0; i < stroke.points.length; i++) {
                        if (pointsToKeep[i]) {
                            currentSegment.push(stroke.points[i]);
                        } else {
                            // 遇到被擦除的点，保存当前段（如果有足够的点）
                            if (currentSegment.length >= 2) {
                                // 计算新段的中心点
                                const xs = currentSegment.map(p => stroke.x + p.x);
                                const ys = currentSegment.map(p => stroke.y + p.y);
                                const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
                                const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
                                
                                newStrokes.push({
                                    ...stroke,
                                    id: `${stroke.id}-split-${newStrokes.length}`,
                                    points: currentSegment.map(p => ({
                                        x: stroke.x + p.x - cx,
                                        y: stroke.y + p.y - cy
                                    })),
                                    x: cx,
                                    y: cy,
                                });
                            }
                            currentSegment = [];
                        }
                    }
                    
                    // 保存最后一段
                    if (currentSegment.length >= 2) {
                        const xs = currentSegment.map(p => stroke.x + p.x);
                        const ys = currentSegment.map(p => stroke.y + p.y);
                        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
                        const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
                        
                        newStrokes.push({
                            ...stroke,
                            id: `${stroke.id}-split-${newStrokes.length}`,
                            points: currentSegment.map(p => ({
                                x: stroke.x + p.x - cx,
                                y: stroke.y + p.y - cy
                            })),
                            x: cx,
                            y: cy,
                        });
                    }
                });
                
                if (newStrokes.length !== canvasData.strokes.length) {
                    onUpdate({ strokes: newStrokes });
                }
                return;
            }

            // 【新增】几何图形绘制中
            if (isDrawingShape && shapeStartPos && currentShape) {
                const pos = getMousePos(e);
                const width = Math.abs(pos.x - shapeStartPos.x);
                const height = Math.abs(pos.y - shapeStartPos.y);
                const x = Math.min(pos.x, shapeStartPos.x);
                const y = Math.min(pos.y, shapeStartPos.y);
                
                setCurrentShape({
                    ...currentShape,
                    x, y, width, height
                });
                return;
            }

            // 【新增】火柴人关节拖动
            if (draggedJoint) {
                const pos = getMousePos(e);
                const updatedFigures = (canvasData.stickFigures || []).map(figure => {
                    if (figure.id === draggedJoint.figureId) {
                        return {
                            ...figure,
                            joints: {
                                ...figure.joints,
                                [draggedJoint.jointName]: {
                                    x: (pos.x - figure.x) / figure.scale,
                                    y: (pos.y - figure.y) / figure.scale,
                                }
                            }
                        };
                    }
                    return figure;
                });
                onUpdate({ stickFigures: updatedFigures });
                return;
            }

            if (elementResize) {
                e.stopPropagation();
                const dx = (e.clientX - elementResize.startX) / viewZoom;
                const dy = (e.clientY - elementResize.startY) / viewZoom;

                {
                    const { initial, handle } = elementResize;
                    const w = initial.w ?? 1;
                    const h = initial.h ?? 1;
                    const initContentW = initial.contentW ?? w;
                    const initContentH = initial.contentH ?? h;
                    const initContentX = initial.contentX ?? 0;
                    const initContentY = initial.contentY ?? 0;

                    let newX = initial.x;
                    let newY = initial.y;
                    let newW = w;
                    let newH = h;
                    let newContentW = initContentW;
                    let newContentH = initContentH;
                    let newContentX = initContentX;
                    let newContentY = initContentY;

                    // 角点拖拽 -> 缩放（保持宽高比）
                    if (handle.length === 2) {
                        const isProportional = e.ctrlKey || e.metaKey;
                        const ratio = w / h;

                        let candidateW = w;
                        let candidateH = h;

                        if (handle.includes('e')) candidateW = w + dx;
                        if (handle.includes('w')) candidateW = w - dx;
                        if (handle.includes('s')) candidateH = h + dy;
                        if (handle.includes('n')) candidateH = h - dy;

                        candidateW = Math.max(20, candidateW);
                        candidateH = Math.max(20, candidateH);

                        if (isProportional) {
                            const deltaW = Math.abs(candidateW - w) / w;
                            const deltaH = Math.abs(candidateH - h) / h;

                            if (deltaW > deltaH) {
                                newW = candidateW;
                                newH = newW / ratio;
                            } else {
                                newH = candidateH;
                                newW = newH * ratio;
                            }
                        } else {
                            newW = candidateW;
                            newH = candidateH;
                        }

                        if (handle.includes('w')) {
                            newX = initial.x + (w - newW);
                        } else {
                            newX = initial.x;
                        }

                        if (handle.includes('n')) {
                            newY = initial.y + (h - newH);
                        } else {
                            newY = initial.y;
                        }

                        const scaleRatioX = newW / w;
                        const scaleRatioY = newH / h;

                        newContentW = initContentW * scaleRatioX;
                        newContentH = initContentH * scaleRatioY;
                        newContentX = initContentX * scaleRatioX;
                        newContentY = initContentY * scaleRatioY;
                    } else {
                        // 边缘拖拽 -> 裁剪
                        if (handle === 'e') {
                            newW = Math.max(20, w + dx);
                        } else if (handle === 's') {
                            newH = Math.max(20, h + dy);
                        } else if (handle === 'w') {
                            newW = Math.max(20, w - dx);
                            newX = initial.x + (w - newW);
                            newContentX = initContentX - (newX - initial.x);
                        } else if (handle === 'n') {
                            newH = Math.max(20, h - dy);
                            newY = initial.y + (h - newH);
                            newContentY = initContentY - (newY - initial.y);
                        }
                    }

                    const newImages: ImageData[] = canvasData.images.map(img =>
                        img.id === elementResize.id
                            ? {
                                  ...img,
                                  x: newX,
                                  y: newY,
                                  width: newW,
                                  height: newH,
                                  contentWidth: newContentW,
                                  contentHeight: newContentH,
                                  contentX: newContentX,
                                  contentY: newContentY,
                              }
                            : img
                    );
                    onUpdate({ images: newImages });
                }
                return;
            }

            if (elementDrag) {
                const dx = (e.clientX - elementDrag.startX) / viewZoom;
                const dy = (e.clientY - elementDrag.startY) / viewZoom;

                if (elementDrag.type === 'image') {
                    const img = canvasData.images.find(i => i.id === elementDrag.id);
                    if (img) {
                        const M = 40; // 至少保留 40px 在画板内，便于拖回
                        let newX = elementDrag.initialX + dx;
                        let newY = elementDrag.initialY + dy;
                        newX = Math.max(-img.width + M, Math.min(width - M, newX));
                        newY = Math.max(-img.height + M, Math.min(height - M, newY));
                        const offsetX = newX - elementDrag.initialX;
                        const offsetY = newY - elementDrag.initialY;
                        imageDragOffsetRef.current = { dx: offsetX, dy: offsetY };
                        if (imageDragRafRef.current == null) {
                            imageDragRafRef.current = requestAnimationFrame(() => {
                                imageDragRafRef.current = null;
                                setImageDragOffset({ ...imageDragOffsetRef.current });
                            });
                        }
                    }
                } else if (elementDrag.type === 'text') {
                    const newTexts = canvasData.textElements.map(txt =>
                        txt.id === elementDrag.id
                            ? { ...txt, x: elementDrag.initialX + dx, y: elementDrag.initialY + dy }
                            : txt
                    );
                    onUpdate({ textElements: newTexts });
                } else if (elementDrag.type === 'stroke') {
                    // 检查是否是几何图形
                    const shape = (canvasData.shapes || []).find(s => s.id === elementDrag.id);
                    if (shape) {
                        const newShapes = (canvasData.shapes || []).map(s =>
                            s.id === elementDrag.id
                                ? { ...s, x: elementDrag.initialX + dx, y: elementDrag.initialY + dy }
                                : s
                        );
                        onUpdate({ shapes: newShapes });
                    } else {
                        // 检查是否是火柴人
                        const figure = (canvasData.stickFigures || []).find(f => f.id === elementDrag.id);
                        if (figure) {
                            const newFigures = (canvasData.stickFigures || []).map(f =>
                                f.id === elementDrag.id
                                    ? { ...f, x: elementDrag.initialX + dx, y: elementDrag.initialY + dy }
                                    : f
                            );
                            onUpdate({ stickFigures: newFigures });
                        } else {
                            // 普通笔触
                            const newStrokes = canvasData.strokes.map(s =>
                                s.id === elementDrag.id
                                    ? { ...s, x: elementDrag.initialX + dx, y: elementDrag.initialY + dy }
                                    : s
                            );
                            onUpdate({ strokes: newStrokes });
                        }
                    }
                }
            }
        };

        const handleUp = () => {
            if (isDrawing) {
                setIsDrawing(false);
                if (currentPoints.length > 1) {
                    const xs = currentPoints.map(p => p.x);
                    const ys = currentPoints.map(p => p.y);
                    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
                    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
                    
                    const newStroke: StrokeData = {
                        id: Date.now().toString(),
                        points: currentPoints.map(p => ({ x: p.x - cx, y: p.y - cy })),
                        color: activeTool === ToolType.MASK_PEN ? '#a855f7' : brushSettings.color,
                        width: activeTool === ToolType.MASK_PEN ? 20 : brushSettings.width,
                        opacity: activeTool === ToolType.MASK_PEN ? 0.5 : brushSettings.opacity,
                        x: cx,
                        y: cy,
                        rotation: 0,
                        scale: 1,
                        layerId: activeLayerId, // 【新增】添加图层ID
                    };

                    if (activeTool === ToolType.MASK_PEN) {
                        onUpdate({
                            maskStrokes: [...(canvasData.maskStrokes || []), newStroke],
                        });
                    } else {
                        onUpdate({
                            strokes: [...canvasData.strokes, newStroke],
                        });
                    }
                }
                setCurrentPoints([]);
            }
            if (isErasing) {
                setIsErasing(false);
            }
            // 【新增】完成几何图形绘制
            if (isDrawingShape && currentShape) {
                if (currentShape.width > 5 && currentShape.height > 5) {
                    onUpdate({
                        shapes: [...(canvasData.shapes || []), currentShape],
                    });
                }
                setIsDrawingShape(false);
                setShapeStartPos(null);
                setCurrentShape(null);
            }
            // 【新增】完成火柴人关节拖动
            if (draggedJoint) {
                setDraggedJoint(null);
            }
            // 【优化】图片拖拽结束：写回最终位置并清除本地偏移
            if (elementDrag?.type === 'image') {
                if (imageDragRafRef.current != null) {
                    cancelAnimationFrame(imageDragRafRef.current);
                    imageDragRafRef.current = null;
                }
                const final = imageDragOffsetRef.current;
                const newImages = canvasData.images.map(im =>
                    im.id === elementDrag.id
                        ? { ...im, x: elementDrag.initialX + final.dx, y: elementDrag.initialY + final.dy }
                        : im
                );
                onUpdate({ images: newImages });
                setImageDragOffset(null);
                imageDragOffsetRef.current = { dx: 0, dy: 0 };
            }
            setElementDrag(null);
            setElementResize(null);
        };

        if (isDrawing || isErasing || elementDrag || elementResize || isDrawingShape || draggedJoint) {
            window.addEventListener('mousemove', handleMove);
            window.addEventListener('mouseup', handleUp);
        }
        
        return () => {
            window.removeEventListener('mousemove', handleMove);
            window.removeEventListener('mouseup', handleUp);
        };
    }, [isDrawing, isErasing, currentPoints, elementDrag, elementResize, isDrawingShape, shapeStartPos, currentShape, draggedJoint, canvasData.strokes, canvasData.images, canvasData.shapes, canvasData.stickFigures, activeTool, brushSettings, eraserSettings, shapeSettings, stickFigureSettings, onUpdate, getMousePos, viewZoom, width, height]);

    // 文本编辑焦点处理
    useEffect(() => {
        if (editingTextId && textAreaRef.current) {
            const textElement = canvasData.textElements.find(t => t.id === editingTextId);
            if (textElement) {
                // 【修复】确保编辑值正确设置
                if (editingTextValue !== textElement.content) {
                    setEditingTextValue(textElement.content);
                }
                // 【修复】使用 setTimeout 确保 DOM 更新后再聚焦
                setTimeout(() => {
                    if (textAreaRef.current) {
                        textAreaRef.current.focus();
                        // 如果是新创建的文本，选中全部；如果是编辑已有文本，不选中
                        if (textElement.content === '输入文本') {
                            textAreaRef.current.select();
                        } else {
                            const len = textAreaRef.current.value.length;
                            textAreaRef.current.setSelectionRange(len, len);
                        }
                    }
                }, 0);
            }
        } else {
            // 【修复】退出编辑时清空编辑值
            setEditingTextValue('');
        }
    }, [editingTextId, canvasData.textElements]);

    // 【新增】文字工具下：选中文本后，底部文字设置（颜色/字号等）实时作用到该文本
    useEffect(() => {
        if (activeTool !== ToolType.TEXT) return;
        if (!selectedTextId) return;

        const target = canvasData.textElements.find(t => t.id === selectedTextId);
        if (!target) return;

        const next: TextData = {
            ...target,
            color: textSettings.color,
            fontSize: textSettings.fontSize,
            fontFamily: textSettings.fontFamily,
            align: textSettings.align,
            opacity: textSettings.opacity,
        };

        const unchanged =
            next.color === target.color &&
            next.fontSize === target.fontSize &&
            next.fontFamily === target.fontFamily &&
            next.align === target.align &&
            next.opacity === target.opacity;

        if (unchanged) return;

        const newTexts = canvasData.textElements.map(t => (t.id === selectedTextId ? next : t));
        onUpdate({ textElements: newTexts });
    }, [activeTool, selectedTextId, textSettings, canvasData.textElements, onUpdate]);
    
    // 【新增】选中文本元素或图片元素时，按 Del 键删除
    // 【修复】仅在所属画板节点选中时拦截 Del，否则会抢走其它节点（如导出的图片输入）的删除快捷键
    useEffect(() => {
        if (!keyboardActive) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            // 检查是否在输入框中（避免误删）
            const target = e.target as HTMLElement;
            if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable) {
                return; // 如果在输入框中，不处理
            }
            
            const isDeleteLikeKey =
                e.key === 'Delete' ||
                e.key === 'Del' ||
                e.code === 'Delete' ||
                e.key === 'Backspace' ||
                e.code === 'Backspace';

            // 支持 Delete/Del/Backspace 都可删除整条批注对象（非输入态）
            if (isDeleteLikeKey) {
                // 删除选中的文本元素（优先当前选中，其次最近一次交互文本）
                // 这里不再依赖 editingTextId，避免“已选中但编辑态残留”导致 Del 无效。
                // 上面的输入框/textarea/contentEditable 判断已经能防止误删正在输入的文本。
                // 【修复】不把 hoveredText 当作删除目标，避免未真正选中时误拦 Del
                const textIdToDelete = selectedTextId || lastActiveTextIdRef.current;
                if (textIdToDelete) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation?.();
                    
                    const newTexts = canvasData.textElements.filter(txt => txt.id !== textIdToDelete);
                    onUpdate({ textElements: newTexts });
                    setSelectedTextId(null);
                    lastActiveTextIdRef.current = null;
                    hoveredTextIdRef.current = null;
                    setEditingTextId(null);
                    setEditingTextValue('');
                    return;
                }
                
                // 【新增】删除选中的图片元素
                if (selectedImageId) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation?.();
                    
                    const newImages = canvasData.images.filter(img => img.id !== selectedImageId);
                    onUpdate({ images: newImages });
                    setSelectedImageId(null);
                    return;
                }

                // 【新增】删除选中的笔触
                if (selectedStrokeId) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation?.();
                    
                    const newStrokes = canvasData.strokes.filter(s => s.id !== selectedStrokeId);
                    onUpdate({ strokes: newStrokes });
                    setSelectedStrokeId(null);
                    return;
                }

                // 【新增】删除选中的几何图形
                if (selectedShapeId) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation?.();
                    
                    const newShapes = (canvasData.shapes || []).filter(s => s.id !== selectedShapeId);
                    onUpdate({ shapes: newShapes });
                    setSelectedShapeId(null);
                    return;
                }

                // 【新增】删除选中的火柴人
                if (selectedStickFigureId) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation?.();
                    
                    const newFigures = (canvasData.stickFigures || []).filter(f => f.id !== selectedStickFigureId);
                    onUpdate({ stickFigures: newFigures });
                    setSelectedStickFigureId(null);
                    return;
                }
            }
        };
        
        // 使用 capture 阶段，避免被上层画布/节点快捷键拦截导致 Del 不生效
        window.addEventListener('keydown', handleKeyDown, true);
        return () => {
            window.removeEventListener('keydown', handleKeyDown, true);
        };
    }, [keyboardActive, selectedTextId, selectedImageId, selectedStrokeId, selectedShapeId, selectedStickFigureId, canvasData.textElements, canvasData.images, canvasData.strokes, canvasData.shapes, canvasData.stickFigures, onUpdate]);

    // 画板节点取消选中时，清空内部选中，避免下次误拦 Del / 虚态误解
    useEffect(() => {
        if (keyboardActive) return;
        setSelectedImageId(null);
        setSelectedTextId(null);
        setSelectedStrokeId(null);
        setSelectedShapeId(null);
        setSelectedStickFigureId(null);
        lastActiveTextIdRef.current = null;
        hoveredTextIdRef.current = null;
        setEditingTextId(null);
        setEditingTextValue('');
    }, [keyboardActive]);

    const isDrawingMode = activeTool === ToolType.PEN || activeTool === ToolType.MASK_PEN || activeTool === ToolType.ERASER || activeTool === ToolType.SHAPE || activeTool === ToolType.STICK_FIGURE;
    
    // 【新增】获取可见元素（过滤隐藏图层）
    const getVisibleElements = useCallback(<T extends { layerId?: string }>(elements: T[]): T[] => {
        const layers = canvasData.layers || [];
        const layerMap = new Map(layers.map(l => [l.id, l]));
        
        return elements.filter(el => {
            if (!el.layerId) return true; // 没有图层ID的元素默认可见
            const layer = layerMap.get(el.layerId);
            return layer?.visible !== false; // 只过滤掉明确隐藏的图层
        });
    }, [canvasData.layers]);
    
    // 【新增】按图层 zIndex 统一排序所有元素
    const getAllElementsSortedByLayer = useCallback(() => {
        const layers = canvasData.layers || [];
        const layerMap = new Map(layers.map(l => [l.id, l]));
        
        // 收集所有元素及其图层信息
        const allElements: Array<{
            type: 'image' | 'stroke' | 'text' | 'shape' | 'stickFigure';
            data: any;
            layerId?: string;
            zIndex: number;
        }> = [];
        
        // 添加图片
        canvasData.images.forEach(img => {
            const layer = img.layerId ? layerMap.get(img.layerId) : null;
            if (!img.layerId || layer?.visible !== false) {
                allElements.push({
                    type: 'image',
                    data: img,
                    layerId: img.layerId,
                    zIndex: layer?.zIndex ?? 0,
                });
            }
        });
        
        // 添加笔触
        canvasData.strokes.forEach(stroke => {
            const layer = stroke.layerId ? layerMap.get(stroke.layerId) : null;
            if (!stroke.layerId || layer?.visible !== false) {
                allElements.push({
                    type: 'stroke',
                    data: stroke,
                    layerId: stroke.layerId,
                    zIndex: layer?.zIndex ?? 0,
                });
            }
        });
        
        // 添加文本
        canvasData.textElements.forEach(text => {
            const layer = text.layerId ? layerMap.get(text.layerId) : null;
            if (!text.layerId || layer?.visible !== false) {
                allElements.push({
                    type: 'text',
                    data: text,
                    layerId: text.layerId,
                    zIndex: layer?.zIndex ?? 0,
                });
            }
        });
        
        // 添加几何图形
        (canvasData.shapes || []).forEach(shape => {
            const layer = shape.layerId ? layerMap.get(shape.layerId) : null;
            if (!shape.layerId || layer?.visible !== false) {
                allElements.push({
                    type: 'shape',
                    data: shape,
                    layerId: shape.layerId,
                    zIndex: layer?.zIndex ?? 0,
                });
            }
        });
        
        // 添加火柴人
        (canvasData.stickFigures || []).forEach(figure => {
            const layer = figure.layerId ? layerMap.get(figure.layerId) : null;
            if (!figure.layerId || layer?.visible !== false) {
                allElements.push({
                    type: 'stickFigure',
                    data: figure,
                    layerId: figure.layerId,
                    zIndex: layer?.zIndex ?? 0,
                });
            }
        });
        
        // 按 zIndex 排序（从小到大，底层在前）
        return allElements.sort((a, b) => a.zIndex - b.zIndex);
    }, [canvasData]);
    
    // 【新增】检查元素是否可编辑（图层未锁定）
    const isElementEditable = useCallback((layerId?: string) => {
        if (!layerId) return true;
        const layers = canvasData.layers || [];
        const layer = layers.find(l => l.id === layerId);
        return layer?.locked !== true;
    }, [canvasData.layers]);
    
    // 【新增】计算笔触的包围盒（用于更大的选中区域）
    const getStrokeBoundingBox = useCallback((stroke: StrokeData) => {
        if (stroke.points.length === 0) return { x: stroke.x, y: stroke.y, width: 0, height: 0 };
        
        const xs = stroke.points.map(p => stroke.x + p.x);
        const ys = stroke.points.map(p => stroke.y + p.y);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        
        // 添加一些边距，使选中区域更大
        const padding = Math.max(stroke.width * 2, 10);
        
        return {
            x: minX - padding,
            y: minY - padding,
            width: maxX - minX + padding * 2,
            height: maxY - minY + padding * 2,
        };
    }, []);
    
    // 【新增】点击画布外时，关闭文本编辑框
    useEffect(() => {
        if (!editingTextId) return;
        
        const handleClickOutside = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            
            // 如果点击的是文本编辑相关的元素，不关闭
            if (target.closest('[data-text-editor]')) {
                return;
            }
            
            // 如果点击的是画布编辑器内部的其他元素，不关闭
            if (target.closest('.absolute.inset-0')) {
                return;
            }
            
            // 其他情况，关闭文本编辑
            setEditingTextId(null);
            setEditingTextValue('');
        };
        
        // 延迟添加监听器，避免立即触发（给点击事件时间完成）
        const timer = setTimeout(() => {
            document.addEventListener('mousedown', handleClickOutside, true);
        }, 100);
        
        return () => {
            clearTimeout(timer);
            document.removeEventListener('mousedown', handleClickOutside, true);
        };
    }, [editingTextId]);

    return (
        <div 
            className="absolute inset-0 w-full h-full" 
            style={{ width, height }}
            data-text-editor="canvas"
            onClick={(e) => {
                // 【新增】点击空白处取消所有选中状态
                if (activeTool === ToolType.SELECT && e.target === e.currentTarget) {
                    setSelectedStrokeId(null);
                    setSelectedTextId(null);
                    setSelectedImageId(null);
                    setSelectedShapeId(null);
                    setSelectedStickFigureId(null);
                }
            }}
        >
            {/* 图片元素层 */}
            {getVisibleElements(canvasData.images).map(img => {
                const cW = img.contentWidth ?? img.width;
                const cH = img.contentHeight ?? img.height;
                const cX = img.contentX ?? 0;
                const cY = img.contentY ?? 0;
                
                // 【新增】根据图层zIndex计算元素的z-index
                const layers = canvasData.layers || [];
                const layer = img.layerId ? layers.find(l => l.id === img.layerId) : null;
                const zIndex = layer ? layer.zIndex * 10 + 20 : 20; // 基础z-index为20，每个图层间隔10
                
                // 【新增】判断是否属于选中的图层
                const isInSelectedLayer = activeLayerId && img.layerId === activeLayerId;

                // 【优化】当前图片是否正在被拖拽（用本地偏移做平滑跟随，松手再写回）
                const isDraggingThisImage = elementDrag?.type === 'image' && elementDrag.id === img.id && imageDragOffset;

                return (
                    <div
                        key={img.id}
                        onMouseDown={(e) => {
                            if (isElementEditable(img.layerId)) {
                                handleElementMouseDown(e, 'image', img.id, img.x, img.y);
                            }
                        }}
                        className={`absolute select-none ${
                            (activeTool === ToolType.SELECT || activeTool === ToolType.HAND) && isElementEditable(img.layerId)
                                ? 'pointer-events-auto cursor-move'
                                : 'pointer-events-none'
                        }`}
                        style={{
                            left: img.x,
                            top: img.y,
                            width: img.width,
                            height: img.height,
                            opacity: img.opacity,
                            zIndex: zIndex, // 【修改】使用动态z-index
                            ...(isDraggingThisImage ? {
                                transform: `translate(${imageDragOffset!.dx}px, ${imageDragOffset!.dy}px)`,
                                willChange: 'transform',
                            } : {}),
                        }}
                    >
                        <div
                            className={`w-full h-full relative ${
                                selectedImageId === img.id 
                                    ? 'ring-2 ring-blue-500' 
                                    : isInSelectedLayer 
                                        ? 'ring-2 ring-blue-400/50' // 【新增】图层选中时的高亮
                                        : ''
                            }`}
                            style={{
                                transformOrigin: '50% 50%',
                                transform: `rotate(${img.rotation ?? 0}deg) scaleX(${img.flipHorizontal ? -1 : 1}) scaleY(${img.flipVertical ? -1 : 1})`,
                            }}
                        >
                            <div className="absolute inset-0 overflow-hidden">
                                <img
                                    src={img.src}
                                    className="absolute max-w-none pointer-events-none"
                                    style={{
                                        width: cW,
                                        height: cH,
                                        left: cX,
                                        top: cY,
                                    }}
                                    alt="User Element"
                                />
                            </div>
                            
                            {/* 拉伸手柄（仅在选中且使用选择工具时显示） */}
                            {selectedImageId === img.id && activeTool === ToolType.SELECT && (
                                <>
                                    {/* 角点手柄（缩放） */}
                                    <div
                                        className="absolute -top-1 -left-1 w-3 h-3 bg-white border border-blue-500 rounded-full cursor-nw-resize z-50"
                                        onMouseDown={(e) => handleImageResizeStart(e, img.id, 'nw', img)}
                                    />
                                    <div
                                        className="absolute -top-1 -right-1 w-3 h-3 bg-white border border-blue-500 rounded-full cursor-ne-resize z-50"
                                        onMouseDown={(e) => handleImageResizeStart(e, img.id, 'ne', img)}
                                    />
                                    <div
                                        className="absolute -bottom-1 -left-1 w-3 h-3 bg-white border border-blue-500 rounded-full cursor-sw-resize z-50"
                                        onMouseDown={(e) => handleImageResizeStart(e, img.id, 'sw', img)}
                                    />
                                    <div
                                        className="absolute -bottom-1 -right-1 w-3 h-3 bg-white border border-blue-500 rounded-full cursor-se-resize z-50"
                                        onMouseDown={(e) => handleImageResizeStart(e, img.id, 'se', img)}
                                    />
                                    
                                    {/* 边缘手柄（裁剪） */}
                                    <div
                                        className="absolute top-1/2 -translate-y-1/2 -left-1 w-3 h-3 bg-white border border-blue-500 rounded-full cursor-ew-resize z-50"
                                        onMouseDown={(e) => handleImageResizeStart(e, img.id, 'w', img)}
                                    />
                                    <div
                                        className="absolute top-1/2 -translate-y-1/2 -right-1 w-3 h-3 bg-white border border-blue-500 rounded-full cursor-ew-resize z-50"
                                        onMouseDown={(e) => handleImageResizeStart(e, img.id, 'e', img)}
                                    />
                                    <div
                                        className="absolute left-1/2 -translate-x-1/2 -top-1 w-3 h-3 bg-white border border-blue-500 rounded-full cursor-ns-resize z-50"
                                        onMouseDown={(e) => handleImageResizeStart(e, img.id, 'n', img)}
                                    />
                                    <div
                                        className="absolute left-1/2 -translate-x-1/2 -bottom-1 w-3 h-3 bg-white border border-blue-500 rounded-full cursor-ns-resize z-50"
                                        onMouseDown={(e) => handleImageResizeStart(e, img.id, 's', img)}
                                    />
                                </>
                            )}
                        </div>
                    </div>
                );
            })}

            {/* SVG 绘制层 - 笔触（每个笔触独立SVG，支持图层z-index） */}
            {getVisibleElements(canvasData.strokes).map(s => {
                const bbox = getStrokeBoundingBox(s);
                const layers = canvasData.layers || [];
                const layer = s.layerId ? layers.find(l => l.id === s.layerId) : null;
                const zIndex = layer ? layer.zIndex * 10 + 30 : 30; // 基础z-index为30
                
                // 【新增】判断是否属于选中的图层
                const isInSelectedLayer = activeLayerId && s.layerId === activeLayerId;
                
                return (
                    <svg
                        key={s.id}
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        style={{ zIndex }}
                    >
                        <g>
                            {/* 【新增】透明包围盒，用于更大的选中区域 */}
                            {activeTool === ToolType.SELECT && isElementEditable(s.layerId) && (
                                <rect
                                    x={bbox.x}
                                    y={bbox.y}
                                    width={bbox.width}
                                    height={bbox.height}
                                    fill="transparent"
                                    stroke="none"
                                    className="cursor-pointer pointer-events-auto"
                                    onMouseDown={(e) => {
                                        if (isElementEditable(s.layerId)) {
                                            e.stopPropagation();
                                            handleElementMouseDown(e as unknown as React.MouseEvent, 'stroke', s.id, s.x, s.y);
                                        }
                                    }}
                                />
                            )}
                            {/* 选中高亮或图层高亮 */}
                            {(selectedStrokeId === s.id || isInSelectedLayer) && (
                                <path
                                    d={`M ${s.points.map(p => `${s.x + p.x} ${s.y + p.y}`).join(' L ')}`}
                                    fill="none"
                                    stroke={selectedStrokeId === s.id ? '#3b82f6' : '#60a5fa'}
                                    strokeWidth={s.width + 4}
                                    strokeLinecap="round"
                                    opacity={selectedStrokeId === s.id ? 0.5 : 0.3}
                                    pointerEvents="none"
                                />
                            )}
                            {/* 实际笔触 */}
                            <path
                                d={`M ${s.points.map(p => `${s.x + p.x} ${s.y + p.y}`).join(' L ')}`}
                                fill="none"
                                stroke={s.color}
                                strokeWidth={s.width}
                                strokeLinecap="round"
                                strokeOpacity={s.opacity}
                                pointerEvents="none"
                            />
                        </g>
                    </svg>
                );
            })}
            
            {/* SVG 绘制层 - 几何图形（每个图形独立SVG，支持图层z-index） */}
            {getVisibleElements(canvasData.shapes || []).map(shape => {
                const layers = canvasData.layers || [];
                const layer = shape.layerId ? layers.find(l => l.id === shape.layerId) : null;
                const zIndex = layer ? layer.zIndex * 10 + 30 : 30;
                
                // 【新增】判断是否属于选中的图层
                const isInSelectedLayer = activeLayerId && shape.layerId === activeLayerId;
                
                return (
                    <svg
                        key={shape.id}
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        style={{ zIndex }}
                    >
                        <ShapeRenderer
                            shape={shape}
                            isSelected={selectedShapeId === shape.id}
                            isInSelectedLayer={!!isInSelectedLayer} // 【新增】传递图层选中状态
                            onSelect={() => {
                                if (activeTool === ToolType.SELECT && isElementEditable(shape.layerId)) {
                                    setSelectedShapeId(shape.id);
                                    setSelectedTextId(null);
                                    setSelectedImageId(null);
                                    setSelectedStrokeId(null);
                                    setSelectedStickFigureId(null);
                                    if (shape.layerId && onSelectLayer) {
                                        onSelectLayer(shape.layerId);
                                    }
                                }
                            }}
                            onDragStart={(e) => {
                                if (activeTool === ToolType.SELECT && isElementEditable(shape.layerId)) {
                                    setElementDrag({
                                        type: 'stroke',
                                        id: shape.id,
                                        startX: e.clientX,
                                        startY: e.clientY,
                                        initialX: shape.x,
                                        initialY: shape.y,
                                    });
                                }
                            }}
                            onResizeStart={(e, handle) => {
                                e.stopPropagation();
                            }}
                        />
                    </svg>
                );
            })}
            
            {/* SVG 绘制层 - 火柴人（每个火柴人独立SVG，支持图层z-index） */}
            {getVisibleElements(canvasData.stickFigures || []).map(figure => {
                const layers = canvasData.layers || [];
                const layer = figure.layerId ? layers.find(l => l.id === figure.layerId) : null;
                // 火柴人工具下顶层交互 SVG 为 z-[1000]，否则点击会先落到交互层并重复创建火柴人；
                // 提到 1100+ 以便点到已有火柴人时选中/拖关节/拖整体。
                const zIndex =
                    activeTool === ToolType.STICK_FIGURE
                        ? (layer ? layer.zIndex * 10 + 1100 : 1100)
                        : layer
                            ? layer.zIndex * 10 + 30
                            : 30;

                // 【新增】判断是否属于选中的图层
                const isInSelectedLayer = activeLayerId && figure.layerId === activeLayerId;

                const canInteractStickFigure =
                    (activeTool === ToolType.SELECT || activeTool === ToolType.STICK_FIGURE) &&
                    isElementEditable(figure.layerId);

                return (
                    <svg
                        key={figure.id}
                        className="absolute inset-0 w-full h-full pointer-events-none"
                        style={{ zIndex }}
                    >
                        <StickFigureRenderer
                            stickFigure={figure}
                            isSelected={selectedStickFigureId === figure.id}
                            isInSelectedLayer={!!isInSelectedLayer} // 【新增】传递图层选中状态
                            onSelect={() => {
                                if (canInteractStickFigure) {
                                    setSelectedStickFigureId(figure.id);
                                    setSelectedTextId(null);
                                    setSelectedImageId(null);
                                    setSelectedStrokeId(null);
                                    setSelectedShapeId(null);
                                    if (figure.layerId && onSelectLayer) {
                                        onSelectLayer(figure.layerId);
                                    }
                                }
                            }}
                            onDragStart={(e) => {
                                if (canInteractStickFigure) {
                                    setElementDrag({
                                        type: 'stroke',
                                        id: figure.id,
                                        startX: e.clientX,
                                        startY: e.clientY,
                                        initialX: figure.x,
                                        initialY: figure.y,
                                    });
                                }
                            }}
                            onJointDragStart={(e, jointName) => {
                                if (canInteractStickFigure) {
                                    e.stopPropagation();
                                    setDraggedJoint({ figureId: figure.id, jointName });
                                }
                            }}
                        />
                    </svg>
                );
            })}

            {/* SVG 绘制层 - 交互层（用于绘制、橡皮擦等工具） */}
            <svg
                ref={svgRef}
                className={`absolute inset-0 w-full h-full z-[1000] ${
                    activeTool === ToolType.ERASER
                        ? 'cursor-cell'
                        : activeTool === ToolType.SHAPE || activeTool === ToolType.STICK_FIGURE
                            ? 'cursor-crosshair'
                            : isDrawingMode
                                ? 'cursor-crosshair'
                                : activeTool === ToolType.TEXT
                                    ? 'cursor-text'
                                    : 'cursor-default'
                } ${isDrawingMode || (activeTool === ToolType.TEXT && !editingTextId) ? 'pointer-events-auto' : 'pointer-events-none'}`}
                onMouseDown={(e) => handleMouseDown(e as unknown as React.MouseEvent<SVGElement | HTMLElement>)}
                onMouseMove={(e) => {
                    if (activeTool === ToolType.ERASER) {
                        setEraserCursorPos(getMousePos(e as unknown as React.MouseEvent<SVGElement | HTMLElement>));
                    }
                }}
                onMouseLeave={() => {
                    if (activeTool === ToolType.ERASER) {
                        setEraserCursorPos(null);
                    }
                }}
            >
                {/* 蒙版笔触 */}
                {canvasData.maskStrokes?.map(s => (
                    <path
                        key={s.id}
                        d={`M ${s.points.map(p => `${s.x + p.x} ${s.y + p.y}`).join(' L ')}`}
                        fill="none"
                        stroke="#a855f7"
                        strokeWidth={s.width}
                        strokeLinecap="round"
                        strokeOpacity={0.4}
                    />
                ))}

                {/* 正在绘制的笔触 */}
                {isDrawing && (
                    <path
                        d={`M ${currentPoints.map(p => `${p.x} ${p.y}`).join(' L ')}`}
                        fill="none"
                        stroke={activeTool === ToolType.MASK_PEN ? '#a855f7' : brushSettings.color}
                        strokeWidth={activeTool === ToolType.MASK_PEN ? 20 : brushSettings.width}
                        strokeOpacity={activeTool === ToolType.MASK_PEN ? 0.5 : brushSettings.opacity}
                        strokeLinecap="round"
                    />
                )}

                {/* 【新增】当前正在绘制的几何图形 */}
                {currentShape && (
                    <ShapeRenderer
                        shape={currentShape}
                        isSelected={false}
                        isInSelectedLayer={false}
                        onSelect={() => {}}
                        onDragStart={() => {}}
                        onResizeStart={() => {}}
                    />
                )}

                {/* 【新增】橡皮擦可视范围圆圈 */}
                {activeTool === ToolType.ERASER && eraserCursorPos && (
                    <circle
                        cx={eraserCursorPos.x}
                        cy={eraserCursorPos.y}
                        r={eraserSettings.size}
                        fill="none"
                        stroke="#ef4444"
                        strokeWidth={2}
                        strokeDasharray="4 2"
                        opacity={0.6}
                        pointerEvents="none"
                    />
                )}
            </svg>

            {/* 文本元素层 */}
            {getVisibleElements(canvasData.textElements).map(t => {
                // 【新增】根据图层zIndex计算元素的z-index
                const layers = canvasData.layers || [];
                const layer = t.layerId ? layers.find(l => l.id === t.layerId) : null;
                // 文字工具下顶层交互 SVG 为 z-[1000] 且 pointer-events-auto，文字若停留在 40+ 会被完全挡住，
                // 点击只会落到 SVG 上反复创建新文本；提到 1100+ 以便点选、拖动、双击编辑。
                const zIndex =
                    activeTool === ToolType.TEXT
                        ? (layer ? layer.zIndex * 10 + 1100 : 1100)
                        : layer
                            ? layer.zIndex * 10 + 40
                            : 40;

                // 【新增】判断是否属于选中的图层
                const isInSelectedLayer = activeLayerId && t.layerId === activeLayerId;
                
                return (
                    <div
                        key={t.id}
                        onMouseEnter={() => {
                            hoveredTextIdRef.current = t.id;
                        }}
                        onMouseLeave={() => {
                            if (hoveredTextIdRef.current === t.id) hoveredTextIdRef.current = null;
                        }}
                        onMouseDown={(e) => {
                            if (isElementEditable(t.layerId)) {
                                handleElementMouseDown(e, 'text', t.id, t.x, t.y);
                            }
                        }}
                        onDoubleClick={(e) => {
                            if ((activeTool === ToolType.SELECT || activeTool === ToolType.TEXT) && isElementEditable(t.layerId)) {
                                e.stopPropagation();
                                setEditingTextId(t.id);
                            }
                        }}
                        className={`absolute ${
                            selectedTextId === t.id && editingTextId !== t.id
                                ? 'ring-1 ring-blue-500 bg-blue-500/10 select-none'
                                : isInSelectedLayer && editingTextId !== t.id
                                    ? 'ring-1 ring-blue-400/50 bg-blue-400/5 select-none' // 【新增】图层选中时的高亮
                                    : editingTextId === t.id
                                        ? '' // 编辑时不需要 select-none，允许文本选择
                                        : 'select-none'
                        } ${
                            editingTextId === t.id
                                ? 'pointer-events-auto cursor-text' // 【修复】编辑时使用文本光标
                                : (activeTool === ToolType.SELECT || activeTool === ToolType.HAND || activeTool === ToolType.TEXT) && isElementEditable(t.layerId)
                                    ? 'pointer-events-auto cursor-move'
                                    : 'pointer-events-none'
                        }`}
                        style={{
                            left: t.x,
                            top: t.y,
                            color: t.color,
                            opacity: t.opacity,
                            zIndex: zIndex, // 【修改】使用动态z-index
                            transform: `translateX(${t.align === 'center' ? '-50%' : t.align === 'right' ? '-100%' : '0'})`,
                        }}
                    >
                    {/* 文本内容容器（应用缩放） */}
                    <div
                        className="relative inline-block"
                        style={{
                            transform: `scale(${t.scale ?? 1.0})`,
                            transformOrigin: t.align === 'center' ? 'center' : t.align === 'right' ? 'right' : 'left',
                        }}
                    >
                    {editingTextId === t.id ? (
                        <div data-text-editor="container" onMouseDown={(e) => e.stopPropagation()}>
                            <textarea
                                ref={textAreaRef}
                                value={editingTextValue}
                                onChange={(e) => {
                                    e.stopPropagation();
                                    setEditingTextValue(e.target.value);
                                }}
                                onFocus={(e) => {
                                    e.stopPropagation(); // 【修复】确保焦点事件不冒泡
                                }}
                                onClick={(e) => {
                                    e.stopPropagation(); // 【修复】阻止点击事件冒泡，避免关闭编辑
                                    // 【修复】点击时确保聚焦
                                    if (textAreaRef.current) {
                                        textAreaRef.current.focus();
                                    }
                                }}
                                onMouseDown={(e) => {
                                    e.stopPropagation(); // 【修复】阻止鼠标按下事件冒泡
                                    e.preventDefault(); // 【修复】阻止默认行为，确保可以正常聚焦
                                }}
                                data-text-editor="textarea"
                                className="bg-transparent border-none outline-none resize-none overflow-hidden whitespace-pre p-0 m-0"
                                autoFocus // 【修复】自动聚焦
                            style={{
                                color: t.color,
                                fontFamily: getFontFamily(t.fontFamily),
                                fontSize: getFontSize(t.fontSize, t.scale ?? 1.0),
                                textAlign: t.align,
                                minWidth: '100px',
                                height: 'auto',
                                lineHeight: '1.2',
                                boxSizing: 'content-box',
                                textShadow: '0 1px 2px rgba(0,0,0,0.3)',
                            }}
                            onBlur={(e) => {
                                setEditingTextId(null);
                                const val = e.target.value;
                                if (!val.trim()) {
                                    const newTexts = canvasData.textElements.filter(el => el.id !== t.id);
                                    onUpdate({ textElements: newTexts });
                                } else {
                                    const newTexts = canvasData.textElements.map(el =>
                                        el.id === t.id ? { ...el, content: val } : el
                                    );
                                    onUpdate({ textElements: newTexts });
                                }
                                setEditingTextValue('');
                            }}
                            onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setEditingTextId(null);
                                    setEditingTextValue('');
                                } else if (e.key === 'Delete' || e.key === 'Backspace') {
                                    // 【修复】Del/Backspace 键删除文本内容
                                    const target = e.target as HTMLTextAreaElement;
                                    const start = target.selectionStart || 0;
                                    const end = target.selectionEnd || 0;
                                    
                                    if (start === end) {
                                        // 没有选中文本，删除单个字符
                                        if (start > 0 && e.key === 'Backspace') {
                                            e.preventDefault(); // 阻止默认行为，使用自定义删除
                                            const newValue = editingTextValue.slice(0, start - 1) + editingTextValue.slice(start);
                                            setEditingTextValue(newValue);
                                            // 更新光标位置
                                            setTimeout(() => {
                                                if (textAreaRef.current) {
                                                    textAreaRef.current.selectionStart = start - 1;
                                                    textAreaRef.current.selectionEnd = start - 1;
                                                }
                                            }, 0);
                                        } else if (start < editingTextValue.length && e.key === 'Delete') {
                                            e.preventDefault(); // 阻止默认行为，使用自定义删除
                                            const newValue = editingTextValue.slice(0, start) + editingTextValue.slice(start + 1);
                                            setEditingTextValue(newValue);
                                        }
                                    } else {
                                        // 有选中文本，删除选中部分
                                        e.preventDefault(); // 阻止默认行为，使用自定义删除
                                        const newValue = editingTextValue.slice(0, start) + editingTextValue.slice(end);
                                        setEditingTextValue(newValue);
                                        // 更新光标位置
                                        setTimeout(() => {
                                            if (textAreaRef.current) {
                                                textAreaRef.current.selectionStart = start;
                                                textAreaRef.current.selectionEnd = start;
                                            }
                                        }, 0);
                                    }
                                }
                                // 【修复】其他按键不阻止默认行为，确保可以正常输入
                            }}
                            />
                        </div>
                    ) : (
                        <span
                            style={{
                                fontFamily: getFontFamily(t.fontFamily),
                                fontSize: getFontSize(t.fontSize, 1.0), // 缩放已在容器上应用，这里使用原始大小
                            }}
                            className="font-bold drop-shadow-md whitespace-pre"
                        >
                            {t.content}
                        </span>
                    )}
                    </div>
                </div>
            );
            })}
        </div>
    );
}, (prevProps, nextProps) => {
    // 【性能优化】自定义比较函数 - 只比较关键属性
    // 返回true表示props相等，不需要重新渲染
    if (prevProps.width !== nextProps.width) return false;
    if (prevProps.height !== nextProps.height) return false;
    if (prevProps.isDark !== nextProps.isDark) return false;
    if (prevProps.activeTool !== nextProps.activeTool) return false;
    if (prevProps.viewZoom !== nextProps.viewZoom) return false;
    if (prevProps.activeLayerId !== nextProps.activeLayerId) return false;
    
    // canvasData深度比较 - 只比较引用
    if (prevProps.canvasData !== nextProps.canvasData) return false;
    
    // 设置对象比较 - 只比较引用
    if (prevProps.brushSettings !== nextProps.brushSettings) return false;
    if (prevProps.textSettings !== nextProps.textSettings) return false;
    if (prevProps.eraserSettings !== nextProps.eraserSettings) return false;
    if (prevProps.shapeSettings !== nextProps.shapeSettings) return false;
    if (prevProps.stickFigureSettings !== nextProps.stickFigureSettings) return false;
    
    // 回调函数比较 - 只比较引用（假设父组件用useCallback包裹）
    if (prevProps.onUpdate !== nextProps.onUpdate) return false;
    if (prevProps.onSelectLayer !== nextProps.onSelectLayer) return false;
    if (prevProps.onSelectImage !== nextProps.onSelectImage) return false;
    
    return true;
});
