import { splitLayerAlphaBounds } from '../utils/layerSplitBoard';

/** 图层裁切放到后台线程：解码、逐像素扫透明边界、PNG 编码都不占画布主线程 */
export async function cropLayerBlobOffscreen(blob: Blob) {
    const bitmap = await createImageBitmap(blob);
    try {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('无法读取图层');
        ctx.drawImage(bitmap, 0, 0);
        const box = splitLayerAlphaBounds(ctx.getImageData(0, 0, bitmap.width, bitmap.height).data, bitmap.width, bitmap.height);
        const out = new OffscreenCanvas(box.width, box.height);
        const outCtx = out.getContext('2d');
        if (!outCtx) throw new Error('无法读取图层');
        outCtx.drawImage(bitmap, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
        return { width: bitmap.width, height: bitmap.height, box, blob: await out.convertToBlob({ type: 'image/png' }) };
    } finally { bitmap.close(); }
}

if (typeof self !== 'undefined' && typeof document === 'undefined') self.onmessage = async (event: MessageEvent<{ id: number; blob: Blob }>) => {
    try { self.postMessage({ id: event.data.id, result: await cropLayerBlobOffscreen(event.data.blob) }); }
    catch (error) { self.postMessage({ id: event.data.id, error: error instanceof Error ? error.message : String(error) }); }
};
