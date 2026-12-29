import { contentStore } from './contentStore';
import { getBlobFromUrl } from '../hooks/useGeneration/helpers';

export type MergeEditLayerInput = {
    content: string;
    bounds: { x: number; y: number; width: number; height: number };
    opacity: number;
    visible?: boolean;
    /** fill 把结果铺满框选矩形；contain 会在比例不一致时把内容缩进框内 */
    fit?: 'contain' | 'fill';
    rotation?: number;
    flipX?: boolean;
    flipY?: boolean;
};

type DecodedImage = { source: CanvasImageSource; width: number; height: number; close: () => void };

/** 优先 createImageBitmap（浏览器在后台线程解码），避免 <img> 大图解码卡住主线程 */
async function decodeImageBlob(blob: Blob): Promise<DecodedImage> {
    if (typeof createImageBitmap === 'function') {
        try {
            const bitmap = await createImageBitmap(blob);
            return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
        } catch {
            /* fall back to <img> */
        }
    }
    const img = await loadImageFromBlob(blob);
    return { source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, close: () => {} };
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('图层图片加载失败'));
        };
        img.src = url;
    });
}

import { getImageContainRectInBounds } from './imageCoverLayout';

function drawImageContainToRect(
    ctx: CanvasRenderingContext2D,
    img: DecodedImage,
    bounds: { x: number; y: number; width: number; height: number },
) {
    const sw = img.width;
    const sh = img.height;
    if (!sw || !sh || bounds.width <= 0 || bounds.height <= 0) return;
    const fit = getImageContainRectInBounds(bounds, sw, sh);
    ctx.drawImage(img.source, 0, 0, sw, sh, fit.x, fit.y, fit.width, fit.height);
}

/** 将底图 + 可见改图图层合成为一张新图（原图坐标系） */
export async function mergeEditImageLayersToContentRef(
    baseUrl: string,
    naturalWidth: number,
    naturalHeight: number,
    baseOpacityPercent: number,
    layers: MergeEditLayerInput[],
): Promise<{ contentRef: string; width: number; height: number; blob: Blob }> {
    if (!naturalWidth || !naturalHeight) {
        throw new Error('无法合并：缺少原图尺寸');
    }
    const baseBlob = await getBlobFromUrl(baseUrl, { compressForApi: false });
    const baseImg = await decodeImageBlob(baseBlob);

    const canvas = document.createElement('canvas');
    canvas.width = naturalWidth;
    canvas.height = naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建合成画布');

    ctx.globalAlpha = Math.min(1, Math.max(0, baseOpacityPercent / 100));
    ctx.drawImage(baseImg.source, 0, 0, naturalWidth, naturalHeight);
    baseImg.close();

    for (const layer of layers) {
        if (layer.visible === false) continue;
        const blob = await getBlobFromUrl(layer.content, { compressForApi: false });
        const img = await decodeImageBlob(blob);
        const b = { ...layer.bounds };
        ctx.save();
        if (layer.rotation || layer.flipX || layer.flipY) {
            ctx.translate(b.x + b.width / 2, b.y + b.height / 2);
            ctx.rotate((layer.rotation || 0) * Math.PI / 180);
            ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1);
            b.x = -b.width / 2; b.y = -b.height / 2;
        }
        ctx.globalAlpha = Math.min(1, Math.max(0, (layer.opacity ?? 100) / 100));
        if (layer.fit === 'fill') {
            ctx.drawImage(img.source, 0, 0, img.width, img.height, b.x, b.y, b.width, b.height);
        } else {
            drawImageContainToRect(ctx, img, b);
        }
        ctx.restore();
        img.close();
    }

    ctx.globalAlpha = 1;
    const outBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('合并导出失败'))),
            'image/png',
            0.95,
        );
    });
    const blobUrl = URL.createObjectURL(outBlob);
    try {
        const contentRef = await contentStore.storeImageUrlAsRef(blobUrl);
        return { contentRef, width: naturalWidth, height: naturalHeight, blob: outBlob };
    } finally {
        URL.revokeObjectURL(blobUrl);
    }
}
