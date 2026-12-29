import type { CanvasNode } from '../types';
import { resolveTileNodeDownload } from './tileNodeCollect';
import {
    inferTileNodeExportView,
    liftTileViewToOriginalPixels,
    paintTileRepeat,
    type TileExportView,
} from './tileNodeLogic';

let pendingTileExportView: TileExportView | null = null;

export function setPendingTileExportView(view: TileExportView | null) {
    pendingTileExportView = view;
}

export function takePendingTileExportView(): TileExportView | null {
    const view = pendingTileExportView;
    pendingTileExportView = null;
    return view;
}

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        if (/^https?:/i.test(url)) img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('tile export load failed'));
        img.src = url;
    });
}

async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
    const src = URL.createObjectURL(blob);
    try {
        return await loadImage(src);
    } finally {
        URL.revokeObjectURL(src);
    }
}

async function loadOriginalImage(url: string, assetIdHint?: string): Promise<HTMLImageElement> {
    const { parseLocalAssetIdFromUrl } = await import('./lightboxDownload');
    const assetId = assetIdHint || parseLocalAssetIdFromUrl(url) || undefined;
    if (assetId) {
        const { readLocalOriginalAssetBlob } = await import('./historyLocalAssetResolve');
        const blob = await readLocalOriginalAssetBlob(
            assetId,
            /^https?:/i.test(url) ? url : undefined,
            { allowPreviewFallback: false },
        );
        if (blob?.size) return blobToImage(blob);
    }

    const { getFullBlobForDisplayUrl } = await import('./helpers');
    const full = await getFullBlobForDisplayUrl(url, assetId);
    if (full?.size) return blobToImage(full);

    if (url.startsWith('local-asset://')) {
        throw new Error('tile export missing original asset');
    }
    return loadImage(url);
}

/** 当前视窗构图 + 原图像素铺格（预览 132px 格子只决定排版，不进成品） */
export async function exportTilePatternBlob(
    tileNode: CanvasNode,
    nodes: CanvasNode[],
    view?: TileExportView | null,
): Promise<Blob> {
    const resolved = resolveTileNodeDownload(tileNode, nodes);
    if (!resolved?.url) throw new Error('没有可导出的贴图');
    return exportTilePatternSourceBlob(resolved.url, view || takePendingTileExportView() || inferTileNodeExportView(tileNode), resolved.assetIdHint);
}

/** 工具箱与旧画布节点共享原图读取和同一套平铺导出。 */
export async function exportTilePatternSourceBlob(url: string, css: TileExportView, assetIdHint?: string): Promise<Blob> {
    const img = await loadOriginalImage(url, assetIdHint);
    const raster = liftTileViewToOriginalPixels(css, img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = raster.width;
    canvas.height = raster.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('tile export canvas failed');
    paintTileRepeat(ctx, img, raster.tileW, raster.tileH, raster.width, raster.height, raster.origin);
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('tile export blob failed'))), 'image/png');
    });
}
