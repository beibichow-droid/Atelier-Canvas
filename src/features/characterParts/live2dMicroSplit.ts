/**
 * Live2D 精细拆件 · 通用像素级后处理与微拆引擎
 *
 * 借鉴 langcore-live2d-studio 的「少量像素锁定母图 + 确定性像素微拆」思想，
 * 并完全去除单角色硬编码坐标与蓝瞳限制，适配任意画幅、任意瞳色、任意角色立绘：
 * - removeChromaMatte: 边缘泛洪纯色去背 + 绿幕/粉幕/白底溢色抑制
 * - alignLayerToMaster: 多尺度边缘梯度互相关配准，修正生图模型的轻微平移漂移
 * - splitLeftRightAdaptive: 连通域优先 + 中轴切分，避免跨中线部件被硬劈
 * - splitAdaptiveJellyEye: 任意瞳色自适应 7 层果冻眼微拆（含虹膜高光洞周边真实补色）
 * - splitAdaptiveOpenMouth: 自适应 4 层 AIUEO 口腔微拆（口腔内壁蒙版/舌头/上牙/张口唇线）
 * - extractAdaptiveNose: 基于周围肤色色差的独立鼻尖提取
 * - buildAdaptiveNeckShadow: 基于躯干颈部实像素的程序化下颌投影
 */
import type { Bounds, Point } from './characterParts';

export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

export interface PixelRect {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

export interface CroppedRgba {
    image: RgbaImage;
    bounds: Bounds;
    rawBox: Bounds;
}

export interface JellyEyeLayers {
    sclera: RgbaImage;
    iris: RgbaImage;
    highlightMain: RgbaImage;
    highlightSub: RgbaImage;
    lashesUpper: RgbaImage;
    lashesLower: RgbaImage;
    crease: RgbaImage;
    center: Point; // normalized [0..1000]
}

export interface OpenMouthLayers {
    cavity: RgbaImage;
    tongue: RgbaImage;
    teeth: RgbaImage;
    lipOpen: RgbaImage;
    center: Point; // normalized [0..1000]
}

export function createEmptyRgba(width: number, height: number): RgbaImage {
    return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function cloneRgba(src: RgbaImage): RgbaImage {
    return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
}

export function normalizedBoxToPixels(box: [number, number, number, number], width: number, height: number, padRatio = 0): PixelRect {
    const x1 = Math.min(box[0], box[2]);
    const y1 = Math.min(box[1], box[3]);
    const x2 = Math.max(box[0], box[2]);
    const y2 = Math.max(box[1], box[3]);
    const bw = Math.max(1, ((x2 - x1) * width) / 1000);
    const bh = Math.max(1, ((y2 - y1) * height) / 1000);
    const px = Math.round(bw * padRatio);
    const py = Math.round(bh * padRatio);
    return {
        x0: Math.max(0, Math.floor((x1 * width) / 1000) - px),
        y0: Math.max(0, Math.floor((y1 * height) / 1000) - py),
        x1: Math.min(width - 1, Math.ceil((x2 * width) / 1000) + px),
        y1: Math.min(height - 1, Math.ceil((y2 * height) / 1000) + py),
    };
}

export function hasVisiblePixels(img: RgbaImage, minPixels = 6, alphaThreshold = 12): boolean {
    let count = 0;
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) {
        if (d[i] > alphaThreshold) {
            count++;
            if (count >= minPixels) return true;
        }
    }
    return false;
}

export function findRgbaBBox(img: RgbaImage, alphaThreshold = 8): Bounds | null {
    const { width, height, data } = img;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            if (data[(row + x) * 4 + 3] > alphaThreshold) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < minX || maxY < minY) return null;
    return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export interface SubjectWorkCrop {
    x: number;
    y: number;
    width: number;
    height: number;
    ratio: string;
    isCropped: boolean;
}

/**
 * 自动检测角色主体包围盒，并在主体外扩安全留白后对齐到标准生图比例（1:1 / 3:4 / 4:3 / 2:3 / 3:2）。
 * 彻底解决「2015×1072 宽图角色只占一角、送 1K 生图糊且被强制比例拉伸错位」的问题。
 */
export function computeSubjectWorkCrop(src: RgbaImage): SubjectWorkCrop {
    const { width: W, height: H, data } = src;
    const STANDARD_RATIOS: { label: string; value: number }[] = [
        { label: '1:1', value: 1 },
        { label: '3:4', value: 3 / 4 },
        { label: '4:3', value: 4 / 3 },
        { label: '2:3', value: 2 / 3 },
        { label: '3:2', value: 3 / 2 },
    ];

    // 1. 先检查是否为透明底 PNG
    let borderTransparent = 0;
    const borderTotal = (W + H) * 2;
    for (let x = 0; x < W; x++) {
        if (data[x * 4 + 3] < 24) borderTransparent++;
        if (data[((H - 1) * W + x) * 4 + 3] < 24) borderTransparent++;
    }
    for (let y = 0; y < H; y++) {
        if (data[(y * W) * 4 + 3] < 24) borderTransparent++;
        if (data[(y * W + W - 1) * 4 + 3] < 24) borderTransparent++;
    }
    const isTransparentBg = borderTransparent > borderTotal * 0.45;

    let minX = W;
    let minY = H;
    let maxX = -1;
    let maxY = -1;

    if (isTransparentBg) {
        for (let y = 0; y < H; y++) {
            const row = y * W;
            for (let x = 0; x < W; x++) {
                if (data[(row + x) * 4 + 3] > 16) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
    } else {
        // 不透明底：采样四边中位背景色，按色差定位主体框
        const rs: number[] = [];
        const gs: number[] = [];
        const bs: number[] = [];
        const sx = Math.max(1, Math.floor(W / 40));
        const sy = Math.max(1, Math.floor(H / 40));
        const push = (x: number, y: number) => {
            const i = (y * W + x) * 4;
            rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]);
        };
        for (let x = 0; x < W; x += sx) { push(x, 0); push(x, H - 1); }
        for (let y = 0; y < H; y += sy) { push(0, y); push(W - 1, y); }
        rs.sort((a, b) => a - b); gs.sort((a, b) => a - b); bs.sort((a, b) => a - b);
        const bgR = rs[Math.floor(rs.length / 2)] ?? 255;
        const bgG = gs[Math.floor(gs.length / 2)] ?? 255;
        const bgB = bs[Math.floor(bs.length / 2)] ?? 255;
        for (let y = 0; y < H; y++) {
            const row = y * W;
            for (let x = 0; x < W; x++) {
                const i = (row + x) * 4;
                const d = Math.abs(data[i] - bgR) + Math.abs(data[i + 1] - bgG) + Math.abs(data[i + 2] - bgB);
                if (d > 38) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
    }

    if (maxX <= minX || maxY <= minY) {
        const nearest = STANDARD_RATIOS.reduce((a, b) => Math.abs(Math.log(W / H / a.value)) < Math.abs(Math.log(W / H / b.value)) ? a : b);
        return { x: 0, y: 0, width: W, height: H, ratio: nearest.label, isCropped: false };
    }

    const subjW = maxX - minX + 1;
    const subjH = maxY - minY + 1;
    const padX = Math.round(subjW * 0.16);
    const padY = Math.round(subjH * 0.14);
    const desiredW = subjW + padX * 2;
    const desiredH = subjH + padY * 2;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;

    // 挑选面积浪费最小且能完整包住主体+留白的标准比例
    let best = STANDARD_RATIOS[0];
    let bestArea = Infinity;
    let bestW = desiredW;
    let bestH = desiredH;
    for (const r of STANDARD_RATIOS) {
        let cw = desiredW;
        let ch = Math.ceil(cw / r.value);
        if (ch < desiredH) {
            ch = desiredH;
            cw = Math.ceil(ch * r.value);
        }
        const area = cw * ch;
        if (area < bestArea) {
            bestArea = area;
            best = r;
            bestW = cw;
            bestH = ch;
        }
    }

    // 允许超出原画布边界时在工作画布四周补透明留白，严格保持 100% 精准标准比例不拉伸！
    const x = Math.round(cx - bestW / 2);
    const y = Math.round(cy - bestH / 2);
    const isCropped = x !== 0 || y !== 0 || bestW !== W || bestH !== H;
    return { x, y, width: bestW, height: bestH, ratio: best.label, isCropped };
}

/** 清理原生透明 PNG 偶发的微弱半透明噪点与硬边毛刺 */
export function cleanAlphaSpecks(src: RgbaImage, minAlpha = 10): RgbaImage {
    const out = cloneRgba(src);
    const d = out.data;
    for (let i = 3; i < d.length; i += 4) {
        if (d[i] < minAlpha) {
            d[i - 3] = 0;
            d[i - 2] = 0;
            d[i - 1] = 0;
            d[i] = 0;
        }
    }
    return out;
}

export function cropRgbaWithPadding(img: RgbaImage, pad = 8, alphaThreshold = 6): CroppedRgba | null {
    const rawBox = findRgbaBBox(img, alphaThreshold);
    if (!rawBox) return null;
    const x0 = Math.max(0, rawBox.x - pad);
    const y0 = Math.max(0, rawBox.y - pad);
    const x1 = Math.min(img.width - 1, rawBox.x + rawBox.width - 1 + pad);
    const y1 = Math.min(img.height - 1, rawBox.y + rawBox.height - 1 + pad);
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const out = createEmptyRgba(w, h);
    for (let y = 0; y < h; y++) {
        const srcStart = ((y0 + y) * img.width + x0) * 4;
        const dstStart = y * w * 4;
        out.data.set(img.data.subarray(srcStart, srcStart + w * 4), dstStart);
    }
    return {
        image: out,
        bounds: { x: x0, y: y0, width: w, height: h },
        rawBox,
    };
}

export function copyRgbaRegion(
    src: RgbaImage,
    predicate: (x: number, y: number, r: number, g: number, b: number, a: number) => boolean,
): RgbaImage {
    const out = createEmptyRgba(src.width, src.height);
    const { width, height, data } = src;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const a = data[i + 3];
            if (a === 0) continue;
            if (predicate(x, y, data[i], data[i + 1], data[i + 2], a)) {
                out.data[i] = data[i];
                out.data[i + 1] = data[i + 1];
                out.data[i + 2] = data[i + 2];
                out.data[i + 3] = a;
            }
        }
    }
    return out;
}

/**
 * 边缘泛洪纯色去背 + 溢色抑制：
 * - 自动从四边角与边界像素聚类提取背景色
 * - 仅清除与画布边缘连通的背景（不会把角色内部白色眼白/高光/白衣挖空）
 * - 对前景外缘 2px 内的背景色混合像素做平滑 alpha 反演与溢色去除
 */
export function removeChromaMatte(
    src: RgbaImage,
    options?: { hintColor?: [number, number, number]; tolerance?: number; softBand?: number },
): { image: RgbaImage; backgroundRemoved: boolean; bgColor: [number, number, number] } {
    const { width, height, data } = src;
    const out = cloneRgba(src);
    const od = out.data;

    // 已有明显透明外框则直接保留，只做轻微孤立杂点清理
    let borderTransparent = 0;
    const borderTotal = (width + height) * 2;
    for (let x = 0; x < width; x++) {
        if (data[x * 4 + 3] < 24) borderTransparent++;
        if (data[((height - 1) * width + x) * 4 + 3] < 24) borderTransparent++;
    }
    for (let y = 0; y < height; y++) {
        if (data[(y * width) * 4 + 3] < 24) borderTransparent++;
        if (data[(y * width + width - 1) * 4 + 3] < 24) borderTransparent++;
    }
    if (borderTransparent > borderTotal * 0.45) {
        return { image: out, backgroundRemoved: false, bgColor: [255, 255, 255] };
    }

    // 从四边采样中位背景色（抗角落水印或偶发边缘裁剪角色）
    const samplesR: number[] = [];
    const samplesG: number[] = [];
    const samplesB: number[] = [];
    const stepX = Math.max(1, Math.floor(width / 48));
    const stepY = Math.max(1, Math.floor(height / 48));
    const samplePixel = (x: number, y: number) => {
        const i = (y * width + x) * 4;
        if (data[i + 3] < 200) return;
        samplesR.push(data[i]);
        samplesG.push(data[i + 1]);
        samplesB.push(data[i + 2]);
    };
    for (let x = 0; x < width; x += stepX) {
        samplePixel(x, 0);
        samplePixel(x, height - 1);
    }
    for (let y = 0; y < height; y += stepY) {
        samplePixel(0, y);
        samplePixel(width - 1, y);
    }
    const median = (arr: number[], fallback: number) => {
        if (!arr.length) return fallback;
        arr.sort((a, b) => a - b);
        return arr[Math.floor(arr.length / 2)];
    };
    const bgR = options?.hintColor ? Math.round(median(samplesR, options.hintColor[0]) * 0.7 + options.hintColor[0] * 0.3) : median(samplesR, 255);
    const bgG = options?.hintColor ? Math.round(median(samplesG, options.hintColor[1]) * 0.7 + options.hintColor[1] * 0.3) : median(samplesG, 255);
    const bgB = options?.hintColor ? Math.round(median(samplesB, options.hintColor[2]) * 0.7 + options.hintColor[2] * 0.3) : median(samplesB, 255);

    // 校验四边背景是否足够均匀（否则交给 AI 抠图兜底）
    const colorDist = (r: number, g: number, b: number) => {
        const dr = r - bgR;
        const dg = g - bgG;
        const db = b - bgB;
        return Math.sqrt(dr * dr + dg * dg + db * db);
    };
    let borderMatch = 0;
    for (let k = 0; k < samplesR.length; k++) {
        if (colorDist(samplesR[k], samplesG[k], samplesB[k]) < 36) borderMatch++;
    }
    if (samplesR.length > 0 && borderMatch / samplesR.length < 0.55) {
        return { image: out, backgroundRemoved: false, bgColor: [bgR, bgG, bgB] };
    }

    const isChromaGreen = bgG > 170 && bgG - Math.max(bgR, bgB) > 65;
    const isChromaMagenta = bgR > 170 && bgB > 170 && Math.min(bgR, bgB) - bgG > 65;
    const tol = options?.tolerance ?? (isChromaGreen || isChromaMagenta ? 64 : 34);
    const softBand = options?.softBand ?? (isChromaGreen || isChromaMagenta ? 34 : 20);

    // 从画布四边开始 BFS 泛洪标记背景
    const total = width * height;
    const bgMask = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;
    const trySeed = (p: number) => {
        if (bgMask[p]) return;
        const i = p * 4;
        if (data[i + 3] < 20 || colorDist(data[i], data[i + 1], data[i + 2]) <= tol) {
            bgMask[p] = 1;
            queue[tail++] = p;
        }
    };
    for (let x = 0; x < width; x++) {
        trySeed(x);
        trySeed((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
        trySeed(y * width);
        trySeed(y * width + width - 1);
    }

    while (head < tail) {
        const p = queue[head++];
        const x = p % width;
        const y = (p - x) / width;
        if (x > 0) trySeed(p - 1);
        if (x + 1 < width) trySeed(p + 1);
        if (y > 0) trySeed(p - width);
        if (y + 1 < height) trySeed(p + width);
    }

    // 清除外部背景，并对紧贴背景的 2px 边界做抗锯齿 alpha 与色溢去除
    const edgeDist = new Uint8Array(total);
    let eHead = 0;
    let eTail = 0;
    for (let p = 0; p < total; p++) {
        if (bgMask[p]) {
            od[p * 4 + 3] = 0;
            const x = p % width;
            const y = (p - x) / width;
            const touch = (np: number) => {
                if (!bgMask[np] && !edgeDist[np]) {
                    edgeDist[np] = 1;
                    queue[eTail++] = np;
                }
            };
            if (x > 0) touch(p - 1);
            if (x + 1 < width) touch(p + 1);
            if (y > 0) touch(p - width);
            if (y + 1 < height) touch(p + width);
        }
    }
    while (eHead < eTail) {
        const p = queue[eHead++];
        const dStep = edgeDist[p];
        if (dStep >= 4) continue;
        const x = p % width;
        const y = (p - x) / width;
        const next = (np: number) => {
            if (!bgMask[np] && !edgeDist[np]) {
                edgeDist[np] = dStep + 1;
                queue[eTail++] = np;
            }
        };
        if (x > 0) next(p - 1);
        if (x + 1 < width) next(p + 1);
        if (y > 0) next(p - width);
        if (y + 1 < height) next(p + width);
    }

    for (let p = 0; p < total; p++) {
        if (!edgeDist[p]) continue;
        const i = p * 4;
        const r = od[i];
        const g = od[i + 1];
        const b = od[i + 2];
        const a = od[i + 3];
        if (a === 0) continue;
        const dist = colorDist(r, g, b);
        const stepWeight = edgeDist[p] <= 2 ? 1 : 0.6;
        if (dist < tol + softBand * stepWeight) {
            const alphaFactor = Math.max(0, Math.min(1, (dist - tol * 0.78) / (softBand * stepWeight + tol * 0.22)));
            od[i + 3] = Math.round(a * alphaFactor);
            if (alphaFactor > 0.08 && alphaFactor < 0.99) {
                od[i] = Math.max(0, Math.min(255, Math.round((r - bgR * (1 - alphaFactor)) / alphaFactor)));
                od[i + 1] = Math.max(0, Math.min(255, Math.round((g - bgG * (1 - alphaFactor)) / alphaFactor)));
                od[i + 2] = Math.max(0, Math.min(255, Math.round((b - bgB * (1 - alphaFactor)) / alphaFactor)));
            }
        }
        // 绿幕 / 品红幕宽带边缘溢色压制（彻底消除黑描边外圈残留绿光）
        if (isChromaGreen && od[i + 1] > Math.max(od[i], od[i + 2]) + 6) {
            const limit = Math.round((od[i] + od[i + 2]) * 0.5 + 2);
            od[i + 1] = Math.min(od[i + 1], limit);
        } else if (isChromaMagenta && Math.min(od[i], od[i + 2]) > od[i + 1] + 14) {
            const avg = Math.round(od[i + 1] + 8);
            od[i] = Math.min(od[i], avg);
            od[i + 2] = Math.min(od[i + 2], avg);
        }
    }

    return { image: out, backgroundRemoved: true, bgColor: [bgR, bgG, bgB] };
}

function buildDownsampledEdgeMap(img: RgbaImage, targetW: number, targetH: number): { edge: Float32Array; mask: Uint8Array } {
    const edge = new Float32Array(targetW * targetH);
    const mask = new Uint8Array(targetW * targetH);
    const lum = new Float32Array(targetW * targetH);
    const sx = img.width / targetW;
    const sy = img.height / targetH;
    for (let y = 0; y < targetH; y++) {
        const syi = Math.min(img.height - 1, Math.floor((y + 0.5) * sy));
        for (let x = 0; x < targetW; x++) {
            const sxi = Math.min(img.width - 1, Math.floor((x + 0.5) * sx));
            const i = (syi * img.width + sxi) * 4;
            const a = img.data[i + 3];
            if (a > 64) {
                mask[y * targetW + x] = 1;
                lum[y * targetW + x] = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
            }
        }
    }
    for (let y = 1; y < targetH - 1; y++) {
        for (let x = 1; x < targetW - 1; x++) {
            const idx = y * targetW + x;
            if (!mask[idx]) continue;
            const gx = lum[idx + 1] - lum[idx - 1];
            const gy = lum[idx + targetW] - lum[idx - targetW];
            edge[idx] = Math.hypot(gx, gy);
        }
    }
    return { edge, mask };
}

/**
 * 将生图模型产出的全画幅图层与原图做像素级平移配准，消除生图偶发的 2~14px 偏移。
 */
export function alignLayerToMaster(
    layer: RgbaImage,
    master: RgbaImage,
    maxShiftRatio = 0.03,
): { image: RgbaImage; dx: number; dy: number; score: number } {
    if (layer.width !== master.width || layer.height !== master.height) {
        return { image: layer, dx: 0, dy: 0, score: 0 };
    }
    const maxDim = Math.max(layer.width, layer.height);
    const scale = Math.min(1, 360 / Math.max(1, maxDim));
    const sw = Math.max(48, Math.round(layer.width * scale));
    const sh = Math.max(48, Math.round(layer.height * scale));
    const maxShiftSmall = Math.max(2, Math.min(14, Math.round(Math.max(sw, sh) * maxShiftRatio)));

    const lMap = buildDownsampledEdgeMap(layer, sw, sh);
    const mMap = buildDownsampledEdgeMap(master, sw, sh);

    let activeCount = 0;
    for (let i = 0; i < lMap.mask.length; i++) if (lMap.mask[i]) activeCount++;
    if (activeCount < 20) return { image: layer, dx: 0, dy: 0, score: 0 };

    let bestDx = 0;
    let bestDy = 0;
    let bestScore = -Infinity;
    let zeroScore = -Infinity;

    for (let dy = -maxShiftSmall; dy <= maxShiftSmall; dy++) {
        for (let dx = -maxShiftSmall; dx <= maxShiftSmall; dx++) {
            let dot = 0;
            let normL = 0;
            let normM = 0;
            let overlap = 0;
            for (let y = 1; y < sh - 1; y++) {
                const my = y + dy;
                if (my <= 0 || my >= sh - 1) continue;
                const lRow = y * sw;
                const mRow = my * sw;
                for (let x = 1; x < sw - 1; x++) {
                    if (!lMap.mask[lRow + x]) continue;
                    const mx = x + dx;
                    if (mx <= 0 || mx >= sw - 1) continue;
                    const lv = lMap.edge[lRow + x];
                    const mv = mMap.edge[mRow + mx];
                    dot += lv * mv;
                    normL += lv * lv;
                    normM += mv * mv;
                    if (mMap.mask[mRow + mx]) overlap++;
                }
            }
            if (overlap < activeCount * 0.35 || normL < 1 || normM < 1) continue;
            // 轻微偏向原位（避免平坦色块乱飘）
            const corr = dot / Math.sqrt(normL * normM) - Math.hypot(dx, dy) * 0.004;
            if (dx === 0 && dy === 0) zeroScore = corr;
            if (corr > bestScore) {
                bestScore = corr;
                bestDx = dx;
                bestDy = dy;
            }
        }
    }

    // 只有明显提升配准度才执行平移
    if (!Number.isFinite(bestScore) || (bestDx === 0 && bestDy === 0) || bestScore < zeroScore + 0.05) {
        return { image: layer, dx: 0, dy: 0, score: Number.isFinite(zeroScore) ? zeroScore : 0 };
    }

    const fullDx = Math.round(bestDx / scale);
    const fullDy = Math.round(bestDy / scale);
    if (Math.abs(fullDx) <= 1 && Math.abs(fullDy) <= 1) {
        return { image: layer, dx: 0, dy: 0, score: bestScore };
    }
    return { image: shiftRgba(layer, fullDx, fullDy), dx: fullDx, dy: fullDy, score: bestScore };
}

export function shiftRgba(src: RgbaImage, dx: number, dy: number): RgbaImage {
    if (dx === 0 && dy === 0) return cloneRgba(src);
    const out = createEmptyRgba(src.width, src.height);
    const { width, height, data } = src;
    for (let y = 0; y < height; y++) {
        const ty = y + dy;
        if (ty < 0 || ty >= height) continue;
        for (let x = 0; x < width; x++) {
            const tx = x + dx;
            if (tx < 0 || tx >= width) continue;
            const si = (y * width + x) * 4;
            if (data[si + 3] === 0) continue;
            const di = (ty * width + tx) * 4;
            out.data[di] = data[si];
            out.data[di + 1] = data[si + 1];
            out.data[di + 2] = data[si + 2];
            out.data[di + 3] = data[si + 3];
        }
    }
    return out;
}

/**
 * 自适应左右分拆：
 * 优先按 4-连通域重心把左右独立组件归到 right(画面左/角色右) 与 left(画面右/角色左)；
 * 若某连通域同时横跨中轴线两侧，则沿 midX 像素位置平滑切分。
 */
export function splitLeftRightAdaptive(src: RgbaImage, midXNorm = 500): { right: RgbaImage; left: RgbaImage } {
    const { width, height, data } = src;
    const midX = Math.max(1, Math.min(width - 1, Math.round((midXNorm * width) / 1000)));
    const right = createEmptyRgba(width, height);
    const left = createEmptyRgba(width, height);

    const total = width * height;
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);

    for (let start = 0; start < total; start++) {
        if (visited[start] || data[start * 4 + 3] < 10) continue;
        let head = 0;
        let tail = 0;
        visited[start] = 1;
        queue[tail++] = start;
        let sumX = 0;
        let minX = width;
        let maxX = -1;
        while (head < tail) {
            const p = queue[head++];
            const x = p % width;
            const y = (p - x) / width;
            sumX += x;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            const push = (np: number) => {
                if (!visited[np] && data[np * 4 + 3] >= 10) {
                    visited[np] = 1;
                    queue[tail++] = np;
                }
            };
            if (x > 0) push(p - 1);
            if (x + 1 < width) push(p + 1);
            if (y > 0) push(p - width);
            if (y + 1 < height) push(p + width);
        }
        const spanLeft = Math.max(0, midX - minX);
        const spanRight = Math.max(0, maxX - midX);
        const crossesSignificantly = minX < midX - 4 && maxX > midX + 4 && Math.min(spanLeft, spanRight) > Math.max(spanLeft, spanRight) * 0.25;
        const meanX = sumX / tail;

        for (let k = 0; k < tail; k++) {
            const p = queue[k];
            const x = p % width;
            const i = p * 4;
            const target = crossesSignificantly ? (x < midX ? right : left) : (meanX < midX ? right : left);
            target.data[i] = data[i];
            target.data[i + 1] = data[i + 1];
            target.data[i + 2] = data[i + 2];
            target.data[i + 3] = data[i + 3];
        }
    }

    return { right, left };
}

function percentile(values: number[], p: number, fallback: number): number {
    if (!values.length) return fallback;
    const sorted = [...values].sort((a, b) => a - b);
    const idx = Math.max(0, Math.min(sorted.length - 1, Math.floor(sorted.length * p)));
    return sorted[idx];
}

/**
 * 通用 7 层果冻眼微拆（适配蓝/红/金/紫/绿/棕/黑任意瞳色，不硬编码坐标）：
 * - sclera: 眼白蒙版（自动扫描眼眶轮廓并合成柔和顶部眼睑阴影）
 * - iris: 虹膜本体（主/次高光剥离后，按周边真实虹膜像素自动补洞）
 * - highlightMain / highlightSub: 主高光与次高光（可绑低阻尼果冻物理）
 * - lashesUpper / lashesLower: 上下睫毛
 * - crease: 双眼皮褶皱
 */
export function splitAdaptiveJellyEye(features: RgbaImage, eyeBoxNorm: [number, number, number, number]): JellyEyeLayers {
    const { width: W, height: H, data } = features;
    const rect = normalizedBoxToPixels(eyeBoxNorm, W, H, 0.14);

    const sclera = createEmptyRgba(W, H);
    const iris = createEmptyRgba(W, H);
    const highlightMain = createEmptyRgba(W, H);
    const highlightSub = createEmptyRgba(W, H);
    const lashesUpper = createEmptyRgba(W, H);
    const lashesLower = createEmptyRgba(W, H);
    const crease = createEmptyRgba(W, H);

    // 1. 收集有效像素的亮度与饱和度分布，动态决定线稿/瞳孔/高光阈值
    const lums: number[] = [];
    const sats: number[] = [];
    let validMinX = W;
    let validMaxX = -1;
    let validMinY = H;
    let validMaxY = -1;

    for (let y = rect.y0; y <= rect.y1; y++) {
        for (let x = rect.x0; x <= rect.x1; x++) {
            const i = (y * W + x) * 4;
            const a = data[i + 3];
            if (a < 24) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const sat = Math.max(r, g, b) - Math.min(r, g, b);
            lums.push(lum);
            sats.push(sat);
            if (x < validMinX) validMinX = x;
            if (x > validMaxX) validMaxX = x;
            if (y < validMinY) validMinY = y;
            if (y > validMaxY) validMaxY = y;
        }
    }

    const fallbackCenter: Point = [
        Math.round(((eyeBoxNorm[0] + eyeBoxNorm[2]) / 2) * 10) / 10,
        Math.round(((eyeBoxNorm[1] + eyeBoxNorm[3]) / 2) * 10) / 10,
    ];
    if (lums.length < 16 || validMaxX <= validMinX || validMaxY <= validMinY) {
        return { sclera, iris, highlightMain, highlightSub, lashesUpper, lashesLower, crease, center: fallbackCenter };
    }

    const darkCut = Math.min(105, Math.max(48, percentile(lums, 0.22, 78)));
    const brightCut = Math.max(210, percentile(lums, 0.88, 228));
    const satCut = Math.max(22, percentile(sats, 0.58, 38));

    const eyeSpanW = Math.max(8, validMaxX - validMinX + 1);
    const eyeSpanH = Math.max(8, validMaxY - validMinY + 1);
    const approxMidY = validMinY + eyeSpanH * 0.54;
    const approxMidX = (validMinX + validMaxX) * 0.5;

    // 2. 自动寻找虹膜中心：优先取中下部高饱和色块；若为低饱和黑/灰瞳则取中下部暗核
    let irisSumX = 0;
    let irisSumY = 0;
    let irisWeight = 0;
    let irisMinX = W;
    let irisMaxX = 0;
    let irisMinY = H;
    let irisMaxY = 0;

    const searchIris = (requireSat: boolean) => {
        irisSumX = 0; irisSumY = 0; irisWeight = 0;
        irisMinX = W; irisMaxX = 0; irisMinY = H; irisMaxY = 0;
        for (let y = Math.floor(validMinY + eyeSpanH * 0.2); y <= Math.ceil(validMaxY - eyeSpanH * 0.08); y++) {
            for (let x = Math.floor(validMinX + eyeSpanW * 0.12); x <= Math.ceil(validMaxX - eyeSpanW * 0.12); x++) {
                const i = (y * W + x) * 4;
                if (data[i + 3] < 110) continue;
                const r = data[i];
                const g = data[i + 1];
                const b = data[i + 2];
                const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                const sat = Math.max(r, g, b) - Math.min(r, g, b);
                const match = requireSat ? sat >= satCut && lum < 230 : lum > 25 && lum < 170;
                if (!match) continue;
                const w = requireSat ? sat : (180 - lum);
                irisSumX += x * w;
                irisSumY += y * w;
                irisWeight += w;
                if (x < irisMinX) irisMinX = x;
                if (x > irisMaxX) irisMaxX = x;
                if (y < irisMinY) irisMinY = y;
                if (y > irisMaxY) irisMaxY = y;
            }
        }
    };
    searchIris(true);
    if (irisWeight < 200 || irisMaxX - irisMinX < eyeSpanW * 0.16) {
        searchIris(false);
    }

    const cx = irisWeight > 0 ? irisSumX / irisWeight : approxMidX;
    const cy = irisWeight > 0 ? irisSumY / irisWeight : approxMidY;
    const rx = Math.max(eyeSpanW * 0.24, Math.min(eyeSpanW * 0.44, irisMaxX > irisMinX ? (irisMaxX - irisMinX) * 0.52 : eyeSpanW * 0.32));
    const ry = Math.max(eyeSpanH * 0.26, Math.min(eyeSpanH * 0.46, irisMaxY > irisMinY ? (irisMaxY - irisMinY) * 0.54 : eyeSpanH * 0.36));

    // 3. 逐像素分类：双眼皮 / 睫毛 / 眼内区
    const localW = rect.x1 - rect.x0 + 1;
    const localH = rect.y1 - rect.y0 + 1;
    const isLash = new Uint8Array(localW * localH);
    const isCrease = new Uint8Array(localW * localH);
    const isInterior = new Uint8Array(localW * localH);

    // 逐列自下而上（从虹膜上缘向上）定位主上睫毛带顶边，再越过间隙分离更上方的双眼皮细线
    const colMainLashTop = new Int32Array(localW).fill(-1);
    for (let x = rect.x0; x <= rect.x1; x++) {
        const lx = x - rect.x0;
        const startY = Math.min(rect.y1, Math.floor(cy - ry * 0.15));
        let inLashBand = false;
        let gapAfterLash = 0;
        for (let y = startY; y >= rect.y0; y--) {
            const i = (y * W + x) * 4;
            const a = data[i + 3];
            const isDark = a >= 32 &&
                (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) < darkCut + 56 &&
                (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])) < 60;
            if (!inLashBand) {
                if (isDark) {
                    inLashBand = true;
                    colMainLashTop[lx] = y;
                }
            } else if (isDark) {
                if (gapAfterLash <= 1) {
                    colMainLashTop[lx] = y;
                    gapAfterLash = 0;
                } else {
                    break;
                }
            } else {
                gapAfterLash++;
            }
        }
    }

    for (let y = rect.y0; y <= rect.y1; y++) {
        const ly = y - rect.y0;
        for (let x = rect.x0; x <= rect.x1; x++) {
            const lx = x - rect.x0;
            const i = (y * W + x) * 4;
            const a = data[i + 3];
            if (a < 14) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const sat = Math.max(r, g, b) - Math.min(r, g, b);
            const dIris = Math.hypot((x - cx) / rx, (y - cy) / ry);
            const idx = ly * localW + lx;

            const lashTop = colMainLashTop[lx];
            const isCreaseLine = lashTop >= 0 && y <= lashTop - 2 && lum < 225;
            const isDarkOutline =
                (lum < darkCut && sat < Math.max(46, satCut * 1.15)) ||
                (y < cy - ry * 0.72 && lum < darkCut + 68 && sat < 55) ||
                (dIris > 1.06 && lum < darkCut + 78 && sat < 48) ||
                (y > cy + ry * 0.86 && lum < darkCut + 75 && sat < 52);

            if (isCreaseLine) isCrease[idx] = 1;
            else if (isDarkOutline) isLash[idx] = 1;
            else isInterior[idx] = 1;
        }
    }

    // 4. 按眼眶内部每列上下界程序合成平滑眼白蒙版 (sclera)
    const colTop = new Int32Array(localW).fill(rect.y1 + 1);
    const colBot = new Int32Array(localW).fill(-1);
    for (let ly = 0; ly < localH; ly++) {
        const y = rect.y0 + ly;
        for (let lx = 0; lx < localW; lx++) {
            if (isInterior[ly * localW + lx]) {
                if (y < colTop[lx]) colTop[lx] = y;
                if (y > colBot[lx]) colBot[lx] = y;
            }
        }
    }
    for (let lx = 0; lx < localW; lx++) {
        if (colBot[lx] < colTop[lx]) continue;
        const x = rect.x0 + lx;
        const topY = Math.max(rect.y0, colTop[lx] - 2);
        const botY = Math.min(rect.y1, colBot[lx] + 1);
        const span = Math.max(1, botY - topY);
        for (let y = topY; y <= botY; y++) {
            const t = (y - topY) / span;
            const shadow = Math.max(0, 1 - t / 0.38);
            const i = (y * W + x) * 4;
            sclera.data[i] = Math.round(252 - shadow * 28);
            sclera.data[i + 1] = Math.round(252 - shadow * 24);
            sclera.data[i + 2] = Math.round(255 - shadow * 12);
            sclera.data[i + 3] = y === topY ? 205 : y === botY ? 215 : 255;
        }
    }

    // 5. 写入双眼皮、上下睫毛、高光与虹膜，并记录高光挖空位置
    const holeMask = new Uint8Array(localW * localH);
    const irisFilledMask = new Uint8Array(localW * localH);

    for (let ly = 0; ly < localH; ly++) {
        const y = rect.y0 + ly;
        for (let lx = 0; lx < localW; lx++) {
            const x = rect.x0 + lx;
            const idx = ly * localW + lx;
            const i = (y * W + x) * 4;
            const a = data[i + 3];
            if (a < 10) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];

            if (isCrease[idx]) {
                crease.data[i] = r; crease.data[i + 1] = g; crease.data[i + 2] = b; crease.data[i + 3] = a;
                continue;
            }
            if (isLash[idx]) {
                const target = y >= cy + ry * 0.62 ? lashesLower : lashesUpper;
                target.data[i] = r; target.data[i + 1] = g; target.data[i + 2] = b; target.data[i + 3] = a;
                continue;
            }

            const d = Math.hypot((x - cx) / (rx * 1.06), (y - cy) / (ry * 1.06));
            if (d > 1.05) continue;
            const edgeFade = d < 0.9 ? 1 : Math.max(0, (1.05 - d) / 0.15);
            const outA = Math.round(a * edgeFade);
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const sat = Math.max(r, g, b) - Math.min(r, g, b);

            const isMainHl = d < 0.88 && lum > brightCut && sat < 64 && y < cy + ry * 0.52;
            const isSubHl = !isMainHl && d < 0.88 && y >= cy + ry * 0.2 && lum > Math.max(175, brightCut - 38) && sat >= 16;

            if (isMainHl) {
                highlightMain.data[i] = r; highlightMain.data[i + 1] = g; highlightMain.data[i + 2] = b; highlightMain.data[i + 3] = outA;
                iris.data[i + 3] = outA;
                holeMask[idx] = 1;
            } else if (isSubHl) {
                highlightSub.data[i] = r; highlightSub.data[i + 1] = g; highlightSub.data[i + 2] = b; highlightSub.data[i + 3] = Math.round(outA * 0.85);
                iris.data[i + 3] = outA;
                holeMask[idx] = 1;
            } else {
                iris.data[i] = r; iris.data[i + 1] = g; iris.data[i + 2] = b; iris.data[i + 3] = outA;
                irisFilledMask[idx] = 1;
            }
        }
    }

    // 6. 泛洪式邻域真实颜色修补虹膜高光洞（任意瞳色 100% 贴合原画）
    let remainingHoles = 0;
    for (let k = 0; k < holeMask.length; k++) if (holeMask[k]) remainingHoles++;
    for (let iter = 0; iter < 24 && remainingHoles > 0; iter++) {
        const filledThisPass: number[] = [];
        for (let ly = 0; ly < localH; ly++) {
            for (let lx = 0; lx < localW; lx++) {
                const idx = ly * localW + lx;
                if (!holeMask[idx]) continue;
                let sr = 0;
                let sg = 0;
                let sb = 0;
                let sc = 0;
                for (let oy = -1; oy <= 1; oy++) {
                    const ny = ly + oy;
                    if (ny < 0 || ny >= localH) continue;
                    for (let ox = -1; ox <= 1; ox++) {
                        if (ox === 0 && oy === 0) continue;
                        const nx = lx + ox;
                        if (nx < 0 || nx >= localW) continue;
                        const nIdx = ny * localW + nx;
                        if (!irisFilledMask[nIdx]) continue;
                        const ni = ((rect.y0 + ny) * W + (rect.x0 + nx)) * 4;
                        sr += iris.data[ni];
                        sg += iris.data[ni + 1];
                        sb += iris.data[ni + 2];
                        sc++;
                    }
                }
                if (sc > 0) {
                    const i = ((rect.y0 + ly) * W + (rect.x0 + lx)) * 4;
                    iris.data[i] = Math.round(sr / sc);
                    iris.data[i + 1] = Math.round(sg / sc);
                    iris.data[i + 2] = Math.round(sb / sc);
                    filledThisPass.push(idx);
                }
            }
        }
        if (!filledThisPass.length) break;
        for (const idx of filledThisPass) {
            holeMask[idx] = 0;
            irisFilledMask[idx] = 1;
            remainingHoles--;
        }
    }

    return {
        sclera,
        iris,
        highlightMain,
        highlightSub,
        lashesUpper,
        lashesLower,
        crease,
        center: [Math.round((cx / W) * 10000) / 10, Math.round((cy / H) * 10000) / 10],
    };
}

/**
 * 通用 4 层 AIUEO 张口微拆（口腔内壁蒙版 / 舌头 / 上排牙齿 / 张口唇线）
 */
export function splitAdaptiveOpenMouth(exprAlt: RgbaImage, mouthBoxNorm: [number, number, number, number]): OpenMouthLayers {
    const { width: W, height: H, data } = exprAlt;
    const rect = normalizedBoxToPixels(mouthBoxNorm, W, H, 0.22);

    const cavity = createEmptyRgba(W, H);
    const tongue = createEmptyRgba(W, H);
    const teeth = createEmptyRgba(W, H);
    const lipOpen = createEmptyRgba(W, H);

    let minY = H;
    let maxY = -1;
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    const lums: number[] = [];
    // 收集暗红口腔底色样本，自适应腔体填充色
    let cavR = 0;
    let cavG = 0;
    let cavB = 0;
    let cavC = 0;

    for (let y = rect.y0; y <= rect.y1; y++) {
        for (let x = rect.x0; x <= rect.x1; x++) {
            const i = (y * W + x) * 4;
            if (data[i + 3] < 20) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            lums.push(lum);
            sumX += x;
            sumY += y;
            count++;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (lum >= 45 && lum <= 145 && r >= g + 16) {
                cavR += r;
                cavG += g;
                cavB += b;
                cavC++;
            }
        }
    }

    const fallbackCenter: Point = [
        Math.round(((mouthBoxNorm[0] + mouthBoxNorm[2]) / 2) * 10) / 10,
        Math.round(((mouthBoxNorm[1] + mouthBoxNorm[3]) / 2) * 10) / 10,
    ];
    if (count < 12 || maxY <= minY) {
        return { cavity, tongue, teeth, lipOpen, center: fallbackCenter };
    }

    const baseCavR = cavC > 4 ? Math.round(cavR / cavC) : 142;
    const baseCavG = cavC > 4 ? Math.round(cavG / cavC) : 54;
    const baseCavB = cavC > 4 ? Math.round(cavB / cavC) : 68;
    const outlineCut = Math.min(118, Math.max(58, percentile(lums, 0.26, 98)));
    const teethCut = Math.max(195, percentile(lums, 0.82, 206));
    const spanY = Math.max(1, maxY - minY);

    for (let y = rect.y0; y <= rect.y1; y++) {
        for (let x = rect.x0; x <= rect.x1; x++) {
            const i = (y * W + x) * 4;
            const a = data[i + 3];
            if (a < 18) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const relY = (y - minY) / spanY;

            const isOutline = lum < outlineCut || (relY < 0.18 && lum < outlineCut + 32);
            const isTeeth = !isOutline && lum > teethCut && r - b < 42 && relY <= 0.45;
            const isTongue = !isOutline && !isTeeth && relY >= 0.36 && r > g + 26 && lum > Math.max(96, outlineCut + 18);

            if (isOutline) {
                lipOpen.data[i] = r; lipOpen.data[i + 1] = g; lipOpen.data[i + 2] = b; lipOpen.data[i + 3] = a;
                cavity.data[i] = Math.max(0, baseCavR - 12);
                cavity.data[i + 1] = Math.max(0, baseCavG - 6);
                cavity.data[i + 2] = Math.max(0, baseCavB - 6);
                cavity.data[i + 3] = Math.round(a * 0.88);
            } else {
                cavity.data[i] = baseCavR;
                cavity.data[i + 1] = baseCavG;
                cavity.data[i + 2] = baseCavB;
                cavity.data[i + 3] = a;
                if (isTeeth) {
                    teeth.data[i] = Math.min(255, r + 4);
                    teeth.data[i + 1] = Math.min(255, g + 4);
                    teeth.data[i + 2] = Math.min(255, b + 6);
                    teeth.data[i + 3] = a;
                } else if (isTongue) {
                    tongue.data[i] = r; tongue.data[i + 1] = g; tongue.data[i + 2] = b; tongue.data[i + 3] = a;
                } else {
                    cavity.data[i] = r; cavity.data[i + 1] = g; cavity.data[i + 2] = b; cavity.data[i + 3] = a;
                }
            }
        }
    }

    return {
        cavity,
        tongue,
        teeth,
        lipOpen,
        center: [Math.round(((sumX / count) / W) * 10000) / 10, Math.round(((sumY / count) / H) * 10000) / 10],
    };
}

/**
 * 基于原图鼻尖锚点周边肤色色差提取独立鼻尖（鼻点 + 微高光），
 * 并在 faceBase 上对应点可选淡化消除残影。
 */
export function extractAdaptiveNose(source: RgbaImage, noseBoxNorm: [number, number, number, number]): RgbaImage {
    const { width: W, height: H, data } = source;
    const rect = normalizedBoxToPixels(noseBoxNorm, W, H, 0.25);
    const nose = createEmptyRgba(W, H);

    // 采集框外侧环带的肤色均值
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sc = 0;
    const ringPad = Math.max(4, Math.round((rect.x1 - rect.x0) * 0.35));
    const rx0 = Math.max(0, rect.x0 - ringPad);
    const rx1 = Math.min(W - 1, rect.x1 + ringPad);
    const ry0 = Math.max(0, rect.y0 - ringPad);
    const ry1 = Math.min(H - 1, rect.y1 + ringPad);
    for (let y = ry0; y <= ry1; y++) {
        for (let x = rx0; x <= rx1; x++) {
            if (x >= rect.x0 && x <= rect.x1 && y >= rect.y0 && y <= rect.y1) continue;
            const i = (y * W + x) * 4;
            if (data[i + 3] < 200) continue;
            sr += data[i];
            sg += data[i + 1];
            sb += data[i + 2];
            sc++;
        }
    }
    if (sc < 6) return nose;
    const skinR = sr / sc;
    const skinG = sg / sc;
    const skinB = sb / sc;

    let matched = 0;
    const boxArea = Math.max(1, (rect.x1 - rect.x0 + 1) * (rect.y1 - rect.y0 + 1));
    for (let y = rect.y0; y <= rect.y1; y++) {
        for (let x = rect.x0; x <= rect.x1; x++) {
            const i = (y * W + x) * 4;
            if (data[i + 3] < 120) continue;
            const diff = Math.abs(data[i] - skinR) + Math.abs(data[i + 1] - skinG) + Math.abs(data[i + 2] - skinB);
            if (diff > 20) {
                nose.data[i] = data[i];
                nose.data[i + 1] = data[i + 1];
                nose.data[i + 2] = data[i + 2];
                nose.data[i + 3] = Math.min(255, Math.round((diff - 14) * 5.2));
                matched++;
            }
        }
    }
    // 厚涂/3/4侧脸的鼻区常含大面积眼眶或颊部明暗渐变，占比过高说明不适合硬抠，保留在脸模上避免拼回糊脸
    if (matched / boxArea > 0.42) return createEmptyRgba(W, H);
    return nose;
}

/**
 * 基于内搭躯干颈部实像素自动生成柔和的下颌投影（Live2D 动态颈影）。
 */
export function buildAdaptiveNeckShadow(bodyInner: RgbaImage, headPivotNorm: Point, neckPivotNorm: Point): RgbaImage {
    const { width: W, height: H, data } = bodyInner;
    const out = createEmptyRgba(W, H);
    const ncx = Math.round(((headPivotNorm[0] * 0.55 + neckPivotNorm[0] * 0.45) * W) / 1000);
    const ncy = Math.round(((headPivotNorm[1] * 0.65 + neckPivotNorm[1] * 0.35) * H) / 1000);
    const neckSpan = Math.max(12, Math.abs(neckPivotNorm[1] - headPivotNorm[1]) * H / 1000);
    const nrx = Math.max(14, Math.round(neckSpan * 0.62));
    const nry = Math.max(10, Math.round(neckSpan * 0.38));

    const y0 = Math.max(0, ncy - nry - 4);
    const y1 = Math.min(H - 1, ncy + nry + 4);
    const x0 = Math.max(0, ncx - nrx - 4);
    const x1 = Math.min(W - 1, ncx + nrx + 4);

    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const i = (y * W + x) * 4;
            if (data[i + 3] < 120) continue;
            const d = Math.hypot((x - ncx) / nrx, (y - ncy) / nry);
            if (d < 1.0) {
                const falloff = Math.pow(1 - d, 1.55);
                out.data[i] = Math.round(data[i] * 0.52);
                out.data[i + 1] = Math.round(data[i + 1] * 0.44);
                out.data[i + 2] = Math.round(data[i + 2] * 0.58);
                out.data[i + 3] = Math.round(falloff * 116);
            }
        }
    }
    return out;
}
