import { encodeLayeredPsd } from '../../app/studioShell/toolboxPsd';
import type { ExtractLayer, ExtractLayerKind, ExtractLayerVersion } from './imageExtractTypes';

const MAX_INPUT_EDGE = 1200;
const MAX_MERGE_DENSITY = 2.5;
const ALPHA_THRESHOLD = 8;

const CONFLICTING_BG_PHRASES = [
    /\bon a (?:white|black|solid|plain|colored|studio|clean|neutral|dark|light|gray|grey) background\b/gi,
    /\bwith a (?:white|black|solid|plain|colored|studio|clean|neutral|dark|light|gray|grey) background\b/gi,
    /(?:纯白|白色|黑色|纯色|实色)背景/g,
];

export function sanitizeTransparentPrompt(rawPrompt: string): string {
    let cleaned = String(rawPrompt || '').trim();
    for (const pattern of CONFLICTING_BG_PHRASES) {
        cleaned = cleaned.replace(pattern, '');
    }
    return cleaned.replace(/\s{2,}/g, ' ').trim();
}

export function buildLayerEditPrompt(input: {
    userPrompt: string;
    layerName: string;
    kind: ExtractLayerKind;
    hasAlpha: boolean;
}): string {
    const cleanPrompt = input.hasAlpha ? sanitizeTransparentPrompt(input.userPrompt) : input.userPrompt.trim();
    if (input.hasAlpha) {
        return `Apply this edit to the isolated visual element in the reference image (layer "${input.layerName}", role: ${input.kind}): ${cleanPrompt}. Keep the exact subject scale, framing, and composition. Isolated on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow.`;
    }
    return `Apply this edit to the reference image (layer "${input.layerName}", role: ${input.kind}): ${cleanPrompt}. Make the requested change clearly visible while keeping the overall scene framing consistent.`;
}

export function buildLayerUpscalePrompt(layerName: string, hasAlpha: boolean): string {
    if (hasAlpha) {
        return `Upscale this isolated visual element (layer "${layerName}") to crisp, ultra-high resolution. Reproduce it faithfully — do not add, remove, reposition, or alter the subject, colors, text, or proportions; only increase resolution, sharpness, and fine detail while keeping the exact framing and composition. Isolated on a completely transparent background (PNG alpha channel), no backdrop, no ground shadow.`;
    }
    return `Upscale this image (layer "${layerName}") to crisp, ultra-high resolution. Reproduce it faithfully — do not add, remove, reposition, or change anything; only increase resolution, sharpness, and fine natural texture while keeping the exact framing.`;
}

export function buildSubSlicePrompt(hasAlpha: boolean): string {
    if (hasAlpha) {
        return 'Split this visual element into 2 separate, stackable transparent PNG layers (back to front) at the exact same canvas size and position so stacking them reproduces the element.';
    }
    return 'Decompose this image into 2 to 3 separate, stackable layers (back to front), starting with a clean background plate and transparent PNG foreground objects.';
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('图片加载失败，请检查图片地址或跨域权限'));
        img.src = src;
    });
}

export function canvasToBlob(canvas: HTMLCanvasElement, mimeType = 'image/png', quality = 0.94): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('画布导出图片失败'))),
            mimeType,
            quality,
        );
    });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片数据失败'));
        reader.readAsDataURL(blob);
    });
}

export async function downscaleImageToMaxEdge(
    sourceUrl: string,
    maxEdge = MAX_INPUT_EDGE,
): Promise<{ dataUrl: string; blob: Blob; width: number; height: number; hasAlpha: boolean }> {
    const img = await loadHtmlImage(sourceUrl);
    const naturalW = img.naturalWidth || img.width || 1;
    const naturalH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxEdge / Math.max(naturalW, naturalH));
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建图像处理画布');
    ctx.drawImage(img, 0, 0, width, height);
    const hasAlpha = detectCanvasAlpha(ctx, width, height);
    const blob = await canvasToBlob(canvas, 'image/png');
    const dataUrl = await blobToDataUrl(blob);
    return { dataUrl, blob, width, height, hasAlpha };
}

export function detectCanvasAlpha(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
    const data = ctx.getImageData(0, 0, width, height).data;
    const step = Math.max(1, Math.floor((width * height) / 60000));
    for (let i = 3; i < data.length; i += 4 * step) {
        if (data[i] < 248) return true;
    }
    return false;
}

export interface AlphaBBoxResult {
    url: string;
    blob: Blob;
    x: number;
    y: number;
    width: number;
    height: number;
    naturalWidth: number;
    naturalHeight: number;
    hasAlpha: boolean;
}

/**
 * 扫描图层 Alpha 通道并裁掉多余透明留白，算出在主画布坐标系下的紧致边界框 (x, y, width, height)。
 * 对背景层（isBackground = true 或无透明像素）直接保持铺满主画布。
 */
export async function extractTightLayerFromBlob(
    blob: Blob,
    canvasWidth: number,
    canvasHeight: number,
    options?: { isBackground?: boolean },
): Promise<AlphaBBoxResult> {
    const objectUrl = URL.createObjectURL(blob);
    try {
        const img = await loadHtmlImage(objectUrl);
        const srcW = img.naturalWidth || img.width || canvasWidth;
        const srcH = img.naturalHeight || img.height || canvasHeight;
        const canvas = document.createElement('canvas');
        canvas.width = srcW;
        canvas.height = srcH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('无法创建图层扫描画布');
        ctx.drawImage(img, 0, 0, srcW, srcH);

        const hasAlpha = detectCanvasAlpha(ctx, srcW, srcH);
        if (options?.isBackground || !hasAlpha) {
            const outBlob = await canvasToBlob(canvas, 'image/png');
            return {
                url: await blobToDataUrl(outBlob),
                blob: outBlob,
                x: 0,
                y: 0,
                width: canvasWidth,
                height: canvasHeight,
                naturalWidth: srcW,
                naturalHeight: srcH,
                hasAlpha,
            };
        }

        const pixels = ctx.getImageData(0, 0, srcW, srcH).data;
        let minX = srcW;
        let minY = srcH;
        let maxX = -1;
        let maxY = -1;
        for (let py = 0; py < srcH; py++) {
            const rowOffset = py * srcW * 4;
            for (let px = 0; px < srcW; px++) {
                if (pixels[rowOffset + px * 4 + 3] > ALPHA_THRESHOLD) {
                    if (px < minX) minX = px;
                    if (py < minY) minY = py;
                    if (px > maxX) maxX = px;
                    if (py > maxY) maxY = py;
                }
            }
        }

        if (maxX < minX || maxY < minY) {
            const outBlob = await canvasToBlob(canvas, 'image/png');
            return {
                url: await blobToDataUrl(outBlob),
                blob: outBlob,
                x: 0,
                y: 0,
                width: canvasWidth,
                height: canvasHeight,
                naturalWidth: srcW,
                naturalHeight: srcH,
                hasAlpha: true,
            };
        }

        // 留 2px 抗锯齿安全边
        const pad = 2;
        const cropX = Math.max(0, minX - pad);
        const cropY = Math.max(0, minY - pad);
        const cropR = Math.min(srcW, maxX + 1 + pad);
        const cropB = Math.min(srcH, maxY + 1 + pad);
        const cropW = Math.max(1, cropR - cropX);
        const cropH = Math.max(1, cropB - cropY);

        const cropped = document.createElement('canvas');
        cropped.width = cropW;
        cropped.height = cropH;
        const cctx = cropped.getContext('2d');
        if (!cctx) throw new Error('无法创建裁剪画布');
        cctx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

        const outBlob = await canvasToBlob(cropped, 'image/png');
        const scaleX = canvasWidth / srcW;
        const scaleY = canvasHeight / srcH;

        return {
            url: await blobToDataUrl(outBlob),
            blob: outBlob,
            x: Math.round(cropX * scaleX),
            y: Math.round(cropY * scaleY),
            width: Math.max(1, Math.round(cropW * scaleX)),
            height: Math.max(1, Math.round(cropH * scaleY)),
            naturalWidth: cropW,
            naturalHeight: cropH,
            hasAlpha: true,
        };
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

/**
 * 边缘羽化（0–40px）：通过离屏 Canvas 模糊 Alpha 掩膜实现平滑羽化边缘。
 */
export async function applyLayerFeatherToCanvas(
    img: HTMLImageElement,
    width: number,
    height: number,
    featherPx: number,
): Promise<HTMLCanvasElement> {
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(width));
    out.height = Math.max(1, Math.round(height));
    const ctx = out.getContext('2d');
    if (!ctx) return out;
    if (featherPx <= 0.5) {
        ctx.drawImage(img, 0, 0, out.width, out.height);
        return out;
    }

    const mask = document.createElement('canvas');
    mask.width = out.width;
    mask.height = out.height;
    const mctx = mask.getContext('2d');
    if (!mctx) {
        ctx.drawImage(img, 0, 0, out.width, out.height);
        return out;
    }
    const inset = Math.min(Math.min(out.width, out.height) * 0.25, featherPx * 0.65);
    mctx.filter = `blur(${Math.max(1, featherPx * 0.6)}px)`;
    mctx.drawImage(img, inset, inset, Math.max(1, out.width - inset * 2), Math.max(1, out.height - inset * 2));

    ctx.drawImage(img, 0, 0, out.width, out.height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    return out;
}

/**
 * 合并多个选中图层，最高按 2.5x 密度合成后自动裁紧透明边界。
 */
export async function mergeExtractLayers(
    layersToMerge: ExtractLayer[],
    canvasWidth: number,
    canvasHeight: number,
): Promise<{
    url: string;
    x: number;
    y: number;
    width: number;
    height: number;
    naturalWidth: number;
    naturalHeight: number;
    hasAlpha: boolean;
}> {
    if (!layersToMerge.length) throw new Error('请选择至少两个图层进行合并');
    const density = Math.min(MAX_MERGE_DENSITY, Math.max(1, 2000 / Math.max(canvasWidth, canvasHeight)));
    const outW = Math.max(1, Math.round(canvasWidth * density));
    const outH = Math.max(1, Math.round(canvasHeight * density));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建合并画布');

    for (const layer of layersToMerge) {
        const img = await loadHtmlImage(layer.url);
        const drawW = layer.width * layer.scale * density;
        const drawH = layer.height * layer.scale * density;
        const centerX = (layer.x + layer.width / 2) * density;
        const centerY = (layer.y + layer.height / 2) * density;
        const feathered = await applyLayerFeatherToCanvas(img, drawW, drawH, layer.feather * density);
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
        ctx.drawImage(feathered, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
        ctx.restore();
    }

    const blob = await canvasToBlob(canvas, 'image/png');
    const tight = await extractTightLayerFromBlob(blob, canvasWidth, canvasHeight, { isBackground: false });
    return {
        url: tight.url,
        x: tight.x,
        y: tight.y,
        width: tight.width,
        height: tight.height,
        naturalWidth: tight.naturalWidth,
        naturalHeight: tight.naturalHeight,
        hasAlpha: tight.hasAlpha,
    };
}

/**
 * AI 超分前预处理：对紧凑前景层按适当留白居中放入清晰参考画布，提升模型放大细节。
 */
export async function prepareLayerForUpscale(layer: ExtractLayer): Promise<string> {
    const img = await loadHtmlImage(layer.url);
    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    if (!layer.hasAlpha) return layer.url;

    const pad = Math.round(Math.max(w, h) * 0.08);
    const canvas = document.createElement('canvas');
    canvas.width = w + pad * 2;
    canvas.height = h + pad * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return layer.url;
    ctx.drawImage(img, pad, pad, w, h);
    const blob = await canvasToBlob(canvas, 'image/png');
    return blobToDataUrl(blob);
}

/**
 * 将当前所有可见图层合成为整图（支持 1x–4x 倍率、PNG / JPG 格式）。
 */
export async function compositeExtractScene(options: {
    layers: ExtractLayer[];
    canvasWidth: number;
    canvasHeight: number;
    scale: 1 | 2 | 3 | 4;
    format: 'png' | 'jpg';
    bgColor?: string;
}): Promise<Blob> {
    const { layers, canvasWidth, canvasHeight, scale, format, bgColor } = options;
    const outW = Math.max(1, Math.round(canvasWidth * scale));
    const outH = Math.max(1, Math.round(canvasHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建导出画布');

    if (format === 'jpg') {
        ctx.fillStyle = bgColor || '#000000';
        ctx.fillRect(0, 0, outW, outH);
    }

    for (const layer of layers) {
        if (!layer.visible) continue;
        const img = await loadHtmlImage(layer.url);
        const drawW = layer.width * layer.scale * scale;
        const drawH = layer.height * layer.scale * scale;
        const centerX = (layer.x + layer.width / 2) * scale;
        const centerY = (layer.y + layer.height / 2) * scale;
        const feathered = await applyLayerFeatherToCanvas(img, drawW, drawH, layer.feather * scale);
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
        ctx.drawImage(feathered, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
        ctx.restore();
    }

    return canvasToBlob(canvas, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.94);
}

/**
 * 导出标准分层 PSD：将每个图层按当前位置、缩放、羽化与不透明度绘制到主画布同尺寸层，再打包为 PSD。
 */
export async function exportExtractScenePsd(
    layers: ExtractLayer[],
    canvasWidth: number,
    canvasHeight: number,
): Promise<Blob> {
    if (!layers.length) throw new Error('当前没有可导出的图层');
    const width = Math.max(1, Math.round(canvasWidth));
    const height = Math.max(1, Math.round(canvasHeight));
    if (width * height * layers.length > 96 * 1024 * 1024) {
        throw new Error('图层总像素过大，请减少图层数量或改用导出 PNG。');
    }

    const composite = document.createElement('canvas');
    composite.width = width;
    composite.height = height;
    const compCtx = composite.getContext('2d', { willReadFrequently: true });
    if (!compCtx) throw new Error('无法创建 PSD 合成画布');

    // encodeLayeredPsd 约定数组顺序：靠前的为顶部图层；我们内部 layers 是从底(0)到顶(N-1)，因此倒序传给 PSD
    const psdRecords: Array<{ name: string; pixels: Uint8ClampedArray; opacity: number; visible: boolean }> = [];
    for (const layer of [...layers].reverse()) {
        const layerCanvas = document.createElement('canvas');
        layerCanvas.width = width;
        layerCanvas.height = height;
        const lctx = layerCanvas.getContext('2d', { willReadFrequently: true });
        if (!lctx) throw new Error('无法创建 PSD 图层画布');
        const img = await loadHtmlImage(layer.url);
        const drawW = layer.width * layer.scale;
        const drawH = layer.height * layer.scale;
        const centerX = layer.x + layer.width / 2;
        const centerY = layer.y + layer.height / 2;
        const feathered = await applyLayerFeatherToCanvas(img, drawW, drawH, layer.feather);
        lctx.drawImage(feathered, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
        psdRecords.push({
            name: layer.name,
            pixels: lctx.getImageData(0, 0, width, height).data,
            opacity: Math.max(0, Math.min(1, layer.opacity)),
            visible: layer.visible,
        });
    }

    // 合成预览图按从底到顶绘制
    for (const layer of layers) {
        if (!layer.visible) continue;
        const img = await loadHtmlImage(layer.url);
        const drawW = layer.width * layer.scale;
        const drawH = layer.height * layer.scale;
        const centerX = layer.x + layer.width / 2;
        const centerY = layer.y + layer.height / 2;
        const feathered = await applyLayerFeatherToCanvas(img, drawW, drawH, layer.feather);
        compCtx.save();
        compCtx.globalAlpha = Math.max(0, Math.min(1, layer.opacity));
        compCtx.drawImage(feathered, centerX - drawW / 2, centerY - drawH / 2, drawW, drawH);
        compCtx.restore();
    }

    return encodeLayeredPsd(width, height, psdRecords, compCtx.getImageData(0, 0, width, height).data);
}

/** 创建新版本记录 */
export function appendLayerVersion(
    layer: ExtractLayer,
    next: { url: string; width: number; height: number; hasAlpha: boolean; note: string },
): ExtractLayer {
    const versionNumber = layer.versions.length + 1;
    const version: ExtractLayerVersion = {
        id: `v-${crypto.randomUUID()}`,
        label: `v${versionNumber}`,
        url: next.url,
        width: next.width,
        height: next.height,
        hasAlpha: next.hasAlpha,
        createdAt: Date.now(),
        note: next.note,
    };
    return {
        ...layer,
        url: next.url,
        naturalWidth: next.width,
        naturalHeight: next.height,
        hasAlpha: next.hasAlpha,
        versions: [...layer.versions, version],
        activeVersionId: version.id,
        pendingLabel: undefined,
    };
}

/** 切换图层历史版本 */
export function switchLayerVersion(layer: ExtractLayer, versionId: string): ExtractLayer {
    const target = layer.versions.find((v) => v.id === versionId);
    if (!target) return layer;
    return {
        ...layer,
        url: target.url,
        naturalWidth: target.width,
        naturalHeight: target.height,
        hasAlpha: target.hasAlpha,
        activeVersionId: target.id,
    };
}

/** 调整图层顺序（底层 index=0，顶层 index=length-1） */
export function reorderExtractLayer(
    layers: ExtractLayer[],
    layerId: string,
    action: 'front' | 'forward' | 'backward' | 'back',
): ExtractLayer[] {
    const index = layers.findIndex((item) => item.id === layerId);
    if (index < 0) return layers;
    const next = [...layers];
    const [target] = next.splice(index, 1);
    if (action === 'front') next.push(target);
    else if (action === 'back') next.unshift(target);
    else if (action === 'forward') next.splice(Math.min(next.length, index + 1), 0, target);
    else if (action === 'backward') next.splice(Math.max(0, index - 1), 0, target);
    return next;
}

/**
 * 像 PS 一样在视觉倒序列表（顶层在上、底层在下）中拖拽图层到目标行的上方或下方。
 * placement: 'above' 表示放到视觉上方（更高的 z-index），'below' 表示放到视觉下方（更低的 z-index）。
 */
export function moveExtractLayerInVisualList(
    layers: ExtractLayer[],
    draggedId: string,
    targetId: string,
    placement: 'above' | 'below',
): ExtractLayer[] {
    if (draggedId === targetId) return layers;
    const visual = [...layers].reverse();
    const fromIdx = visual.findIndex((item) => item.id === draggedId);
    const targetIdx = visual.findIndex((item) => item.id === targetId);
    if (fromIdx < 0 || targetIdx < 0) return layers;
    const [dragged] = visual.splice(fromIdx, 1);
    const nextTargetIdx = visual.findIndex((item) => item.id === targetId);
    const insertIdx = placement === 'above' ? nextTargetIdx : nextTargetIdx + 1;
    visual.splice(insertIdx, 0, dragged);
    return visual.reverse();
}
