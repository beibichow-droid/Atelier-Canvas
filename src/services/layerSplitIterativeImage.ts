/** 迭代拆层的图像工具：图层裁切、二次拆分输入、回图映射与父层蒙版、评审缩略图。 */
import { splitLayerAlphaBounds } from '../utils/layerSplitBoard';

/** 一个前景部件：裁到自身透明范围的画布 + 在原图中的像素位置。 */
export type LayerPiece = { canvas: HTMLCanvasElement; x: number; y: number; name: string; done: boolean; discard?: boolean };
export type Region = { x: number; y: number; width: number; height: number };

function makeCanvas(width: number, height: number) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建图层画布');
    return { canvas, ctx };
}

export function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('图层保存失败'))), 'image/png'));
}

export async function imageSize(blob: Blob): Promise<{ width: number; height: number }> {
    const bitmap = await createImageBitmap(blob);
    try { return { width: bitmap.width, height: bitmap.height }; } finally { bitmap.close(); }
}

/**
 * 把拆层回图按比例铺回目标区域（原图像素坐标），可选用父层蒙版裁掉模型多画的内容，
 * 再裁到透明范围。空白或只有零碎像素的图层会被丢掉。
 */
export async function projectLayers(blobs: Blob[], region: Region, mask?: Uint8Array): Promise<LayerPiece[]> {
    const pieces: LayerPiece[] = [];
    for (const blob of blobs) {
        const bitmap = await createImageBitmap(blob);
        try {
            const { canvas, ctx } = makeCanvas(region.width, region.height);
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const data = image.data;
            let solid = 0;
            for (let p = 0; p < canvas.width * canvas.height; p++) {
                if (mask && !mask[p]) data[p * 4 + 3] = 0;
                if (data[p * 4 + 3] > 8) solid++;
            }
            if (solid < Math.max(64, canvas.width * canvas.height * 0.0005)) continue;
            if (mask) ctx.putImageData(image, 0, 0);
            const box = splitLayerAlphaBounds(data, canvas.width, canvas.height);
            const crop = makeCanvas(box.width, box.height);
            crop.ctx.drawImage(canvas, -box.x, -box.y);
            pieces.push({ canvas: crop.canvas, x: region.x + box.x, y: region.y + box.y, name: '', done: false });
        } finally { bitmap.close(); }
    }
    return pieces;
}

/** 二次拆分输入：给部件四周留白，并生成略微外扩的父层蒙版（允许补全遮挡，不允许长出新东西）。 */
export function subSplitInput(piece: LayerPiece): { canvas: HTMLCanvasElement; region: Region; mask: Uint8Array } {
    const w = piece.canvas.width, h = piece.canvas.height;
    const pad = Math.round(Math.max(w, h) * 0.08) + 8;
    const region: Region = { x: piece.x - pad, y: piece.y - pad, width: w + pad * 2, height: h + pad * 2 };
    const input = makeCanvas(region.width, region.height);
    input.ctx.drawImage(piece.canvas, pad, pad);
    const blurred = makeCanvas(region.width, region.height);
    blurred.ctx.filter = `blur(${Math.max(3, Math.round(Math.max(w, h) * 0.015))}px)`;
    blurred.ctx.drawImage(piece.canvas, pad, pad);
    blurred.ctx.filter = 'none';
    // 原始像素再画一遍，保证蒙版至少覆盖父层本身。
    blurred.ctx.drawImage(piece.canvas, pad, pad);
    const alpha = blurred.ctx.getImageData(0, 0, region.width, region.height).data;
    const mask = new Uint8Array(region.width * region.height);
    for (let p = 0; p < mask.length; p++) mask[p] = alpha[p * 4 + 3] > 6 ? 1 : 0;
    return { canvas: input.canvas, region, mask };
}

function thumbOf(source: CanvasImageSource, width: number, height: number, max: number): string {
    const scale = Math.min(1, max / Math.max(width, height, 1));
    const { canvas, ctx } = makeCanvas(width * scale, height * scale);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
}

/** 评审用缩略图：灰底，便于看清透明边缘。 */
export function pieceThumb(piece: LayerPiece, max = 512): string {
    return thumbOf(piece.canvas, piece.canvas.width, piece.canvas.height, max);
}

export async function blobThumb(blob: Blob, max = 1024): Promise<string> {
    const bitmap = await createImageBitmap(blob);
    try { return thumbOf(bitmap, bitmap.width, bitmap.height, max); } finally { bitmap.close(); }
}

/** 输出整张原图尺寸的透明 PNG，交给拆分画板按原位摆放。 */
export async function pieceToFullPng(piece: LayerPiece, width: number, height: number): Promise<Blob> {
    const { canvas, ctx } = makeCanvas(width, height);
    ctx.drawImage(piece.canvas, piece.x, piece.y);
    return canvasPng(canvas);
}

export async function blobToFullPng(blob: Blob, width: number, height: number): Promise<Blob> {
    const bitmap = await createImageBitmap(blob);
    try {
        const { canvas, ctx } = makeCanvas(width, height);
        ctx.drawImage(bitmap, 0, 0, width, height);
        return canvasPng(canvas);
    } finally { bitmap.close(); }
}
