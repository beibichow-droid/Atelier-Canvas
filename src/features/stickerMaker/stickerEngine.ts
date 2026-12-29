import { fixWebmDuration } from '@fix-webm-duration/fix';
import { loadHtmlImage } from '../imageExtract/imageExtractEngine';
import {
    PEEL_CYCLE_MS,
    SHEET_PAPERS,
    type SheetPaperId,
    type StickerBorderConfig,
    type StickerFinishConfig,
    type StickerItem,
    type StickerMaterial,
} from './stickerTypes';

const INF = 1e20;

/** Felzenszwalb & Huttenlocher 1D 抛物线下包络线精确欧氏距离变换 */
function edt1d(f: Float32Array, n: number, out: Float32Array, v: Int32Array, z: Float32Array): void {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
        let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (s <= z[k]) {
            k--;
            s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        }
        k++;
        v[k] = q;
        z[k] = s;
        z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
        while (z[k + 1] < q) k++;
        const dx = q - v[k];
        out[q] = dx * dx + f[v[k]];
    }
}

/** O(W*H) 精确二维平方欧氏距离变换（EDT） */
export function squaredDistanceTransform(mask: Uint8Array, w: number, h: number): Float32Array {
    const grid = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
        grid[i] = mask[i] ? 0 : INF;
    }
    const maxDim = Math.max(w, h);
    const f = new Float32Array(maxDim);
    const d = new Float32Array(maxDim);
    const v = new Int32Array(maxDim);
    const z = new Float32Array(maxDim + 1);

    // 列方向
    for (let x = 0; x < w; x++) {
        for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
        edt1d(f, h, d, v, z);
        for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
    }
    // 行方向
    for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) f[x] = grid[row + x];
        edt1d(f, w, d, v, z);
        for (let x = 0; x < w; x++) grid[row + x] = d[x];
    }
    return grid;
}

function parseHexRgb(hex: string): [number, number, number] {
    const h = hex.replace('#', '').trim();
    if (h.length === 3) {
        return [
            parseInt(h[0] + h[0], 16) || 255,
            parseInt(h[1] + h[1], 16) || 255,
            parseInt(h[2] + h[2], 16) || 255,
        ];
    }
    if (h.length >= 6) {
        return [
            parseInt(h.slice(0, 2), 16) || 0,
            parseInt(h.slice(2, 4), 16) || 0,
            parseInt(h.slice(4, 6), 16) || 0,
        ];
    }
    return [255, 255, 255];
}

/** 构造带 EDT 模切白边 + 形态学闭运算平滑的合成 Canvas */
export async function buildStickerDieCutCanvas(
    cutoutUrl: string,
    border: StickerBorderConfig,
    sizeMm: number,
    maxSide = 520,
): Promise<{ canvas: HTMLCanvasElement; borderMask: Uint8Array; innerDist: Float32Array }> {
    const img = await loadHtmlImage(cutoutUrl);
    const rawW = img.naturalWidth || img.width || 256;
    const rawH = img.naturalHeight || img.height || 256;

    const pxPerMm = maxSide / Math.max(15, sizeMm);
    const borderPx = border.enabled ? Math.max(2, Math.round(border.widthMm * pxPerMm)) : 0;
    const smoothPx = border.enabled ? Math.max(0, Math.round(border.smoothMm * pxPerMm)) : 0;

    const innerMax = Math.max(64, maxSide - borderPx * 2 - 16);
    const scale = Math.min(1, innerMax / Math.max(rawW, rawH));
    const iw = Math.max(32, Math.round(rawW * scale));
    const ih = Math.max(32, Math.round(rawH * scale));
    const pad = borderPx + smoothPx + 10;
    const w = iw + pad * 2;
    const h = ih + pad * 2;

    const baseCanvas = document.createElement('canvas');
    baseCanvas.width = w;
    baseCanvas.height = h;
    const bctx = baseCanvas.getContext('2d', { willReadFrequently: true });
    if (!bctx) {
        return { canvas: baseCanvas, borderMask: new Uint8Array(w * h), innerDist: new Float32Array(w * h) };
    }
    bctx.drawImage(img, pad, pad, iw, ih);
    const baseData = bctx.getImageData(0, 0, w, h);
    const srcRgba = baseData.data;

    const fgMask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        fgMask[i] = srcRgba[i * 4 + 3] > 28 ? 1 : 0;
    }

    const totalMask = new Uint8Array(w * h);
    const outData = bctx.createImageData(w, h);
    const dst = outData.data;

    if (border.enabled && borderPx > 0) {
        const distSq = squaredDistanceTransform(fgMask, w, h);
        const expandR = borderPx + smoothPx;
        const expandSq = expandR * expandR;
        const expanded = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
            expanded[i] = distSq[i] <= expandSq ? 1 : 0;
        }

        // 若开启边缘平滑，做形态学闭运算（再向内腐蚀 smoothPx，填平狭缝与锐内角）
        let finalDistFromOutside: Float32Array | null = null;
        if (smoothPx > 0) {
            const outsideMask = new Uint8Array(w * h);
            for (let i = 0; i < w * h; i++) outsideMask[i] = expanded[i] ? 0 : 1;
            const outDistSq = squaredDistanceTransform(outsideMask, w, h);
            finalDistFromOutside = outDistSq;
            const erodeSq = smoothPx * smoothPx;
            for (let i = 0; i < w * h; i++) {
                totalMask[i] = (outDistSq[i] >= erodeSq || distSq[i] <= borderPx * borderPx) ? 1 : 0;
            }
        } else {
            for (let i = 0; i < w * h; i++) totalMask[i] = expanded[i];
        }

        const [br, bg, bb] = parseHexRgb(border.color);
        for (let i = 0; i < w * h; i++) {
            const p = i * 4;
            const aFg = srcRgba[p + 3] / 255;
            if (totalMask[i]) {
                // 外缘 1.5px 抗锯齿
                let edgeAlpha = 1;
                if (!fgMask[i]) {
                    if (finalDistFromOutside && smoothPx > 0) {
                        const dEdge = Math.sqrt(finalDistFromOutside[i]) - smoothPx;
                        edgeAlpha = Math.max(0, Math.min(1, dEdge + 1));
                    } else {
                        const dEdge = borderPx - Math.sqrt(distSq[i]);
                        edgeAlpha = Math.max(0, Math.min(1, dEdge + 1));
                    }
                }
                dst[p] = Math.round(srcRgba[p] * aFg + br * (1 - aFg));
                dst[p + 1] = Math.round(srcRgba[p + 1] * aFg + bg * (1 - aFg));
                dst[p + 2] = Math.round(srcRgba[p + 2] * aFg + bb * (1 - aFg));
                dst[p + 3] = Math.round(Math.max(aFg, edgeAlpha) * 255);
            } else if (aFg > 0.02) {
                dst[p] = srcRgba[p];
                dst[p + 1] = srcRgba[p + 1];
                dst[p + 2] = srcRgba[p + 2];
                dst[p + 3] = srcRgba[p + 3];
            }
        }
    } else {
        for (let i = 0; i < w * h; i++) {
            totalMask[i] = fgMask[i];
            const p = i * 4;
            dst[p] = srcRgba[p];
            dst[p + 1] = srcRgba[p + 1];
            dst[p + 2] = srcRgba[p + 2];
            dst[p + 3] = srcRgba[p + 3];
        }
    }

    bctx.putImageData(outData, 0, 0);

    // 计算内距场（用于 Puffy 3D 高度场和表面法线）
    const invMask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) invMask[i] = totalMask[i] ? 0 : 1;
    const innerDistSq = squaredDistanceTransform(invMask, w, h);
    const innerDist = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) innerDist[i] = Math.sqrt(innerDistSq[i]);

    return { canvas: baseCanvas, borderMask: totalMask, innerDist };
}

/** 8 种物理印刷材质着色器（基于表面高度场/法线 + 光照向量） */
export function shadeStickerMaterialCanvas(
    baseCanvas: HTMLCanvasElement,
    innerDist: Float32Array,
    material: StickerMaterial,
    lightX: number,
    lightY: number,
): HTMLCanvasElement {
    const w = baseCanvas.width;
    const h = baseCanvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const octx = out.getContext('2d');
    const sctx = baseCanvas.getContext('2d', { willReadFrequently: true });
    if (!octx || !sctx) return baseCanvas;

    if (material === 'flat') {
        octx.drawImage(baseCanvas, 0, 0);
        return out;
    }

    const src = sctx.getImageData(0, 0, w, h);
    const d = src.data;
    const outImg = octx.createImageData(w, h);
    const dst = outImg.data;

    // 归一化光源方向 L 与半角向量 H (V = (0,0,1))
    const lx = lightX * 1.15;
    const ly = lightY * 1.15;
    const lz = 0.85;
    const lLen = Math.hypot(lx, ly, lz);
    const Lx = lx / lLen;
    const Ly = ly / lLen;
    const Lz = lz / lLen;
    const Hx = Lx;
    const Hy = Ly;
    const Hz = Lz + 1;
    const hLen = Math.hypot(Hx, Hy, Hz);
    const nhx = Hx / hLen;
    const nhy = Hy / hLen;
    const nhz = Hz / hLen;

    const bevelRadius = Math.max(10, Math.min(w, h) * (material === 'puffy' ? 0.085 : 0.032));

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            const p = idx * 4;
            const alpha = d[p + 3];
            if (alpha < 4) continue;

            let r = d[p];
            let g = d[p + 1];
            let b = d[p + 2];

            // 高度场法线近似
            const dist = innerDist[idx];
            const distL = x > 0 ? innerDist[idx - 1] : dist;
            const distR = x < w - 1 ? innerDist[idx + 1] : dist;
            const distU = y > 0 ? innerDist[idx - w] : dist;
            const distD = y < h - 1 ? innerDist[idx + w] : dist;
            const hNorm = Math.min(1, dist / bevelRadius);
            const slope = material === 'puffy' ? (1 - hNorm) * 1.65 : (1 - hNorm) * 0.65;
            let nx = (distL - distR) * 0.25 * slope;
            let ny = (distU - distD) * 0.25 * slope;
            let nz = 1;
            const nLen = Math.hypot(nx, ny, nz);
            nx /= nLen;
            ny /= nLen;
            nz /= nLen;

            const ndotl = Math.max(0, nx * Lx + ny * Ly + nz * Lz);
            const ndoth = Math.max(0, nx * nhx + ny * nhy + nz * nhz);
            const u = x / w;
            const v = y / h;
            const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

            if (material === 'glossy') {
                const diag = (u * 0.78 + v * 0.62) - (lightX * 0.35 + lightY * 0.35 + 0.45);
                const band1 = Math.exp(-Math.pow(diag / 0.085, 2)) * 0.42;
                const band2 = Math.exp(-Math.pow((diag - 0.18) / 0.04, 2)) * 0.22;
                const spec = Math.pow(ndoth, 38) * 0.55 + band1 + band2;
                r = r * 1.04 + spec * 255;
                g = g * 1.04 + spec * 255;
                b = b * 1.04 + spec * 255;
            } else if (material === 'matte') {
                const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
                const grain = ((hash - Math.floor(hash)) * 2 - 1) * 4.5;
                const diff = 0.88 + ndotl * 0.14;
                r = (r * 0.92 + 10) * diff + grain;
                g = (g * 0.92 + 10) * diff + grain;
                b = (b * 0.92 + 10) * diff + grain;
            } else if (material === 'puffy') {
                const diff = 0.74 + ndotl * 0.34;
                const spec = Math.pow(ndoth, 24) * 0.65;
                const rim = Math.pow(1 - Math.max(0, nz), 1.8) * 32;
                r = r * diff + spec * 255 + rim;
                g = g * diff + spec * 255 + rim;
                b = b * diff + spec * 255 + rim;
            } else if (material === 'holographic') {
                // 彩虹棱镜衍射光栅 + 三态复合（深色实黑 / 彩色半透金属 / 亮区全息箔）
                const phase = (u * 5.2 + v * 3.8 + nx * 2.4 + ny * 2.4 + lightX * 3.2 + lightY * 2.4);
                const hr = (Math.sin(phase) * 0.5 + 0.5) * 255;
                const hg = (Math.sin(phase + 2.094) * 0.5 + 0.5) * 255;
                const hb = (Math.sin(phase + 4.188) * 0.5 + 0.5) * 255;
                const foilMix = luma > 0.78 ? 0.68 : luma < 0.18 ? 0.12 : 0.44;
                const sheen = Math.pow(ndoth, 18) * 75;
                r = r * (1 - foilMix) + hr * foilMix + sheen;
                g = g * (1 - foilMix) + hg * foilMix + sheen;
                b = b * (1 - foilMix) + hb * foilMix + sheen;
            } else if (material === 'gold') {
                const brush = Math.sin((u * 90 + v * 30)) * 8;
                const sweep = Math.exp(-Math.pow((u * 0.7 + v * 0.7 - (0.5 + lightX * 0.4)) / 0.18, 2));
                const gr = 242 + sweep * 25 + brush;
                const gg = 196 + sweep * 32 + brush * 0.8;
                const gb = 76 + sweep * 50 + brush * 0.3;
                const mix = luma < 0.2 ? 0.25 : 0.62;
                const spec = Math.pow(ndoth, 22) * 85;
                r = r * (1 - mix) + gr * mix + spec;
                g = g * (1 - mix) + gg * mix + spec * 0.85;
                b = b * (1 - mix) + gb * mix + spec * 0.4;
            } else if (material === 'chrome') {
                const horizon = v + ny * 0.35 - lightY * 0.35;
                const env = horizon < 0.48
                    ? 210 + (0.48 - horizon) * 90
                    : horizon < 0.54
                        ? 58
                        : 120 + (horizon - 0.54) * 190;
                const mix = luma < 0.18 ? 0.24 : 0.65;
                const spec = Math.pow(ndoth, 30) * 95;
                r = r * (1 - mix) + env * mix + spec;
                g = g * (1 - mix) + env * 1.02 * mix + spec;
                b = b * (1 - mix) + env * 1.07 * mix + spec;
            } else if (material === 'glitter') {
                const cellX = Math.floor(x / 4);
                const cellY = Math.floor(y / 4);
                const h1 = Math.sin(cellX * 127.1 + cellY * 311.7) * 43758.5453;
                const f1 = h1 - Math.floor(h1);
                const h2 = Math.sin(cellX * 269.5 + cellY * 183.3) * 43758.5453;
                const f2 = h2 - Math.floor(h2);
                let sparkle = 0;
                if (f1 > 0.7) {
                    const flx = (f1 - 0.85) * 6;
                    const fly = (f2 - 0.5) * 2;
                    const align = Math.max(0, (flx * nhx + fly * nhy + nhz) / Math.hypot(flx, fly, 1));
                    if (align > 0.86) sparkle = Math.pow((align - 0.86) / 0.14, 2) * 240;
                }
                const tint = f2 > 0.66 ? [1, 0.86, 0.94] : f2 > 0.33 ? [0.88, 0.96, 1] : [1, 0.95, 0.78];
                r = r * (0.94 + ndotl * 0.12) + sparkle * tint[0];
                g = g * (0.94 + ndotl * 0.12) + sparkle * tint[1];
                b = b * (0.94 + ndotl * 0.12) + sparkle * tint[2];
            }

            dst[p] = Math.max(0, Math.min(255, Math.round(r)));
            dst[p + 1] = Math.max(0, Math.min(255, Math.round(g)));
            dst[p + 2] = Math.max(0, Math.min(255, Math.round(b)));
            dst[p + 3] = alpha;
        }
    }

    octx.putImageData(outImg, 0, 0);
    return out;
}

/** 撕角往返循环缓动曲线（0 -> 1 撕开，停留，1 -> 0 贴回） */
export function peelProgressAtPhase(phase01: number): number {
    const p = ((phase01 % 1) + 1) % 1;
    if (p < 0.44) {
        const t = p / 0.44;
        return t * t * (3 - 2 * t);
    }
    if (p < 0.56) return 1;
    const t = (p - 0.56) / 0.44;
    return 1 - t * t * (3 - 2 * t);
}

/**
 * 将已着色的贴纸渲染到目标画布（支持 2D/3D 倾斜厚度 + 解析式撕角卷曲背面 + 投影）
 */
export function renderStickerPresentation(
    ctx: CanvasRenderingContext2D,
    shadedCanvas: HTMLCanvasElement,
    options: {
        width: number;
        height: number;
        finish: StickerFinishConfig;
        peelProgress: number; // 0..1
        peelAngleDeg: number; // 0..359
        backdrop?: boolean;
    },
): void {
    const { width, height, finish, peelProgress, peelAngleDeg, backdrop = false } = options;
    ctx.clearRect(0, 0, width, height);

    if (backdrop) {
        if (finish.view === '3d') {
            const bg = ctx.createRadialGradient(width * 0.5, height * 0.46, width * 0.08, width * 0.5, height * 0.5, width * 0.68);
            bg.addColorStop(0, '#1e2028');
            bg.addColorStop(1, '#0c0d11');
            ctx.fillStyle = bg;
        } else {
            ctx.fillStyle = '#0e0f13';
        }
        ctx.fillRect(0, 0, width, height);
    }

    const sw = shadedCanvas.width;
    const sh = shadedCanvas.height;
    const fitScale = Math.min((width * 0.72) / sw, (height * 0.72) / sh);
    const dw = sw * fitScale;
    const dh = sh * fitScale;

    // 先在局部画布合成撕角卷曲效果
    const local = document.createElement('canvas');
    local.width = Math.ceil(dw * 1.45);
    local.height = Math.ceil(dh * 1.45);
    const lctx = local.getContext('2d');
    if (!lctx) return;

    const cx = local.width / 2;
    const cy = local.height / 2;
    const peel = Math.max(0, Math.min(1, peelProgress));

    if (peel <= 0.005) {
        lctx.drawImage(shadedCanvas, cx - dw / 2, cy - dh / 2, dw, dh);
    } else {
        // 沿 peelAngleDeg 方向扫过折痕线（从角部扫过 64% 跨度）
        const rad = (peelAngleDeg * Math.PI) / 180;
        const ux = Math.cos(rad);
        const uy = -Math.sin(rad);
        const maxProj = Math.abs(ux) * (dw * 0.5) + Math.abs(uy) * (dh * 0.5);
        const foldOffset = maxProj - peel * maxProj * 1.28;
        const far = Math.max(local.width, local.height) * 2;
        const fx = cx + ux * foldOffset;
        const fy = cy + uy * foldOffset;
        const tx = -uy;
        const ty = ux;

        // 1. 绘制未撕开的平整部分（位于折痕线后侧）
        lctx.save();
        lctx.beginPath();
        lctx.moveTo(fx - tx * far, fy - ty * far);
        lctx.lineTo(fx + tx * far, fy + ty * far);
        lctx.lineTo(fx + tx * far - ux * far, fy + ty * far - uy * far);
        lctx.lineTo(fx - tx * far - ux * far, fy - ty * far - uy * far);
        lctx.closePath();
        lctx.clip();
        lctx.drawImage(shadedCanvas, cx - dw / 2, cy - dh / 2, dw, dh);

        // 折痕接触阴影
        const creaseGrad = lctx.createLinearGradient(fx, fy, fx - ux * (dw * 0.16 * peel + 12), fy - uy * (dh * 0.16 * peel + 12));
        creaseGrad.addColorStop(0, `rgba(0, 0, 0, ${0.38 * peel})`);
        creaseGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        lctx.globalCompositeOperation = 'source-atop';
        lctx.fillStyle = creaseGrad;
        lctx.fillRect(0, 0, local.width, local.height);
        lctx.restore();

        // 2. 构造撕起的卷曲背面瓣（镜像折叠跨过折痕线）
        const backFlap = document.createElement('canvas');
        backFlap.width = local.width;
        backFlap.height = local.height;
        const bfCtx = backFlap.getContext('2d');
        if (bfCtx) {
            bfCtx.save();
            // 仅截取被撕开的前侧区域
            bfCtx.beginPath();
            bfCtx.moveTo(fx - tx * far, fy - ty * far);
            bfCtx.lineTo(fx + tx * far, fy + ty * far);
            bfCtx.lineTo(fx + tx * far + ux * far, fy + ty * far + uy * far);
            bfCtx.lineTo(fx - tx * far + ux * far, fy - ty * far + uy * far);
            bfCtx.closePath();
            bfCtx.clip();
            bfCtx.drawImage(shadedCanvas, cx - dw / 2, cy - dh / 2, dw, dh);

            // 填充离型背胶背面（金属/全息材质使用对应反光渐变，普通材质使用米白离型背胶）
            bfCtx.globalCompositeOperation = 'source-in';
            const backGrad = bfCtx.createLinearGradient(fx, fy, fx + ux * (maxProj * 0.9), fy + uy * (maxProj * 0.9));
            if (finish.material === 'holographic') {
                backGrad.addColorStop(0, '#c4b5fd');
                backGrad.addColorStop(0.5, '#7dd3fc');
                backGrad.addColorStop(1, '#fbcfe8');
            } else if (finish.material === 'gold') {
                backGrad.addColorStop(0, '#b45309');
                backGrad.addColorStop(0.5, '#fcd34d');
                backGrad.addColorStop(1, '#92400e');
            } else if (finish.material === 'chrome') {
                backGrad.addColorStop(0, '#64748b');
                backGrad.addColorStop(0.5, '#f1f5f9');
                backGrad.addColorStop(1, '#475569');
            } else {
                backGrad.addColorStop(0, '#d8d2c7');
                backGrad.addColorStop(0.45, '#f4f0e8');
                backGrad.addColorStop(1, '#c8c2b6');
            }
            bfCtx.fillStyle = backGrad;
            bfCtx.fillRect(0, 0, local.width, local.height);
            bfCtx.restore();

            // 将背面瓣沿折痕线镜像反射并带阴影绘制
            lctx.save();
            lctx.shadowColor = `rgba(0, 0, 0, ${0.34 * peel})`;
            lctx.shadowBlur = 18 * peel + 4;
            lctx.shadowOffsetX = -ux * (8 * peel);
            lctx.shadowOffsetY = -uy * (8 * peel) + 4;
            // 反射变换矩阵：平移到折痕点 -> 旋转到折痕轴 -> Y 轴翻转 -> 旋回 -> 平移回
            lctx.translate(fx, fy);
            lctx.rotate(rad);
            lctx.scale(-0.92, 1);
            lctx.rotate(-rad);
            lctx.translate(-fx, -fy);
            lctx.drawImage(backFlap, 0, 0);
            lctx.restore();
        }
    }

    // 3. 2D 平面 vs 3D 倾斜投影 + 立体侧壁挤压
    ctx.save();
    ctx.translate(width / 2, height / 2);

    if (finish.view === '3d') {
        const yawRad = (finish.yawDeg * Math.PI) / 180;
        const pitchRad = (finish.pitchDeg * Math.PI) / 180;
        const cosY = Math.cos(yawRad);
        const cosP = Math.cos(pitchRad);
        const skewY = Math.sin(yawRad) * 0.22;
        const skewX = Math.sin(pitchRad) * 0.16;

        // 地面悬浮阴影
        ctx.save();
        ctx.translate(-Math.sin(yawRad) * 26, Math.sin(pitchRad) * 18 + 20);
        ctx.transform(cosY, skewY, skewX, cosP, 0, 0);
        ctx.filter = 'blur(18px)';
        ctx.globalAlpha = 0.34;
        ctx.drawImage(local, -local.width / 2, -local.height / 2);
        ctx.restore();

        // 多层侧壁厚度挤压（Puffy 3D 厚度更大）
        const layers = finish.material === 'puffy' ? 10 : 5;
        const stepX = -Math.sin(yawRad) * (finish.material === 'puffy' ? 1.8 : 0.85);
        const stepY = Math.sin(pitchRad) * (finish.material === 'puffy' ? 1.6 : 0.75) + 0.55;
        for (let i = layers; i >= 1; i--) {
            ctx.save();
            ctx.translate(stepX * i, stepY * i);
            ctx.transform(cosY, skewY, skewX, cosP, 0, 0);
            ctx.filter = i === layers ? 'brightness(0.68)' : 'brightness(0.84)';
            ctx.drawImage(local, -local.width / 2, -local.height / 2);
            ctx.restore();
        }

        // 顶层主画面
        ctx.transform(cosY, skewY, skewX, cosP, 0, 0);
        ctx.drawImage(local, -local.width / 2, -local.height / 2);
    } else {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
        ctx.drawImage(local, -local.width / 2, -local.height / 2);
    }
    ctx.restore();
}

/** MaxRects Best-Short-Side-Fit 可打印贴纸拼版算法（支持多页与 0°/90° 自动旋转） */
export interface SheetPlacement {
    page: number;
    stickerId: string;
    xMm: number;
    yMm: number;
    wMm: number;
    hMm: number;
    rotated: boolean;
}

export interface SheetItemRequest {
    stickerId: string;
    aspect: number; // width / height
    sizeMm: number;
    copies: number;
}

export function packStickerSheet(
    requests: SheetItemRequest[],
    paperId: SheetPaperId,
    marginMm = 10,
    gapMm = 4,
): { pages: number; placements: SheetPlacement[] } {
    const paper = SHEET_PAPERS[paperId];
    const usableW = paper.widthMm - marginMm * 2;
    const usableH = paper.heightMm - marginMm * 2;

    const rects: Array<{ stickerId: string; w: number; h: number }> = [];
    for (const req of requests) {
        const w = req.aspect >= 1 ? req.sizeMm : req.sizeMm * req.aspect;
        const h = req.aspect >= 1 ? req.sizeMm / Math.max(0.1, req.aspect) : req.sizeMm;
        const count = Math.max(0, Math.min(50, Math.round(req.copies)));
        for (let c = 0; c < count; c++) {
            rects.push({ stickerId: req.stickerId, w: Math.min(usableW, w), h: Math.min(usableH, h) });
        }
    }
    // 面积降序排布提高空间利用率
    rects.sort((a, b) => b.w * b.h - a.w * a.h);

    type FreeRect = { x: number; y: number; w: number; h: number };
    const pageFreeRects: FreeRect[][] = [[{ x: marginMm, y: marginMm, w: usableW, h: usableH }]];
    const placements: SheetPlacement[] = [];

    const tryPlaceOnPage = (pageIdx: number, rw: number, rh: number): { x: number; y: number; w: number; h: number; rotated: boolean } | null => {
        const free = pageFreeRects[pageIdx];
        let bestScore = Infinity;
        let best: { x: number; y: number; w: number; h: number; rotated: boolean } | null = null;
        const needW = rw + gapMm;
        const needH = rh + gapMm;

        for (const f of free) {
            if (f.w >= rw && f.h >= rh) {
                const score = Math.min(f.w - rw, f.h - rh);
                if (score < bestScore) {
                    bestScore = score;
                    best = { x: f.x, y: f.y, w: rw, h: rh, rotated: false };
                }
            }
            if (f.w >= rh && f.h >= rw) {
                const score = Math.min(f.w - rh, f.h - rw);
                if (score < bestScore) {
                    bestScore = score;
                    best = { x: f.x, y: f.y, w: rh, h: rw, rotated: true };
                }
            }
        }
        if (!best) return null;

        // 切分相交空闲矩形（MaxRects）
        const px = best.x;
        const py = best.y;
        const pw = best.rotated ? needH : needW;
        const ph = best.rotated ? needW : needH;
        const nextFree: FreeRect[] = [];
        for (const f of free) {
            if (px >= f.x + f.w || px + pw <= f.x || py >= f.y + f.h || py + ph <= f.y) {
                nextFree.push(f);
                continue;
            }
            if (px > f.x) nextFree.push({ x: f.x, y: f.y, w: px - f.x, h: f.h });
            if (px + pw < f.x + f.w) nextFree.push({ x: px + pw, y: f.y, w: f.x + f.w - (px + pw), h: f.h });
            if (py > f.y) nextFree.push({ x: f.x, y: f.y, w: f.w, h: py - f.y });
            if (py + ph < f.y + f.h) nextFree.push({ x: f.x, y: py + ph, w: f.w, h: f.y + f.h - (py + ph) });
        }
        // 清理被完全包含的冗余矩形
        pageFreeRects[pageIdx] = nextFree.filter((a, i) =>
            !nextFree.some((b, j) => i !== j && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h),
        );
        return best;
    };

    for (const r of rects) {
        let placed = false;
        for (let p = 0; p < pageFreeRects.length; p++) {
            const hit = tryPlaceOnPage(p, r.w, r.h);
            if (hit) {
                placements.push({
                    page: p,
                    stickerId: r.stickerId,
                    xMm: hit.x,
                    yMm: hit.y,
                    wMm: hit.w,
                    hMm: hit.h,
                    rotated: hit.rotated,
                });
                placed = true;
                break;
            }
        }
        if (!placed) {
            const newPage = pageFreeRects.length;
            pageFreeRects.push([{ x: marginMm, y: marginMm, w: usableW, h: usableH }]);
            const hit = tryPlaceOnPage(newPage, r.w, r.h);
            if (hit) {
                placements.push({
                    page: newPage,
                    stickerId: r.stickerId,
                    xMm: hit.x,
                    yMm: hit.y,
                    wMm: hit.w,
                    hMm: hit.h,
                    rotated: hit.rotated,
                });
            }
        }
    }

    return { pages: pageFreeRects.length, placements };
}

/** 渲染单页可打印透明底拼版 PNG（300 DPI 上限 2480px） */
export async function renderStickerSheetPageBlob(
    paperId: SheetPaperId,
    pageIndex: number,
    placements: SheetPlacement[],
    stickers: StickerItem[],
    pxPerMm = 8,
): Promise<Blob> {
    const paper = SHEET_PAPERS[paperId];
    const c = document.createElement('canvas');
    c.width = Math.round(paper.widthMm * pxPerMm);
    c.height = Math.round(paper.heightMm * pxPerMm);
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('无法创建拼版画布');

    const map = new Map(stickers.map((s) => [s.id, s]));
    const dieCutCache = new Map<string, HTMLCanvasElement>();

    const pageItems = placements.filter((p) => p.page === pageIndex);
    for (const p of pageItems) {
        const st = map.get(p.stickerId);
        if (!st) continue;
        let dieCanvas = dieCutCache.get(st.id);
        if (!dieCanvas) {
            const built = await buildStickerDieCutCanvas(st.cutoutUrl, st.border, st.sizeMm, 640);
            dieCanvas = built.canvas;
            dieCutCache.set(st.id, dieCanvas);
        }
        const x = p.xMm * pxPerMm;
        const y = p.yMm * pxPerMm;
        const w = p.wMm * pxPerMm;
        const h = p.hMm * pxPerMm;
        ctx.save();
        if (p.rotated) {
            ctx.translate(x + w / 2, y + h / 2);
            ctx.rotate(Math.PI / 2);
            ctx.drawImage(dieCanvas, -h / 2, -w / 2, h, w);
        } else {
            ctx.drawImage(dieCanvas, x, y, w, h);
        }
        ctx.restore();
    }

    return new Promise<Blob>((resolve, reject) => {
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('拼版 PNG 编码失败'))), 'image/png');
    });
}

/** 导出 3.4 秒撕角动画 MP4 视频（优先 H.264 MP4，降级 WebM） */
export async function exportStickerPeelVideo(
    shadedCanvas: HTMLCanvasElement,
    finish: StickerFinishConfig,
    peelAngleDeg: number,
    onProgress?: (pct: number) => void,
): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
    const fps = 30;
    const durationSec = PEEL_CYCLE_MS / 1000;
    const totalFrames = Math.round(durationSec * fps);
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化视频画布');

    const stream = canvas.captureStream(fps);
    const mp4Candidates = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'];
    const webmCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    let mimeType = mp4Candidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';
    let ext: 'mp4' | 'webm' = 'mp4';
    if (!mimeType) {
        mimeType = webmCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || 'video/webm';
        ext = 'webm';
    }

    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    const done = new Promise<Blob>((resolve, reject) => {
        recorder.onerror = () => reject(new Error('视频录制失败'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    recorder.start(250);
    const frameMs = 1000 / fps;
    for (let f = 0; f < totalFrames; f++) {
        const phase = f / totalFrames;
        renderStickerPresentation(ctx, shadedCanvas, {
            width: 960,
            height: 960,
            finish,
            peelProgress: peelProgressAtPhase(phase),
            peelAngleDeg,
            backdrop: true,
        });
        onProgress?.(Math.round(((f + 1) / totalFrames) * 95));
        await new Promise((r) => setTimeout(r, frameMs));
    }
    recorder.stop();
    const rawBlob = await done;
    stream.getTracks().forEach((t) => t.stop());

    if (ext === 'webm') {
        try {
            const fixed = await fixWebmDuration(rawBlob, PEEL_CYCLE_MS, { logger: false });
            return { blob: fixed, ext: 'webm' };
        } catch {
            return { blob: rawBlob, ext: 'webm' };
        }
    }
    return { blob: rawBlob, ext: 'mp4' };
}

/** 导出透明背景 GIF89a 撕角循环动图（512x512, 16fps, 第 255 号色为透明色） */
export async function exportStickerPeelGif(
    shadedCanvas: HTMLCanvasElement,
    finish: StickerFinishConfig,
    peelAngleDeg: number,
    onProgress?: (pct: number) => void,
): Promise<Blob> {
    const fps = 16;
    const totalFrames = Math.round((PEEL_CYCLE_MS / 1000) * fps);
    const size = 480;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法初始化 GIF 画布');

    // 256 色调色板：0..215 为 6x6x6 均匀色，216..254 为灰度，255 为透明索引
    const palette = new Uint8Array(256 * 3);
    const levels = [0, 51, 102, 153, 204, 255];
    let idx = 0;
    for (let r = 0; r < 6; r++) {
        for (let g = 0; g < 6; g++) {
            for (let b = 0; b < 6; b++) {
                palette[idx * 3] = levels[r];
                palette[idx * 3 + 1] = levels[g];
                palette[idx * 3 + 2] = levels[b];
                idx++;
            }
        }
    }
    for (let i = 0; i < 40; i++) {
        const v = Math.round((i / 39) * 255);
        palette[idx * 3] = v;
        palette[idx * 3 + 1] = v;
        palette[idx * 3 + 2] = v;
        idx++;
    }

    const lzwEncode = (indices: Uint8Array): Uint8Array => {
        const minCodeSize = 8;
        const clearCode = 256;
        const eoiCode = 257;
        let codeSize = 9;
        let nextCode = 258;
        const bytes: number[] = [];
        let bitBuf = 0;
        let bitCount = 0;
        const emit = (code: number) => {
            bitBuf |= code << bitCount;
            bitCount += codeSize;
            while (bitCount >= 8) {
                bytes.push(bitBuf & 0xff);
                bitBuf >>= 8;
                bitCount -= 8;
            }
        };
        const table = new Map<number, number>();
        emit(clearCode);
        let prefix = indices[0] ?? 255;
        for (let i = 1; i < indices.length; i++) {
            const k = indices[i];
            const key = (prefix << 8) | k;
            const hit = table.get(key);
            if (hit !== undefined) {
                prefix = hit;
            } else {
                emit(prefix);
                if (nextCode < 4096) {
                    table.set(key, nextCode++);
                    if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
                } else {
                    emit(clearCode);
                    table.clear();
                    codeSize = 9;
                    nextCode = 258;
                }
                prefix = k;
            }
        }
        emit(prefix);
        emit(eoiCode);
        if (bitCount > 0) bytes.push(bitBuf & 0xff);
        const out: number[] = [minCodeSize];
        for (let o = 0; o < bytes.length; o += 255) {
            const len = Math.min(255, bytes.length - o);
            out.push(len);
            for (let j = 0; j < len; j++) out.push(bytes[o + j]);
        }
        out.push(0);
        return new Uint8Array(out);
    };

    const parts: Uint8Array[] = [];
    const header = new Uint8Array(13);
    header.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
    header[6] = size & 0xff;
    header[7] = (size >> 8) & 0xff;
    header[8] = size & 0xff;
    header[9] = (size >> 8) & 0xff;
    header[10] = 0xf7;
    header[11] = 255;
    header[12] = 0;
    parts.push(header, palette);
    // NETSCAPE2.0 Infinite Loop
    parts.push(new Uint8Array([
        0x21, 0xff, 0x0b,
        0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
        0x03, 0x01, 0x00, 0x00, 0x00,
    ]));

    const delayCs = Math.max(2, Math.round(100 / fps));
    for (let f = 0; f < totalFrames; f++) {
        renderStickerPresentation(ctx, shadedCanvas, {
            width: size,
            height: size,
            finish,
            peelProgress: peelProgressAtPhase(f / totalFrames),
            peelAngleDeg,
            backdrop: false,
        });
        const rgba = ctx.getImageData(0, 0, size, size).data;
        const indices = new Uint8Array(size * size);
        for (let i = 0; i < size * size; i++) {
            if (rgba[i * 4 + 3] < 110) {
                indices[i] = 255; // 透明
            } else {
                const ri = Math.round(rgba[i * 4] / 51);
                const gi = Math.round(rgba[i * 4 + 1] / 51);
                const bi = Math.round(rgba[i * 4 + 2] / 51);
                indices[i] = ri * 36 + gi * 6 + bi;
            }
        }
        const lzw = lzwEncode(indices);
        // GCE: Disposal=2 (restore to background), Transparent Flag=1, Transparent Index=255
        parts.push(new Uint8Array([
            0x21, 0xf9, 0x04, 0x09,
            delayCs & 0xff, (delayCs >> 8) & 0xff,
            255, 0x00,
        ]));
        parts.push(new Uint8Array([
            0x2c, 0x00, 0x00, 0x00, 0x00,
            size & 0xff, (size >> 8) & 0xff,
            size & 0xff, (size >> 8) & 0xff,
            0x00,
        ]));
        parts.push(lzw);
        onProgress?.(Math.round(((f + 1) / totalFrames) * 95));
        if (f % 3 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    parts.push(new Uint8Array([0x3b]));
    return new Blob(parts as BlobPart[], { type: 'image/gif' });
}
