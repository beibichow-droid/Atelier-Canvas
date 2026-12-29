import { fixWebmDuration } from '@fix-webm-duration/fix';
import { renderCollageBackground } from './collageEffects';
import type {
    CollageAnimationConfig,
    CollageBgMode,
    CollageItem,
} from './collageTypes';

export interface EvaluatedItemTransform {
    dx: number;
    dy: number;
    dRotDeg: number;
    scaleMul: number;
    opacityMul: number;
    visible: boolean;
}

const IDENTITY_TRANSFORM: EvaluatedItemTransform = {
    dx: 0,
    dy: 0,
    dRotDeg: 0,
    scaleMul: 1,
    opacityMul: 1,
    visible: true,
};

function hash01(seed: number): number {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
}

/** 计算当前动画模式的一个完整循环时长（秒） */
export function computeCollageAnimDuration(anim: CollageAnimationConfig, itemCount: number): number {
    if (anim.mode === 'wiggle') return 3.6;
    if (anim.mode === 'staccato') {
        const count = Math.max(1, itemCount);
        return Number((count * anim.staccatoInterval + 1.4 + 0.42).toFixed(2));
    }
    return 3.0;
}

/** 评估单个元素在时刻 timeSec 的定格/弹入动画偏移 */
export function evaluateCollageItemAnim(
    item: CollageItem,
    zOrderIndex: number,
    anim: CollageAnimationConfig,
    timeSec: number,
    totalDuration: number,
): EvaluatedItemTransform {
    if (anim.mode === 'off') return IDENTITY_TRANSFORM;

    const t = ((timeSec % totalDuration) + totalDuration) % totalDuration;

    if (anim.mode === 'wiggle') {
        const fps = Math.max(6, Math.min(24, Math.round(6 + anim.wiggleSpeed * 0.36)));
        const frameIdx = Math.floor(t * fps) % 3;
        const baseSeed = item.borderSeed * 31 + zOrderIndex * 17 + frameIdx * 97;
        const amp = Math.max(1, Math.min(15, anim.wiggleIntensity)) / 15;
        const dx = (hash01(baseSeed + 1) * 2 - 1) * (0.6 + amp * 3.8);
        const dy = (hash01(baseSeed + 2) * 2 - 1) * (0.6 + amp * 3.8);
        const dRotDeg = (hash01(baseSeed + 3) * 2 - 1) * (0.5 + amp * 3.5);
        const scaleMul = 1 + (hash01(baseSeed + 4) * 2 - 1) * (0.008 + amp * 0.022);
        return { dx, dy, dRotDeg, scaleMul, opacityMul: 1, visible: true };
    }

    // Staccato 节奏逐层入场 + 停留 1.4s + 末段 0.42s 全体淡出
    const enterStart = zOrderIndex * anim.staccatoInterval;
    const enterDur = Math.max(0.18, Math.min(0.45, anim.staccatoInterval * 0.85));
    const fadeOutStart = Math.max(enterStart + enterDur, totalDuration - 0.42);

    if (t < enterStart) {
        return { dx: 0, dy: 0, dRotDeg: 0, scaleMul: 0.8, opacityMul: 0, visible: false };
    }

    // 末段退场
    let outOpacity = 1;
    let outDy = 0;
    if (t > fadeOutStart) {
        const pOut = Math.min(1, (t - fadeOutStart) / 0.42);
        outOpacity = 1 - pOut;
        outDy = -18 * pOut;
    }

    const p = Math.min(1, (t - enterStart) / enterDur);
    if (anim.staccatoStyle === 'slap') {
        // 阻尼弹簧过冲拍下
        const overshoot = Math.exp(-5.5 * p) * Math.cos(p * Math.PI * 2.2);
        const scaleMul = 1 + overshoot * 0.28;
        const dy = -26 * (1 - p) * (1 - p) + outDy;
        const opacityMul = Math.min(1, p * 4) * outOpacity;
        return { dx: 0, dy, dRotDeg: overshoot * 4, scaleMul, opacityMul, visible: opacityMul > 0.01 };
    }
    if (anim.staccatoStyle === 'slide') {
        const ease = 1 - Math.pow(1 - p, 3);
        const dir = zOrderIndex % 4;
        const dist = 120 * (1 - ease);
        const dx = dir === 0 ? -dist : dir === 1 ? dist : 0;
        const dy = (dir === 2 ? -dist : dir === 3 ? dist : 0) + outDy;
        const opacityMul = Math.min(1, p * 2.5) * outOpacity;
        return { dx, dy, dRotDeg: (1 - ease) * (dir % 2 === 0 ? -6 : 6), scaleMul: 1, opacityMul, visible: opacityMul > 0.01 };
    }
    // fade
    const ease = 1 - Math.pow(1 - p, 2);
    return {
        dx: 0,
        dy: 22 * (1 - ease) + outDy,
        dRotDeg: 0,
        scaleMul: 0.94 + 0.06 * ease,
        opacityMul: ease * outOpacity,
        visible: ease * outOpacity > 0.01,
    };
}

/** 将整张拼贴画布渲染到指定 2D Canvas（供静帧导出、MP4 录制与 GIF 采样复用） */
export function renderCollageFrameToCanvas(
    ctx: CanvasRenderingContext2D,
    input: {
        width: number;
        height: number;
        bgMode: CollageBgMode;
        bgColor: string;
        items: CollageItem[];
        imageMap: Map<string, HTMLImageElement>;
        anim: CollageAnimationConfig;
        timeSec: number;
        forExport?: boolean;
    },
): void {
    renderCollageBackground(ctx, input.bgMode, input.bgColor, input.width, input.height, input.forExport);
    const sorted = [...input.items].sort((a, b) => a.zIndex - b.zIndex);
    const totalDuration = computeCollageAnimDuration(input.anim, sorted.length);

    sorted.forEach((item, idx) => {
        const img = input.imageMap.get(item.displayUrl || item.srcUrl) || input.imageMap.get(item.srcUrl);
        if (!img) return;
        const tr = evaluateCollageItemAnim(item, idx, input.anim, input.timeSec, totalDuration);
        if (!tr.visible) return;

        ctx.save();
        ctx.translate(item.x + tr.dx, item.y + tr.dy);
        ctx.rotate(((item.rotation + tr.dRotDeg) * Math.PI) / 180);
        const sx = item.scale * tr.scaleMul * (item.flipH ? -1 : 1);
        const sy = item.scale * tr.scaleMul * (item.flipV ? -1 : 1);
        ctx.scale(sx, sy);
        ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity * tr.opacityMul));

        if (item.kind === 'stamp') {
            ctx.globalCompositeOperation = 'multiply';
        } else {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
            ctx.shadowBlur = item.kind === 'tape' ? 5 : 14;
            ctx.shadowOffsetX = item.kind === 'tape' ? 1 : 3;
            ctx.shadowOffsetY = item.kind === 'tape' ? 2 : 6;
        }

        ctx.drawImage(img, -item.width / 2, -item.height / 2, item.width, item.height);
        ctx.restore();
    });
}

/** 导出拼贴动效视频（优先 MP4 H.264，不支持时自动回退 WebM） */
export async function exportCollageVideo(input: {
    width: number;
    height: number;
    bgMode: CollageBgMode;
    bgColor: string;
    items: CollageItem[];
    imageMap: Map<string, HTMLImageElement>;
    anim: CollageAnimationConfig;
    fps?: number;
    onProgress?: (pct: number) => void;
}): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
    const fps = input.fps ?? 30;
    const duration = computeCollageAnimDuration(input.anim, input.items.length);
    const totalFrames = Math.max(12, Math.round(duration * fps));

    const canvas = document.createElement('canvas');
    canvas.width = input.width;
    canvas.height = input.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建视频导出画布');

    const stream = canvas.captureStream(fps);
    const mp4Candidates = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'];
    const webmCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    let mimeType = mp4Candidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';
    let ext: 'mp4' | 'webm' = 'mp4';
    if (!mimeType) {
        mimeType = webmCandidates.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || 'video/webm';
        ext = 'webm';
    }

    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_500_000 });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
        recorder.onerror = () => reject(new Error('视频录制失败'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    recorder.start(250);
    const frameMs = 1000 / fps;
    for (let f = 0; f < totalFrames; f++) {
        renderCollageFrameToCanvas(ctx, {
            ...input,
            timeSec: f / fps,
            forExport: true,
        });
        input.onProgress?.(Math.round(((f + 1) / totalFrames) * 95));
        await new Promise((r) => setTimeout(r, frameMs));
    }
    recorder.stop();
    const rawBlob = await donePromise;
    stream.getTracks().forEach((t) => t.stop());

    if (ext === 'webm') {
        try {
            const fixed = await fixWebmDuration(rawBlob, Math.round(duration * 1000), { logger: false });
            return { blob: fixed, ext: 'webm' };
        } catch {
            return { blob: rawBlob, ext: 'webm' };
        }
    }
    return { blob: rawBlob, ext: 'mp4' };
}

/**
 * 零依赖纯前端 GIF89a 编码器（6×6×6 Web-Safe + 40 级灰度 = 256 色全局调色板 + LZW 压缩 + 无限循环）
 */
function buildStandard256Palette(): Uint8Array {
    const pal = new Uint8Array(256 * 3);
    let idx = 0;
    const levels = [0, 51, 102, 153, 204, 255];
    for (let r = 0; r < 6; r++) {
        for (let g = 0; g < 6; g++) {
            for (let b = 0; b < 6; b++) {
                pal[idx * 3] = levels[r];
                pal[idx * 3 + 1] = levels[g];
                pal[idx * 3 + 2] = levels[b];
                idx++;
            }
        }
    }
    for (let i = 0; i < 40; i++) {
        const v = Math.round((i / 39) * 255);
        pal[idx * 3] = v;
        pal[idx * 3 + 1] = v;
        pal[idx * 3 + 2] = v;
        idx++;
    }
    return pal;
}

function quantizeRgbaToIndices(rgba: Uint8ClampedArray): Uint8Array {
    const pixels = rgba.length / 4;
    const out = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i++) {
        const r = rgba[i * 4];
        const g = rgba[i * 4 + 1];
        const b = rgba[i * 4 + 2];
        const ri = Math.round(r / 51);
        const gi = Math.round(g / 51);
        const bi = Math.round(b / 51);
        out[i] = ri * 36 + gi * 6 + bi;
    }
    return out;
}

function lzwEncodeGif(indices: Uint8Array, minCodeSize = 8): Uint8Array {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;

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
    let prefix = indices[0] ?? 0;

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
                if (nextCode > (1 << codeSize) && codeSize < 12) {
                    codeSize++;
                }
            } else {
                emit(clearCode);
                table.clear();
                codeSize = minCodeSize + 1;
                nextCode = eoiCode + 1;
            }
            prefix = k;
        }
    }
    emit(prefix);
    emit(eoiCode);
    if (bitCount > 0) bytes.push(bitBuf & 0xff);

    // 打包为 GIF sub-blocks（每块最多 255 字节）
    const out: number[] = [minCodeSize];
    for (let offset = 0; offset < bytes.length; offset += 255) {
        const len = Math.min(255, bytes.length - offset);
        out.push(len);
        for (let j = 0; j < len; j++) out.push(bytes[offset + j]);
    }
    out.push(0);
    return new Uint8Array(out);
}

/** 导出拼贴 GIF 动图（长边 <= 480px，12 fps，无限循环） */
export async function exportCollageGif(input: {
    width: number;
    height: number;
    bgMode: CollageBgMode;
    bgColor: string;
    items: CollageItem[];
    imageMap: Map<string, HTMLImageElement>;
    anim: CollageAnimationConfig;
    onProgress?: (pct: number) => void;
}): Promise<Blob> {
    const fps = 12;
    const duration = Math.min(4.2, computeCollageAnimDuration(input.anim, input.items.length));
    const totalFrames = Math.max(6, Math.round(duration * fps));
    const scale = Math.min(1, 480 / Math.max(input.width, input.height));
    const gw = Math.max(64, Math.round(input.width * scale));
    const gh = Math.max(64, Math.round(input.height * scale));

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = input.width;
    srcCanvas.height = input.height;
    const sctx = srcCanvas.getContext('2d');

    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = gw;
    smallCanvas.height = gh;
    const gctx = smallCanvas.getContext('2d', { willReadFrequently: true });
    if (!sctx || !gctx) throw new Error('无法初始化 GIF 编码画布');

    const palette = buildStandard256Palette();
    const parts: Uint8Array[] = [];

    // Header + Logical Screen Descriptor
    const header = new Uint8Array(13);
    header.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0); // GIF89a
    header[6] = gw & 0xff;
    header[7] = (gw >> 8) & 0xff;
    header[8] = gh & 0xff;
    header[9] = (gh >> 8) & 0xff;
    header[10] = 0xf7; // Global Color Table Flag + 256 colors
    header[11] = 0;
    header[12] = 0;
    parts.push(header, palette);

    // NETSCAPE2.0 Infinite Loop Application Extension
    parts.push(new Uint8Array([
        0x21, 0xff, 0x0b,
        0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
        0x03, 0x01, 0x00, 0x00, 0x00,
    ]));

    const delayCs = Math.max(2, Math.round(100 / fps));

    for (let f = 0; f < totalFrames; f++) {
        renderCollageFrameToCanvas(sctx, {
            ...input,
            timeSec: f / fps,
            forExport: true,
        });
        gctx.fillStyle = '#ffffff';
        gctx.fillRect(0, 0, gw, gh);
        gctx.drawImage(srcCanvas, 0, 0, gw, gh);
        const rgba = gctx.getImageData(0, 0, gw, gh).data;
        const indices = quantizeRgbaToIndices(rgba);
        const lzw = lzwEncodeGif(indices, 8);

        // Graphic Control Extension
        parts.push(new Uint8Array([
            0x21, 0xf9, 0x04, 0x04,
            delayCs & 0xff, (delayCs >> 8) & 0xff,
            0x00, 0x00,
        ]));
        // Image Descriptor
        parts.push(new Uint8Array([
            0x2c, 0x00, 0x00, 0x00, 0x00,
            gw & 0xff, (gw >> 8) & 0xff,
            gh & 0xff, (gh >> 8) & 0xff,
            0x00,
        ]));
        parts.push(lzw);

        input.onProgress?.(Math.round(((f + 1) / totalFrames) * 95));
        if (f % 3 === 0) await new Promise((r) => setTimeout(r, 0));
    }

    parts.push(new Uint8Array([0x3b])); // Trailer
    return new Blob(parts as BlobPart[], { type: 'image/gif' });
}
