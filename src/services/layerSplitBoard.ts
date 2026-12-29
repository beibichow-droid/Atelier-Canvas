import type { SplitBoard, SplitBoardLayer } from '../utils/layerSplitBoard';
import { splitLayerAlphaBounds } from '../utils/layerSplitBoard';
import { storeLayerSplitBlobs } from './layerSplitApi';
import { mergeEditImageLayersToContentRef } from '../utils/mergeEditImageLayers';
import { getImageContainRectInBounds } from '../utils/imageCoverLayout';

export async function composeSplitBoard(board: SplitBoard) {
    if (!board.layers.length) throw new Error('没有可合并的图层');
    // Transparent base: every layer (including the background) participates in visibility and order.
    return mergeEditImageLayersToContentRef(board.layers[0].content, board.width, board.height, 0,
        board.layers.map(layer => ({ ...layer, fit: 'fill' as const })));
}

/** Bake the detached layer's rotation/flip into a regular image, keeping the return snapshot untouched. */
export async function renderDetachedSplitLayer(layer: SplitBoardLayer) {
    const radians = layer.rotation * Math.PI / 180, b = layer.bounds;
    const width = Math.max(1, Math.round(Math.abs(Math.cos(radians)) * b.width + Math.abs(Math.sin(radians)) * b.height));
    const height = Math.max(1, Math.round(Math.abs(Math.sin(radians)) * b.width + Math.abs(Math.cos(radians)) * b.height));
    return composeSplitBoard({ status: 'ready', width, height, originalLayers: [], layers: [{ ...layer,
        visible: true, bounds: { x: (width - b.width) / 2, y: (height - b.height) / 2, width: b.width, height: b.height } }] });
}

type CroppedLayer = { width: number; height: number; box: { x: number; y: number; width: number; height: number }; blob: Blob };

/** 主线程兜底（无 Worker / OffscreenCanvas 时）；每层之间让出一帧，避免连续阻塞触发「未响应」 */
async function cropLayerBlobOnMain(blob: Blob): Promise<CroppedLayer> {
    const bitmap = await createImageBitmap(blob);
    try {
        const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('无法读取图层');
        ctx.drawImage(bitmap, 0, 0);
        const box = splitLayerAlphaBounds(ctx.getImageData(0, 0, bitmap.width, bitmap.height).data, bitmap.width, bitmap.height);
        canvas.width = box.width; canvas.height = box.height;
        ctx.drawImage(bitmap, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
        const out = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('图层保存失败')), 'image/png'));
        return { width: bitmap.width, height: bitmap.height, box, blob: out };
    } finally { bitmap.close(); }
}

function canUseCropWorker() {
    return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';
}

/** 所有图层在同一个后台 Worker 里裁切，完成后立即释放 */
async function cropLayersInWorker(blobs: Blob[]): Promise<CroppedLayer[]> {
    const worker = new Worker(new URL('./layerSplitCrop.worker.ts', import.meta.url), { type: 'module' });
    try {
        const results: CroppedLayer[] = [];
        for (let i = 0; i < blobs.length; i++) {
            results.push(await new Promise<CroppedLayer>((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('图层裁切超时')), 60_000);
                worker.onmessage = ({ data }) => {
                    if (data.id !== i) return;
                    clearTimeout(timer);
                    if (data.error) reject(new Error(data.error)); else resolve(data.result);
                };
                worker.onerror = () => { clearTimeout(timer); reject(new Error('后台图层裁切失败')); };
                worker.postMessage({ id: i, blob: blobs[i] });
            }));
        }
        return results;
    } finally { worker.terminate(); }
}

async function cropLayers(blobs: Blob[]): Promise<CroppedLayer[]> {
    if (canUseCropWorker()) {
        try { return await cropLayersInWorker(blobs); }
        catch (error) { console.warn('[layerSplit] worker crop failed, falling back to main thread', error); }
    }
    const results: CroppedLayer[] = [];
    for (const blob of blobs) {
        results.push(await cropLayerBlobOnMain(blob));
        await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    return results;
}

export async function prepareSplitBoard(blobs: Blob[], id: string, names?: string[]): Promise<{ board: SplitBoard; content: string; layerUrls: string[] }> {
    if (!blobs.length) throw new Error('图层分解未返回图片');
    const layers: SplitBoardLayer[] = [], cropped: Blob[] = [];
    const results = await cropLayers(blobs);
    const width = results[0].width, height = results[0].height;
    results.forEach((result, i) => {
        const { box } = result;
        cropped.push(result.blob);
        // Map the full returned canvas first, then its alpha crop. Never scale X and Y independently.
        const frame = getImageContainRectInBounds({ x: 0, y: 0, width, height }, result.width, result.height);
        const scale = frame.width / result.width;
        layers.push({ id: `${id}-${i}`, name: names?.[i]?.trim() || (i ? `图层 ${i + 1}` : '背景'), content: '',
            bounds: { x: frame.x + box.x * scale, y: frame.y + box.y * scale, width: box.width * scale, height: box.height * scale },
            resultWidth: box.width, resultHeight: box.height, opacity: 100, visible: true, locked: i === 0,
            rotation: 0, flipX: false, flipY: false });
    });
    const stored = await storeLayerSplitBlobs(cropped, layers.map(layer => layer.name), id);
    layers.forEach((layer, i) => { layer.content = stored.assetIds[i] ? `local-asset://${stored.assetIds[i]}` : stored.remoteUrls[i]; });
    const board: SplitBoard = { status: 'ready', width, height, layers, originalLayers: layers };
    const composite = await composeSplitBoard(board);
    return { board, content: composite.contentRef, layerUrls: stored.layerUrls };
}
