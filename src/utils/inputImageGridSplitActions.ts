import type React from 'react';
import type { CanvasNode } from '../types';
import { splitImageByRegions, type CropRect } from './helpers';
import { computeGridSplitRectsRegular, gridSplitRectsToCropRects } from './gridSplitUtils';
import {
    createPlaceholderInputImageNodesForCropSplits,
    fillInputImageNodesFromCropSplits,
    resolveInputImageNodeContentForCrop,
    type CropSplitPersistedImage,
} from './globalOssMaterial';
import { tryCropRegionsViaLocalNative, tryCropRegionsNativeForOssUpload } from './localNativeImageCrop';

function getBaseNameForSplit(sourceNode?: CanvasNode | null): string {
    let base = sourceNode?.nodeName?.trim();
    if (!base || base === '未命名节点') {
        const prompt = sourceNode?.prompt && typeof sourceNode.prompt === 'string' ? sourceNode.prompt : '';
        base = prompt.replace(/\.[^/.]+$/, '').trim();
    }
    return base || '图片';
}

/** 让出主线程两帧，确保占位节点先完成绘制再开始重切图 */
function yieldForPlaceholderPaint(): Promise<void> {
    return new Promise((resolve) => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
        });
    });
}

/** 优先本机 ffmpeg/Rust 切图；本地缓存落盘，OSS 切完再上传；失败再 Canvas */
async function cropRegionsForSplitNodes(options: {
    splitUrl: string;
    sourceNode: CanvasNode;
    regions: CropRect[];
    idPrefix: string;
}): Promise<{
    images: { url: string; width: number; height: number }[];
    preparedLocal: CropSplitPersistedImage[] | null;
}> {
    // 全局 OSS：本机临时目录切图 → blob，再由 fill 里 uploadGlobalMaterialImage
    try {
        const { isGlobalOssUploadEnabled } = await import('./globalOssMaterial');
        if (isGlobalOssUploadEnabled()) {
            const ossNative = await tryCropRegionsNativeForOssUpload({
                imageUrl: options.splitUrl,
                regions: options.regions,
                sourceNode: options.sourceNode,
                preferFfmpeg: true,
            });
            if (ossNative?.images?.length) {
                return { images: ossNative.images, preparedLocal: null };
            }
        }
    } catch (e) {
        console.warn('[grid split] OSS native crop 跳过:', e);
    }

    const native = await tryCropRegionsViaLocalNative({
        imageUrl: options.splitUrl,
        regions: options.regions,
        sourceNode: options.sourceNode,
        preferFfmpeg: true,
        idPrefix: options.idPrefix,
    });
    if (native?.images?.length) {
        return { images: native.images, preparedLocal: native.preparedLocal };
    }
    const croppedImages = await splitImageByRegions(options.splitUrl, options.regions);
    return { images: croppedImages, preparedLocal: null };
}

export async function resolveGridSplitSourceUrl(
    sourceNode: CanvasNode,
    fallbackUrl: string,
    nodes: CanvasNode[],
): Promise<string> {
    const live = nodes.find((n) => n.id === sourceNode.id) ?? sourceNode;
    if (live.type === 'input-image') {
        const resolved = await resolveInputImageNodeContentForCrop(live);
        if (resolved) return resolved;
    }
    if (live.type === 'gen-image') {
        try {
            const { resolveGenMediaToolOriginalUrl } = await import(
                '../components/nodes/genImageVideo/resolveGenMediaToolOriginalUrl'
            );
            const resolved = await resolveGenMediaToolOriginalUrl(live, fallbackUrl);
            const url = String(resolved.url || '').trim();
            if (url && !/\/thumbnails\//i.test(url)) return url;
            if (url) return url;
        } catch {
            /* fall through */
        }
    }
    return fallbackUrl;
}

export async function executeGridSplitToNodes(options: {
    imageUrl: string;
    sourceNode: CanvasNode;
    regions: CropRect[];
    nodes: CanvasNode[];
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    /** 保持原始宫格的列数；未传时兼容旧逻辑，按数量推导近似方阵。 */
    outputColumns?: number;
}): Promise<void> {
    const { imageUrl, sourceNode, regions, nodes, setNodes, generateId, outputColumns } = options;
    if (!regions.length) return;

    const splitUrl = await resolveGridSplitSourceUrl(sourceNode, imageUrl, nodes);
    await createGridSplitNodes({
        splitUrl,
        sourceNode,
        regions,
        setNodes,
        generateId,
        outputColumns,
    });
}

async function createGridSplitNodes(options: {
    splitUrl: string;
    sourceNode: CanvasNode;
    regions: CropRect[];
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    outputColumns?: number;
}): Promise<void> {
    const { splitUrl, sourceNode, regions, setNodes, generateId, outputColumns } = options;
    if (!regions.length) return;

    const count = regions.length;
    const cols = Math.max(1, Math.min(count, Math.round(outputColumns || Math.ceil(Math.sqrt(count)))));
    const { calcInputImageNodeDisplaySize } = await import('./imageOptimizer');
    const firstFrame = calcInputImageNodeDisplaySize(regions[0].w, regions[0].h);
    const gap = 24;
    const baseName = getBaseNameForSplit(sourceNode);

    // 1) 立刻落空白占位卡片，感知「秒出」
    const placeholders = await createPlaceholderInputImageNodesForCropSplits(
        regions.map((r) => ({ width: r.w, height: r.h })),
        {
            originX: sourceNode.x + sourceNode.width + 24,
            originY: sourceNode.y,
            cols,
            nodeWidth: firstFrame.width,
            nodeHeight: firstFrame.height,
            spacingW: firstFrame.width + gap,
            spacingH: firstFrame.height + gap,
            baseName,
        },
        generateId,
    );
    setNodes((prev) => [...prev, ...placeholders]);
    await yieldForPlaceholderPaint();

    const placeholderIds = placeholders.map((n) => n.id);
    try {
        // 2) 切图 → 逐张填入占位节点（本地缓存优先 C:\ffmpeg / Rust）
        const { images, preparedLocal } = await cropRegionsForSplitNodes({
            splitUrl,
            sourceNode,
            regions,
            idPrefix: `grid_${Date.now().toString(36)}`,
        });
        if (!images.length) {
            throw new Error('未能生成切片');
        }
        await fillInputImageNodesFromCropSplits(
            placeholderIds,
            images,
            setNodes,
            baseName,
            preparedLocal,
        );
    } catch (error) {
        const idSet = new Set(placeholderIds);
        setNodes((prev) => prev.filter((n) => !idSet.has(n.id)));
        throw error;
    }
}

async function getImageNaturalSize(imageUrl: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const timeout = window.setTimeout(() => reject(new Error('读取图片尺寸超时')), 30000);
        img.onload = () => {
            window.clearTimeout(timeout);
            const width = img.naturalWidth || img.width;
            const height = img.naturalHeight || img.height;
            if (width > 0 && height > 0) resolve({ width, height });
            else reject(new Error('无法读取图片尺寸'));
        };
        img.onerror = () => {
            window.clearTimeout(timeout);
            reject(new Error('图片加载失败'));
        };
        img.src = imageUrl;
    });
}

/** qiaodomayi 风格快速切分：跳过编辑弹窗，按所选行列直接生成画布节点。 */
export async function executeQuickGridSplitToNodes(options: {
    imageUrl: string;
    sourceNode: CanvasNode;
    rows: number;
    columns: number;
    nodes: CanvasNode[];
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId: () => string;
    naturalSize?: { width: number; height: number } | null;
}): Promise<number> {
    const {
        imageUrl,
        sourceNode,
        nodes,
        setNodes,
        generateId,
        naturalSize,
    } = options;
    const rows = Math.max(1, Math.min(9, Math.round(options.rows)));
    const columns = Math.max(1, Math.min(9, Math.round(options.columns)));
    const splitUrl = await resolveGridSplitSourceUrl(sourceNode, imageUrl, nodes);
    if (!splitUrl) throw new Error('无法解析图片地址');

    const size =
        naturalSize && naturalSize.width > 0 && naturalSize.height > 0
            ? naturalSize
            : await getImageNaturalSize(splitUrl);
    const regions = gridSplitRectsToCropRects(
        computeGridSplitRectsRegular(size.width, size.height, rows - 1, columns - 1, 0),
    );
    await createGridSplitNodes({
        splitUrl,
        sourceNode,
        regions,
        setNodes,
        generateId,
        outputColumns: columns,
    });
    return regions.length;
}

/** 自由裁切：按用户框选区域顺序生成多张图片输入节点 */
export async function executeFreeSplitToNodes(options: {
    imageUrl: string;
    sourceNode: CanvasNode;
    regions: CropRect[];
    nodes: CanvasNode[];
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    generateId: () => string;
}): Promise<void> {
    const { imageUrl, sourceNode, regions, nodes, setNodes, generateId } = options;
    if (!regions.length) return;

    const splitUrl = await resolveGridSplitSourceUrl(sourceNode, imageUrl, nodes);
    const count = regions.length;
    const cols = Math.ceil(Math.sqrt(count));
    const nodeSize = count <= 4 ? 260 : count <= 9 ? 240 : count <= 16 ? 200 : 160;
    const spacing = count <= 4 ? 20 : count <= 9 ? 60 : count <= 16 ? 50 : 40;
    const baseName = getBaseNameForSplit(sourceNode);
    const originX = sourceNode.x + sourceNode.width + 20;
    const originY = sourceNode.y;

    const placeholders = await createPlaceholderInputImageNodesForCropSplits(
        regions.map((r) => ({ width: r.w, height: r.h })),
        {
            originX,
            originY,
            cols,
            nodeWidth: nodeSize,
            nodeHeight: nodeSize,
            spacingW: nodeSize + spacing,
            spacingH: nodeSize + spacing,
            baseName,
        },
        generateId,
    );
    setNodes((prev) => [...prev, ...placeholders]);
    await yieldForPlaceholderPaint();

    const placeholderIds = placeholders.map((n) => n.id);
    try {
        const { images, preparedLocal } = await cropRegionsForSplitNodes({
            splitUrl,
            sourceNode,
            regions,
            idPrefix: `free_${Date.now().toString(36)}`,
        });
        if (!images.length) {
            throw new Error('未能生成切片');
        }
        await fillInputImageNodesFromCropSplits(
            placeholderIds,
            images,
            setNodes,
            baseName,
            preparedLocal,
        );
    } catch (error) {
        const idSet = new Set(placeholderIds);
        setNodes((prev) => prev.filter((n) => !idSet.has(n.id)));
        throw error;
    }
}
