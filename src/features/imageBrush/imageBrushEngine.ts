import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import type {
    BrushHistoryOp,
    BrushOrderMode,
    BrushParams,
    BrushStamp,
    CanvasBgConfig,
    StampEdgeFinish,
    StampPlacement,
} from './imageBrushTypes';
import { BG_PRESETS } from './imageBrushTypes';

/** 清洗用户提示词中与透明底冲突的背景描述，并追加透明 PNG 印章硬性约束 */
export function sanitizeStampPrompt(raw: string): string {
    const cleaned = raw
        .replace(/\b(on|with|against)\s+(a\s+)?(white|black|dark|colored|studio|gradient|solid|wooden|paper|textured)\s+(background|backdrop|surface)\b/gi, '')
        .replace(/\b(white|black|dark|solid)\s+(background|backdrop)\b/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    const core = cleaned || 'a clean illustrated sticker object';
    return `${core}. Isolated single subject centered with a small margin, completely transparent background (PNG alpha channel), no backdrop, no floor, no cast ground shadow, crisp clean silhouette edges.`;
}

/** 角度差归一化到 [-PI, PI] */
export function wrapAngleDelta(delta: number): number {
    let d = delta;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
}

/** 多印章轮换选择器（支持顺序 / 完全随机 / 不连重洗牌） */
export function pickNextStampIndex(
    count: number,
    order: BrushOrderMode,
    cursor: number,
    lastIndex: number,
    rng: () => number = Math.random,
): { index: number; nextCursor: number } {
    if (count <= 1) return { index: 0, nextCursor: cursor + 1 };
    if (order === 'sequence') {
        return { index: cursor % count, nextCursor: cursor + 1 };
    }
    if (order === 'random') {
        return { index: Math.floor(rng() * count) % count, nextCursor: cursor + 1 };
    }
    // shuffle: 避免与上一枚相同
    let idx = Math.floor(rng() * count) % count;
    if (idx === lastIndex) {
        idx = (idx + 1 + Math.floor(rng() * (count - 1))) % count;
    }
    return { index: idx, nextCursor: cursor + 1 };
}

export interface StampSegmentInput {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    isStartDot?: boolean;
    remainderDist: number;
    smoothAngle: number;
    hasSmoothAngle: boolean;
    cursor: number;
    lastStampIdx: number;
    stamps: BrushStamp[];
    params: BrushParams;
    rng?: () => number;
    idFactory?: () => string;
}

export interface StampSegmentOutput {
    placements: StampPlacement[];
    remainderDist: number;
    smoothAngle: number;
    hasSmoothAngle: boolean;
    cursor: number;
    lastStampIdx: number;
}

function makePlacement(
    x: number,
    y: number,
    tangentAngle: number,
    stamp: BrushStamp,
    params: BrushParams,
    rng: () => number,
    idFactory: () => string,
): StampPlacement {
    const aspect = stamp.width / Math.max(1, stamp.height);
    const sizeJitterFactor = 1 + (rng() * 2 - 1) * (params.sizeJitter / 100);
    const targetMax = Math.max(12, params.size * sizeJitterFactor);
    const width = aspect >= 1 ? targetMax : targetMax * aspect;
    const height = aspect >= 1 ? targetMax / aspect : targetMax;

    // 垂直于笔迹方向或 360° 散落偏移
    const scatterRadius = params.scatter * rng();
    const scatterTheta = rng() * Math.PI * 2;
    const px = x + Math.cos(scatterTheta) * scatterRadius;
    const py = y + Math.sin(scatterTheta) * scatterRadius;

    const baseRad = (params.angle * Math.PI) / 180;
    const jitterRad = ((rng() * 2 - 1) * params.rotationJitter * Math.PI) / 180;
    const rotation = (params.followStroke ? tangentAngle : 0) + baseRad + jitterRad;

    const opacityJitterFactor = 1 - rng() * (params.opacityJitter / 100);
    const opacity = Math.max(0.05, Math.min(1, params.opacity * opacityJitterFactor));
    const hueShift = params.hueJitter > 0 ? Math.round((rng() * 2 - 1) * params.hueJitter) : 0;

    return {
        id: idFactory(),
        stampId: stamp.id,
        x: px,
        y: py,
        width,
        height,
        rotation,
        flipX: params.randomMirror ? rng() < 0.5 : false,
        opacity,
        hueShift,
        blend: params.blend,
        paperShadow: params.paperShadow,
    };
}

/** 距离累积盖章算法：沿指针路径按 spacing 步进生成 StampPlacement */
export function generatePlacementsAlongSegment(input: StampSegmentInput): StampSegmentOutput {
    const rng = input.rng ?? Math.random;
    const idFactory = input.idFactory ?? (() => `sp-${crypto.randomUUID()}`);
    const { stamps, params } = input;
    if (stamps.length === 0) {
        return {
            placements: [],
            remainderDist: input.remainderDist,
            smoothAngle: input.smoothAngle,
            hasSmoothAngle: input.hasSmoothAngle,
            cursor: input.cursor,
            lastStampIdx: input.lastStampIdx,
        };
    }

    const placements: StampPlacement[] = [];
    let cursor = input.cursor;
    let lastStampIdx = input.lastStampIdx;
    let smoothAngle = input.smoothAngle;
    let hasSmoothAngle = input.hasSmoothAngle;

    if (input.isStartDot) {
        const picked = pickNextStampIndex(stamps.length, params.order, cursor, lastStampIdx, rng);
        cursor = picked.nextCursor;
        lastStampIdx = picked.index;
        placements.push(
            makePlacement(input.x0, input.y0, hasSmoothAngle ? smoothAngle : 0, stamps[picked.index], params, rng, idFactory),
        );
        return {
            placements,
            remainderDist: 0,
            smoothAngle,
            hasSmoothAngle,
            cursor,
            lastStampIdx,
        };
    }

    const dx = input.x1 - input.x0;
    const dy = input.y1 - input.y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) {
        return {
            placements,
            remainderDist: input.remainderDist,
            smoothAngle,
            hasSmoothAngle,
            cursor,
            lastStampIdx,
        };
    }

    const rawAngle = Math.atan2(dy, dx);
    if (!hasSmoothAngle) {
        smoothAngle = rawAngle;
        hasSmoothAngle = true;
    } else {
        smoothAngle += wrapAngleDelta(rawAngle - smoothAngle) * 0.35;
    }

    const step = Math.max(6, params.size * (params.spacing / 100));
    let traveled = step - input.remainderDist;
    while (traveled <= dist) {
        const t = traveled / dist;
        const px = input.x0 + dx * t;
        const py = input.y0 + dy * t;
        const picked = pickNextStampIndex(stamps.length, params.order, cursor, lastStampIdx, rng);
        cursor = picked.nextCursor;
        lastStampIdx = picked.index;
        placements.push(makePlacement(px, py, smoothAngle, stamps[picked.index], params, rng, idFactory));
        traveled += step;
    }

    const newRemainder = dist - (traveled - step);
    return {
        placements,
        remainderDist: Math.max(0, newRemainder),
        smoothAngle,
        hasSmoothAngle,
        cursor,
        lastStampIdx,
    };
}

/** 印章橡皮擦 OBB 旋转包围盒命中测试 */
export function hitTestPlacementOBB(px: number, py: number, p: StampPlacement, extraRadius = 0): boolean {
    const dx = px - p.x;
    const dy = py - p.y;
    const cos = Math.cos(-p.rotation);
    const sin = Math.sin(-p.rotation);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    return Math.abs(lx) <= p.width * 0.5 + extraRadius && Math.abs(ly) <= p.height * 0.5 + extraRadius;
}

/** 从顶层向下查找命中的印章（用于橡皮擦无损整枚擦除） */
export function findHitPlacementsAlongSegment(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    brushRadius: number,
    activePlacements: StampPlacement[],
    alreadyRemoved: Set<string>,
): string[] {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(8, brushRadius * 0.45)));
    const newlyHit: string[] = [];
    const seen = new Set(alreadyRemoved);

    for (let s = 0; s <= steps; s++) {
        const t = steps === 0 ? 0 : s / steps;
        const px = x0 + (x1 - x0) * t;
        const py = y0 + (y1 - y0) * t;
        for (let i = activePlacements.length - 1; i >= 0; i--) {
            const p = activePlacements[i];
            if (seen.has(p.id)) continue;
            if (hitTestPlacementOBB(px, py, p, brushRadius * 0.35)) {
                seen.add(p.id);
                newlyHit.push(p.id);
            }
        }
    }
    return newlyHit;
}

/** 重放操作历史栈，得到当前所有可见印章 */
export function computeActivePlacements(ops: BrushHistoryOp[], cursor: number): StampPlacement[] {
    const limit = Math.max(0, Math.min(ops.length, cursor));
    const removed = new Set<string>();
    for (let i = 0; i < limit; i++) {
        const op = ops[i];
        if (op.kind === 'remove-stamps') {
            for (const id of op.removedIds) removed.add(id);
        }
    }
    const out: StampPlacement[] = [];
    for (let i = 0; i < limit; i++) {
        const op = ops[i];
        if (op.kind === 'paint') {
            for (const p of op.placements) {
                if (!removed.has(p.id)) out.push(p);
            }
        }
    }
    return out;
}

/** 检测图片是否已有足够透明区域（alpha < 240 占比 >= 0.5%） */
export async function hasImageTransparency(imageUrl: string): Promise<{ hasAlpha: boolean; width: number; height: number }> {
    const img = await loadHtmlImage(imageUrl);
    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, 256 / Math.max(w, h));
    const sw = Math.max(2, Math.round(w * scale));
    const sh = Math.max(2, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { hasAlpha: false, width: w, height: h };
    ctx.drawImage(img, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;
    let transparentCount = 0;
    const total = sw * sh;
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 240) transparentCount++;
    }
    return { hasAlpha: transparentCount / total >= 0.005, width: w, height: h };
}

/** 按非透明像素紧致裁剪 Canvas */
export function cropCanvasToAlpha(src: HTMLCanvasElement, padRatio = 0.04): HTMLCanvasElement {
    const w = src.width;
    const h = src.height;
    const ctx = src.getContext('2d');
    if (!ctx) return src;
    const data = ctx.getImageData(0, 0, w, h).data;
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (data[(y * w + x) * 4 + 3] > 14) {
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < minX || maxY < minY) return src;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const pad = Math.round(Math.max(bw, bh) * padRatio);
    const out = document.createElement('canvas');
    out.width = Math.max(2, bw + pad * 2);
    out.height = Math.max(2, bh + pad * 2);
    const octx = out.getContext('2d');
    if (octx) {
        octx.drawImage(src, minX, minY, bw, bh, pad, pad, bw, bh);
    }
    return out;
}

/** 无损边缘质感合成：Clean / Sticker（模切白边）/ Torn（手撕纸纤维边） */
export async function applyStampEdgeFinish(
    baseUrl: string,
    finish: StampEdgeFinish,
): Promise<{ url: string; width: number; height: number }> {
    const img = await loadHtmlImage(baseUrl);
    const rawW = img.naturalWidth || img.width || 256;
    const rawH = img.naturalHeight || img.height || 256;
    if (finish === 'clean') {
        return { url: baseUrl, width: rawW, height: rawH };
    }

    const maxSide = 640;
    const scale = Math.min(1, maxSide / Math.max(rawW, rawH));
    const w = Math.max(32, Math.round(rawW * scale));
    const h = Math.max(32, Math.round(rawH * scale));
    const borderPx = Math.max(8, Math.round(Math.max(w, h) * (finish === 'torn' ? 0.068 : 0.052)));
    const pad = borderPx + 10;
    const cw = w + pad * 2;
    const ch = h + pad * 2;

    // 1. 生成纯色轮廓剪影
    const silCanvas = document.createElement('canvas');
    silCanvas.width = w;
    silCanvas.height = h;
    const sctx = silCanvas.getContext('2d');
    if (!sctx) return { url: baseUrl, width: rawW, height: rawH };
    sctx.drawImage(img, 0, 0, w, h);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = finish === 'torn' ? '#f5efe2' : '#ffffff';
    sctx.fillRect(0, 0, w, h);

    // 2. 多角度径向扩张形成厚实描边
    const out = document.createElement('canvas');
    out.width = cw;
    out.height = ch;
    const ctx = out.getContext('2d');
    if (!ctx) return { url: baseUrl, width: rawW, height: rawH };

    const angles = finish === 'torn' ? 28 : 24;
    for (let i = 0; i < angles; i++) {
        const a = (i / angles) * Math.PI * 2;
        const r = finish === 'torn'
            ? borderPx * (0.72 + 0.36 * Math.abs(Math.sin(i * 3.7 + 0.8)))
            : borderPx;
        ctx.drawImage(silCanvas, pad + Math.cos(a) * r, pad + Math.sin(a) * r);
    }
    ctx.drawImage(silCanvas, pad, pad);

    if (finish === 'torn') {
        // 手撕纸纤维毛边：在轮廓外缘做轻度锯齿侵蚀 + 纸张微颗粒
        const imgData = ctx.getImageData(0, 0, cw, ch);
        const d = imgData.data;
        for (let y = 1; y < ch - 1; y++) {
            for (let x = 1; x < cw - 1; x++) {
                const idx = (y * cw + x) * 4;
                if (d[idx + 3] > 20 && d[idx + 3] < 245) {
                    const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
                    const n = hash - Math.floor(hash);
                    if (n < 0.42) d[idx + 3] = 0;
                    else d[idx + 3] = 255;
                }
            }
        }
        ctx.putImageData(imgData, 0, 0);
    }

    // 3. 叠画原始高清主体
    ctx.drawImage(img, pad, pad, w, h);

    return {
        url: out.toDataURL('image/png'),
        width: cw,
        height: ch,
    };
}

/** 本地套索多边形抠图（归一化 0..1 坐标） */
export async function extractLassoCutout(
    imageUrl: string,
    polygonNorm: Array<{ x: number; y: number }>,
): Promise<{ url: string; width: number; height: number }> {
    const img = await loadHtmlImage(imageUrl);
    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化抠图画布');
    ctx.beginPath();
    polygonNorm.forEach((pt, idx) => {
        const px = pt.x * w;
        const py = pt.y * h;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, 0, 0, w, h);
    const cropped = cropCanvasToAlpha(canvas, 0.04);
    return {
        url: cropped.toDataURL('image/png'),
        width: cropped.width,
        height: cropped.height,
    };
}

/** 本地框选矩形抠图（归一化 0..1 坐标） */
export async function extractBoxCutout(
    imageUrl: string,
    rectNorm: { x: number; y: number; w: number; h: number },
): Promise<{ url: string; width: number; height: number }> {
    const img = await loadHtmlImage(imageUrl);
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const sx = Math.max(0, Math.round(rectNorm.x * iw));
    const sy = Math.max(0, Math.round(rectNorm.y * ih));
    const sw = Math.max(4, Math.round(rectNorm.w * iw));
    const sh = Math.max(4, Math.round(rectNorm.h * ih));
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化框选画布');
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return {
        url: canvas.toDataURL('image/png'),
        width: sw,
        height: sh,
    };
}

/** 绘制底层画布背景（纯色 / 透明棋盘格 / 铺满底图） */
export function renderBackgroundLayer(
    ctx: CanvasRenderingContext2D,
    bg: CanvasBgConfig,
    width: number,
    height: number,
    bgImage: HTMLImageElement | null,
    forExport = false,
): void {
    ctx.clearRect(0, 0, width, height);
    if (bg.preset === 'transparent') {
        if (!forExport) {
            const cell = Math.max(14, Math.round(Math.min(width, height) / 48));
            ctx.fillStyle = '#e5e5e5';
            ctx.fillRect(0, 0, width, height);
            ctx.fillStyle = '#cfcfcf';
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
    if (bg.preset === 'image' && bgImage) {
        const iw = bgImage.naturalWidth || bgImage.width || 1;
        const ih = bgImage.naturalHeight || bgImage.height || 1;
        const scale = Math.max(width / iw, height / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(bgImage, (width - dw) / 2, (height - dh) / 2, dw, dh);
        return;
    }
    const presetColor = BG_PRESETS.find((p) => p.id === bg.preset)?.color;
    ctx.fillStyle = bg.preset === 'custom' ? bg.customColor : (presetColor || '#f2ede3');
    ctx.fillRect(0, 0, width, height);
}

/** 渲染顶层透明贴纸涂绘层 */
export function renderPaintLayer(
    ctx: CanvasRenderingContext2D,
    placements: StampPlacement[],
    imageMap: Map<string, HTMLImageElement>,
    width: number,
    height: number,
): void {
    ctx.clearRect(0, 0, width, height);
    for (const p of placements) {
        const img = imageMap.get(p.stampId);
        if (!img) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        if (p.flipX) ctx.scale(-1, 1);
        ctx.globalAlpha = p.opacity;
        ctx.globalCompositeOperation = p.blend === 'normal' ? 'source-over' : p.blend;
        if (p.hueShift !== 0) {
            ctx.filter = `hue-rotate(${p.hueShift}deg)`;
        }
        if (p.paperShadow) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
            ctx.shadowBlur = Math.max(6, p.width * 0.06);
            ctx.shadowOffsetX = Math.max(2, p.width * 0.018);
            ctx.shadowOffsetY = Math.max(4, p.width * 0.032);
        }
        ctx.drawImage(img, -p.width / 2, -p.height / 2, p.width, p.height);
        ctx.restore();
    }
}

/** 合成导出最终 PNG（支持全画布或仅透明涂绘层） */
export async function compositeBrushCanvasToBlob(input: {
    width: number;
    height: number;
    bg: CanvasBgConfig;
    bgImage: HTMLImageElement | null;
    placements: StampPlacement[];
    imageMap: Map<string, HTMLImageElement>;
    paintOnly?: boolean;
}): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = input.width;
    canvas.height = input.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建导出画布');

    if (!input.paintOnly) {
        renderBackgroundLayer(ctx, input.bg, input.width, input.height, input.bgImage, true);
    }
    // 使用离屏 paintCanvas 避免混合模式与底色冲突或透明导出污染
    const paintCanvas = document.createElement('canvas');
    paintCanvas.width = input.width;
    paintCanvas.height = input.height;
    const pctx = paintCanvas.getContext('2d');
    if (pctx) {
        renderPaintLayer(pctx, input.placements, input.imageMap, input.width, input.height);
        ctx.drawImage(paintCanvas, 0, 0);
    }

    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('PNG 编码失败'));
        }, 'image/png');
    });
}
