import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import { cropCanvasToAlpha } from '../imageBrush/imageBrushEngine';
import type { CollageBgMode, CollageItem } from './collageTypes';

/** 确定性伪随机数（Mulberry32） */
function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** 6 种程序化画布背景纹理渲染（棉纸 / 洞洞板 / 透明 / 横线 / 方格 / 点阵） */
export function renderCollageBackground(
    ctx: CanvasRenderingContext2D,
    mode: CollageBgMode,
    color: string,
    width: number,
    height: number,
    forExport = false,
): void {
    ctx.clearRect(0, 0, width, height);

    if (mode === 'transparent') {
        if (!forExport) {
            const cell = 16;
            ctx.fillStyle = '#e5e5e7';
            ctx.fillRect(0, 0, width, height);
            ctx.fillStyle = '#d1d1d6';
            for (let y = 0; y < height; y += cell) {
                for (let x = 0; x < width; x += cell) {
                    if (((x / cell) + (y / cell)) % 2 === 0) {
                        ctx.fillRect(x, y, cell, cell);
                    }
                }
            }
        }
        return;
    }

    if (mode === 'ruled') {
        ctx.fillStyle = '#faf8f3';
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = 'rgba(72, 130, 200, 0.24)';
        ctx.lineWidth = 1;
        for (let y = 48; y < height; y += 32) {
            ctx.beginPath();
            ctx.moveTo(0, y + 0.5);
            ctx.lineTo(width, y + 0.5);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(218, 72, 72, 0.42)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(64.5, 0);
        ctx.lineTo(64.5, height);
        ctx.stroke();
        return;
    }

    if (mode === 'graph') {
        ctx.fillStyle = '#fbfdff';
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = 'rgba(59, 130, 246, 0.16)';
        ctx.lineWidth = 1;
        for (let x = 0; x <= width; x += 20) {
            ctx.beginPath();
            ctx.moveTo(x + 0.5, 0);
            ctx.lineTo(x + 0.5, height);
            ctx.stroke();
        }
        for (let y = 0; y <= height; y += 20) {
            ctx.beginPath();
            ctx.moveTo(0, y + 0.5);
            ctx.lineTo(width, y + 0.5);
            ctx.stroke();
        }
        return;
    }

    if (mode === 'dots') {
        ctx.fillStyle = '#F7F2E7';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = 'rgba(72, 62, 50, 0.24)';
        for (let y = 16; y < height; y += 16) {
            for (let x = 16; x < width; x += 16) {
                ctx.beginPath();
                ctx.arc(x, y, 1.15, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        return;
    }

    if (mode === 'pegboard') {
        ctx.fillStyle = color || '#C29467';
        ctx.fillRect(0, 0, width, height);
        // 细微木纹条纹
        const rng = mulberry32(1024);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.035)';
        for (let i = 0; i < 120; i++) {
            const y = rng() * height;
            ctx.fillRect(0, y, width, 1 + rng() * 2);
        }
        const spacing = 32;
        for (let y = spacing; y < height; y += spacing) {
            for (let x = spacing; x < width; x += spacing) {
                ctx.beginPath();
                ctx.arc(x + 0.8, y + 1.1, 4.4, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
                ctx.fill();
                ctx.beginPath();
                ctx.arc(x, y, 4.1, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(24, 18, 12, 0.62)';
                ctx.fill();
                ctx.beginPath();
                ctx.arc(x - 0.6, y - 0.6, 3.6, 0, Math.PI * 2);
                ctx.strokeStyle = 'rgba(0, 0, 0, 0.32)';
                ctx.lineWidth = 1;
                ctx.stroke();
            }
        }
        return;
    }

    // 默认：Colored Paper（彩色棉纸质感：纤维丝 + 纸浆斑点 + 柔和晕影）
    ctx.fillStyle = color || '#D4AE4B';
    ctx.fillRect(0, 0, width, height);
    const rng = mulberry32(2048);

    // 纸浆斑点
    for (let i = 0; i < 420; i++) {
        const px = rng() * width;
        const py = rng() * height;
        const r = 0.6 + rng() * 1.4;
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.055)';
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
    }

    // 弯曲棉纤维丝
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 95; i++) {
        const x0 = rng() * width;
        const y0 = rng() * height;
        const len = 8 + rng() * 18;
        const ang = rng() * Math.PI * 2;
        const cx = x0 + Math.cos(ang + 0.4) * (len * 0.5);
        const cy = y0 + Math.sin(ang + 0.4) * (len * 0.5);
        const x1 = x0 + Math.cos(ang) * len;
        const y1 = y0 + Math.sin(ang) * len;
        ctx.strokeStyle = rng() > 0.45 ? 'rgba(255, 252, 240, 0.14)' : 'rgba(40, 28, 16, 0.09)';
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.stroke();
    }

    // 柔和径向光影晕影
    const grad = ctx.createRadialGradient(
        width * 0.48,
        height * 0.45,
        Math.min(width, height) * 0.15,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.75,
    );
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
}

const borderCache = new Map<string, string>();

/** 手撕棉纸有机白边合成（暖棉纸底 + 锯齿纤维侵蚀 + 预烘焙阴影，LRU 缓存） */
export async function renderOrganicTornBorder(srcUrl: string, seed: number): Promise<string> {
    const cacheKey = `${srcUrl.slice(0, 120)}::${srcUrl.length}::${seed}`;
    const cached = borderCache.get(cacheKey);
    if (cached) return cached;

    const img = await loadHtmlImage(srcUrl);
    const rawW = img.naturalWidth || img.width || 256;
    const rawH = img.naturalHeight || img.height || 256;
    const scale = Math.min(1, 560 / Math.max(rawW, rawH));
    const w = Math.max(32, Math.round(rawW * scale));
    const h = Math.max(32, Math.round(rawH * scale));
    const borderPx = Math.max(7, Math.round(Math.max(w, h) * 0.045));
    const pad = borderPx + 14;
    const cw = w + pad * 2;
    const ch = h + pad * 2;

    const sil = document.createElement('canvas');
    sil.width = w;
    sil.height = h;
    const sctx = sil.getContext('2d');
    if (!sctx) return srcUrl;
    sctx.drawImage(img, 0, 0, w, h);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = '#faf5ea';
    sctx.fillRect(0, 0, w, h);

    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    const ctx = out.getContext('2d');
    if (!ctx) return srcUrl;

    const rng = mulberry32(seed + 71);
    const angles = 30;
    for (let i = 0; i < angles; i++) {
        const a = (i / angles) * Math.PI * 2;
        const jitter = 0.68 + 0.44 * Math.abs(Math.sin(i * 4.1 + seed));
        const r = borderPx * jitter;
        ctx.drawImage(sil, pad + Math.cos(a) * r, pad + Math.sin(a) * r);
    }
    ctx.drawImage(sil, pad, pad);

    // 锯齿纤维侵蚀
    const imgData = ctx.getImageData(0, 0, cw, ch);
    const d = imgData.data;
    for (let y = 1; y < ch - 1; y++) {
        for (let x = 1; x < cw - 1; x++) {
            const idx = (y * cw + x) * 4;
            if (d[idx + 3] > 20 && d[idx + 3] < 245) {
                const hval = Math.sin(x * 12.9898 + y * 78.233 + seed) * 43758.5453;
                const frac = hval - Math.floor(hval);
                d[idx + 3] = frac < 0.44 ? 0 : 255;
            }
        }
    }
    ctx.putImageData(imgData, 0, 0);

    // 细微棉纤维毛刺点缀
    ctx.strokeStyle = 'rgba(250, 245, 234, 0.85)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 24; i++) {
        const a = rng() * Math.PI * 2;
        const rx = cw * 0.5 + Math.cos(a) * (w * 0.48);
        const ry = ch * 0.5 + Math.sin(a) * (h * 0.48);
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + Math.cos(a) * (4 + rng() * 4), ry + Math.sin(a) * (4 + rng() * 4));
        ctx.stroke();
    }

    // 叠画原始高清图片
    ctx.drawImage(img, pad, pad, w, h);

    const url = out.toDataURL('image/png');
    if (borderCache.size > 48) {
        const firstKey = borderCache.keys().next().value;
        if (firstKey) borderCache.delete(firstKey);
    }
    borderCache.set(cacheKey, url);
    return url;
}

/**
 * 画布实时剪裁（Cut）或手撕（Tear）分割算法：
 * - 若路径近似闭合（首尾距离 < 60px 且点数 >= 8），按闭合套索挖洞分离为「内部抠块 + 带孔外框」
 * - 否则按开放横切线将元素一分为二；Tear 模式在切口两侧绘制暖棉纸纤维毛边并自动微错开
 */
export async function splitCollageItemByStroke(
    item: CollageItem,
    canvasPoints: Array<{ x: number; y: number }>,
    mode: 'cut' | 'tear',
): Promise<CollageItem[] | null> {
    if (canvasPoints.length < 2) return null;

    // 将画布坐标变换到 item 的局部图像坐标 [0..w, 0..h]
    const img = await loadHtmlImage(item.srcUrl);
    const w = Math.min(720, img.naturalWidth || img.width || Math.round(item.width));
    const h = Math.round(w * ((img.naturalHeight || img.height || item.height) / Math.max(1, img.naturalWidth || img.width || item.width)));

    const rad = (-item.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const renderW = item.width * item.scale;
    const renderH = item.height * item.scale;

    const localPts = canvasPoints.map((pt) => {
        const dx = pt.x - item.x;
        const dy = pt.y - item.y;
        let lx = dx * cos - dy * sin;
        let ly = dx * sin + dy * cos;
        if (item.flipH) lx = -lx;
        if (item.flipV) ly = -ly;
        return {
            x: ((lx / Math.max(1, renderW)) + 0.5) * w,
            y: ((ly / Math.max(1, renderH)) + 0.5) * h,
        };
    });

    const first = localPts[0];
    const last = localPts[localPts.length - 1];
    const isClosedLoop = localPts.length >= 8 && Math.hypot(last.x - first.x, last.y - first.y) < Math.min(w, h) * 0.16;

    // 为 Tear 模式生成锯齿棉纸扰动点列
    const rng = mulberry32(Math.floor(Date.now() % 100000));
    const jaggedPts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < localPts.length; i++) {
        const p = localPts[i];
        if (mode === 'tear' && i > 0) {
            const prev = localPts[i - 1];
            const segLen = Math.hypot(p.x - prev.x, p.y - prev.y);
            const steps = Math.max(1, Math.floor(segLen / 6));
            const nx = -(p.y - prev.y) / Math.max(1, segLen);
            const ny = (p.x - prev.x) / Math.max(1, segLen);
            for (let s = 1; s <= steps; s++) {
                const t = s / steps;
                const amp = (rng() * 2 - 1) * 3.8;
                jaggedPts.push({
                    x: prev.x + (p.x - prev.x) * t + nx * amp,
                    y: prev.y + (p.y - prev.y) * t + ny * amp,
                });
            }
        } else {
            jaggedPts.push(p);
        }
    }

    const makePieceCanvas = (side: 1 | -1): HTMLCanvasElement => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) return c;

        ctx.save();
        if (isClosedLoop) {
            ctx.beginPath();
            jaggedPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.closePath();
            if (side === 1) {
                // 内部抠块
                ctx.clip();
                ctx.drawImage(img, 0, 0, w, h);
            } else {
                // 带孔外框
                ctx.drawImage(img, 0, 0, w, h);
                ctx.globalCompositeOperation = 'destination-out';
                ctx.fill();
            }
        } else {
            // 开放横切：沿首尾方向向外无限延伸形成左右半平面多边形
            const p0 = jaggedPts[0];
            const pN = jaggedPts[jaggedPts.length - 1];
            const vx = pN.x - p0.x;
            const vy = pN.y - p0.y;
            const len = Math.max(1, Math.hypot(vx, vy));
            const ux = vx / len;
            const uy = vy / len;
            const nx = -uy * side;
            const ny = ux * side;
            const far = Math.max(w, h) * 3;

            ctx.beginPath();
            ctx.moveTo(p0.x - ux * far, p0.y - uy * far);
            jaggedPts.forEach((p) => ctx.lineTo(p.x, p.y));
            ctx.lineTo(pN.x + ux * far, pN.y + uy * far);
            ctx.lineTo(pN.x + ux * far + nx * far, pN.y + uy * far + ny * far);
            ctx.lineTo(p0.x - ux * far + nx * far, p0.y - uy * far + ny * far);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(img, 0, 0, w, h);
        }
        ctx.restore();

        // Tear 模式：沿着撕裂切口铺设暖白棉纸撕裂纤维边
        if (mode === 'tear') {
            ctx.save();
            ctx.globalCompositeOperation = 'source-atop';
            ctx.strokeStyle = side === 1 ? '#f9f4e8' : '#efe7d6';
            ctx.lineWidth = side === 1 ? 10 : 7;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            jaggedPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            if (isClosedLoop) ctx.closePath();
            ctx.stroke();
            ctx.restore();
        }
        return c;
    };

    const canvasA = makePieceCanvas(1);
    const canvasB = makePieceCanvas(-1);

    const buildItemFromPiece = (pieceCanvas: HTMLCanvasElement, side: 1 | -1, suffix: string): CollageItem | null => {
        // 检查该半块是否有有效像素
        const ctx = pieceCanvas.getContext('2d');
        if (!ctx) return null;
        const data = ctx.getImageData(0, 0, w, h).data;
        let minX = w;
        let minY = h;
        let maxX = -1;
        let maxY = -1;
        let nonEmpty = 0;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (data[(y * w + x) * 4 + 3] > 20) {
                    nonEmpty++;
                    if (x < minX) minX = x;
                    if (y < minY) minY = y;
                    if (x > maxX) maxX = x;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (nonEmpty < 40 || maxX <= minX || maxY <= minY) return null;

        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        const cropped = document.createElement('canvas');
        cropped.width = bw;
        cropped.height = bh;
        cropped.getContext('2d')?.drawImage(pieceCanvas, minX, minY, bw, bh, 0, 0, bw, bh);

        // 计算新中心相对原中心的偏移，并按法线推开
        const cxNorm = (minX + bw / 2) / w - 0.5;
        const cyNorm = (minY + bh / 2) / h - 0.5;
        let lx = cxNorm * renderW;
        let ly = cyNorm * renderH;
        if (item.flipH) lx = -lx;
        if (item.flipV) ly = -ly;

        const sep = mode === 'tear' ? 13 : 8;
        const pushX = side * sep * 0.65;
        const pushY = side * sep * 0.55;

        const fRad = (item.rotation * Math.PI) / 180;
        const worldX = item.x + (lx * Math.cos(fRad) - ly * Math.sin(fRad)) + pushX;
        const worldY = item.y + (lx * Math.sin(fRad) + ly * Math.cos(fRad)) + pushY;

        return {
            ...item,
            id: `cl-${crypto.randomUUID()}`,
            name: `${item.name}${suffix}`,
            srcUrl: cropped.toDataURL('image/png'),
            displayUrl: undefined,
            x: worldX,
            y: worldY,
            width: (bw / w) * item.width,
            height: (bh / h) * item.height,
            rotation: item.rotation + (mode === 'tear' ? side * 2.2 : 0),
            hasBorder: false,
            borderSeed: item.borderSeed + (side === 1 ? 17 : 31),
        };
    };

    const pieceA = buildItemFromPiece(canvasA, 1, mode === 'tear' ? '·撕片A' : '·切片A');
    const pieceB = buildItemFromPiece(canvasB, -1, mode === 'tear' ? '·撕片B' : '·切片B');
    const out = [pieceA, pieceB].filter((x): x is CollageItem => Boolean(x));
    return out.length >= 2 ? out : null;
}

/** Alpha 掩码缓存，用于像素级精准拾取 */
interface AlphaMaskEntry {
    w: number;
    h: number;
    alpha: Uint8Array;
}

const alphaMaskCache = new Map<string, AlphaMaskEntry>();

export async function ensureAlphaMask(url: string): Promise<AlphaMaskEntry | null> {
    const cached = alphaMaskCache.get(url);
    if (cached) return cached;
    try {
        const img = await loadHtmlImage(url);
        const rawW = img.naturalWidth || img.width || 1;
        const rawH = img.naturalHeight || img.height || 1;
        const scale = Math.min(1, 256 / Math.max(rawW, rawH));
        const w = Math.max(2, Math.round(rawW * scale));
        const h = Math.max(2, Math.round(rawH * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const alpha = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
            alpha[i] = data[i * 4 + 3];
        }
        const entry = { w, h, alpha };
        alphaMaskCache.set(url, entry);
        return entry;
    } catch {
        return null;
    }
}

/** 像素级命中测试（5 点十字采样，alpha > 40 命中） */
export function hitTestCollageItem(px: number, py: number, item: CollageItem): boolean {
    const dx = px - item.x;
    const dy = py - item.y;
    const rad = (-item.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    let lx = dx * cos - dy * sin;
    let ly = dx * sin + dy * cos;
    if (item.flipH) lx = -lx;
    if (item.flipV) ly = -ly;

    const rw = item.width * item.scale;
    const rh = item.height * item.scale;
    if (Math.abs(lx) > rw * 0.5 || Math.abs(ly) > rh * 0.5) return false;

    const mask = alphaMaskCache.get(item.displayUrl || item.srcUrl) || alphaMaskCache.get(item.srcUrl);
    if (!mask) return true;

    const u = lx / Math.max(1, rw) + 0.5;
    const v = ly / Math.max(1, rh) + 0.5;
    const cx = Math.min(mask.w - 1, Math.max(0, Math.round(u * (mask.w - 1))));
    const cy = Math.min(mask.h - 1, Math.max(0, Math.round(v * (mask.h - 1))));
    const offsets = [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2]];
    for (const [ox, oy] of offsets) {
        const sx = Math.min(mask.w - 1, Math.max(0, cx + ox));
        const sy = Math.min(mask.h - 1, Math.max(0, cy + oy));
        if (mask.alpha[sy * mask.w + sx] > 40) return true;
    }
    return false;
}

/** Union-Find 聚类算法：把抠图弹窗里相邻/相交的荧光笔触自动合并为 1..6 个独立物体 */
export interface BrushStrokeBox {
    id: number;
    points: Array<{ x: number; y: number }>;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export interface StrokeCluster {
    index: number; // 1..6
    color: string;
    strokeIds: number[];
    box: { minX: number; minY: number; maxX: number; maxY: number };
}

export const CLUSTER_COLORS = ['#ff2aa4', '#22d3ee', '#facc15', '#4ade80', '#fb923c', '#a78bfa'];

export function clusterBrushStrokes(strokes: BrushStrokeBox[], thresholdNorm = 0.04): StrokeCluster[] {
    const n = strokes.length;
    if (n === 0) return [];
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    const union = (a: number, b: number) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[ra] = rb;
    };

    const boxesNear = (a: BrushStrokeBox, b: BrushStrokeBox) => {
        const gapX = Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX));
        const gapY = Math.max(0, Math.max(a.minY - b.maxY, b.minY - a.maxY));
        return Math.hypot(gapX, gapY) <= thresholdNorm;
    };

    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            if (boxesNear(strokes[i], strokes[j])) union(i, j);
        }
    }

    const groups = new Map<number, BrushStrokeBox[]>();
    for (let i = 0; i < n; i++) {
        const r = find(i);
        const list = groups.get(r) || [];
        list.push(strokes[i]);
        groups.set(r, list);
    }

    return Array.from(groups.values())
        .slice(0, 6)
        .map((list, idx) => {
            let minX = 1;
            let minY = 1;
            let maxX = 0;
            let maxY = 0;
            for (const s of list) {
                if (s.minX < minX) minX = s.minX;
                if (s.minY < minY) minY = s.minY;
                if (s.maxX > maxX) maxX = s.maxX;
                if (s.maxY > maxY) maxY = s.maxY;
            }
            return {
                index: idx + 1,
                color: CLUSTER_COLORS[idx % CLUSTER_COLORS.length],
                strokeIds: list.map((s) => s.id),
                box: { minX, minY, maxX, maxY },
            };
        });
}

/** 按归一化框外扩 12% 上下文边距裁出子图用于 AI 局部精准抠图 */
export async function cropRegionForAiCutout(
    imageUrl: string,
    box: { minX: number; minY: number; maxX: number; maxY: number },
    margin = 0.12,
): Promise<string> {
    const img = await loadHtmlImage(imageUrl);
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;

    let wNorm = box.maxX - box.minX;
    let hNorm = box.maxY - box.minY;
    const cx = (box.minX + box.maxX) / 2;
    const cy = (box.minY + box.maxY) / 2;
    wNorm = Math.max(0.32, wNorm + margin * 2);
    hNorm = Math.max(0.32, hNorm + margin * 2);

    const x0 = Math.max(0, Math.round((cx - wNorm / 2) * iw));
    const y0 = Math.max(0, Math.round((cy - hNorm / 2) * ih));
    const x1 = Math.min(iw, Math.round((cx + wNorm / 2) * iw));
    const y1 = Math.min(ih, Math.round((cy + hNorm / 2) * ih));
    const sw = Math.max(32, x1 - x0);
    const sh = Math.max(32, y1 - y0);

    const scale = Math.min(1, 1024 / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(32, Math.round(sw * scale));
    c.height = Math.max(32, Math.round(sh * scale));
    c.getContext('2d')?.drawImage(img, x0, y0, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
}

/** 本地剪刀套索 0 延迟抠图 */
export async function extractCollageLassoCutout(
    imageUrl: string,
    polygonNorm: Array<{ x: number; y: number }>,
): Promise<{ url: string; width: number; height: number }> {
    const img = await loadHtmlImage(imageUrl);
    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('无法初始化剪刀画布');
    ctx.beginPath();
    polygonNorm.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x * w, p.y * h) : ctx.lineTo(p.x * w, p.y * h)));
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, 0, 0, w, h);
    const cropped = cropCanvasToAlpha(c, 0.03);
    return { url: cropped.toDataURL('image/png'), width: cropped.width, height: cropped.height };
}
