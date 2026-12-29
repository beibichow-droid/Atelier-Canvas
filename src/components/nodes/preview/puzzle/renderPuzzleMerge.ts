import {
    computeConcatLayout,
    computePuzzleCanvasSize,
    paintPuzzleConcat,
    paintPuzzleGrid,
    paintPuzzleWatermark,
    resolvePuzzleAspect,
    resolvePuzzleRegions,
    syncPuzzlePieces,
    type PreviewPuzzleSettings,
} from '../../../../utils/previewPuzzleLogic';

const MAX_PREVIEW_EDGE = 256;

function yieldToMain(): Promise<void> {
    return new Promise((resolve) => {
        if (typeof requestIdleCallback !== 'undefined') {
            requestIdleCallback(() => resolve(), { timeout: 32 });
        } else {
            requestAnimationFrame(() => setTimeout(resolve, 0));
        }
    });
}

function canvasToDataUrlAsync(
    canvas: HTMLCanvasElement,
    type = 'image/png',
    quality?: number,
): Promise<string> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (!blob) {
                    reject(new Error('canvas.toBlob failed'));
                    return;
                }
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(reader.error || new Error('readAsDataURL failed'));
                reader.readAsDataURL(blob);
            },
            type,
            quality,
        );
    });
}

async function buildPreviewDataUrl(
    source: HTMLCanvasElement,
    canvasWidth: number,
    canvasHeight: number,
): Promise<string> {
    if (canvasWidth <= MAX_PREVIEW_EDGE && canvasHeight <= MAX_PREVIEW_EDGE) {
        await yieldToMain();
        return canvasToDataUrlAsync(source, 'image/png');
    }
    const scale = Math.min(MAX_PREVIEW_EDGE / canvasWidth, MAX_PREVIEW_EDGE / canvasHeight);
    const previewWidth = Math.round(canvasWidth * scale);
    const previewHeight = Math.round(canvasHeight * scale);
    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = previewWidth;
    previewCanvas.height = previewHeight;
    const previewCtx = previewCanvas.getContext('2d');
    if (!previewCtx) {
        await yieldToMain();
        return canvasToDataUrlAsync(source, 'image/png');
    }
    previewCtx.drawImage(source, 0, 0, canvasWidth, canvasHeight, 0, 0, previewWidth, previewHeight);
    await yieldToMain();
    return canvasToDataUrlAsync(previewCanvas, 'image/jpeg', 0.92);
}

function decodePuzzleImage(img: HTMLImageElement): Promise<HTMLImageElement> {
    if (typeof img.decode === 'function') {
        return img.decode().then(() => img).catch(() => img);
    }
    return Promise.resolve(img);
}

function loadPuzzleImageElement(src: string, cors: boolean): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        if (cors) img.crossOrigin = 'anonymous';
        img.onload = () => {
            void decodePuzzleImage(img).then(resolve);
        };
        img.onerror = (e) => reject(e);
        img.src = src;
    });
}

export async function loadPuzzleImage(src: string): Promise<HTMLImageElement> {
    const url = String(src || '').trim();
    if (!url) throw new Error('empty puzzle image');
    if (/^https?:/i.test(url)) {
        try {
            const res = await fetch(url, { mode: 'cors' });
            if (!res.ok) throw new Error(`puzzle image fetch ${res.status}`);
            const blob = await res.blob();
            return loadPuzzleImageElement(URL.createObjectURL(blob), false);
        } catch {
            return loadPuzzleImageElement(url, true);
        }
    }
    return loadPuzzleImageElement(url, false);
}

export async function renderPuzzleMergeDataUrls(
    images: HTMLImageElement[],
    puzzle: PreviewPuzzleSettings,
    sourceIds?: string[],
): Promise<{ fullDataUrl: string; previewDataUrl: string; width: number; height: number }> {
    const ids =
        Array.isArray(sourceIds) && sourceIds.length === images.length
            ? sourceIds
            : images.map((img) => img.src);
    const pieces = syncPuzzlePieces(puzzle.pieces, ids);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!ctx) throw new Error('canvas 2d unavailable');

    if (puzzle.layoutMode === 'horizontal' || puzzle.layoutMode === 'vertical') {
        const layout = computeConcatLayout(
            images,
            puzzle.layoutMode,
            puzzle.style.gap,
            puzzle.concatRatios,
        );
        canvas.width = layout.width;
        canvas.height = layout.height;
        paintPuzzleConcat(ctx, images, puzzle.layoutMode, puzzle.style, puzzle.concatRatios);
    } else {
        const regions = resolvePuzzleRegions(puzzle, images.length);
        const size = computePuzzleCanvasSize(
            images,
            resolvePuzzleAspect(puzzle, images[0], images.length),
        );
        canvas.width = size.width;
        canvas.height = size.height;
        paintPuzzleGrid(ctx, images, pieces, regions.slice(0, images.length), puzzle.style, size.width, size.height);
    }
    paintPuzzleWatermark(ctx, puzzle.watermark, canvas.width, canvas.height);

    const [fullDataUrl, previewDataUrl] = await Promise.all([
        canvasToDataUrlAsync(canvas, 'image/png'),
        buildPreviewDataUrl(canvas, canvas.width, canvas.height),
    ]);
    return { fullDataUrl, previewDataUrl, width: canvas.width, height: canvas.height };
}

export async function stitchPuzzleUrls(
    urls: string[],
    puzzle: PreviewPuzzleSettings,
    onProgress?: (value: number) => void,
): Promise<{ fullDataUrl: string; previewDataUrl: string; width: number; height: number }> {
    onProgress?.(12);
    await yieldToMain();
    const images = await Promise.all(urls.map((src) => loadPuzzleImage(src)));
    onProgress?.(58);
    await yieldToMain();
    const result = await renderPuzzleMergeDataUrls(images, puzzle, urls);
    onProgress?.(92);
    return result;
}
