/**
 * 图片优化工具 - 显示用缩略图 / 提交用原图 分离
 * 
 * 核心功能：
 * 1. 显示：使用小缩略图，节省内存
 * 2. 提交/API：始终使用原图（getBlobFromUrl）
 * 3. 仅对超过阈值的图片做缩略
 */

import { thumbnailStore, SCALE_THRESHOLD_PX, DISPLAY_THUMBNAIL_MAX } from './thumbnailStore';
import { createLogger } from './logger';
import type { CanvasNode } from '../types';

const logger = createLogger('ImageOptimizer');

function getAvailableMemoryGBForThumbnails(): number {
    try {
        const injected = (window as any).__qdmSystemMemoryGB;
        if (typeof injected === 'number' && injected > 0) return injected;
    } catch {
        /* ignore */
    }
    try {
        const deviceMemory = (navigator as any).deviceMemory;
        if (typeof deviceMemory === 'number' && deviceMemory > 0) return deviceMemory;
    } catch {
        /* ignore */
    }
    return 8;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// 图片尺寸分类
export type ImageSizeCategory = 'small' | 'medium' | 'large' | '4k' | '8k';

// 优化配置
const OPTIMIZATION_CONFIG = {
    // 尺寸阈值（字节）
    SMALL_THRESHOLD: 500 * 1024,      // 500KB
    MEDIUM_THRESHOLD: 2 * 1024 * 1024, // 2MB
    LARGE_THRESHOLD: 5 * 1024 * 1024,  // 5MB
    ULTRA_THRESHOLD: 10 * 1024 * 1024, // 10MB (4K+)
    
    // 显示用缩略图尺寸（尽量小）
    THUMBNAIL_SIZES: {
        tiny: 128,    // zoom < 0.2，列表/卡片
        small: 256,   // zoom < 0.5
        medium: 512,  // zoom < 1.0
        large: 1024,  // zoom >= 1.0
    },
    
    // 质量配置
    QUALITY: {
        tiny: 0.6,
        small: 0.7,
        medium: 0.75,
        large: 0.8,
    },
};

/**
 * 检测图片尺寸类别
 */
export function detectImageSize(dataUrl: string): ImageSizeCategory {
    const sizeBytes = dataUrl.length * 0.75; // base64 to bytes
    
    if (sizeBytes < OPTIMIZATION_CONFIG.SMALL_THRESHOLD) return 'small';
    if (sizeBytes < OPTIMIZATION_CONFIG.MEDIUM_THRESHOLD) return 'medium';
    if (sizeBytes < OPTIMIZATION_CONFIG.LARGE_THRESHOLD) return 'large';
    if (sizeBytes < OPTIMIZATION_CONFIG.ULTRA_THRESHOLD) return '4k';
    return '8k';
}

/**
 * 根据缩放级别获取推荐的缩略图尺寸（显示用，尽量小）
 */
export function getRecommendedThumbnailSize(zoom: number): number {
    if (zoom < 0.2) return OPTIMIZATION_CONFIG.THUMBNAIL_SIZES.tiny;
    if (zoom < 0.5) return OPTIMIZATION_CONFIG.THUMBNAIL_SIZES.small;
    if (zoom < 1.0) return OPTIMIZATION_CONFIG.THUMBNAIL_SIZES.medium;
    return OPTIMIZATION_CONFIG.THUMBNAIL_SIZES.large;
}

/** 判断是否应对该图片使用缩略图（仅大图才缩放） */
export function shouldUseThumbnailForDisplay(width: number, height: number, sizeBytes?: number): boolean {
    if (width > SCALE_THRESHOLD_PX || height > SCALE_THRESHOLD_PX) return true;
    if (sizeBytes != null && sizeBytes > 50 * 1024) return true;
    return false;
}

/**
 * 智能加载图片：根据缩放级别和图片大小自动选择最佳质量
 */
export async function smartLoadImage(
    nodeId: string,
    originalDataUrl: string,
    zoom: number,
    forceOriginal: boolean = false
): Promise<string> {
    // 如果强制原图或图片很小，直接返回原图
    const sizeCategory = detectImageSize(originalDataUrl);
    if (forceOriginal || sizeCategory === 'small') {
        return originalDataUrl;
    }
    
    // 根据缩放级别决定加载策略
    const recommendedSize = getRecommendedThumbnailSize(zoom);
    
    // 尝试从缓存加载缩略图
    try {
        const thumbnail = await thumbnailStore.getBestMatchThumbnail(nodeId, recommendedSize);
        if (thumbnail) {
            logger.debug(`Loaded thumbnail for ${nodeId}, size: ${recommendedSize}, zoom: ${zoom.toFixed(2)}`);
            return thumbnail;
        }
    } catch (err) {
        logger.warn('Failed to load thumbnail:', err);
    }
    
    // 如果没有缓存，返回原图（后台会生成缩略图）
    return originalDataUrl;
}

/**
 * 预加载缩略图（在空闲时间生成）
 */
export function preloadThumbnails(nodeId: string, dataUrl: string): void {
    if (!dataUrl.startsWith('data:image')) return;
    
    const sizeCategory = detectImageSize(dataUrl);
    
    // 只为大图片生成缩略图
    if (sizeCategory === 'small' || sizeCategory === '8k') return;
    
    // 使用 requestIdleCallback 在空闲时生成
    const generate = async () => {
        try {
            await thumbnailStore.storeWithThumbnails(nodeId, dataUrl);
            logger.debug(`Preloaded thumbnails for ${nodeId} (${sizeCategory})`);
        } catch (err) {
            logger.warn('Failed to preload thumbnails:', err);
        }
    };
    
    if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(() => generate(), { timeout: 3000 });
    } else {
        setTimeout(() => generate(), 1000);
    }
}

/**
 * 批量预加载缩略图（用于导入多张图片时）
 */
export async function batchPreloadThumbnails(
    items: Array<{ nodeId: string; dataUrl: string }>,
    onProgress?: (current: number, total: number) => void
): Promise<void> {
    const largeImages = items.filter(item => {
        const category = detectImageSize(item.dataUrl);
        return category !== 'small' && category !== '8k' && item.dataUrl.startsWith('data:image');
    });
    
    if (largeImages.length === 0) return;
    
    const deviceMemory = getAvailableMemoryGBForThumbnails();
    const limit = Math.max(2, Math.min(8, deviceMemory >= 16 ? 8 : deviceMemory >= 8 ? 5 : 3));
    const candidates = largeImages.slice(0, limit);

    logger.debug(`Batch preloading ${candidates.length}/${largeImages.length} thumbnails...`);

    for (let i = 0; i < candidates.length; i++) {
        const item = candidates[i];
        await thumbnailStore.storeWithThumbnails(item.nodeId, item.dataUrl)
            .catch(err => logger.warn(`Failed to generate thumbnail for ${item.nodeId}:`, err));

        if (onProgress) {
            onProgress(i + 1, candidates.length);
        }

        await sleep(120);
    }
    
    logger.debug('Batch preload completed');
}

/**
 * 获取图片的实际尺寸（像素）
 */
export async function getImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            resolve({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = () => {
            reject(new Error('Failed to load image'));
        };
        img.src = dataUrl;
    });
}

/**
 * 判断是否是4K或更高分辨率
 */
export async function is4KOrHigher(dataUrl: string): Promise<boolean> {
    try {
        const { width, height } = await getImageDimensions(dataUrl);
        const pixels = width * height;
        // 4K约为830万像素 (3840x2160)
        return pixels >= 8000000;
    } catch {
        return false;
    }
}

/** 画布媒体节点展示包边：长边统一基准（图片输入 / 紧凑绘画 / 紧凑视频回传共用） */
export const INPUT_IMAGE_NODE_DISPLAY_LONG_EDGE = 250;
export const INPUT_IMAGE_NODE_DISPLAY_MAX_LONG_EDGE = Number.POSITIVE_INFINITY;
export const INPUT_IMAGE_NODE_DISPLAY_MIN_SHORT_EDGE = 250;
/** 竖版包边最小宽度：顶栏「图标+名称 / 分辨率 / 开始生成」不裁切、不重叠 */
export const INPUT_IMAGE_NODE_DISPLAY_MIN_PORTRAIT_WIDTH = 250;

/**
 * 根据原图像素尺寸计算画布媒体节点的展示包边尺寸（保持宽高比）。
 * 图片输入、紧凑 AI 绘画、紧凑 AI 视频回传等路径应共用此函数。
 */
export function calcInputImageNodeDisplaySize(
    imageWidth: number,
    imageHeight: number,
    options?: {
        longEdge?: number;
        maxLongEdge?: number;
        minShortEdge?: number;
    }
): { width: number; height: number } {
    const longEdge = options?.longEdge ?? INPUT_IMAGE_NODE_DISPLAY_LONG_EDGE;
    const maxLongEdge = options?.maxLongEdge ?? INPUT_IMAGE_NODE_DISPLAY_MAX_LONG_EDGE;
    const minShortEdge = options?.minShortEdge ?? INPUT_IMAGE_NODE_DISPLAY_MIN_SHORT_EDGE;

    if (!Number.isFinite(imageWidth) || !Number.isFinite(imageHeight) || imageWidth <= 0 || imageHeight <= 0) {
        return { width: longEdge, height: longEdge };
    }

    const aspectRatio = imageWidth / imageHeight;
    let finalWidth: number;
    let finalHeight: number;
    if (aspectRatio >= 1) {
        finalHeight = longEdge;
        finalWidth = Math.round(longEdge * aspectRatio);
    } else {
        finalWidth = longEdge;
        finalHeight = Math.round(longEdge / aspectRatio);
    }

    const maxDim = Math.max(finalWidth, finalHeight);
    const minDim = Math.min(finalWidth, finalHeight);
    if (Number.isFinite(maxLongEdge) && maxDim > maxLongEdge) {
        const scale = maxLongEdge / maxDim;
        finalWidth = Math.round(finalWidth * scale);
        finalHeight = Math.round(finalHeight * scale);
    } else if (minDim < minShortEdge) {
        const scale = minShortEdge / minDim;
        finalWidth = Math.round(finalWidth * scale);
        finalHeight = Math.round(finalHeight * scale);
    }

    // 竖版（宽<高）：按素材比例算出的宽度过窄时，加宽包边并保持比例，避免顶栏标签被裁切
    if (aspectRatio < 1 && finalWidth < INPUT_IMAGE_NODE_DISPLAY_MIN_PORTRAIT_WIDTH) {
        const scale = INPUT_IMAGE_NODE_DISPLAY_MIN_PORTRAIT_WIDTH / finalWidth;
        finalWidth = INPUT_IMAGE_NODE_DISPLAY_MIN_PORTRAIT_WIDTH;
        finalHeight = Math.round(finalHeight * scale);
    }

    return { width: finalWidth, height: finalHeight };
}

/**
 * object-contain 时，外框比素材多出来的留白（左右或上下，取总像素）。
 * 选中描边画在外框上，留白超过约 1px 就会在画面和描边之间露出缝。
 */
export function canvasMediaFrameLetterboxPx(
    boxWidth: number,
    boxHeight: number,
    mediaWidth: number,
    mediaHeight: number,
): number {
    if (!(boxWidth > 0) || !(boxHeight > 0) || !(mediaWidth > 0) || !(mediaHeight > 0)) {
        return Number.POSITIVE_INFINITY;
    }
    const mediaAspect = mediaWidth / mediaHeight;
    const boxAspect = boxWidth / boxHeight;
    if (boxAspect >= mediaAspect) return boxWidth - boxHeight * mediaAspect;
    return boxHeight - boxWidth / mediaAspect;
}

/**
 * 外框是否已经贴住素材。
 * 与目标尺寸差在 1px 内视为已贴合；10px 内若留白不超过 1px 也不改框，避免取整来回跳。
 * 留白更大时即使绝对差不到 10px 也要收紧，否则 16:9 框装 1344×768 会在左右留缝。
 */
export function isCanvasMediaDisplayFrameSettled(
    boxWidth: number,
    boxHeight: number,
    fittedWidth: number,
    fittedHeight: number,
    mediaWidth: number,
    mediaHeight: number,
): boolean {
    const widthDiff = Math.abs(boxWidth - fittedWidth);
    const heightDiff = Math.abs(boxHeight - fittedHeight);
    if (widthDiff <= 1 && heightDiff <= 1) return true;
    if (widthDiff > 10 || heightDiff > 10) return false;
    return canvasMediaFrameLetterboxPx(boxWidth, boxHeight, mediaWidth, mediaHeight) <= 1;
}

/** 轻壳 / 拖入：按原图像素写入包边尺寸与 imageSize */
export function applyInputImageNodeDisplayFitToNodesList(
    nodes: CanvasNode[],
    nodeId: string,
    intrinsicW: number,
    intrinsicH: number,
): CanvasNode[] {
    const { width, height } = calcInputImageNodeDisplaySize(intrinsicW, intrinsicH);
    let changed = false;
    const next = nodes.map((n) => {
        if (n.id !== nodeId) return n;
        const widthDiff = Math.abs((n.width || 0) - width);
        const heightDiff = Math.abs((n.height || 0) - height);
        const sizeLabel = `${intrinsicW}×${intrinsicH}`;
        const labelSame =
            String((n.settings as Record<string, unknown> | undefined)?.imageSize || '').trim() ===
            sizeLabel;
        if (
            labelSame &&
            isCanvasMediaDisplayFrameSettled(n.width || 0, n.height || 0, width, height, intrinsicW, intrinsicH)
        ) {
            return n;
        }
        changed = true;
        return {
            ...n,
            width,
            height,
            settings: {
                ...(n.settings || {}),
                imageSize: sizeLabel,
                hasCustomSize: undefined,
            },
        };
    });
    return changed ? next : nodes;
}

/**
 * @deprecated 使用 calcInputImageNodeDisplaySize
 */
export function calculateNodeSize(
    imageWidth: number,
    imageHeight: number,
    targetSize: number = INPUT_IMAGE_NODE_DISPLAY_LONG_EDGE,
    maxSize: number = INPUT_IMAGE_NODE_DISPLAY_MAX_LONG_EDGE,
    minSize: number = INPUT_IMAGE_NODE_DISPLAY_MIN_SHORT_EDGE
): { width: number; height: number } {
    return calcInputImageNodeDisplaySize(imageWidth, imageHeight, {
        longEdge: targetSize,
        maxLongEdge: maxSize,
        minShortEdge: minSize,
    });
}
