import { encodeLayeredPsd } from '../../app/studioShell/toolboxPsd';
import { canvasToBlob, loadHtmlImage } from '../imageExtract/imageExtractEngine';
import {
    DEFAULT_SVG_FILTERS,
    SVG_FONT_OPTIONS,
    type SvgLayerFilters,
    type SvgLayerNode,
} from './svgEditorTypes';

/** 清洗外部或模型生成的 SVG 文本，剔除脚本与危险内联事件 */
export function sanitizeSvgMarkup(raw: string): string {
    let text = String(raw || '').trim();
    const fenced = text.match(/```(?:svg|xml|html)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) text = fenced[1].trim();
    const start = text.indexOf('<svg');
    const end = text.lastIndexOf('</svg>');
    if (start >= 0 && end > start) {
        text = text.slice(start, end + 6);
    }
    return text
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/javascript\s*:/gi, '');
}

/** 从 SVG 标签解析 viewBox 或 width/height */
export function extractSvgDimensions(svgMarkup: string, fallbackWidth = 1024, fallbackHeight = 1024): { width: number; height: number } {
    const vbMatch = /viewBox\s*=\s*["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*["']/i.exec(svgMarkup);
    if (vbMatch) {
        const w = Number(vbMatch[3]);
        const h = Number(vbMatch[4]);
        if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
            return { width: Math.round(w), height: Math.round(h) };
        }
    }
    const wMatch = /\bwidth\s*=\s*["']\s*([\d.]+)/i.exec(svgMarkup);
    const hMatch = /\bheight\s*=\s*["']\s*([\d.]+)/i.exec(svgMarkup);
    const w = wMatch ? Number(wMatch[1]) : fallbackWidth;
    const h = hMatch ? Number(hMatch[1]) : fallbackHeight;
    return {
        width: Number.isFinite(w) && w > 0 ? Math.round(w) : fallbackWidth,
        height: Number.isFinite(h) && h > 0 ? Math.round(h) : fallbackHeight,
    };
}

/**
 * 解析外部导入或 Chat 模型生成的 SVG 字符串为可独立编辑的图层列表。
 * 对顶层 `<text>`、`<rect>`、`<circle>`、`<image>` 直接映射为原生可编辑图层；
 * 其他复杂矢量分组 `<g>` / `<path>` / `<polygon>` 打包为保留完整矢量精度的 `raw-svg` 图层。
 */
export function parseExternalSvgToLayers(
    rawSvg: string,
    fallbackWidth = 1024,
    fallbackHeight = 1024,
): { width: number; height: number; layers: SvgLayerNode[] } {
    const clean = sanitizeSvgMarkup(rawSvg);
    const { width, height } = extractSvgDimensions(clean, fallbackWidth, fallbackHeight);
    if (typeof DOMParser === 'undefined') {
        return {
            width,
            height,
            layers: [
                {
                    id: `svg-raw-${crypto.randomUUID()}`,
                    name: '矢量作品',
                    kind: 'raw-svg',
                    x: 0,
                    y: 0,
                    width,
                    height,
                    rotation: 0,
                    opacity: 1,
                    visible: true,
                    locked: false,
                    filters: { ...DEFAULT_SVG_FILTERS },
                    rawSvgMarkup: clean,
                    rawViewBox: { width, height },
                },
            ],
        };
    }

    const doc = new DOMParser().parseFromString(clean, 'text/html');
    const svgEl = doc.querySelector('svg');
    if (!svgEl) {
        throw new Error('未识别到有效的 <svg> 内容');
    }

    const defsEl = svgEl.querySelector('defs');
    const defsMarkup = defsEl ? defsEl.outerHTML : '';
    const styleEls = Array.from(svgEl.querySelectorAll(':scope > style')).map((s) => s.outerHTML).join('');
    const sharedPrefix = `${defsMarkup}${styleEls}`;
    const layers: SvgLayerNode[] = [];
    let counter = 1;

    const children = Array.from(svgEl.children);
    for (const child of children) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'defs' || tag === 'style' || tag === 'title' || tag === 'desc' || tag === 'metadata') continue;

        const opacityAttr = Number(child.getAttribute('opacity'));
        const opacity = Number.isFinite(opacityAttr) ? Math.max(0, Math.min(1, opacityAttr)) : 1;
        const label = child.getAttribute('id') || child.getAttribute('data-name') || '';

        if (tag === 'text') {
            const x = Number(child.getAttribute('x')) || Math.round(width * 0.1);
            const fontSize = Number(child.getAttribute('font-size')) || 48;
            const y = (Number(child.getAttribute('y')) || Math.round(height * 0.2)) - fontSize;
            const content = (child.textContent || '').trim() || '文字';
            const anchor = child.getAttribute('text-anchor') || 'start';
            const textAlign = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
            const estW = Math.max(160, Math.min(width, Math.round(content.length * fontSize * 0.9 + 40)));
            layers.push({
                id: `svg-txt-${crypto.randomUUID()}`,
                name: label || `文字 ${counter++}`,
                kind: 'text',
                x: textAlign === 'center' ? Math.round(x - estW / 2) : textAlign === 'right' ? Math.round(x - estW) : Math.round(x),
                y: Math.max(0, Math.round(y)),
                width: estW,
                height: Math.round(fontSize * 1.4),
                rotation: 0,
                opacity,
                visible: true,
                locked: false,
                filters: { ...DEFAULT_SVG_FILTERS },
                text: content,
                fontFamily: child.getAttribute('font-family') || SVG_FONT_OPTIONS[0].value,
                fontSize,
                fontWeight: Number(child.getAttribute('font-weight')) || 700,
                textAlign,
                lineHeight: 1.2,
                fill: child.getAttribute('fill') || '#ffffff',
                stroke: child.getAttribute('stroke') || 'none',
                strokeWidth: Number(child.getAttribute('stroke-width')) || 0,
            });
            continue;
        }

        if (tag === 'rect' && !child.getAttribute('transform') && !String(child.getAttribute('fill') || '').startsWith('url(')) {
            const rx = Number(child.getAttribute('x')) || 0;
            const ry = Number(child.getAttribute('y')) || 0;
            const rw = Number(child.getAttribute('width')) || width;
            const rh = Number(child.getAttribute('height')) || height;
            layers.push({
                id: `svg-rect-${crypto.randomUUID()}`,
                name: label || (rw >= width * 0.9 && rh >= height * 0.9 ? '背景色块' : `矩形 ${counter++}`),
                kind: 'rect',
                x: Math.round(rx),
                y: Math.round(ry),
                width: Math.max(10, Math.round(rw)),
                height: Math.max(10, Math.round(rh)),
                rotation: 0,
                opacity,
                visible: true,
                locked: false,
                filters: { ...DEFAULT_SVG_FILTERS },
                fill: child.getAttribute('fill') || '#27272a',
                stroke: child.getAttribute('stroke') || 'none',
                strokeWidth: Number(child.getAttribute('stroke-width')) || 0,
                rx: Number(child.getAttribute('rx')) || 0,
            });
            continue;
        }

        if (tag === 'circle' && !child.getAttribute('transform') && !String(child.getAttribute('fill') || '').startsWith('url(')) {
            const cx = Number(child.getAttribute('cx')) || width / 2;
            const cy = Number(child.getAttribute('cy')) || height / 2;
            const r = Number(child.getAttribute('r')) || 80;
            layers.push({
                id: `svg-circle-${crypto.randomUUID()}`,
                name: label || `圆形 ${counter++}`,
                kind: 'circle',
                x: Math.round(cx - r),
                y: Math.round(cy - r),
                width: Math.max(10, Math.round(r * 2)),
                height: Math.max(10, Math.round(r * 2)),
                rotation: 0,
                opacity,
                visible: true,
                locked: false,
                filters: { ...DEFAULT_SVG_FILTERS },
                fill: child.getAttribute('fill') || '#3b82f6',
                stroke: child.getAttribute('stroke') || 'none',
                strokeWidth: Number(child.getAttribute('stroke-width')) || 0,
            });
            continue;
        }

        if (tag === 'image') {
            const href = child.getAttribute('href') || child.getAttribute('xlink:href') || '';
            if (href && /^(data:image\/|https?:\/\/|blob:)/i.test(href)) {
                layers.push({
                    id: `svg-img-${crypto.randomUUID()}`,
                    name: label || `贴图 ${counter++}`,
                    kind: 'image',
                    x: Math.round(Number(child.getAttribute('x')) || 0),
                    y: Math.round(Number(child.getAttribute('y')) || 0),
                    width: Math.max(16, Math.round(Number(child.getAttribute('width')) || width)),
                    height: Math.max(16, Math.round(Number(child.getAttribute('height')) || height)),
                    rotation: 0,
                    opacity,
                    visible: true,
                    locked: false,
                    filters: { ...DEFAULT_SVG_FILTERS },
                    imageUrl: href,
                    hasAlpha: true,
                });
                continue;
            }
        }

        // 其他矢量组 / 路径 / 渐变矩形：保留完整原始矢量语义
        const wrapped = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${sharedPrefix}${child.outerHTML}</svg>`;
        layers.push({
            id: `svg-vec-${crypto.randomUUID()}`,
            name: label || `矢量层 ${counter++}`,
            kind: 'raw-svg',
            x: 0,
            y: 0,
            width,
            height,
            rotation: 0,
            opacity,
            visible: true,
            locked: false,
            filters: { ...DEFAULT_SVG_FILTERS },
            rawSvgMarkup: wrapped,
            rawViewBox: { width, height },
        });
    }

    if (!layers.length) {
        layers.push({
            id: `svg-raw-${crypto.randomUUID()}`,
            name: '矢量作品',
            kind: 'raw-svg',
            x: 0,
            y: 0,
            width,
            height,
            rotation: 0,
            opacity: 1,
            visible: true,
            locked: false,
            filters: { ...DEFAULT_SVG_FILTERS },
            rawSvgMarkup: clean,
            rawViewBox: { width, height },
        });
    }

    return { width, height, layers };
}

/** 生成 CSS filter 字符串 */
export function buildCssFilterString(filters: SvgLayerFilters): string {
    const parts: string[] = [];
    if (filters.brightness !== 100) parts.push(`brightness(${filters.brightness}%)`);
    if (filters.contrast !== 100) parts.push(`contrast(${filters.contrast}%)`);
    if (filters.saturate !== 100) parts.push(`saturate(${filters.saturate}%)`);
    if (filters.blur > 0) parts.push(`blur(${filters.blur}px)`);
    return parts.length ? parts.join(' ') : 'none';
}

function escapeXml(text: string): string {
    return String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/** 将整个混合分层场景序列化为独立可打开的标准 .svg 源码（含内联贴图、原生文字与矢量） */
export function serializeSceneToSvg(width: number, height: number, layers: SvgLayerNode[]): string {
    const body: string[] = [];
    for (const layer of layers) {
        if (!layer.visible) continue;
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        const transform = layer.rotation ? ` transform="rotate(${layer.rotation} ${cx} ${cy})"` : '';
        const filterStr = buildCssFilterString(layer.filters);
        const styleParts: string[] = [];
        if (filterStr !== 'none') styleParts.push(`filter:${filterStr}`);
        const styleAttr = styleParts.length ? ` style="${escapeXml(styleParts.join(';'))}"` : '';
        const groupOpen = `<g id="${escapeXml(layer.name)}" opacity="${layer.opacity.toFixed(3)}"${transform}${styleAttr}>`;

        if (layer.kind === 'image' && layer.imageUrl) {
            body.push(
                `${groupOpen}<image href="${escapeXml(layer.imageUrl)}" x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" preserveAspectRatio="none" /></g>`,
            );
        } else if (layer.kind === 'rect') {
            const strokeAttr = layer.stroke && layer.stroke !== 'none' && (layer.strokeWidth || 0) > 0
                ? ` stroke="${escapeXml(layer.stroke)}" stroke-width="${layer.strokeWidth}"`
                : '';
            body.push(
                `${groupOpen}<rect x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" rx="${layer.rx || 0}" fill="${escapeXml(layer.fill || '#3b82f6')}"${strokeAttr} /></g>`,
            );
        } else if (layer.kind === 'circle') {
            const strokeAttr = layer.stroke && layer.stroke !== 'none' && (layer.strokeWidth || 0) > 0
                ? ` stroke="${escapeXml(layer.stroke)}" stroke-width="${layer.strokeWidth}"`
                : '';
            body.push(
                `${groupOpen}<ellipse cx="${cx}" cy="${cy}" rx="${layer.width / 2}" ry="${layer.height / 2}" fill="${escapeXml(layer.fill || '#10b981')}"${strokeAttr} /></g>`,
            );
        } else if (layer.kind === 'text') {
            const fontSize = layer.fontSize || 48;
            const lineH = fontSize * (layer.lineHeight || 1.2);
            const align = layer.textAlign || 'left';
            const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
            const textX = align === 'center' ? layer.x + layer.width / 2 : align === 'right' ? layer.x + layer.width : layer.x;
            const lines = String(layer.text || '').split('\n');
            const strokeAttr = layer.stroke && layer.stroke !== 'none' && (layer.strokeWidth || 0) > 0
                ? ` stroke="${escapeXml(layer.stroke)}" stroke-width="${layer.strokeWidth}" paint-order="stroke"`
                : '';
            const tspans = lines
                .map((line, i) => `<tspan x="${textX}" y="${layer.y + fontSize + i * lineH}">${escapeXml(line || ' ')}</tspan>`)
                .join('');
            body.push(
                `${groupOpen}<text font-family="${escapeXml(layer.fontFamily || SVG_FONT_OPTIONS[0].value)}" font-size="${fontSize}" font-weight="${layer.fontWeight || 700}" text-anchor="${anchor}" fill="${escapeXml(layer.fill || '#ffffff')}"${strokeAttr}>${tspans}</text></g>`,
            );
        } else if (layer.kind === 'raw-svg' && layer.rawSvgMarkup) {
            const inner = layer.rawSvgMarkup.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
            const vbW = layer.rawViewBox?.width || layer.width || width;
            const vbH = layer.rawViewBox?.height || layer.height || height;
            body.push(
                `${groupOpen}<svg x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" viewBox="0 0 ${vbW} ${vbH}">${inner}</svg></g>`,
            );
        }
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${body.join('\n')}\n</svg>`;
}

/** 将单层或整张混合分层 SVG 光栅化到 Canvas 2D */
export async function renderSingleLayerToCanvas(
    layer: SvgLayerNode,
    canvasWidth: number,
    canvasHeight: number,
    scale = 1,
): Promise<HTMLCanvasElement> {
    const svg = serializeSceneToSvg(canvasWidth, canvasHeight, [{ ...layer, visible: true }]);
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
        const img = await loadHtmlImage(url);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(canvasWidth * scale));
        canvas.height = Math.max(1, Math.round(canvasHeight * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('无法创建光栅化画布');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas;
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** 将当前可见图层合成为 PNG 或 JPG Blob（支持 1x–4x 倍率与自定义底色） */
export async function compositeSvgSceneToBlob(options: {
    width: number;
    height: number;
    layers: SvgLayerNode[];
    scale?: number;
    format?: 'png' | 'jpg';
    bgColor?: string;
    overlayStrokes?: Array<{ points: Array<{ x: number; y: number }>; size: number; color: string }>;
}): Promise<Blob> {
    const scale = options.scale ?? 1;
    const format = options.format ?? 'png';
    const svg = serializeSceneToSvg(options.width, options.height, options.layers);
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
        const img = await loadHtmlImage(url);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(options.width * scale));
        canvas.height = Math.max(1, Math.round(options.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建合成画布');
        if (format === 'jpg' || options.bgColor) {
            ctx.fillStyle = options.bgColor || '#000000';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        // 若存在洋红涂抹笔迹（Marked Inpaint），叠加绘制在合成图上
        if (options.overlayStrokes?.length) {
            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (const stroke of options.overlayStrokes) {
                if (!stroke.points.length) continue;
                ctx.strokeStyle = stroke.color;
                ctx.lineWidth = stroke.size * scale;
                ctx.beginPath();
                ctx.moveTo(stroke.points[0].x * scale, stroke.points[0].y * scale);
                for (let i = 1; i < stroke.points.length; i++) {
                    ctx.lineTo(stroke.points[i].x * scale, stroke.points[i].y * scale);
                }
                if (stroke.points.length === 1) {
                    ctx.lineTo(stroke.points[0].x * scale + 0.5, stroke.points[0].y * scale + 0.5);
                }
                ctx.stroke();
            }
            ctx.restore();
        }

        return canvasToBlob(canvas, format === 'jpg' ? 'image/jpeg' : 'image/png', 0.94);
    } finally {
        URL.revokeObjectURL(url);
    }
}

/** 导出标准分层 PSD */
export async function exportSvgScenePsd(width: number, height: number, layers: SvgLayerNode[]): Promise<Blob> {
    if (!layers.length) throw new Error('当前没有可导出的图层');
    if (width * height * layers.length > 96 * 1024 * 1024) {
        throw new Error('图层总像素过大，请先导出 SVG 或 PNG。');
    }
    const records: Array<{ name: string; pixels: Uint8ClampedArray; opacity: number; visible: boolean }> = [];
    for (const layer of [...layers].reverse()) {
        const canvas = await renderSingleLayerToCanvas(layer, width, height, 1);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('无法读取图层像素');
        records.push({
            name: layer.name,
            pixels: ctx.getImageData(0, 0, width, height).data,
            opacity: layer.opacity,
            visible: layer.visible,
        });
    }
    const compBlob = await compositeSvgSceneToBlob({ width, height, layers, scale: 1, format: 'png' });
    const compUrl = URL.createObjectURL(compBlob);
    try {
        const img = await loadHtmlImage(compUrl);
        const compCanvas = document.createElement('canvas');
        compCanvas.width = width;
        compCanvas.height = height;
        const cctx = compCanvas.getContext('2d', { willReadFrequently: true });
        if (!cctx) throw new Error('无法创建 PSD 预览画布');
        cctx.drawImage(img, 0, 0, width, height);
        return encodeLayeredPsd(width, height, records, cctx.getImageData(0, 0, width, height).data);
    } finally {
        URL.revokeObjectURL(compUrl);
    }
}

/* ==================== Alpha 像素级穿透点击缓存 ==================== */

interface AlphaMaskCacheEntry {
    w: number;
    h: number;
    alpha: Uint8Array;
}

const alphaMaskCache = new Map<string, AlphaMaskCacheEntry>();
const ALPHA_MASK_MAX_EDGE = 160;
const ALPHA_HIT_THRESHOLD = 14;

export async function ensureAlphaMaskForImage(imageUrl: string): Promise<AlphaMaskCacheEntry | null> {
    if (!imageUrl) return null;
    const hit = alphaMaskCache.get(imageUrl);
    if (hit) return hit;
    try {
        const img = await loadHtmlImage(imageUrl);
        const nw = img.naturalWidth || img.width || 1;
        const nh = img.naturalHeight || img.height || 1;
        const ratio = Math.min(1, ALPHA_MASK_MAX_EDGE / Math.max(nw, nh));
        const w = Math.max(1, Math.round(nw * ratio));
        const h = Math.max(1, Math.round(nh * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const alpha = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
            alpha[i] = data[i * 4 + 3];
        }
        const entry = { w, h, alpha };
        if (alphaMaskCache.size > 120) {
            const oldest = alphaMaskCache.keys().next().value;
            if (oldest) alphaMaskCache.delete(oldest);
        }
        alphaMaskCache.set(imageUrl, entry);
        return entry;
    } catch {
        return null;
    }
}

/**
 * 命中测试：从顶层到底层检测画布坐标 (px, py) 落在哪个图层上。
 * 对透明贴图层执行 Alpha 像素穿透，点到透明处自动穿透到下层！
 */
export function hitTestSvgLayersAtPoint(layers: SvgLayerNode[], px: number, py: number): SvgLayerNode | null {
    for (let i = layers.length - 1; i >= 0; i--) {
        const layer = layers[i];
        if (!layer.visible) continue;
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        const rad = (-layer.rotation * Math.PI) / 180;
        const dx = px - cx;
        const dy = py - cy;
        const localX = dx * Math.cos(rad) - dy * Math.sin(rad) + layer.width / 2;
        const localY = dx * Math.sin(rad) + dy * Math.cos(rad) + layer.height / 2;
        if (localX < 0 || localY < 0 || localX > layer.width || localY > layer.height) continue;

        if (layer.kind === 'image' && layer.hasAlpha && layer.imageUrl) {
            const mask = alphaMaskCache.get(layer.imageUrl);
            if (mask) {
                const mx = Math.min(mask.w - 1, Math.max(0, Math.floor((localX / layer.width) * mask.w)));
                const my = Math.min(mask.h - 1, Math.max(0, Math.floor((localY / layer.height) * mask.h)));
                if (mask.alpha[my * mask.w + mx] < ALPHA_HIT_THRESHOLD) {
                    continue; // 透明像素自动穿透！
                }
            }
        }
        return layer;
    }
    return null;
}

/** 图层重排（底层 index=0，顶层 index=length-1） */
export function reorderSvgLayer(
    layers: SvgLayerNode[],
    layerId: string,
    action: 'front' | 'forward' | 'backward' | 'back',
): SvgLayerNode[] {
    const idx = layers.findIndex((item) => item.id === layerId);
    if (idx < 0) return layers;
    const next = [...layers];
    const [target] = next.splice(idx, 1);
    if (action === 'front') next.push(target);
    else if (action === 'back') next.unshift(target);
    else if (action === 'forward') next.splice(Math.min(next.length, idx + 1), 0, target);
    else if (action === 'backward') next.splice(Math.max(0, idx - 1), 0, target);
    return next;
}

/** PS 式视觉列表（顶层在上）拖拽排序 */
export function moveSvgLayerInVisualList(
    layers: SvgLayerNode[],
    draggedId: string,
    targetId: string,
    placement: 'above' | 'below',
): SvgLayerNode[] {
    if (draggedId === targetId) return layers;
    const visual = [...layers].reverse();
    const fromIdx = visual.findIndex((item) => item.id === draggedId);
    const targetIdx = visual.findIndex((item) => item.id === targetId);
    if (fromIdx < 0 || targetIdx < 0) return layers;
    const [dragged] = visual.splice(fromIdx, 1);
    const nextTargetIdx = visual.findIndex((item) => item.id === targetId);
    visual.splice(placement === 'above' ? nextTargetIdx : nextTargetIdx + 1, 0, dragged);
    return visual.reverse();
}
