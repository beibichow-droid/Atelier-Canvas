import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { squaredDistanceTransform } from '../stickerMaker/stickerEngine';
import type {
    FormLineMode,
    FormMaskScale,
    FormShapePresetId,
} from './formFillTypes';

function svgUrl(svg: string): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

/** 内置经典番茄容器剪影（对应 Google Flow Form Fill 默认预设） */
export function createTomatoPresetUrl(): string {
    return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <path d="M256 122 C172 114 78 156 72 264 C66 376 154 428 256 422 C358 428 446 376 440 264 C434 156 340 114 256 122 Z" fill="#dc2626"/>
  <path d="M256 116 C244 74 226 62 214 58 C230 78 236 96 238 116 C210 98 176 96 156 112 C188 118 214 126 232 136 C250 132 266 132 280 136 C298 126 324 118 356 112 C336 96 302 98 274 116 C282 94 294 78 308 66 C284 70 268 86 256 116 Z" fill="#2f6b24"/>
</svg>`);
}

/** 渲染容器形态二值遮罩 Canvas（白色实心区域为可填充模具内部） */
export async function renderContainerMaskCanvas(input: {
    width: number;
    height: number;
    preset: FormShapePresetId;
    customImageUrl?: string;
    shapeWidthPct: number;  // 20..180
    shapeHeightPct: number; // 20..180
    maskScale: FormMaskScale;
}): Promise<HTMLCanvasElement> {
    const { width, height, preset, customImageUrl, shapeWidthPct, shapeHeightPct, maskScale } = input;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) return c;

    const minDim = Math.min(width, height);
    const rw = Math.min(width * 0.92, minDim * 0.72 * (shapeWidthPct / 100));
    const rh = Math.min(height * 0.92, minDim * 0.72 * (shapeHeightPct / 100));
    const cx = width / 2;
    const cy = height / 2;

    ctx.fillStyle = '#ffffff';
    if (preset === 'circle') {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rw / 2, rh / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        return c;
    }
    if (preset === 'pill') {
        const w = Math.min(width * 0.92, rw * 1.15);
        const h = rh * 0.72;
        const r = Math.min(w, h) / 2;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, cy - h / 2, w, h, r);
        ctx.fill();
        return c;
    }
    if (preset === 'rectangle') {
        const w = Math.min(width * 0.92, rw * 1.16);
        const h = rh * 0.78;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 20);
        ctx.fill();
        return c;
    }
    if (preset === 'square') {
        const s = Math.min(rw, rh);
        ctx.beginPath();
        ctx.roundRect(cx - s / 2, cy - s / 2, s, s, 20);
        ctx.fill();
        return c;
    }
    if (preset === 'triangle') {
        ctx.beginPath();
        ctx.moveTo(cx, cy - rh / 2);
        ctx.lineTo(cx + rw / 2, cy + rh / 2);
        ctx.lineTo(cx - rw / 2, cy + rh / 2);
        ctx.closePath();
        ctx.fill();
        return c;
    }

    // tomato 或 custom 图像遮罩
    const imgUrl = preset === 'tomato' ? createTomatoPresetUrl() : customImageUrl;
    if (imgUrl) {
        const img = await loadHtmlImage(imgUrl);
        const iw = img.naturalWidth || img.width || 1;
        const ih = img.naturalHeight || img.height || 1;
        const padFactor = maskScale === 'fill' ? 0.92 : 0.78;
        const scale = Math.min((width * padFactor) / iw, (height * padFactor) / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
    }
    return c;
}

/** 智能分行（支持单行与多行堆叠，兼容英文单词与中文字符） */
export function splitFormFillRows(text: string, lineMode: FormLineMode): string[] {
    const clean = text.replace(/\r/g, '').trim() || 'TOMATO';
    if (lineMode === 'single') {
        return [clean.replace(/\n+/g, ' ')];
    }
    if (clean.includes('\n')) {
        return clean.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 4);
    }
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
        if (words.length <= 3) return words;
        const mid = Math.ceil(words.length / 2);
        return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
    }
    const chars = Array.from(clean);
    if (chars.length <= 3) return [clean];
    const mid = Math.ceil(chars.length / 2);
    return [chars.slice(0, mid).join(''), chars.slice(mid).join('')];
}

/** 扫描二值遮罩某水平带的左右边界 */
function scanRowSpan(maskData: Uint8ClampedArray, w: number, h: number, y0: number, y1: number): { left: number; right: number } | null {
    let minX = w;
    let maxX = -1;
    const ys = Math.max(0, Math.floor(y0));
    const ye = Math.min(h - 1, Math.ceil(y1));
    for (let y = ys; y <= ye; y += 2) {
        for (let x = 0; x < w; x += 2) {
            if (maskData[(y * w + x) * 4 + 3] > 64) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
            }
        }
    }
    if (maxX <= minX) return null;
    return { left: minX, right: maxX };
}

/** 扫描某垂直列范围内的上下边界（让每个字母纵向撑满容器上下轮廓！） */
function scanColSpan(maskData: Uint8ClampedArray, w: number, h: number, x0: number, x1: number, clampY0: number, clampY1: number): { top: number; bottom: number } | null {
    let minY = h;
    let maxY = -1;
    const xs = Math.max(0, Math.floor(x0));
    const xe = Math.min(w - 1, Math.ceil(x1));
    const ys = Math.max(0, Math.floor(clampY0));
    const ye = Math.min(h - 1, Math.ceil(clampY1));
    for (let x = xs; x <= xe; x += 2) {
        for (let y = ys; y <= ye; y += 2) {
            if (maskData[(y * w + x) * 4 + 3] > 64) {
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxY <= minY) return null;
    return { top: minY, bottom: maxY };
}

/**
 * 本地文字入形包络膨胀预览渲染器：
 * 逐字根据容器轮廓纵向/横向跨度撑满专属走廊，保留清晰缝隙（gapWidth），并按容器轮廓精确裁切。
 */
export function renderTextFillPreviewCanvas(input: {
    maskCanvas: HTMLCanvasElement;
    text: string;
    lineMode: FormLineMode;
    fontFamily: string;
    fontWeight: string;
    gapWidth: number;
    fgColor: string;
}): { previewCanvas: HTMLCanvasElement; silhouetteMask: Uint8Array } {
    const { maskCanvas, text, lineMode, fontFamily, fontWeight, gapWidth, fgColor } = input;
    const w = maskCanvas.width;
    const h = maskCanvas.height;
    const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!mctx || !ctx) {
        return { previewCanvas: out, silhouetteMask: new Uint8Array(w * h) };
    }

    const maskData = mctx.getImageData(0, 0, w, h).data;
    // 找容器总体垂直范围
    let topMost = h;
    let bottomMost = -1;
    for (let y = 0; y < h; y += 2) {
        for (let x = 0; x < w; x += 2) {
            if (maskData[(y * w + x) * 4 + 3] > 64) {
                if (y < topMost) topMost = y;
                if (y > bottomMost) bottomMost = y;
            }
        }
    }
    if (bottomMost <= topMost) {
        return { previewCanvas: out, silhouetteMask: new Uint8Array(w * h) };
    }

    const rows = splitFormFillRows(text, lineMode);
    const totalH = bottomMost - topMost;
    const rowGap = Math.max(4, gapWidth);
    const rowH = (totalH - rowGap * (rows.length - 1)) / rows.length;

    // 临时单字离屏画布（紧致裁剪出字符外框，再逐列垂直变形贴合容器上下边界）
    const glyphCanvas = document.createElement('canvas');
    glyphCanvas.width = 256;
    glyphCanvas.height = 256;
    const gctx = glyphCanvas.getContext('2d', { willReadFrequently: true });

    rows.forEach((rowStr, rIdx) => {
        const y0 = topMost + rIdx * (rowH + rowGap);
        const y1 = y0 + rowH;
        const span = scanRowSpan(maskData, w, h, y0, y1);
        if (!span || !gctx) return;

        const chars = Array.from(rowStr).filter((ch) => ch !== ' ');
        if (chars.length === 0) return;

        const availW = Math.max(16, span.right - span.left);
        const colGap = Math.max(2, gapWidth * 0.85);
        const cellW = Math.max(10, (availW - colGap * (chars.length - 1)) / chars.length);

        chars.forEach((ch, cIdx) => {
            const x0 = span.left + cIdx * (cellW + colGap);
            const x1 = x0 + cellW;

            // 绘制并紧致裁切该字形
            gctx.clearRect(0, 0, 256, 256);
            gctx.fillStyle = fgColor;
            gctx.font = `${fontWeight} 190px ${fontFamily}`;
            gctx.textAlign = 'center';
            gctx.textBaseline = 'middle';
            gctx.fillText(ch, 128, 134);
            // 轻度加粗膨胀字形，增强“充气饱满感”
            gctx.strokeStyle = fgColor;
            gctx.lineWidth = 10;
            gctx.lineJoin = 'round';
            gctx.strokeText(ch, 128, 134);

            const gData = gctx.getImageData(0, 0, 256, 256).data;
            let gx0 = 256;
            let gy0 = 256;
            let gx1 = -1;
            let gy1 = -1;
            for (let y = 0; y < 256; y += 2) {
                for (let x = 0; x < 256; x += 2) {
                    if (gData[(y * 256 + x) * 4 + 3] > 32) {
                        if (x < gx0) gx0 = x;
                        if (y < gy0) gy0 = y;
                        if (x > gx1) gx1 = x;
                        if (y > gy1) gy1 = y;
                    }
                }
            }
            if (gx1 <= gx0 || gy1 <= gy0) return;
            const gw = gx1 - gx0 + 1;
            const gh = gy1 - gy0 + 1;

            // 按 12 个竖条切片将字符上下缘精准贴合到容器的真实曲面边界！
            const slices = 12;
            const sw = gw / slices;
            const dw = (x1 - x0) / slices;
            for (let s = 0; s < slices; s++) {
                const dx = x0 + s * dw;
                const colBounds = scanColSpan(maskData, w, h, dx, dx + dw, y0, y1);
                if (!colBounds) continue;
                const padY = 2;
                const dy = colBounds.top + padY;
                const dh = Math.max(8, colBounds.bottom - colBounds.top - padY * 2);
                ctx.drawImage(glyphCanvas, gx0 + s * sw, gy0, Math.max(1, sw), gh, dx, dy, Math.max(1, dw + 0.6), dh);
            }
        });
    });

    // 严格裁切在容器轮廓内部
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    const finalData = ctx.getImageData(0, 0, w, h).data;
    const silhouetteMask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        silhouetteMask[i] = finalData[i * 4 + 3] > 32 ? 1 : 0;
    }

    return { previewCanvas: out, silhouetteMask };
}

function parseHexRgb(hex: string): [number, number, number] {
    const h = hex.replace('#', '').trim();
    if (h.length >= 6) {
        return [
            parseInt(h.slice(0, 2), 16) || 0,
            parseInt(h.slice(2, 4), 16) || 0,
            parseInt(h.slice(4, 6), 16) || 0,
        ];
    }
    return [245, 10, 10];
}

/**
 * 3D 枕形高度引导图（Pillow Territory Map）：
 * 对文字膨胀轮廓运行内部 EDT 距离场 -> 构造 3D 穹顶高度与法线光照 -> 输出 960px 引导图送入 AI 塑形
 */
export function renderPillowTerritoryMapDataUrl(
    previewCanvas: HTMLCanvasElement,
    fgColor: string,
): string {
    const rawW = previewCanvas.width;
    const rawH = previewCanvas.height;
    const scale = Math.min(1, 480 / Math.max(rawW, rawH));
    const w = Math.max(64, Math.round(rawW * scale));
    const h = Math.max(64, Math.round(rawH * scale));

    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const wctx = work.getContext('2d', { willReadFrequently: true });
    if (!wctx) return previewCanvas.toDataURL('image/png');
    wctx.drawImage(previewCanvas, 0, 0, w, h);
    const data = wctx.getImageData(0, 0, w, h).data;

    // 反转掩码计算内部到边缘的精确距离场
    const invMask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        invMask[i] = data[i * 4 + 3] > 32 ? 0 : 1;
    }
    const distSq = squaredDistanceTransform(invMask, w, h);
    let maxD = 1;
    const dist = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
        const d = Math.sqrt(distSq[i]);
        dist[i] = d;
        if (d > maxD) maxD = d;
    }

    const domeScale = Math.max(6, maxD * 0.72);
    const heightMap = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
        if (invMask[i]) continue;
        const t = Math.min(1, dist[i] / domeScale);
        heightMap[i] = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
    }

    const [fr, fg, fb] = parseHexRgb(fgColor);
    const fgLuma = (0.299 * fr + 0.587 * fg + 0.114 * fb) / 255;
    const bgRgb: [number, number, number] = fgLuma > 0.4 ? [10, 10, 12] : [242, 242, 245];

    const outImg = wctx.createImageData(w, h);
    const dst = outImg.data;
    const lx = -0.38;
    const ly = -0.46;
    const lz = 0.80;

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            const p = idx * 4;
            if (invMask[idx]) {
                dst[p] = bgRgb[0];
                dst[p + 1] = bgRgb[1];
                dst[p + 2] = bgRgb[2];
                dst[p + 3] = 255;
                continue;
            }
            const hL = x > 0 ? heightMap[idx - 1] : heightMap[idx];
            const hR = x < w - 1 ? heightMap[idx + 1] : heightMap[idx];
            const hU = y > 0 ? heightMap[idx - w] : heightMap[idx];
            const hD = y < h - 1 ? heightMap[idx + w] : heightMap[idx];
            let nx = (hL - hR) * 2.6;
            let ny = (hU - hD) * 2.6;
            let nz = 1;
            const nLen = Math.hypot(nx, ny, nz);
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;

            const diff = Math.max(0.18, nx * lx + ny * ly + nz * lz);
            const ao = 0.55 + 0.45 * heightMap[idx];
            const spec = Math.pow(Math.max(0, nx * lx + ny * ly + nz * (lz + 1)) / Math.hypot(lx, ly, lz + 1), 24) * 0.45;
            const shade = diff * ao;

            dst[p] = Math.min(255, Math.round(fr * shade + spec * 255));
            dst[p + 1] = Math.min(255, Math.round(fg * shade + spec * 255));
            dst[p + 2] = Math.min(255, Math.round(fb * shade + spec * 255));
            dst[p + 3] = 255;
        }
    }
    wctx.putImageData(outImg, 0, 0);

    // 放大至 960px 供 AI 读取清晰边界
    const hiScale = Math.min(2, 960 / Math.max(w, h));
    const hi = document.createElement('canvas');
    hi.width = Math.round(w * hiScale);
    hi.height = Math.round(h * hiScale);
    hi.getContext('2d')?.drawImage(work, 0, 0, hi.width, hi.height);
    return hi.toDataURL('image/png');
}

/** 提取 720 角度径向轮廓曲线（用于图像入形 2D 极坐标平滑变形） */
export function extractRadialProfile(maskCanvas: HTMLCanvasElement, nAngles = 360): { cx: number; cy: number; profile: Float32Array; avgR: number } {
    const w = maskCanvas.width;
    const h = maskCanvas.height;
    const ctx = maskCanvas.getContext('2d', { willReadFrequently: true });
    const profile = new Float32Array(nAngles);
    if (!ctx) return { cx: w / 2, cy: h / 2, profile, avgR: 1 };
    const data = ctx.getImageData(0, 0, w, h).data;

    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (let y = 0; y < h; y += 2) {
        for (let x = 0; x < w; x += 2) {
            if (data[(y * w + x) * 4 + 3] > 64) {
                sumX += x;
                sumY += y;
                count++;
            }
        }
    }
    const cx = count > 0 ? sumX / count : w / 2;
    const cy = count > 0 ? sumY / count : h / 2;
    const maxR = Math.hypot(w, h);

    for (let a = 0; a < nAngles; a++) {
        const theta = (a / nAngles) * Math.PI * 2;
        const ux = Math.cos(theta);
        const uy = Math.sin(theta);
        let farR = 1;
        for (let r = 2; r < maxR; r += 2) {
            const px = Math.round(cx + ux * r);
            const py = Math.round(cy + uy * r);
            if (px < 0 || py < 0 || px >= w || py >= h) break;
            if (data[(py * w + px) * 4 + 3] > 64) farR = r;
        }
        profile[a] = farR;
    }

    let sumR = 0;
    for (let a = 0; a < nAngles; a++) sumR += profile[a];
    return { cx, cy, profile, avgR: Math.max(1, sumR / nAngles) };
}

/** 图像入形实时预览（cover + 容器 Alpha 裁剪） */
export async function renderImageFillPreviewCanvas(
    maskCanvas: HTMLCanvasElement,
    fillImageUrl: string,
): Promise<HTMLCanvasElement> {
    const w = maskCanvas.width;
    const h = maskCanvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (!ctx) return out;

    const img = await loadHtmlImage(fillImageUrl);
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    return out;
}

/** 生成容器实心轮廓 Alpha 遮罩图（Reference Image 2：实心 #EBEBF0，外部全透明） */
export function buildFormSilhouetteMaskDataUrl(maskCanvas: HTMLCanvasElement): string {
    const c = document.createElement('canvas');
    c.width = maskCanvas.width;
    c.height = maskCanvas.height;
    const ctx = c.getContext('2d');
    if (!ctx) return maskCanvas.toDataURL('image/png');
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#EBEBF0';
    ctx.fillRect(0, 0, c.width, c.height);
    return c.toDataURL('image/png');
}
