import { readImageDimensions } from '../../utils/readImageDimensions';

/** 沿用解码与释放服务，读取失败保持原来的零尺寸兜底。 */
export async function getBlobDimensions(blob: Blob): Promise<{ w: number; h: number }> {
    try { const size = await readImageDimensions(blob); return { w: size.width, h: size.height }; }
    catch { return { w: 0, h: 0 }; }
}

export const makeMaskSquareLikeImage = async (maskBlob: Blob, imageW: number, imageH: number): Promise<Blob> => {
    // 与 makeImageSquare 的行为一致：黑底，原图居中。
    const iw = Math.max(1, Math.round(imageW));
    const ih = Math.max(1, Math.round(imageH));
    const maxDim = Math.max(iw, ih);
    const offsetX = (maxDim - iw) / 2;
    const offsetY = (maxDim - ih) / 2;
    const url = URL.createObjectURL(maskBlob);
    try {
        const img = new Image();
        await new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = url;
        });
        const canvas = document.createElement('canvas');
        canvas.width = maxDim;
        canvas.height = maxDim;
        const ctx = canvas.getContext('2d');
        if (!ctx) return maskBlob;
        ctx.fillStyle = 'black';
        ctx.fillRect(0, 0, maxDim, maxDim);
        // 按原图尺寸把 mask 居中贴上去（不额外缩放）
        ctx.drawImage(img, offsetX, offsetY, iw, ih);
        const out = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b || maskBlob), 'image/png'));
        return out;
    } finally {
        URL.revokeObjectURL(url);
    }
};

/** 图生图 multipart：拒绝空文件，避免网关报 multipart: NextPart: EOF */
export function assertNonEmptyMultipartImageBlobs(blobs: Blob[], label: string): void {
    if (!blobs.length) {
        throw new Error(`${label}：参考图未装入 FormData（0 张），请检查本地缓存原图是否可读`);
    }
    for (let i = 0; i < blobs.length; i++) {
        const blob = blobs[i];
        if (!blob || blob.size <= 0) {
            throw new Error(
                `${label}：第 ${i + 1} 张参考图为空（0 bytes），本地缓存读取失败，请重试或重新导入素材`,
            );
        }
    }
}

