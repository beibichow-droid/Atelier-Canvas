/**
 * 【深度工程优化】缩略图生成Web Worker
 * 
 * 使用OffscreenCanvas在Worker中执行缩略图生成，避免阻塞主线程
 */

interface ThumbnailWorkerMessage {
    type: 'generate' | 'batch-generate';
    id: string;
    imageData: string; // base64或blob URL
    maxSize: number;
    quality: number;
    batch?: Array<{
        id: string;
        imageData: string;
        maxSize: number;
        quality: number;
    }>;
}

interface ThumbnailWorkerBatchItem {
    id: string;
    thumbnailData?: string;
    error?: string;
}

interface ThumbnailWorkerSingleResult {
    type: 'result';
    id: string;
    thumbnailData: string;
    error?: string;
}

interface ThumbnailWorkerBatchResult {
    type: 'batch-result';
    id: string;
    batch: ThumbnailWorkerBatchItem[];
}

type ThumbnailWorkerResult = ThumbnailWorkerSingleResult | ThumbnailWorkerBatchResult;

/** 一次解码生成 128/256 双尺寸的消息（避免同一原图被 fetch + createImageBitmap 两次） */
interface ThumbnailWorkerDualMessage {
    type: 'generate-dual';
    id: string;
    imageData: string;
    thumbSize: number;
    thumbQuality: number;
    previewSize: number;
    previewQuality: number;
}

interface ThumbnailWorkerDualResult {
    type: 'dual-result';
    id: string;
    thumbData?: string;
    previewData?: string;
    sourceWidth?: number;
    sourceHeight?: number;
    error?: string;
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

function canvasHasTransparentPixels(
    ctx: OffscreenCanvasRenderingContext2D,
    width: number,
    height: number,
): boolean {
    try {
        const data = ctx.getImageData(0, 0, width, height).data;
        for (let i = 3; i < data.length; i += 16) {
            if (data[i] < 255) return true;
        }
    } catch {
        return false;
    }
    return false;
}

function sourceLooksLikePng(imageData: string, blob: Blob): boolean {
    if (String(blob.type || '').toLowerCase().includes('png')) return true;
    const u = String(imageData || '').toLowerCase();
    return u.startsWith('data:image/png') || /\.png(?:$|\?|#)/i.test(u);
}

async function encodeThumbBlob(
    canvas: OffscreenCanvas,
    ctx: OffscreenCanvasRenderingContext2D,
    imageData: string,
    blob: Blob,
    quality: number,
): Promise<Blob> {
    const usePng =
        sourceLooksLikePng(imageData, blob) ||
        canvasHasTransparentPixels(ctx, canvas.width, canvas.height);
    if (usePng) {
        return canvas.convertToBlob({ type: 'image/png' });
    }
    let outBlob = await canvas.convertToBlob({ type: 'image/webp', quality });
    if (!outBlob.type.includes('webp')) {
        outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    }
    return outBlob;
}

/**
 * 在 Worker 中生成缩略图
 * Worker 中无 DOM，不能使用 new Image()，改用 createImageBitmap(blob) + OffscreenCanvas
 */
async function generateThumbnailInWorker(
    imageData: string,
    maxSize: number,
    quality: number
): Promise<string> {
    if (typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
        throw new Error('createImageBitmap or OffscreenCanvas not supported in this worker');
    }

    // 素材编号不是文件地址，fetch 会报未知协议。
    if (/^(?:local-)?asset:/i.test(imageData) && !/asset\.localhost/i.test(imageData) && !/^asset:\/\/localhost\//i.test(imageData)) {
        throw new Error('asset-scheme');
    }
    // 用 fetch(dataURL) 取得 Blob，Worker 中无 Image 可用
    const response = await fetch(imageData);
    if (!response.ok) {
        throw new Error('Failed to fetch image data');
    }
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);

    try {
        let width = bitmap.width;
        let height = bitmap.height;

        if (width > maxSize || height > maxSize) {
            const ratio = Math.min(maxSize / width, maxSize / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
        }

        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('Failed to get OffscreenCanvas context');
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, width, height);

        const outBlob = await encodeThumbBlob(canvas, ctx, imageData, blob, quality);
        return blobToDataUrl(outBlob);
    } finally {
        bitmap.close();
    }
}

/** 一次 createImageBitmap → 并行绘制 128/256 两个 OffscreenCanvas，避免重复解码原图 */
async function generateDualInWorker(
    imageData: string,
    thumbSize: number,
    thumbQuality: number,
    previewSize: number,
    previewQuality: number,
): Promise<{ thumbData: string; previewData: string; sourceWidth: number; sourceHeight: number }> {
    if (typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
        throw new Error('createImageBitmap or OffscreenCanvas not supported in this worker');
    }

    if (/^(?:local-)?asset:/i.test(imageData) && !/asset\.localhost/i.test(imageData) && !/^asset:\/\/localhost\//i.test(imageData)) {
        throw new Error('asset-scheme');
    }
    const response = await fetch(imageData);
    if (!response.ok) throw new Error('Failed to fetch image data');
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    try {
        const sourceWidth = bitmap.width;
        const sourceHeight = bitmap.height;

        const render = async (maxSize: number, quality: number): Promise<string> => {
            let width = bitmap.width;
            let height = bitmap.height;
            if (width > maxSize || height > maxSize) {
                const ratio = Math.min(maxSize / width, maxSize / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
            }
            const canvas = new OffscreenCanvas(width, height);
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Failed to get OffscreenCanvas context');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(bitmap, 0, 0, width, height);
            const outBlob = await encodeThumbBlob(canvas, ctx, imageData, blob, quality);
            return blobToDataUrl(outBlob);
        };

        const [thumbData, previewData] = await Promise.all([
            render(thumbSize, thumbQuality),
            render(previewSize, previewQuality),
        ]);
        return { thumbData, previewData, sourceWidth, sourceHeight };
    } finally {
        bitmap.close();
    }
}

// Worker消息处理
async function handleThumbnailMessage(e: MessageEvent<ThumbnailWorkerMessage | ThumbnailWorkerDualMessage>): Promise<void> {
    const message = e.data;
    
    try {
        if (message.type === 'generate-dual') {
            const { id, imageData, thumbSize, thumbQuality, previewSize, previewQuality } = message;
            const { thumbData, previewData, sourceWidth, sourceHeight } = await generateDualInWorker(
                imageData,
                thumbSize,
                thumbQuality,
                previewSize,
                previewQuality,
            );
            const result: ThumbnailWorkerDualResult = {
                type: 'dual-result',
                id,
                thumbData,
                previewData,
                sourceWidth,
                sourceHeight,
            };
            self.postMessage(result);
        } else if (message.type === 'generate') {
            // 单个缩略图生成
            const thumbnailData = await generateThumbnailInWorker(
                message.imageData,
                message.maxSize,
                message.quality
            );
            
            const result: ThumbnailWorkerResult = {
                type: 'result',
                id: message.id,
                thumbnailData,
            };
            
            self.postMessage(result);
        } else if (message.type === 'batch-generate' && message.batch) {
            // 批量生成
            const batch: ThumbnailWorkerBatchItem[] = [];
            for (const item of message.batch) {
                try {
                    const thumbnailData = await generateThumbnailInWorker(
                        item.imageData,
                        item.maxSize,
                        item.quality,
                    );
                    batch.push({ id: item.id, thumbnailData });
                } catch (error) {
                    batch.push({
                        id: item.id,
                        error: error instanceof Error ? error.message : String(error),
                    });
                }
            }
            
            const result: ThumbnailWorkerBatchResult = {
                type: 'batch-result',
                id: message.id,
                batch,
            };
            
            self.postMessage(result);
        }
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (message.type === 'generate-dual') {
            const result: ThumbnailWorkerDualResult = {
                type: 'dual-result',
                id: message.id,
                error: errorMessage,
            };
            self.postMessage(result);
        } else if (message.type === 'generate') {
            const result: ThumbnailWorkerSingleResult = {
                type: 'result',
                id: message.id,
                thumbnailData: '',
                error: errorMessage,
            };
            self.postMessage(result);
        } else {
            const result: ThumbnailWorkerBatchResult = {
                type: 'batch-result',
                id: message.id,
                batch: message.batch?.map(item => ({ id: item.id, error: errorMessage })) ?? [],
            };
            self.postMessage(result);
        }
    }
}

// MessageEvent handlers may overlap while awaiting fetch/createImageBitmap. Keep
// one decode pipeline per worker so a project with many images cannot materialize
// dozens of full-resolution bitmaps at the same time.
let thumbnailWorkChain: Promise<void> = Promise.resolve();
self.onmessage = (event: MessageEvent<ThumbnailWorkerMessage | ThumbnailWorkerDualMessage>) => {
    thumbnailWorkChain = thumbnailWorkChain
        .then(() => handleThumbnailMessage(event))
        .catch(() => {
            // handleThumbnailMessage reports per-item errors; keep the chain alive.
        });
};
