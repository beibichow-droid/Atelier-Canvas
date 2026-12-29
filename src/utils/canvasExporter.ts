// 画板导出工具
// 将画板数据导出为图片（base64 dataURL）
// 复用 huaban/components/FrameNode.tsx 中的 drawToCanvas 逻辑

import type { CanvasData, StrokeData, TextData, ImageData, LayerInfo } from '../types';

/**
 * 将画板数据导出为图片
 * @param canvasData 画板数据
 * @param width 画板宽度
 * @param height 画板高度
 * @param isMask 是否导出蒙版（黑白蒙版图）
 * @param useActualSize 是否使用实际画布尺寸（默认 false，使用高分辨率）
 * @returns base64 dataURL 图片
 */
export async function drawCanvasToImage(
    canvasData: CanvasData,
    width: number,
    height: number,
    isMask: boolean = false,
    useActualSize: boolean = false
): Promise<string> {
    let targetW: number, targetH: number;
    
    if (useActualSize) {
        // 【新增】使用实际画布尺寸
        targetW = width;
        targetH = height;
    } else {
        // 使用高分辨率基础尺寸（基于宽高比）
        const ratioParts = canvasData.aspectRatio.split(':').map(Number);
        const ratio = ratioParts.length === 2 ? ratioParts[0] / ratioParts[1] : 1;
        
        // 逻辑：尽量保持最长边在 1024 或更高，以保证质量
        const BASE_SIZE = 1024;
        
        if (ratio >= 1) { // 横向或正方形
            targetW = BASE_SIZE;
            targetH = Math.round(BASE_SIZE / ratio);
        } else { // 纵向
            targetH = BASE_SIZE;
            targetW = Math.round(BASE_SIZE * ratio);
        }
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // 2. 计算缩放和偏移
    let renderScale: number;
    let offsetX: number;
    let offsetY: number;
    let renderW: number;
    let renderH: number;
    
    if (useActualSize) {
        // 【优化】使用实际尺寸时，直接使用 1:1 缩放
        renderScale = 1.0;
        renderW = width;
        renderH = height;
        offsetX = 0;
        offsetY = 0;
    } else {
        // 计算 "Contain" 变换
        // 我们希望将当前画板尺寸 (width, height) 适配到 (targetW, targetH)
        // 不拉伸，保持画板的宽高比
        const scaleX = targetW / width;
        const scaleY = targetH / height;
        // 使用较小的缩放因子，确保内容完全适配（CONTAIN）
        renderScale = Math.min(scaleX, scaleY);

        // 居中内容
        renderW = width * renderScale;
        renderH = height * renderScale;
        offsetX = (targetW - renderW) / 2;
        offsetY = (targetH - renderH) / 2;
    }

    if (isMask) {
        // 导出蒙版
        ctx.fillStyle = 'black';
        ctx.fillRect(0, 0, targetW, targetH);
        
        if (canvasData.maskStrokes) {
            canvasData.maskStrokes.forEach(s => {
                ctx.beginPath();
                ctx.strokeStyle = 'white';
                ctx.lineWidth = s.width * renderScale;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                s.points.forEach((p, i) => {
                    const tx = (s.x + p.x) * renderScale + offsetX;
                    const ty = (s.y + p.y) * renderScale + offsetY;
                    i === 0 ? ctx.moveTo(tx, ty) : ctx.lineTo(tx, ty);
                });
                ctx.stroke();
            });
        }
        return canvas.toDataURL('image/png');
    } else {
        // 导出画板内容
        // 填充背景
        ctx.fillStyle = canvasData.backgroundColor === 'transparent' ? '#171717' : canvasData.backgroundColor || '#171717';
        ctx.fillRect(0, 0, targetW, targetH);
        
        // 【修复】按图层顺序绘制所有元素，而非按类型绘制
        // 构建图层映射
        const layers: LayerInfo[] = canvasData.layers || [];
        const layerMap = new Map(layers.map(l => [l.id, l]));
        
        // 收集所有元素及其图层信息
        const allElements: Array<{
            type: 'image' | 'stroke' | 'text' | 'shape' | 'stickFigure';
            data: any;
            layerId?: string;
            zIndex: number;
        }> = [];
        
        canvasData.images.forEach(img => {
            const layer = img.layerId ? layerMap.get(img.layerId) : null;
            if (!img.layerId || layer?.visible !== false) {
                allElements.push({ type: 'image', data: img, layerId: img.layerId, zIndex: layer?.zIndex ?? 0 });
            }
        });
        
        canvasData.strokes.forEach(stroke => {
            const layer = stroke.layerId ? layerMap.get(stroke.layerId) : null;
            if (!stroke.layerId || layer?.visible !== false) {
                allElements.push({ type: 'stroke', data: stroke, layerId: stroke.layerId, zIndex: layer?.zIndex ?? 0 });
            }
        });
        
        canvasData.textElements.forEach(text => {
            const layer = text.layerId ? layerMap.get(text.layerId) : null;
            if (!text.layerId || layer?.visible !== false) {
                allElements.push({ type: 'text', data: text, layerId: text.layerId, zIndex: layer?.zIndex ?? 0 });
            }
        });
        
        (canvasData.shapes || []).forEach(shape => {
            const layer = shape.layerId ? layerMap.get(shape.layerId) : null;
            if (!shape.layerId || layer?.visible !== false) {
                allElements.push({ type: 'shape', data: shape, layerId: shape.layerId, zIndex: layer?.zIndex ?? 0 });
            }
        });
        
        (canvasData.stickFigures || []).forEach(figure => {
            const layer = figure.layerId ? layerMap.get(figure.layerId) : null;
            if (!figure.layerId || layer?.visible !== false) {
                allElements.push({ type: 'stickFigure', data: figure, layerId: figure.layerId, zIndex: layer?.zIndex ?? 0 });
            }
        });
        
        // 按 zIndex 排序（从小到大，底层先绘制）
        allElements.sort((a, b) => a.zIndex - b.zIndex);
        
        const hasBackgroundContent = canvasData.images.length > 0;

        // 按图层顺序逐个绘制元素
        for (const elem of allElements) {
            switch (elem.type) {
                case 'image': {
                    const imgData = elem.data;
                    const img = new Image();
                    img.crossOrigin = 'anonymous';
                    await new Promise((resolve) => {
                        img.onload = resolve;
                        img.onerror = resolve;
                        img.src = imgData.src;
                    });
                    if (img.complete && img.naturalWidth > 0) {
                        ctx.save();
                        ctx.globalAlpha = imgData.opacity;
                        
                        const destX = imgData.x * renderScale + offsetX;
                        const destY = imgData.y * renderScale + offsetY;
                        const destW = imgData.width * renderScale;
                        const destH = imgData.height * renderScale;
                        
                        const srcX = imgData.contentX ?? 0;
                        const srcY = imgData.contentY ?? 0;
                        
                        const hasExplicitCrop = imgData.contentWidth !== undefined && 
                                                imgData.contentHeight !== undefined &&
                                                (imgData.contentWidth > imgData.width * 1.1 || 
                                                 imgData.contentHeight > imgData.height * 1.1);
                        
                        let srcW: number;
                        let srcH: number;
                        
                        if (hasExplicitCrop) {
                            srcW = (imgData.contentWidth ?? img.naturalWidth) * (img.naturalWidth / (imgData.contentWidth ?? imgData.width));
                            srcH = (imgData.contentHeight ?? img.naturalHeight) * (img.naturalHeight / (imgData.contentHeight ?? imgData.height));
                            srcW = Math.min(srcW, img.naturalWidth);
                            srcH = Math.min(srcH, img.naturalHeight);
                        } else {
                            srcW = img.naturalWidth;
                            srcH = img.naturalHeight;
                        }
                        
                        const rot = (imgData.rotation ?? 0) * (Math.PI / 180);
                        const flipH = imgData.flipHorizontal === true;
                        const flipV = imgData.flipVertical === true;
                        const cx = destX + destW / 2;
                        const cy = destY + destH / 2;
                        ctx.translate(cx, cy);
                        if (rot !== 0) ctx.rotate(rot);
                        if (flipH || flipV) ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
                        ctx.translate(-destW / 2, -destH / 2);
                        ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, destW, destH);
                        ctx.restore();
                    }
                    break;
                }
                case 'stroke': {
                    const s = elem.data;
                    ctx.beginPath();
                    ctx.strokeStyle = s.color;
                    ctx.lineWidth = s.width * renderScale;
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    const effectiveOpacity = hasBackgroundContent ? s.opacity * 0.6 : s.opacity;
                    ctx.globalAlpha = effectiveOpacity;
                    s.points.forEach((p: any, i: number) => {
                        const tx = (s.x + p.x) * renderScale + offsetX;
                        const ty = (s.y + p.y) * renderScale + offsetY;
                        i === 0 ? ctx.moveTo(tx, ty) : ctx.lineTo(tx, ty);
                    });
                    ctx.stroke();
                    break;
                }
                case 'text': {
                    const t = elem.data;
                    ctx.globalAlpha = t.opacity;
                    ctx.fillStyle = t.color;
                    let baseFontSize: number;
                    switch (t.fontSize) {
                        case 'XL': baseFontSize = 36; break;
                        case 'L': baseFontSize = 24; break;
                        case 'S': baseFontSize = 14; break;
                        case 'M': default: baseFontSize = 16; break;
                    }
                    const textScale = t.scale ?? 1.0;
                    const scaledFontSize = baseFontSize * textScale * renderScale;
                    ctx.font = `${scaledFontSize}px ${t.fontFamily === 'mono' ? 'monospace' : t.fontFamily === 'serif' ? 'serif' : t.fontFamily === 'script' ? 'cursive' : 'sans-serif'}`;
                    ctx.textAlign = t.align as CanvasTextAlign;
                    ctx.fillText(t.content, t.x * renderScale + offsetX, t.y * renderScale + offsetY);
                    break;
                }
                case 'shape': {
                    const shape = elem.data;
                    ctx.save();
                    ctx.globalAlpha = shape.opacity;
                    
                    const x = shape.x * renderScale + offsetX;
                    const y = shape.y * renderScale + offsetY;
                    const w = shape.width * renderScale;
                    const h = shape.height * renderScale;
                    
                    ctx.translate(x + w / 2, y + h / 2);
                    ctx.rotate((shape.rotation * Math.PI) / 180);
                    ctx.translate(-(x + w / 2), -(y + h / 2));
                    
                    if (shape.fillMode === 'fill') {
                        ctx.fillStyle = shape.color;
                    } else {
                        ctx.strokeStyle = shape.color;
                        ctx.lineWidth = shape.strokeWidth * renderScale;
                    }
                    
                    switch (shape.type) {
                        case 'rectangle':
                            if (shape.fillMode === 'fill') ctx.fillRect(x, y, w, h);
                            else ctx.strokeRect(x, y, w, h);
                            break;
                        case 'circle':
                            ctx.beginPath();
                            ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 2 * Math.PI);
                            shape.fillMode === 'fill' ? ctx.fill() : ctx.stroke();
                            break;
                        case 'triangle':
                            ctx.beginPath();
                            ctx.moveTo(x + w / 2, y);
                            ctx.lineTo(x + w, y + h);
                            ctx.lineTo(x, y + h);
                            ctx.closePath();
                            shape.fillMode === 'fill' ? ctx.fill() : ctx.stroke();
                            break;
                        case 'line':
                            ctx.beginPath();
                            ctx.moveTo(x, y);
                            ctx.lineTo(x + w, y + h);
                            ctx.stroke();
                            break;
                    }
                    ctx.restore();
                    break;
                }
                case 'stickFigure': {
                    const figure = elem.data;
                    ctx.save();
                    ctx.globalAlpha = figure.opacity;
                    ctx.strokeStyle = figure.color;
                    ctx.lineWidth = figure.strokeWidth * renderScale;
                    ctx.lineCap = 'round';
                    
                    const baseX = figure.x * renderScale + offsetX;
                    const baseY = figure.y * renderScale + offsetY;
                    const scale = figure.scale * renderScale;
                    
                    ctx.beginPath();
                    ctx.arc(
                        baseX + figure.joints.head.x * scale,
                        baseY + figure.joints.head.y * scale,
                        10 * scale, 0, 2 * Math.PI
                    );
                    ctx.stroke();
                    
                    const drawLine = (from: string, to: string) => {
                        ctx.beginPath();
                        ctx.moveTo(baseX + figure.joints[from].x * scale, baseY + figure.joints[from].y * scale);
                        ctx.lineTo(baseX + figure.joints[to].x * scale, baseY + figure.joints[to].y * scale);
                        ctx.stroke();
                    };
                    
                    drawLine('neck', 'waist');
                    drawLine('neck', 'leftShoulder');
                    drawLine('leftShoulder', 'leftElbow');
                    drawLine('leftElbow', 'leftHand');
                    drawLine('neck', 'rightShoulder');
                    drawLine('rightShoulder', 'rightElbow');
                    drawLine('rightElbow', 'rightHand');
                    drawLine('waist', 'leftHip');
                    drawLine('leftHip', 'leftKnee');
                    drawLine('leftKnee', 'leftFoot');
                    drawLine('waist', 'rightHip');
                    drawLine('rightHip', 'rightKnee');
                    drawLine('rightKnee', 'rightFoot');
                    
                    ctx.restore();
                    break;
                }
            }
        }
        
        return canvas.toDataURL('image/png');
    }
}

/**
 * 将 base64 dataURL 转换为 Blob
 * @param dataURL base64 dataURL
 * @returns Blob
 */
export async function getBlobFromDataURL(dataURL: string): Promise<Blob> {
    const response = await fetch(dataURL);
    return await response.blob();
}

/** 画板内一块编辑区矩形（图片摆放框） */
export type CanvasExportRegion = { x: number; y: number; width: number; height: number };

/**
 * 只导出画板中指定内容区域，再缩放到目标像素尺寸（铺满、无黑边）
 * ——原尺寸导出：裁当前图片框 → 拉到输入图原尺寸
 */
export async function drawCanvasRegionToBlob(
    canvasData: CanvasData,
    editorWidth: number,
    editorHeight: number,
    region: CanvasExportRegion,
    targetWidth: number,
    targetHeight: number
): Promise<Blob | null> {
    const rw = Math.max(1, region.width);
    const rh = Math.max(1, region.height);
    const tw = Math.max(1, Math.round(targetWidth));
    const th = Math.max(1, Math.round(targetHeight));

    const editorDataUrl = await drawCanvasToImage(
        canvasData,
        Math.max(1, Math.round(editorWidth)),
        Math.max(1, Math.round(editorHeight)),
        false,
        true
    );
    if (!editorDataUrl) return null;

    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            const sx = Math.max(0, Math.min(img.width - 1, Math.round(region.x)));
            const sy = Math.max(0, Math.min(img.height - 1, Math.round(region.y)));
            const sw = Math.max(1, Math.min(img.width - sx, Math.round(rw)));
            const sh = Math.max(1, Math.min(img.height - sy, Math.round(rh)));

            const canvas = document.createElement('canvas');
            canvas.width = tw;
            canvas.height = th;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
                resolve(null);
                return;
            }
            // 内容区直接铺满目标像素，不再 contain，避免黑边
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);
            canvas.toBlob((b) => resolve(b), 'image/png');
        };
        img.onerror = () => resolve(null);
        img.src = editorDataUrl;
    });
}

/** 取画板中用于原尺寸导出的图片摆放框（选中 > 导入 > 第一张） */
export function pickCanvasExportImageRegion(
    images: ImageData[],
    selectedImageId?: string | null
): CanvasExportRegion | null {
    const target =
        (selectedImageId ? images.find((i) => i.id === selectedImageId) : undefined) ||
        images.find((i) => /^imported-.+-\d+$/.test(i.id)) ||
        images[0];
    if (!target || !(target.width > 0) || !(target.height > 0)) return null;
    return {
        x: target.x,
        y: target.y,
        width: target.width,
        height: target.height,
    };
}
