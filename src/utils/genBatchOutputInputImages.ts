import type React from 'react';
import type { CanvasNode, HistoryItem } from '../types';
import { createNode } from './nodeFactory';
import {
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY,
    HISTORY_SOURCE_TASK_ID_SETTING_KEY,
    buildUrlOnlyNodePatch,
    ensureHistoryOssListDisplayUrl,
    hasOssServerThumbProcess,
    isGlobalOssUploadEnabled,
    isOssPublicHttpUrl,
    resolveGenImageUrlsViaGlobalOss,
} from './globalOssMaterial';
import { yieldToMain } from './yieldToMain';
import { bindGenerationMediaCanvasWrites } from '../app/generation/generationNodeWriteTypes';
import {
    downloadUrlToLocal,
    getImageDimensionsFromBlob,
    registerDisplayUrlAssetId,
    resizeBlobForDisplay,
    split2x2Image,
    PREVIEW_CALLBACK_MAX_DIM,
    PREVIEW_CALLBACK_QUALITY,
} from './helpers';
import { LOCAL_CACHE_ASSET_SETTING_KEY } from './historyLocalAssetResolve';
import { calcInputImageNodeDisplaySize } from './imageOptimizer';
import {
    isCompactGenerationWidgetNode,
    mergeCompactGenResultHistory,
} from './compactGenVersions';
import { resolveJimengCliMediaUrl } from './jimengCliUrl';
import { stripOssImageProcessParams } from './ossThumbLodUrl';
import {
    getMediaHostingProvider,
    loadMediaHostingOssConfig,
} from './mediaHostingOss';

/** 绘画节点批量回传：右侧 output 图片输入节点 id 列表（与 batch 槽位索引对齐） */
export const GEN_BATCH_OUTPUT_INPUT_IMAGE_IDS_KEY = '_batchOutputInputImageIds';

export type GenBatchOutputSlot = {
    /** 生图原始 URL（blob / data / https 原图链，非缩略图） */
    originalUrl: string;
    remoteUrl?: string;
    assetId?: string;
    /** 上传时已测得的原图像素（避免再对 images/ 裸链 probe 解码卡顿） */
    imageWidth?: number;
    imageHeight?: number;
};

const OUTPUT_INPUT_IMAGE_STALE_KEYS = [
    '_blobUrl',
    '_assetId',
    '_contentAssetId',
    '_localCacheAssetId',
    '_selectedImageAssetId',
    '_compactOriginalRelPath',
    '_projectFullAssetKey',
    '_projectId',
    '_globalOssUrlOnly',
    'originalUrl',
    'imageSize',
    'hasCustomSize',
    'dimensions',
    'disableThumbnailCreationOnImport',
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY,
] as const;

/** 2 张竖排；4 张 2×2；9 张 3×3 */
export function resolveGenBatchOutputGridCols(imageCount: number): number {
    if (imageCount <= 1) return 1;
    if (imageCount <= 2) return 1;
    if (imageCount <= 4) return 2;
    return 3;
}

export function shouldUseGenBatchOutputInputImageNodes(node: CanvasNode): boolean {
    // 其他模型多结果统一保存在绘画节点 generationVersions / 画廊中，不再自动铺右侧 input-image。
    // MJ 2×2 切图走 shouldUseMjSplitSideOutput。
    void node;
    return false;
}

/**
 * MJ API 回传后是否自动 2×2 切宫格。
 * false：画布 / 生产历史按整图（四宫格合成图）单张展示，用户通过右键「2x2 四图裁切」手动切。
 */
export const MJ_AUTO_SPLIT_GRID_ON_RETURN = false;

/**
 * Comfly / 第三方 MJ 曾在紧凑绘画节点右侧铺 4 张 input-image。
 * 现已关闭自动切图，不再铺外侧节点；手动裁切仍走 Preview / History 右键现有逻辑。
 */
export function shouldUseMjSplitSideOutput(node: CanvasNode): boolean {
    if (!MJ_AUTO_SPLIT_GRID_ON_RETURN) return false;
    if (!isCompactGenerationWidgetNode(node) || node.type !== 'gen-image') return false;
    return true;
}

/** 删除归属本绘画节点的外侧 output Image（切单节点画廊时清掉历史残留） */
export function removeOwnedGenBatchOutputInputImageNodes(
    sourceNode: CanvasNode,
    nodes: CanvasNode[],
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>,
    updateNode: (id: string, updates: Partial<CanvasNode>) => void,
): string[] {
    const ids = new Set<string>();
    for (const n of nodes) {
        if (n.type === 'input-image' && isBatchOutputNodeOwnedBy(n, sourceNode.id)) {
            ids.add(n.id);
        }
    }
    for (const id of getGenBatchOutputInputImageIds(sourceNode, nodes)) {
        if (id) ids.add(id);
    }
    if (ids.size === 0) {
        const st = { ...(sourceNode.settings as Record<string, unknown>) };
        if (GEN_BATCH_OUTPUT_INPUT_IMAGE_IDS_KEY in st) {
            delete st[GEN_BATCH_OUTPUT_INPUT_IMAGE_IDS_KEY];
            updateNode(sourceNode.id, { settings: st });
        }
        return [];
    }

    const removed = [...ids];
    for (const id of removed) {
        const hit = nodes.find((n) => n.id === id);
        if (!hit) continue;
        revokeBlobUrl(hit.content);
        revokeBlobUrl((hit.settings as Record<string, unknown> | undefined)?._blobUrl);
    }

    setNodes((prev) => prev.filter((n) => !ids.has(n.id)));
    const st = { ...(sourceNode.settings as Record<string, unknown>) };
    delete st[GEN_BATCH_OUTPUT_INPUT_IMAGE_IDS_KEY];
    updateNode(sourceNode.id, { settings: st });
    return removed;
}

export function getGenBatchOutputInputImageIds(node: CanvasNode, allNodes?: CanvasNode[]): string[] {
    const raw = (node.settings as Record<string, unknown> | undefined)?.[
        GEN_BATCH_OUTPUT_INPUT_IMAGE_IDS_KEY
    ];
    if (!Array.isArray(raw)) return [];
    const ids = raw.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
    if (!allNodes?.length) return ids;
    return ids.filter((id) => {
        const hit = allNodes.find((n) => n.id === id);
        if (!hit) return true;
        return isBatchOutputNodeOwnedBy(hit, node.id);
    });
}

/** output 图片输入节点是否归属指定紧凑绘画节点 */
export function isBatchOutputNodeOwnedBy(node: CanvasNode, sourceNodeId: string): boolean {
    if (node.type !== 'input-image') return false;
    const owner = (node.settings as Record<string, unknown> | undefined)?._genBatchOutputSourceId;
    if (typeof owner !== 'string' || !owner.trim()) return false;
    return owner === sourceNodeId;
}

function resolveOwnedBatchOutputNodeId(
    sourceNodeId: string,
    slotIndex: number,
    recordedIds: string[],
    allNodes: CanvasNode[],
    generateId: () => string,
): string {
    const candidate = recordedIds[slotIndex];
    if (candidate) {
        const hit = allNodes.find((n) => n.id === candidate);
        if (hit && isBatchOutputNodeOwnedBy(hit, sourceNodeId)) return candidate;
    }
    return generateId();
}

function revokeBlobUrl(url: unknown): void {
    if (typeof url !== 'string' || !url.startsWith('blob:')) return;
    try {
        URL.revokeObjectURL(url);
    } catch {
        /* ignore */
    }
}

/** 再次生成：清空右侧 output 图片输入节点媒体（与绘画节点覆盖逻辑一致） */
export function buildGenBatchOutputInputImageClearPatch(node: CanvasNode): Partial<CanvasNode> {
    const st = { ...(node.settings || {}) } as Record<string, unknown>;
    revokeBlobUrl(st._blobUrl);
    revokeBlobUrl(node.content);
    for (const key of OUTPUT_INPUT_IMAGE_STALE_KEYS) {
        delete st[key];
    }
    return {
        content: '',
        _contentAssetId: undefined,
        errorMsg: undefined,
        settings: st,
    };
}

/** 开跑前清空源节点记录的 output 图片输入节点（仅清空归属本节点的） */
export function clearGenBatchOutputInputImageNodes(
    sourceNode: CanvasNode,
    nodes: CanvasNode[],
    updateNode: (id: string, updates: Partial<CanvasNode>) => void,
): void {
    const ids = getGenBatchOutputInputImageIds(sourceNode, nodes);
    if (ids.length === 0) return;
    for (const id of ids) {
        const target = nodes.find((n) => n.id === id);
        if (!target || target.type !== 'input-image') continue;
        if (!isBatchOutputNodeOwnedBy(target, sourceNode.id)) continue;
        updateNode(id, buildGenBatchOutputInputImageClearPatch(target));
    }
}

type PreparedBatchOutputSlot = {
    content: string;
    frameWidth: number;
    frameHeight: number;
    pixelWidth: number;
    pixelHeight: number;
    contentAssetId?: string;
    settingsExtras: Record<string, unknown>;
    /** 本地磁盘文件名（灯箱 / prompt，避免 blob UUID） */
    diskFileName?: string;
};

async function resolveOriginalBlob(
    originalUrl: string,
    remoteUrl: string | undefined,
    assetId: string | undefined,
): Promise<Blob | null> {
    const candidates = [remoteUrl, originalUrl]
        .map((u) => (typeof u === 'string' ? resolveJimengCliMediaUrl(u.trim()) : ''))
        .filter((u): u is string => u.length > 0);
    const { assetStore } = await import('./assetStore');
    await assetStore.init();

    if (assetId) {
        try {
            const cached = await assetStore.getAssetBlob(assetId);
            if (cached?.size) return cached;
        } catch {
            /* try download */
        }
        for (const url of candidates) {
            if (!/^https?:\/\//i.test(url)) continue;
            try {
                const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
                if (isTauriAssetProtocolUrl(url)) continue;
                await downloadUrlToLocal(url, assetId);
                const blob = await assetStore.getAssetBlob(assetId);
                if (blob?.size) return blob;
            } catch {
                /* next */
            }
        }
    }

    for (const url of candidates) {
        if (url.startsWith('blob:') || url.startsWith('data:')) {
            try {
                const resp = await fetch(url);
                const blob = await resp.blob();
                if (blob.size) return blob;
            } catch {
                /* next */
            }
            continue;
        }
        if (/^https?:\/\//i.test(url)) {
            try {
                const { isTauriAssetProtocolUrl } = await import('./canvasStorageMode');
                if (isTauriAssetProtocolUrl(url)) continue;
                const { downloadWithFallback } = await import('./tauriDownloader');
                // MJ 多图侧输出：勿把整图 Blob 留在 session cache
                const blob = await downloadWithFallback(url, 120000, { cacheResult: false });
                if (blob?.size) return blob;
            } catch {
                try {
                    const resp = await fetch(url);
                    if (resp.ok) {
                        const blob = await resp.blob();
                        if (blob.size) return blob;
                    }
                } catch {
                    /* next */
                }
            }
        }
    }
    return null;
}

/** 画布展示缩略图 + assetStore 原图，顶栏 imageSize 为真实像素 */
async function prepareBatchOutputInputImageSlot(
    slot: GenBatchOutputSlot,
    index: number,
): Promise<PreparedBatchOutputSlot | null> {
    const originalUrl = String(slot.originalUrl || '').trim();
    const remoteUrl = String(slot.remoteUrl || '').trim() || undefined;
    const assetId = typeof slot.assetId === 'string' ? slot.assetId.trim() : '';
    if (!originalUrl && !remoteUrl) return null;

    const sourceForOriginal = remoteUrl || originalUrl;

    if (isGlobalOssUploadEnabled() && remoteUrl && isOssPublicHttpUrl(remoteUrl)) {
        // 禁止对裸 images/ probe/download：5888 级原图进 <img> 解码会卡主线程数秒
        let pixelWidth = Number(slot.imageWidth) > 0 ? Math.floor(Number(slot.imageWidth)) : 0;
        let pixelHeight = Number(slot.imageHeight) > 0 ? Math.floor(Number(slot.imageHeight)) : 0;

        // content 优先真实 thumbnails/；其次已带 resize 的轻量链；绝不把裸 images/ 挂到节点上
        const thumbDisplay = (() => {
            if (/\/thumbnails\//i.test(originalUrl) && isOssPublicHttpUrl(originalUrl)) {
                return originalUrl;
            }
            if (hasOssServerThumbProcess(originalUrl) && isOssPublicHttpUrl(originalUrl)) {
                return originalUrl;
            }
            if (/\/thumbnails\//i.test(remoteUrl)) return '';
            const soft = ensureHistoryOssListDisplayUrl(remoteUrl);
            // 七牛大图 imageView2 常 400 → download_file 双次重试卡顿；宁可不挂软链
            if (
                soft &&
                /imageView2/i.test(soft) &&
                getMediaHostingProvider(loadMediaHostingOssConfig()) === 'qiniu'
            ) {
                return '';
            }
            return soft;
        })();

        // 尺寸只用上传阶段带回的原图像素；缺省用默认框，避免回传瞬间再发 HEAD/解码
        const displayForNode =
            thumbDisplay ||
            (getMediaHostingProvider(loadMediaHostingOssConfig()) === 'qiniu'
                ? ''
                : ensureHistoryOssListDisplayUrl(remoteUrl));
        const ossPatch = buildUrlOnlyNodePatch({
            remoteUrl,
            displayUrl: displayForNode,
            mediaType: 'image',
            imageWidth: pixelWidth > 0 ? pixelWidth : undefined,
            imageHeight: pixelHeight > 0 ? pixelHeight : undefined,
        });
        const content =
            (typeof ossPatch.content === 'string' && ossPatch.content.trim()) || displayForNode;
        const frame =
            pixelWidth > 0 && pixelHeight > 0
                ? calcInputImageNodeDisplaySize(pixelWidth, pixelHeight)
                : calcInputImageNodeDisplaySize(280, 280);
        return {
            content,
            frameWidth: frame.width,
            frameHeight: frame.height,
            pixelWidth: pixelWidth || frame.width,
            pixelHeight: pixelHeight || frame.height,
            settingsExtras: {
                ...(ossPatch.settings as Record<string, unknown>),
                hasCustomSize: true,
                imageSize:
                    pixelWidth > 0 && pixelHeight > 0
                        ? `${pixelWidth}×${pixelHeight}`
                        : undefined,
                dimensions:
                    pixelWidth > 0 && pixelHeight > 0 ? { w: pixelWidth, h: pixelHeight } : undefined,
                _genBatchOutputSlot: index,
            },
        };
    }

    // 本地缓存：磁盘原图 + preview convertFileSrc；禁止 content 挂 blob:（灯箱会显示 UUID「blob」而非本地文件名）
    try {
        const { isCanvasLocalCacheMode, isTauriLocalPreviewDisplayUrl } = await import(
            './canvasStorageMode'
        );
        if (isCanvasLocalCacheMode()) {
            const resolvedAssetId = assetId || `gen_batch_out_${Date.now()}_${index}`;
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            await localCacheManager.ensureRestored();

            let measuredW = 0;
            let measuredH = 0;
            let sourceBlob: Blob | null = null;

            if (originalUrl.startsWith('blob:') || originalUrl.startsWith('data:')) {
                try {
                    const resp = await fetch(originalUrl);
                    sourceBlob = await resp.blob();
                } catch {
                    sourceBlob = null;
                }
            }

            if (sourceBlob?.size) {
                try {
                    const dims = await getImageDimensionsFromBlob(sourceBlob);
                    measuredW = dims.width;
                    measuredH = dims.height;
                } catch {
                    /* ignore */
                }
                if (!localCacheManager.hasAsset(resolvedAssetId)) {
                    const { assetStore } = await import('./assetStore');
                    await assetStore.init();
                    await assetStore.saveBlobAsset(resolvedAssetId, sourceBlob, originalUrl);
                }
            } else if (
                !localCacheManager.hasAsset(resolvedAssetId) &&
                (remoteUrl || originalUrl) &&
                !isTauriLocalPreviewDisplayUrl(originalUrl)
            ) {
                const fetched = await resolveOriginalBlob(originalUrl, remoteUrl, resolvedAssetId);
                if (fetched?.size) {
                    sourceBlob = fetched;
                    try {
                        const dims = await getImageDimensionsFromBlob(fetched);
                        measuredW = dims.width;
                        measuredH = dims.height;
                    } catch {
                        /* ignore */
                    }
                    const { assetStore } = await import('./assetStore');
                    await assetStore.init();
                    await assetStore.saveBlobAsset(resolvedAssetId, fetched, sourceForOriginal);
                }
            }

            const { ensureLocalPreviewDisplayUrl } = await import('./historyLocalAssetResolve');
            const previewUrl =
                (isTauriLocalPreviewDisplayUrl(originalUrl) ? originalUrl : '') ||
                (await ensureLocalPreviewDisplayUrl(resolvedAssetId, {
                    maxDim: PREVIEW_CALLBACK_MAX_DIM,
                })) ||
                '';

            if (previewUrl) {
                let pixelWidth = measuredW;
                let pixelHeight = measuredH;
                if (pixelWidth <= 0 || pixelHeight <= 0) {
                    // 已知 MJ 2×2 切片常见比例；勿默认正方形以免包边错误
                    pixelWidth = 1456;
                    pixelHeight = 816;
                }
                const meta = localCacheManager.getAssetManifestMeta(resolvedAssetId);
                const diskFileName =
                    (meta?.fileName || '').replace(/^.*[/\\]/, '').trim() ||
                    `${resolvedAssetId}.png`;
                const frame = calcInputImageNodeDisplaySize(pixelWidth, pixelHeight);
                registerDisplayUrlAssetId(previewUrl, resolvedAssetId);
                return {
                    content: previewUrl,
                    frameWidth: frame.width,
                    frameHeight: frame.height,
                    pixelWidth,
                    pixelHeight,
                    contentAssetId: resolvedAssetId,
                    settingsExtras: {
                        _assetId: resolvedAssetId,
                        _contentAssetId: resolvedAssetId,
                        [LOCAL_CACHE_ASSET_SETTING_KEY]: resolvedAssetId,
                        _canvasDisplayPreviewUrl: previewUrl,
                        hasCustomSize: true,
                        imageSize: `${pixelWidth}×${pixelHeight}`,
                        dimensions: { w: pixelWidth, h: pixelHeight },
                        mediaType: 'image',
                        // 与本机拖入一致：prompt 作文件名，灯箱不再显示 blob UUID
                        _originalSize: meta?.size || sourceBlob?.size || undefined,
                        _genBatchOutputSlot: index,
                        disableThumbnailCreationOnImport: true,
                        _localDiskFileName: diskFileName,
                    },
                    // 透传给 createNode 的 nodeName 之外：由 sync 写入 prompt
                    diskFileName,
                };
            }
        }
    } catch {
        /* fall through */
    }

    const originalBlob = await resolveOriginalBlob(originalUrl, remoteUrl, assetId || undefined);
    if (!originalBlob?.size) return null;

    const resolvedAssetId = assetId || `gen_batch_out_${Date.now()}_${index}`;
    const { assetStore } = await import('./assetStore');
    await assetStore.init();
    await assetStore.saveBlobAsset(resolvedAssetId, originalBlob, sourceForOriginal);

    let pixelWidth = 0;
    let pixelHeight = 0;
    try {
        const dims = await getImageDimensionsFromBlob(originalBlob);
        pixelWidth = dims.width;
        pixelHeight = dims.height;
    } catch {
        pixelWidth = 1456;
        pixelHeight = 816;
    }

    // 本地模式：即便 preview 失败也尽量用 convertFileSrc preview；禁止 blob content
    try {
        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
        if (isCanvasLocalCacheMode()) {
            const { ensureLocalPreviewDisplayUrl } = await import('./historyLocalAssetResolve');
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            const previewUrl = await ensureLocalPreviewDisplayUrl(resolvedAssetId, {
                maxDim: PREVIEW_CALLBACK_MAX_DIM,
            });
            if (previewUrl) {
                const meta = localCacheManager.getAssetManifestMeta(resolvedAssetId);
                const diskFileName =
                    (meta?.fileName || '').replace(/^.*[/\\]/, '').trim() ||
                    `${resolvedAssetId}.png`;
                const frame = calcInputImageNodeDisplaySize(pixelWidth, pixelHeight);
                registerDisplayUrlAssetId(previewUrl, resolvedAssetId);
                return {
                    content: previewUrl,
                    frameWidth: frame.width,
                    frameHeight: frame.height,
                    pixelWidth,
                    pixelHeight,
                    contentAssetId: resolvedAssetId,
                    settingsExtras: {
                        _assetId: resolvedAssetId,
                        _contentAssetId: resolvedAssetId,
                        [LOCAL_CACHE_ASSET_SETTING_KEY]: resolvedAssetId,
                        _canvasDisplayPreviewUrl: previewUrl,
                        hasCustomSize: true,
                        imageSize: `${pixelWidth}×${pixelHeight}`,
                        dimensions: { w: pixelWidth, h: pixelHeight },
                        mediaType: 'image',
                        _originalSize: originalBlob.size,
                        _genBatchOutputSlot: index,
                        disableThumbnailCreationOnImport: true,
                        _localDiskFileName: diskFileName,
                    },
                    diskFileName,
                };
            }
        }
    } catch {
        /* OSS / 非本地：允许 blob 展示 */
    }

    const displayBlob = await resizeBlobForDisplay(
        originalBlob,
        PREVIEW_CALLBACK_MAX_DIM,
        PREVIEW_CALLBACK_QUALITY,
    );
    const displayUrl = URL.createObjectURL(displayBlob);
    registerDisplayUrlAssetId(displayUrl, resolvedAssetId);

    const frame = calcInputImageNodeDisplaySize(pixelWidth, pixelHeight);
    return {
        content: displayUrl,
        frameWidth: frame.width,
        frameHeight: frame.height,
        pixelWidth,
        pixelHeight,
        contentAssetId: resolvedAssetId,
        settingsExtras: {
            _assetId: resolvedAssetId,
            _contentAssetId: resolvedAssetId,
            [LOCAL_CACHE_ASSET_SETTING_KEY]: resolvedAssetId,
            hasCustomSize: true,
            imageSize: `${pixelWidth}×${pixelHeight}`,
            dimensions: { w: pixelWidth, h: pixelHeight },
            ...(remoteUrl && /^https?:\/\//i.test(remoteUrl)
                ? { originalUrl: remoteUrl }
                : assetId || !originalUrl.startsWith('blob:')
                  ? {}
                  : { originalUrl: sourceForOriginal }),
            _genBatchOutputSlot: index,
            disableThumbnailCreationOnImport: true,
        },
    };
}

type OutputSlotLayout = {
    x: number;
    y: number;
    width: number;
    height: number;
};

function resolveBatchOutputAppendOrigin(
    sourceNode: CanvasNode,
    existingOwnedNodes: CanvasNode[],
): { originX: number; originY: number; appendToExistingGrid: boolean } {
    const sideGap = 48;
    if (existingOwnedNodes.length === 0) {
        return {
            originX: sourceNode.x + sourceNode.width + sideGap,
            originY: sourceNode.y,
            appendToExistingGrid: false,
        };
    }
    const rightmost = Math.max(...existingOwnedNodes.map((n) => n.x + n.width));
    const minY = Math.min(...existingOwnedNodes.map((n) => n.y));
    return {
        originX: rightmost + sideGap,
        originY: minY,
        appendToExistingGrid: true,
    };
}

function computeOutputSlotLayouts(
    sourceNode: CanvasNode,
    frames: { width: number; height: number }[],
    origin?: { originX: number; originY: number; appendToExistingGrid?: boolean },
): OutputSlotLayout[] {
    const count = frames.length;
    const cols = resolveGenBatchOutputGridCols(count);
    const rows = Math.ceil(count / cols);
    const gap = 20;
    const originX = origin?.originX ?? sourceNode.x + sourceNode.width + 48;
    const baseOriginY = origin?.originY ?? sourceNode.y;

    const colWidths: number[] = Array.from({ length: cols }, () => 0);
    const rowHeights: number[] = Array.from({ length: rows }, () => 0);
    for (let i = 0; i < count; i++) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        colWidths[col] = Math.max(colWidths[col], frames[i].width);
        rowHeights[row] = Math.max(rowHeights[row], frames[i].height);
    }

    const colOffsets: number[] = [];
    let accX = originX;
    for (let c = 0; c < cols; c++) {
        colOffsets[c] = accX;
        accX += colWidths[c] + gap;
    }
    const rowOffsets: number[] = [];
    let accY = baseOriginY;
    for (let r = 0; r < rows; r++) {
        rowOffsets[r] = accY;
        accY += rowHeights[r] + gap;
    }
    const gridHeight = rowHeights.reduce((a, b) => a + b, 0) + gap * Math.max(0, rows - 1);
    const yShift = origin?.appendToExistingGrid
        ? 0
        : Math.max(0, (sourceNode.height - gridHeight) / 2);
    for (let r = 0; r < rows; r++) {
        rowOffsets[r] += yShift;
    }

    return frames.map((frame, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        return {
            x: colOffsets[col],
            y: rowOffsets[row],
            width: frame.width,
            height: frame.height,
        };
    });
}

function buildOutputInputImageNodeName(sourceNode: CanvasNode, index: number): string {
    const base = sourceNode.nodeName?.trim() || '生成图片';
    return `${base}_${index + 1}`;
}

/**
 * 批量回传：在紧凑绘画节点右侧（或已有 output 右侧）追加图片输入节点展示成片（不占用绘画节点预览区）。
 */
export async function syncGenBatchOutputInputImageNodes(params: {
    sourceNode: CanvasNode;
    slots: GenBatchOutputSlot[];
    nodes: CanvasNode[];
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    generateId: () => string;
    /** 关联生成历史 taskId，供灯箱从上传节点回填 images/ */
    historyTaskId?: string;
}): Promise<string[]> {
    const { sourceNode, slots, setNodes, updateNode, generateId } = params;
    const historyTaskId = String(params.historyTaskId || '').trim();

    // 串行预备 + 槽间让出主线程：避免 OSS 回传瞬间连续 setState/解码卡死 UI
    const prepared: PreparedBatchOutputSlot[] = [];
    for (let i = 0; i < slots.length; i++) {
        try {
            if (i > 0) await yieldToMain();
            const item = await prepareBatchOutputInputImageSlot(slots[i], i);
            if (item) prepared.push(item);
        } catch (e) {
            console.warn(`[syncGenBatchOutputInputImageNodes] slot ${i} 预备失败:`, e);
        }
    }
    if (prepared.length === 0) return [];

    const existingOwnedNodes = params.nodes.filter(
        (n) => n.type === 'input-image' && isBatchOutputNodeOwnedBy(n, sourceNode.id),
    );
    const existingIdsFromSettings = getGenBatchOutputInputImageIds(sourceNode, params.nodes);
    const appendStartIndex = existingOwnedNodes.length;
    const origin = resolveBatchOutputAppendOrigin(sourceNode, existingOwnedNodes);
    const layouts = computeOutputSlotLayouts(
        sourceNode,
        prepared.map((p) => ({ width: p.frameWidth, height: p.frameHeight })),
        origin,
    );
    const nextIds: string[] = [
        ...existingIdsFromSettings.filter((id) => params.nodes.some((n) => n.id === id)),
        ...existingOwnedNodes
            .map((n) => n.id)
            .filter((id) => !existingIdsFromSettings.includes(id)),
    ];
    const slotPlans: {
        nodeId: string;
        nodeName: string;
        prep: PreparedBatchOutputSlot;
        layout: OutputSlotLayout;
        slotIndex: number;
    }[] = [];

    for (let i = 0; i < prepared.length; i++) {
        const prep = prepared[i];
        const layout = layouts[i];
        const nodeId = generateId();
        nextIds.push(nodeId);
        slotPlans.push({
            nodeId,
            nodeName: buildOutputInputImageNodeName(sourceNode, appendStartIndex + i),
            prep,
            layout,
            slotIndex: appendStartIndex + i,
        });
    }

    setNodes((prev) => {
        let next = [...prev];
        for (const plan of slotPlans) {
            const { nodeId, nodeName, prep, layout, slotIndex } = plan;
            const settingsPatch: Record<string, unknown> = {
                _genBatchOutputSourceId: sourceNode.id,
                _genBatchOutputSlot: slotIndex,
                ...(historyTaskId ? { [HISTORY_SOURCE_TASK_ID_SETTING_KEY]: historyTaskId } : {}),
                ...prep.settingsExtras,
            };
            const base = createNode(
                nodeId,
                'input-image',
                layout.x,
                layout.y,
                nodeName,
                settingsPatch,
                next,
            );
            next.push({
                ...base,
                width: layout.width,
                height: layout.height,
                content: prep.content,
                // 与本机拖入一致：prompt 为磁盘文件名，灯箱「文件名」显示本地文件而非 blob UUID
                prompt:
                    prep.diskFileName ||
                    (typeof prep.settingsExtras._localDiskFileName === 'string'
                        ? prep.settingsExtras._localDiskFileName
                        : undefined) ||
                    base.prompt,
                ...(prep.contentAssetId ? { _contentAssetId: prep.contentAssetId } : {}),
                settings: settingsPatch,
            });
        }

        return next;
    });

    updateNode(sourceNode.id, {
        settings: {
            ...(sourceNode.settings || {}),
            [GEN_BATCH_OUTPUT_INPUT_IMAGE_IDS_KEY]: nextIds,
        },
    });

    return nextIds;
}

const SOURCE_SIDE_OUTPUT_STALE_SETTING_KEYS = [
    'generatedImages',
    'generatedImageUrl',
    'mjImages',
    'previewMjImages',
    'batchImages',
    'selectedMjImageIndex',
    '_mjAssetIds',
    '_mjPreviewAssetIds',
    '_contentAssetId',
    '_localCacheAssetId',
    '_assetId',
    '_blobUrl',
    '_canvasDisplayPreviewUrl',
    '_pendingRemoteResultUrl',
    '_thumbnailAssetId',
    '_compactOriginalRelPath',
    'generationVersions',
    'activeGenerationVersionIndex',
    '_preGenerateSnapshot',
    'previewSize',
    'previewActualSize',
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY,
] as const;

/**
 * 批量 / MJ 切图：同步右侧 output 图片输入节点，并清空源紧凑绘画节点内嵌预览。
 */
export async function applyGenBatchSideOutputToSourceNode(params: {
    sourceNode: CanvasNode;
    slots: GenBatchOutputSlot[];
    nodes: CanvasNode[];
    nodesRef?: { current: CanvasNode[] | null };
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    generateId: () => string;
    logLabel?: string;
    historyTaskId?: string;
    /** 槽位预备会 await；无 scope 时每次写回再查。有 scope 的 setter 自身已闸。 */
    live?: () => boolean;
}): Promise<string[]> {
    const { updateNode, setNodes } = bindGenerationMediaCanvasWrites(
        params.updateNode,
        params.setNodes,
        params.live ?? (() => true),
    );
    const latestNodes = (params.nodesRef?.current ?? params.nodes) as CanvasNode[];
    const latestNode =
        latestNodes.find((n) => n.id === params.sourceNode.id) ?? params.sourceNode;

    const nextIds = await syncGenBatchOutputInputImageNodes({
        sourceNode: latestNode,
        slots: params.slots,
        nodes: latestNodes,
        setNodes,
        updateNode,
        generateId: params.generateId,
        historyTaskId: params.historyTaskId,
    });

    const sideSettings = { ...(latestNode.settings as Record<string, unknown>) };
    for (const key of SOURCE_SIDE_OUTPUT_STALE_SETTING_KEYS) {
        delete sideSettings[key];
    }

    updateNode(latestNode.id, {
        isGenerating: false,
        content: '',
        _contentAssetId: undefined,
        previewMjImages: undefined,
        _previewMjAssetIds: undefined,
        thumbnailUrl: undefined,
        errorMsg: undefined,
        settings: {
            ...sideSettings,
            isGenerating: false,
            progress: 100,
            error: null,
        },
    });

    void params.logLabel;
    return nextIds;
}

/** MJ 2×2 切图：全局 OSS 时先上传切片，避免右侧 output 仍用易失效的 blob / 第三方 MJ 链 */
export async function resolveMjSplitSlotsForSideOutput(
    splitDisplayUrls: string[],
    splitAssetIds: string[],
    idPrefix: string,
): Promise<{ slots: GenBatchOutputSlot[]; ephemeralBlobUrls: string[] }> {
    const ephemeralBlobUrls = splitDisplayUrls.filter((u) => u.startsWith('blob:'));

    const fallbackSlots = (): GenBatchOutputSlot[] =>
        splitDisplayUrls.map((url, index) => ({
            originalUrl: url,
            assetId: splitAssetIds[index],
        }));

    if (!isGlobalOssUploadEnabled() || splitAssetIds.length === 0) {
        return { slots: fallbackSlots(), ephemeralBlobUrls };
    }

    const { assetStore } = await import('./assetStore');
    const { resolveGenImageUrlsViaGlobalOss } = await import('./globalOssMaterial');
    await assetStore.init();

    const uploadSources: string[] = [];
    const tempBlobUrls: string[] = [];

    for (let i = 0; i < splitAssetIds.length; i++) {
        const assetId = splitAssetIds[i];
        let source = splitDisplayUrls[i] || '';
        try {
            const blob = await assetStore.getAssetBlob(assetId);
            if (blob?.size) {
                const tmp = URL.createObjectURL(blob);
                tempBlobUrls.push(tmp);
                source = tmp;
            }
        } catch {
            /* use display url */
        }
        uploadSources.push(source);
    }

    try {
        const pairs = await resolveGenImageUrlsViaGlobalOss(uploadSources, idPrefix);
        if (pairs?.length === splitAssetIds.length) {
            return {
                slots: pairs.map((p, i) => ({
                    originalUrl: p.displayUrl,
                    remoteUrl: p.remoteUrl,
                    assetId: splitAssetIds[i],
                    imageWidth: p.imageWidth,
                    imageHeight: p.imageHeight,
                })),
                ephemeralBlobUrls: [
                    ...ephemeralBlobUrls,
                    ...tempBlobUrls,
                    ...splitDisplayUrls.filter((u) => u.startsWith('blob:')),
                ],
            };
        }
    } catch (e) {
        console.warn('[resolveMjSplitSlotsForSideOutput] OSS 上传切片失败，回退本地:', e);
    } finally {
        for (const u of tempBlobUrls) revokeBlobUrl(u);
    }

    return { slots: fallbackSlots(), ephemeralBlobUrls };
}

export type MjSplitResolvedDisplay = {
    slots: GenBatchOutputSlot[];
    displayUrls: string[];
    remoteUrls: string[];
    historyPatch: Partial<HistoryItem>;
    ephemeralBlobUrls: string[];
};

/**
 * 是否「本应用全局 OSS 上传」成功的 MJ 分图。
 * 外部厂商回传的阿里云 CDN 也可能含 aliyuncs.com，
 * 不能据此标 _globalOssUrlOnly，否则本地缓存模式下历史会被过滤掉。
 */
function mjSplitHasOwnGlobalOssUpload(slots: GenBatchOutputSlot[]): boolean {
    if (!isGlobalOssUploadEnabled()) return false;
    return slots.some((s) => {
        const remote = String(s.remoteUrl || '').trim();
        return !!remote && isOssPublicHttpUrl(remote);
    });
}

/** MJ 切图：全局 OSS 时先上传切片，供历史/预览使用稳定 HTTPS URL（避免 blob 被 revoke 后裂图） */
export async function resolveMjSplitDisplayForHistory(params: {
    splitDisplayUrls: string[];
    splitAssetIds: string[];
    ossIdPrefix: string;
}): Promise<MjSplitResolvedDisplay> {
    const { slots, ephemeralBlobUrls } = await resolveMjSplitSlotsForSideOutput(
        params.splitDisplayUrls,
        params.splitAssetIds,
        params.ossIdPrefix,
    );
    let displayUrls = slots.map((s) => String(s.originalUrl || '').trim());
    // mjImages 只能用 images/ 原图；勿把 thumbnails/-list.webp（slots.originalUrl=displayUrl）写进 mjImages
    const isBareOssOriginal = (u: string): boolean =>
        !!u &&
        isOssPublicHttpUrl(u) &&
        !/\/thumbnails\//i.test(u) &&
        !/-list\.webp(?:$|\?)/i.test(u);
    const remoteUrls = slots.map((s) => {
        const remote = String(s.remoteUrl || '').trim();
        if (isBareOssOriginal(remote)) return remote;
        const fallback = String(s.originalUrl || '').trim();
        if (isBareOssOriginal(fallback)) return fallback;
        // 禁止把 thumbnails remote 回填进 mjImages（旧逻辑 `return remote || ''` 会污染历史）
        return '';
    });
    const hasOwnGlobalOss =
        mjSplitHasOwnGlobalOssUpload(slots) && remoteUrls.filter(Boolean).length === slots.length;

    // 本地缓存 / 未走本应用 OSS：历史四宫格必须落稳态 preview（convertFileSrc）
    // 外部 CDN 原图也要先落盘，禁止直接当 _globalOssUrlOnly
    if (!hasOwnGlobalOss && params.splitAssetIds.length > 0) {
        try {
            const { acceptHistoryListDisplayUrl, isStableHistoryListDisplayUrl } = await import(
                './historyListLoadPolicy'
            );
            const { ensureLocalPreviewDisplayUrl } = await import('./historyLocalAssetResolve');
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            const { assetStore } = await import('./assetStore');
            const { isTauriLocalPreviewDisplayUrl } = await import('./canvasStorageMode');
            await localCacheManager.ensureRestored();
            await assetStore.init();
            displayUrls = [];
            for (let i = 0; i < params.splitAssetIds.length; i++) {
                if (i > 0) await yieldToMain();
                const assetId = params.splitAssetIds[i];
                const slotUrl = String(
                    slots[i]?.originalUrl ||
                        params.splitDisplayUrls[i] ||
                        '',
                ).trim();
                // 已是本地稳态 preview 才直接用；第三方 https 原图继续落盘
                if (
                    slotUrl &&
                    (isTauriLocalPreviewDisplayUrl(slotUrl) ||
                        (isStableHistoryListDisplayUrl(slotUrl) && !isOssPublicHttpUrl(slotUrl)))
                ) {
                    const incoming = acceptHistoryListDisplayUrl(slotUrl);
                    if (incoming) {
                        displayUrls.push(incoming);
                        continue;
                    }
                }
                try {
                    if (!localCacheManager.hasAsset(assetId)) {
                        let blob = await assetStore.getAssetBlob(assetId);
                        if (!blob?.size && /^https?:\/\//i.test(slotUrl)) {
                            try {
                                const { downloadWithFallback } = await import('./tauriDownloader');
                                blob = await downloadWithFallback(slotUrl, 120000, {
                                    cacheResult: false,
                                });
                            } catch {
                                blob = null;
                            }
                        }
                        if (blob?.size) {
                            await assetStore.saveBlobAsset(assetId, blob, slotUrl);
                            if (!localCacheManager.hasAsset(assetId)) {
                                await localCacheManager.saveAsset(
                                    assetId,
                                    blob,
                                    blob.type || 'image/png',
                                    slotUrl || undefined,
                                );
                            }
                        }
                    }
                } catch {
                    /* ignore */
                }
                const preview = acceptHistoryListDisplayUrl(
                    await ensureLocalPreviewDisplayUrl(assetId, {
                        maxDim: PREVIEW_CALLBACK_MAX_DIM,
                    }),
                );
                displayUrls.push(preview || '');
            }
        } catch (e) {
            console.warn('[resolveMjSplitDisplayForHistory] 本地 preview 固化失败:', e);
        }
    }

    if (!hasOwnGlobalOss) {
        displayUrls = await Promise.all(displayUrls.map((u) => acceptMjPreviewDisplayUrl(u)));
        // 侧输出会优先复用 slots；本地模式必须把它同步成最终 thumbnails/ preview。
        // 原始 splitDisplayUrls 可能是 images/ convertFileSrc，直接透传会在文件迁移或
        // manifest 尚未稳定时让节点/灯箱持续请求 asset.localhost 并返回 500。
        for (let i = 0; i < slots.length; i++) {
            slots[i] = {
                ...slots[i],
                originalUrl: displayUrls[i] || '',
                remoteUrl: undefined,
            };
        }
    }

    const hasLocalDisplay = displayUrls.some((u) => !!u);
    const primaryDisplay = displayUrls.find((u) => !!u) || remoteUrls.find((u) => !!u) || '';
    // 本地 preview 全失败时回退远端 URL，仍不标 url-only（列表可再走 ensure 封面）
    const localMjImages = hasLocalDisplay ? displayUrls : remoteUrls;
    const primaryRemote = remoteUrls.find((u) => !!u) || '';
    // OSS：mjThumbnails 只留真实 thumbnails/，禁止软链/裸原图进历史（刷新灯箱会误判）
    const ossListThumbs = hasOwnGlobalOss
        ? displayUrls.map((u) => (u && /\/thumbnails\//i.test(u) ? u : ''))
        : null;
    const historyPatch: Partial<HistoryItem> = {
        // 列表封面用缩略图；原图字段只用 images/
        url: (ossListThumbs?.find(Boolean) || primaryDisplay || primaryRemote) as string,
        // 保留与 splitAssetIds 一致的槽位；失败槽留空，禁止 filter 后索引前移。
        mjImages: hasOwnGlobalOss ? remoteUrls : localMjImages,
        // 列表封面专用：本地/OSS 都写，避免再走 pickSafeLegacy 把 asset.localhost preview 滤成空
        mjThumbnails: ossListThumbs || (hasLocalDisplay ? displayUrls : localMjImages),
        selectedMjImageIndex: 0,
        mjNeedsSplit: false,
        _mjAssetIds: params.splitAssetIds,
        thumbnailUrl: (ossListThumbs?.find(Boolean) || primaryDisplay || undefined) as
            | string
            | undefined,
        ...(hasOwnGlobalOss
            ? {
                  ossUploaded: true,
                  _globalOssUrlOnly: true,
                  _ossRemoteUrl: primaryRemote || undefined,
                  _ossThumbnailUrl: ossListThumbs?.find(Boolean) || undefined,
                  originalUrl: primaryRemote || undefined,
                  mjOriginalUrl: primaryRemote || undefined,
              }
            : {
                  // 本地模式可见性依赖 _assetId；勿标 url-only（第三方 CDN ≠ 本应用全局 OSS）
                  _assetId: params.splitAssetIds[0],
                  _globalOssUrlOnly: false,
                  ossUploaded: false,
              }),
    };
    return { slots, displayUrls, remoteUrls, historyPatch, ephemeralBlobUrls };
}

/** 仅允许挂 DOM 的 MJ 预览 URL（禁止 images/ 原图 asset.localhost，避免 500 与解码卡顿） */
async function acceptMjPreviewDisplayUrl(url: string | null | undefined): Promise<string> {
    const u = String(url || '').trim();
    if (!u) return '';
    const {
        isTauriAssetProtocolUrl,
        isTauriLocalOriginalImageUrl,
        isTauriLocalPreviewDisplayUrl,
    } = await import('./canvasStorageMode');
    if (isTauriLocalOriginalImageUrl(u)) return ''; // images/ 原图：拒绝
    if (u.startsWith('blob:') || u.startsWith('data:')) return u;
    if (isTauriLocalPreviewDisplayUrl(u)) return u; // thumbnails/ preview：允许
    if (u.startsWith('data:image/webp') || u.startsWith('content_ref:')) return u;
    if (/^https?:\/\//i.test(u) && !isTauriAssetProtocolUrl(u) && /\/thumbnails\//i.test(u)) return u;
    return '';
}

/**
 * MJ 2×2 裁切源。
 * - 全局 OSS：禁止落到本地 images/（只回远程 URL，由服务端 crop / 内存切图上传）
 * - 本地缓存：Rust 直写 + convertFileSrc，禁止 download_file 整图进 JS
 */
export async function resolveMjSplitSourceUrl(
    taskId: string,
    remoteUrl: string,
): Promise<{ url: string; revoke: boolean }> {
    const remote = String(remoteUrl || '').trim();
    const id = String(taskId || '').trim() || `mj_split_${Date.now().toString(36)}`;
    const isTauri =
        typeof window !== 'undefined' &&
        ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);

    // 全局 OSS URL 模式：切图不得写本地缓存目录
    if (isGlobalOssUploadEnabled() && /^https?:\/\//i.test(remote)) {
        return { url: remote, revoke: false };
    }

    // 1) 已在磁盘：优先 convertFileSrc（禁止再 getAssetBlob 整图进 JS，MJ 本地缓存易 OOM）
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        await localCacheManager.ensureRestored();
        if (localCacheManager.isAvailable() && localCacheManager.hasAsset(id)) {
            const src = await localCacheManager.getConvertFileSrcForAsset(id);
            if (src) return { url: src, revoke: false };
        }
    } catch {
        /* fall through */
    }

    // 2) 仅本地缓存模式：Rust 直写磁盘
    try {
        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
        if (isCanvasLocalCacheMode() && isTauri && /^https?:\/\//i.test(remote)) {
            const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
                '../hooks/useCacheDirectory'
            );
            await ensureCacheRootReadyForWrite();
            const cacheRoot = localCacheManager.getDirectoryPathTauri()?.trim();
            if (cacheRoot && localCacheManager.isAvailable()) {
                if (!localCacheManager.hasAsset(id)) {
                    const { invoke } = await import('@tauri-apps/api/core');
                    type DirectMeta = {
                        assetId: string;
                        relativePath: string;
                        absolutePath: string;
                        mimeType: string;
                        size: number;
                        fileName: string;
                        remoteUrl: string;
                    };
                    const meta = await invoke<DirectMeta>('download_url_to_local_asset', {
                        args: {
                            url: remote,
                            assetId: id,
                            cacheRoot,
                            fileNameHint: `mj_${id}.png`,
                        },
                    });
                    if (meta?.relativePath) {
                        await localCacheManager.registerExistingAsset({
                            assetId: meta.assetId || id,
                            relativePath: meta.relativePath,
                            mimeType: meta.mimeType,
                            size: meta.size,
                            remoteUrl: meta.remoteUrl || remote,
                            absolutePath: meta.absolutePath,
                        });
                        void import('./historyLocalAssetResolve')
                            .then(({ ensureLocalPreviewAfterRustDownload }) =>
                                ensureLocalPreviewAfterRustDownload(
                                    meta.assetId || id,
                                    meta.relativePath,
                                ),
                            )
                            .catch(() => {});
                    }
                }
                const src = await localCacheManager.getConvertFileSrcForAsset(id);
                if (src) return { url: src, revoke: false };
            }
        }
    } catch (e) {
        console.warn('[resolveMjSplitSourceUrl] 本地直写失败，回退远程 URL:', e);
    }

    return { url: remote || '', revoke: false };
}

export type LocalMjNativeSplitResult = {
    historySplitUrls: string[];
    mjSplitAssetIds: string[];
    engine: 'image' | 'ffmpeg' | string;
};

/**
 * 本地缓存 MJ 四宫格：Rust 磁盘直切（image crate / C:\\ffmpeg），不经 WebView Canvas2D。
 * 成功则返回 preview convertFileSrc + assetIds；失败返回 null 由调用方回退 split2x2Image。
 */
export async function trySplitMj2x2ViaLocalNative(params: {
    compositeAssetId: string;
    compositeRemoteUrl?: string;
    mjSplitBatchId: string;
    /** 默认 false：优先 image crate；true 时优先本机 C:\\ffmpeg */
    preferFfmpeg?: boolean;
}): Promise<LocalMjNativeSplitResult | null> {
    const isTauri =
        typeof window !== 'undefined' &&
        ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);
    if (!isTauri) return null;

    try {
        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
        if (!isCanvasLocalCacheMode()) return null;
        if (isGlobalOssUploadEnabled()) return null;

        const mjSplitBatchId =
            String(params.mjSplitBatchId || '').trim() || `mj_split_${Date.now()}`;
        const mjSplitAssetIds = [0, 1, 2, 3].map((i) => `${mjSplitBatchId}_split_${i}`);
        const compositeId =
            String(params.compositeAssetId || '').trim() ||
            `mj_split_${Date.now().toString(36)}`;
        const remote = String(params.compositeRemoteUrl || '').trim();

        // 确保复合图已在本地 images/（与 resolveMjSplitSourceUrl 同一套 Rust 直写）
        const src = await resolveMjSplitSourceUrl(compositeId, remote || compositeId);
        if (!src.url) return null;

        const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
            '../hooks/useCacheDirectory'
        );
        await ensureCacheRootReadyForWrite();
        await localCacheManager.ensureRestored();
        const cacheRoot = localCacheManager.getDirectoryPathTauri()?.trim();
        if (!cacheRoot || !localCacheManager.isAvailable()) return null;

        const meta = localCacheManager.getAssetManifestMeta(compositeId);
        const sourceRelativePath = String(meta?.fileName || '').trim().replace(/\\/g, '/');
        if (!sourceRelativePath || !localCacheManager.hasAsset(compositeId)) {
            console.warn('[MJ native split] 复合图未落盘，跳过 Rust 切图', { compositeId });
            return null;
        }

        const { invoke } = await import('@tauri-apps/api/core');
        type NativeSlot = {
            assetId: string;
            relativePath: string;
            absolutePath: string;
            mimeType: string;
            size: number;
            fileName: string;
            previewAssetId: string;
            previewRelativePath: string;
            previewAbsolutePath: string;
            previewSize: number;
        };
        type NativeResult = { slots: NativeSlot[]; engine: string };

        const result = await invoke<NativeResult>('split_local_asset_image_2x2', {
            args: {
                cacheRoot,
                sourceRelativePath,
                splitAssetIds: mjSplitAssetIds,
                previewMaxDim: PREVIEW_CALLBACK_MAX_DIM,
                preferFfmpeg: Boolean(params.preferFfmpeg),
            },
        });
        if (!result?.slots || result.slots.length !== 4) return null;

        const historySplitUrls: string[] = [];
        for (let i = 0; i < result.slots.length; i++) {
            if (i > 0) await yieldToMain();
            const slot = result.slots[i];
            const assetId = slot.assetId || mjSplitAssetIds[i];
            await localCacheManager.registerExistingAsset({
                assetId,
                relativePath: slot.relativePath,
                mimeType: slot.mimeType || 'image/png',
                size: slot.size,
                absolutePath: slot.absolutePath,
                remoteUrl: remote || undefined,
            });
            if (slot.previewRelativePath) {
                await localCacheManager.registerExistingAsset({
                    assetId: slot.previewAssetId || `preview_${assetId}`,
                    relativePath: slot.previewRelativePath,
                    mimeType: 'image/jpeg',
                    size: slot.previewSize,
                    absolutePath: slot.previewAbsolutePath,
                });
            }
            const previewUrl =
                (await localCacheManager.getConvertFileSrcForAsset(
                    slot.previewAssetId || `preview_${assetId}`,
                )) ||
                (await localCacheManager.getConvertFileSrcForAsset(assetId)) ||
                '';
            historySplitUrls.push(previewUrl);
            if (previewUrl) registerDisplayUrlAssetId(previewUrl, assetId);
        }

        console.info('[MJ native split] 磁盘直切完成', {
            engine: result.engine,
            compositeId,
            slots: mjSplitAssetIds.length,
        });
        return {
            historySplitUrls,
            mjSplitAssetIds,
            engine: result.engine || 'image',
        };
    } catch (e) {
        console.warn('[MJ native split] Rust/ffmpeg 切图失败，将回退 WebView Canvas:', e);
        return null;
    }
}

/**
 * 本地缓存：MJ 切图 blob 串行落盘 + 磁盘 preview。
 * 禁止 4 路并行 save/decode，避免 WebView ERR_INSUFFICIENT_RESOURCES / 画布卡死。
 */
export async function persistLocalMjSplitBlobUrls(params: {
    splitUrls: string[];
    mjSplitBatchId: string;
}): Promise<{ historySplitUrls: string[]; mjSplitAssetIds: string[] }> {
    const splitUrls = params.splitUrls || [];
    const mjSplitBatchId = String(params.mjSplitBatchId || '').trim() || `mj_split_${Date.now()}`;
    const mjSplitAssetIds = splitUrls.map((_, i) => `${mjSplitBatchId}_split_${i}`);
    const historySplitUrls: string[] = [];

    const { assetStore } = await import('./assetStore');
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    const { ensureLocalPreviewDisplayUrl } = await import('./historyLocalAssetResolve');
    await assetStore.init();
    await localCacheManager.ensureRestored();

    for (let index = 0; index < splitUrls.length; index++) {
        if (index > 0) await yieldToMain();
        const url = splitUrls[index];
        const assetId = mjSplitAssetIds[index];
        try {
            if (!url || !url.startsWith('blob:')) {
                console.warn('[MJ] Invalid blob URL:', url);
                historySplitUrls.push(url || '');
                continue;
            }
            const response = await fetch(url);
            if (!response.ok) {
                console.error('[MJ] Fetch split blob failed:', response.status);
                historySplitUrls.push('');
                continue;
            }
            const blob = await response.blob();
            let saved = false;
            try {
                saved = await assetStore.saveBlobAsset(assetId, blob, url);
                try {
                    if (saved && !localCacheManager.hasAsset(assetId)) {
                        await localCacheManager.saveAsset(
                            assetId,
                            blob,
                            blob.type || 'image/png',
                            url,
                        );
                    }
                } catch {
                    /* ignore */
                }
                const previewUrl = await ensureLocalPreviewDisplayUrl(assetId, {
                    maxDim: PREVIEW_CALLBACK_MAX_DIM,
                });
                if (previewUrl) {
                    historySplitUrls.push(previewUrl);
                    continue;
                }
                try {
                    const {
                        persistHistoryListThumbnailLocal,
                        buildListPreviewFileFromBlob,
                    } = await import('./globalOssMaterial');
                    await persistHistoryListThumbnailLocal(assetId, blob, { forceReplace: true });
                    const thumbBlob = await buildListPreviewFileFromBlob(blob, `preview-${assetId}`);
                    if (thumbBlob) await assetStore.saveBlobAsset(`preview_${assetId}`, thumbBlob, '');
                    const again = await ensureLocalPreviewDisplayUrl(assetId, {
                        maxDim: PREVIEW_CALLBACK_MAX_DIM,
                    });
                    if (again) {
                        historySplitUrls.push(again);
                        continue;
                    }
                } catch (thumbErr) {
                    console.warn(`[MJ] split ${index} 缩略图保存失败:`, thumbErr);
                }
                if (saved) {
                    const previewOnly = await localCacheManager.readThumbnail(assetId, 'preview');
                    if (previewOnly) {
                        historySplitUrls.push(previewOnly);
                        continue;
                    }
                } else {
                    console.warn('[MJ] Failed to save blob to assetStore');
                }
            } catch (storeErr) {
                console.error(`[MJ] assetStore error for split ${index}:`, storeErr);
            }
            // 历史禁止落 blob（侧输出会 revoke → 灰块）
            historySplitUrls.push('');
        } catch (err) {
            console.error('[MJ] Failed to create history blob:', err);
            historySplitUrls.push(url || '');
        }
    }

    return { historySplitUrls, mjSplitAssetIds };
}

async function fetchAliyunOssImagePixelSize(bareUrl: string): Promise<{ w: number; h: number } | null> {
    const base = stripOssImageProcessParams(bareUrl);
    if (!base || !isOssPublicHttpUrl(base)) return null;
    const infoUrl = `${base}${base.includes('?') ? '&' : '?'}x-oss-process=image/info`;
    try {
        const { downloadWithFallback } = await import('./tauriDownloader');
        const blob = await downloadWithFallback(infoUrl, 30000, { cacheResult: false });
        if (!blob?.size || blob.size > 64 * 1024) return null;
        const text = await blob.text();
        const json = JSON.parse(text) as Record<string, { value?: string } | string | number>;
        const read = (key: string): number => {
            const raw = json[key];
            if (typeof raw === 'number') return raw;
            if (typeof raw === 'string') return Number(raw);
            if (raw && typeof raw === 'object' && 'value' in raw) return Number(raw.value);
            return NaN;
        };
        const w = read('ImageWidth');
        const h = read('ImageHeight');
        if (Number.isFinite(w) && Number.isFinite(h) && w >= 4 && h >= 4) {
            return { w: Math.floor(w), h: Math.floor(h) };
        }
    } catch {
        /* ignore */
    }
    return null;
}

function buildAliyunOss2x2CropUrls(bareOriginal: string, width: number, height: number): string[] {
    const bare = stripOssImageProcessParams(bareOriginal);
    const halfW = Math.max(1, Math.floor(width / 2));
    const halfH = Math.max(1, Math.floor(height / 2));
    const cells = [
        { x: 0, y: 0 },
        { x: halfW, y: 0 },
        { x: 0, y: halfH },
        { x: halfW, y: halfH },
    ];
    return cells.map(({ x, y }) => {
        const sep = bare.includes('?') ? '&' : '?';
        return `${bare}${sep}x-oss-process=image/crop,x_${x},y_${y},w_${halfW},h_${halfH}`;
    });
}

function buildMjSplitResolvedFromOssPairs(
    pairs: Array<{
        displayUrl: string;
        remoteUrl: string;
        imageWidth?: number;
        imageHeight?: number;
    }>,
    splitAssetIds: string[],
): MjSplitResolvedDisplay {
    const slots: GenBatchOutputSlot[] = pairs.map((p, i) => ({
        originalUrl: p.displayUrl,
        remoteUrl: p.remoteUrl,
        assetId: splitAssetIds[i],
        imageWidth: p.imageWidth,
        imageHeight: p.imageHeight,
    }));
    const displayUrls = pairs.map((p) => {
        const d = String(p.displayUrl || '').trim();
        // 列表/自愈只认真实 thumbnails/；软链或裸 images/ 不进 mjThumbnails
        if (d && /\/thumbnails\//i.test(d)) return d;
        return '';
    });
    const remoteUrls = pairs.map((p) => p.remoteUrl);
    const primaryDisplay = displayUrls.find((u) => !!u) || '';
    return {
        slots,
        displayUrls: pairs.map((p) => String(p.displayUrl || '').trim()),
        remoteUrls,
        ephemeralBlobUrls: [],
        historyPatch: {
            // 列表封面：优先真实缩略图；勿把裸 images/ 写进 url（刷新后会当原图探测并 400）
            url: primaryDisplay || remoteUrls.find((u) => !!u) || '',
            // 灯箱/底栏按槽位读 mjImages；必须是 4 张已切分图 images/，不能再挂复合图/缩略图
            mjImages: remoteUrls.map((u) =>
                u && !/\/thumbnails\//i.test(u) && !/-list\.webp(?:$|\?)/i.test(u)
                    ? u
                    : '',
            ),
            mjThumbnails: displayUrls,
            selectedMjImageIndex: 0,
            mjNeedsSplit: false,
            _mjAssetIds: splitAssetIds,
            thumbnailUrl: primaryDisplay || undefined,
            ossUploaded: true,
            _globalOssUrlOnly: true,
            _ossRemoteUrl: remoteUrls.find(
                (u) => u && !/\/thumbnails\//i.test(u) && !/-list\.webp(?:$|\?)/i.test(u),
            ),
            _ossThumbnailUrl: displayUrls.find((u) => !!u),
            originalUrl: remoteUrls.find(
                (u) => u && !/\/thumbnails\//i.test(u) && !/-list\.webp(?:$|\?)/i.test(u),
            ),
            // 覆盖切图前写入的复合图 mjOriginalUrl，避免双击/复制仍落到未切大图
            mjOriginalUrl: remoteUrls.find(
                (u) => u && !/\/thumbnails\//i.test(u) && !/-list\.webp(?:$|\?)/i.test(u),
            ),
        },
    };
}

/**
 * 全局 OSS：用阿里云 image/crop 服务端切四宫格并转存，全程不写本地 images/、不经 WebView 解码大图。
 */
export async function tryMj2x2SplitViaGlobalOssServer(params: {
    compositeRemoteUrl: string;
    ossIdPrefix: string;
    knownWidth?: number;
    knownHeight?: number;
}): Promise<MjSplitResolvedDisplay | null> {
    if (!isGlobalOssUploadEnabled()) return null;
    const remote = String(params.compositeRemoteUrl || '').trim();
    if (!remote || !isOssPublicHttpUrl(remote)) return null;

    const cfg = loadMediaHostingOssConfig();
    if (getMediaHostingProvider(cfg) !== 'aliyun-oss') return null;

    const bare = stripOssImageProcessParams(remote);
    // 必须用原图像素尺寸做 crop；OSS pack 里的 width 常来自 l_512 探测，不可信
    const info = await fetchAliyunOssImagePixelSize(bare);
    let w = info?.w || 0;
    let h = info?.h || 0;
    const knownW = Number(params.knownWidth) || 0;
    const knownH = Number(params.knownHeight) || 0;
    // 仅当已知尺寸明显是原图（≥1024）时才采用
    if (!(w >= 4 && h >= 4) && knownW >= 1024 && knownH >= 1024) {
        w = Math.floor(knownW);
        h = Math.floor(knownH);
    }
    if (!(w >= 4 && h >= 4)) {
        // MJ 常见方图兜底；宁可用近似 crop 也不要把 20MB 拉进本地
        w = 2048;
        h = 2048;
    }

    const cropUrls = buildAliyunOss2x2CropUrls(bare, w, h);
    const splitAssetIds = cropUrls.map((_, i) => `${params.ossIdPrefix}_split_${i}`);
    try {
        // 服务端按 crop URL 拉裁切结果再 put 到本桶，WebView 不碰复合原图字节
        const pairs = await resolveGenImageUrlsViaGlobalOss(cropUrls, params.ossIdPrefix);
        if (!pairs || pairs.length !== 4) return null;
        if (!pairs.every((p) => isOssPublicHttpUrl(p.remoteUrl))) return null;
        console.info('[MJ OSS] 服务端 crop 四宫格完成（未写本地 images/）', {
            w,
            h,
            prefix: params.ossIdPrefix,
        });
        return buildMjSplitResolvedFromOssPairs(pairs, splitAssetIds);
    } catch (e) {
        console.warn('[MJ OSS] 服务端 crop 失败，将回退内存切图:', e);
        return null;
    }
}

/**
 * 全局 OSS 回退：本机 ffmpeg/Rust 临时切 2×2 后直传 OSS；失败再 Canvas 内存切图。
 * 仍不写本地 images/。
 */
export async function splitMj2x2InMemoryThenUploadOss(params: {
    compositeRemoteUrl: string;
    ossIdPrefix: string;
}): Promise<MjSplitResolvedDisplay | null> {
    if (!isGlobalOssUploadEnabled()) return null;
    const remote = String(params.compositeRemoteUrl || '').trim();
    if (!remote || !/^https?:\/\//i.test(remote)) return null;

    let blobUrls: string[] = [];
    try {
        // 优先本机切图（不进 WebView 整图解码）
        try {
            const { tryCropRegionsNativeForOssUpload } = await import('./localNativeImageCrop');
            const native = await tryCropRegionsNativeForOssUpload({
                imageUrl: remote,
                auto2x2: true,
                preferFfmpeg: true,
            });
            if (native?.images?.length === 4) {
                blobUrls = native.images.map((img) => img.url);
            }
        } catch (e) {
            console.warn('[MJ OSS] 本机切图跳过，回退 Canvas:', e);
        }

        if (blobUrls.length !== 4) {
            const splitImages = await split2x2Image(remote);
            blobUrls = splitImages.map((img) => img.url).filter((u) => u.startsWith('blob:'));
        }
        if (blobUrls.length !== 4) return null;
        const splitAssetIds = blobUrls.map((_, i) => `${params.ossIdPrefix}_split_${i}`);
        const resolved = await resolveMjSplitDisplayForHistory({
            splitDisplayUrls: blobUrls,
            splitAssetIds,
            ossIdPrefix: params.ossIdPrefix,
        });
        for (const u of resolved.ephemeralBlobUrls) {
            try {
                if (u.startsWith('blob:')) URL.revokeObjectURL(u);
            } catch {
                /* ignore */
            }
        }
        for (const u of blobUrls) {
            try {
                URL.revokeObjectURL(u);
            } catch {
                /* ignore */
            }
        }
        if (!mjSplitHasOwnGlobalOssUpload(resolved.slots)) return null;
        return { ...resolved, ephemeralBlobUrls: [] };
    } catch (e) {
        console.warn('[MJ OSS] 切图上传失败:', e);
        for (const u of blobUrls) {
            try {
                if (u.startsWith('blob:')) URL.revokeObjectURL(u);
            } catch {
                /* ignore */
            }
        }
        return null;
    }
}

/** 全局 OSS 切宫格总入口：服务端 crop → 本机 ffmpeg/Rust 临时切图上传 → Canvas 兜底 */
export async function resolveMj2x2SplitForGlobalOss(params: {
    compositeRemoteUrl: string;
    ossIdPrefix: string;
    knownWidth?: number;
    knownHeight?: number;
}): Promise<MjSplitResolvedDisplay | null> {
    if (!isGlobalOssUploadEnabled()) return null;
    const viaServer = await tryMj2x2SplitViaGlobalOssServer(params);
    if (viaServer) return viaServer;
    return splitMj2x2InMemoryThenUploadOss({
        compositeRemoteUrl: params.compositeRemoteUrl,
        ossIdPrefix: params.ossIdPrefix,
    });
}

/** 单槽：本地 WebP 预览优先，失败则客户端缩放 blob（与 useGeneration.resolveGenResultSlotDisplayUrl 一致） */
async function resolveMjSplitSlotPreviewDisplayUrl(
    originUrl: string,
    previewAssetId: string,
    contentAssetId: string,
): Promise<string> {
    const origin = String(originUrl || '').trim();
    if (!origin) return '';
    try {
        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
        if (isCanvasLocalCacheMode() && contentAssetId) {
            const { ensureLocalPreviewDisplayUrl, readLocalPreviewThumbnailAsUrl } = await import(
                './historyLocalAssetResolve'
            );
            // 已有磁盘 preview 直接用（最快路径）
            for (const id of [previewAssetId, contentAssetId]) {
                const existing = await acceptMjPreviewDisplayUrl(await readLocalPreviewThumbnailAsUrl(id));
                if (existing) return existing;
            }
            // Rust 直写 preview（磁盘缩放，不经 JS 原图 Blob）
            const fromDisk = await acceptMjPreviewDisplayUrl(
                await ensureLocalPreviewDisplayUrl(contentAssetId, { maxDim: PREVIEW_CALLBACK_MAX_DIM }),
            );
            if (fromDisk) return fromDisk;
        }
    } catch {
        /* 继续远程缩略图 */
    }
    try {
        const { persistGenResultPreviewThumbnail } = await import('./globalOssMaterial');
        const preview = await acceptMjPreviewDisplayUrl(
            await persistGenResultPreviewThumbnail(origin, previewAssetId, contentAssetId),
        );
        if (preview) return preview;
    } catch {
        /* 继续客户端缩放 */
    }
    try {
        const { getFullBlobForDisplayUrl } = await import('./helpers');
        const blob = await getFullBlobForDisplayUrl(origin, contentAssetId);
        if (blob) {
            const previewBlob = await resizeBlobForDisplay(
                blob,
                PREVIEW_CALLBACK_MAX_DIM,
                PREVIEW_CALLBACK_QUALITY,
            );
            if (previewBlob) return URL.createObjectURL(previewBlob);
        }
    } catch {
        /* 非致命 */
    }
    // 最终出口也过白名单：绝不把 images/ 原图直链返回给 DOM
    return (await acceptMjPreviewDisplayUrl(origin)) || '';
}

/**
 * MJ 2×2 切图后：默认在绘画节点保留整张合成图缩略图；
 * 若已写入右侧 output（appliedSideOutput），则保持源节点清空，仅保留 _mjAssetIds 供「发送到画布」。
 */
export async function syncMjSplitToCompactGenNodePreview(params: {
    node: CanvasNode;
    taskId: string;
    splitAssetIds: string[];
    displayUrls: string[];
    remoteUrls: string[];
    slots: GenBatchOutputSlot[];
    compositeDisplayUrl: string;
    compositeRemoteUrl: string;
    compositePreviewActualSize?: string;
    compositeOssSettings?: Record<string, unknown>;
    /** 已写入右侧 output 时，绘画节点不再挂多图列表，避免被裁剪成单张切片 */
    appliedSideOutput?: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    nodesRef?: { current: CanvasNode[] | null };
    nodesFallback?: CanvasNode[];
}): Promise<void> {
    if (!isCompactGenerationWidgetNode(params.node) || params.node.type !== 'gen-image') return;

    // 右侧 output 已接管成片展示：勿再把合成图写回源节点（否则 Alt 复制/切图后仍残留宫格）。
    if (params.appliedSideOutput) {
        const list = (params.nodesRef?.current ?? params.nodesFallback) ?? [];
        const snap = list.find((n) => n.id === params.node.id) || params.node;
        const sideSettings = { ...(snap.settings as Record<string, unknown>) };
        for (const key of SOURCE_SIDE_OUTPUT_STALE_SETTING_KEYS) {
            delete sideSettings[key];
        }
        delete sideSettings.mjNeedsSplit;
        delete sideSettings.mjSplitError;
        params.updateNode(params.node.id, {
            isGenerating: false,
            content: '',
            _contentAssetId: undefined,
            previewMjImages: undefined,
            _previewMjAssetIds: undefined,
            thumbnailUrl: undefined,
            errorMsg: undefined,
            settings: {
                ...sideSettings,
                isGenerating: false,
                progress: 100,
                error: null,
                _mjAssetIds: params.splitAssetIds,
            },
        });
        return;
    }

    const compositeRemote = String(params.compositeRemoteUrl || '').trim();
    const compositeDisplay = String(params.compositeDisplayUrl || compositeRemote || '').trim();
    if (!compositeDisplay && !compositeRemote) return;

    const ossSettings =
        params.compositeOssSettings && Object.keys(params.compositeOssSettings).length > 0
            ? params.compositeOssSettings
            : undefined;
    const hasOssComposite =
        Boolean(ossSettings?.[OSS_URL_ONLY_MODE_KEY]) ||
        (isOssPublicHttpUrl(compositeRemote) && isOssPublicHttpUrl(compositeDisplay));

    let compositeContentUrl = compositeDisplay;
    const hasOssThumb =
        isOssPublicHttpUrl(compositeDisplay) &&
        (/\/thumbnails\//i.test(compositeDisplay) ||
            Boolean(
                ossSettings?.[OSS_THUMBNAIL_URL_SETTING_KEY] &&
                    isOssPublicHttpUrl(String(ossSettings[OSS_THUMBNAIL_URL_SETTING_KEY])),
            ));
    if (!hasOssThumb) {
        const preview = await resolveMjSplitSlotPreviewDisplayUrl(
            compositeDisplay || compositeRemote,
            params.taskId,
            params.taskId,
        );
        if (preview) compositeContentUrl = preview;
    }

    const list = (params.nodesRef?.current ?? params.nodesFallback) ?? [];
    const snap = list.find((n) => n.id === params.node.id) || params.node;
    const baseSettings = { ...(snap.settings as Record<string, unknown>) };

    delete baseSettings._pendingRemoteResultUrl;
    delete baseSettings.mjNeedsSplit;
    delete baseSettings.mjSplitError;

    const sizeLabel =
        typeof params.compositePreviewActualSize === 'string' && params.compositePreviewActualSize.trim()
            ? params.compositePreviewActualSize.trim()
            : undefined;

    if (compositeContentUrl && !hasOssComposite) {
        registerDisplayUrlAssetId(compositeContentUrl, params.taskId);
    }

    // 无 side output 时把四张切图保存在源节点内，供节点画廊 / 外连预览使用。
    let splitDisplayPatch: {
        mjImages?: string[];
        previewMjImages?: string[];
        selectedMjImageIndex?: number;
        _mjPreviewAssetIds?: string[];
    } = {};
    let splitUrlsForDisplay: string[] = [];
    if (!params.appliedSideOutput && params.displayUrls.length > 0) {
        const hasOss = params.remoteUrls.some((u) => isOssPublicHttpUrl(u));
        splitUrlsForDisplay = hasOss
            ? params.displayUrls
            : await (async () => {
                  const out: string[] = [];
                  for (let i = 0; i < params.displayUrls.length; i++) {
                      if (i > 0) await yieldToMain();
                      const url = params.displayUrls[i];
                      const resolved = await resolveMjSplitSlotPreviewDisplayUrl(
                          url,
                          params.splitAssetIds[i],
                          params.splitAssetIds[i],
                      );
                      out.push(resolved || url);
                  }
                  return out;
              })();
        splitUrlsForDisplay.forEach((u, i) => {
            if (u && params.splitAssetIds[i]) registerDisplayUrlAssetId(u, params.splitAssetIds[i]);
        });
        splitDisplayPatch = {
            mjImages: splitUrlsForDisplay,
            previewMjImages: splitUrlsForDisplay,
            selectedMjImageIndex: 0,
            _mjPreviewAssetIds: params.splitAssetIds,
        };
    }

    const splitGeneratedImages = splitUrlsForDisplay.map((displayUrl, index) => ({
        id: `${params.taskId}_mj_split_${index}`,
        thumbUrl: displayUrl,
        fullUrl:
            params.remoteUrls[index] ||
            params.slots[index]?.remoteUrl ||
            params.slots[index]?.originalUrl ||
            displayUrl,
        createdAt: Date.now(),
        assetId: params.splitAssetIds[index],
    }));
    const primaryDisplay = splitUrlsForDisplay[0] || compositeContentUrl;
    const primaryRemote =
        params.remoteUrls[0] ||
        params.slots[0]?.remoteUrl ||
        params.slots[0]?.originalUrl ||
        compositeRemote;
    const primaryAssetId = params.splitAssetIds[0] || params.taskId;
    const completedSettings = {
        ...baseSettings,
        isGenerating: false,
        progress: 100,
        error: null,
        _mjAssetIds: params.splitAssetIds,
        generatedImages:
            splitGeneratedImages.length > 0
                ? splitGeneratedImages
                : [
                      {
                          id: `${params.taskId}_mj_composite`,
                          thumbUrl: compositeContentUrl,
                          fullUrl: compositeRemote || compositeDisplay,
                          createdAt: Date.now(),
                          assetId: params.taskId,
                      },
                  ],
        ...(sizeLabel ? { previewActualSize: sizeLabel, previewSize: sizeLabel } : {}),
        ...(ossSettings || {}),
        ...(isOssPublicHttpUrl(primaryRemote)
            ? {
                  [OSS_REMOTE_URL_SETTING_KEY]: primaryRemote,
                  ...(isOssPublicHttpUrl(primaryDisplay)
                      ? { [OSS_THUMBNAIL_URL_SETTING_KEY]: primaryDisplay }
                      : {}),
              }
            : {}),
        _compactOriginalRelPath: undefined,
        _contentAssetId: hasOssComposite ? undefined : primaryAssetId,
        ...splitDisplayPatch,
    };
    const completedNode = mergeCompactGenResultHistory(snap, {
        ...snap,
        isGenerating: false,
        content: primaryDisplay,
        _contentAssetId: hasOssComposite ? undefined : primaryAssetId,
        _previewMjAssetIds: params.appliedSideOutput ? undefined : params.splitAssetIds,
        previewMjImages: params.appliedSideOutput ? undefined : splitDisplayPatch.previewMjImages,
        settings: completedSettings,
    });
    params.updateNode(params.node.id, {
        isGenerating: false,
        content: completedNode.content,
        _contentAssetId: completedNode._contentAssetId,
        _previewMjAssetIds: completedNode._previewMjAssetIds,
        previewMjImages: completedNode.previewMjImages,
        settings: completedNode.settings,
    });
}

/**
 * MJ 回传后、切图完成前：为整张 2×2 合成图写入 WebP/OSS 缩略图到绘画节点预览，
 * 避免节点直接挂 primaryUrl 大图（2912×1632 等）。
 */
export async function syncMjCompositePendingPreview(params: {
    node: CanvasNode;
    taskId: string;
    displayUrl: string;
    remoteUrl: string;
    ossSettings?: Record<string, unknown>;
    previewActualSize?: string;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    nodesRef?: { current: CanvasNode[] | null };
    nodesFallback?: CanvasNode[];
}): Promise<void> {
    if (!isCompactGenerationWidgetNode(params.node) || params.node.type !== 'gen-image') return;

    const remote = String(params.remoteUrl || '').trim();
    const display = String(params.displayUrl || remote || '').trim();
    if (!display && !remote) return;

    const ossSettings = params.ossSettings && Object.keys(params.ossSettings).length > 0 ? params.ossSettings : undefined;
    // OSS images/ 裸链强制挂服务端缩放，避免回传瞬间 <img> 解码 20MB+ 原图卡画布。
    // 七牛：ensureOssCanvasThumbDisplayUrl 对裸 images/ 返回空，禁止再回退原图上屏。
    let softDisplay = display;
    if (isOssPublicHttpUrl(display) && /\/images\//i.test(display) && !/\/thumbnails\//i.test(display)) {
        try {
            const { ensureOssCanvasThumbDisplayUrl } = await import('./globalOssMaterial');
            const ensured = ensureOssCanvasThumbDisplayUrl(display);
            softDisplay =
                ensured ||
                (getMediaHostingProvider(loadMediaHostingOssConfig()) === 'qiniu'
                    ? ''
                    : display);
        } catch {
            softDisplay =
                getMediaHostingProvider(loadMediaHostingOssConfig()) === 'qiniu'
                    ? ''
                    : display;
        }
    }
    const hasOssThumb =
        isOssPublicHttpUrl(softDisplay) &&
        (/\/thumbnails\//i.test(softDisplay) ||
            /(?:\?|&)x-oss-process=image\/resize/i.test(softDisplay) ||
            /(?:\?|&)imageView2\/2\/w\/\d+/i.test(softDisplay) ||
            Boolean(
                ossSettings?.[OSS_THUMBNAIL_URL_SETTING_KEY] &&
                    isOssPublicHttpUrl(String(ossSettings[OSS_THUMBNAIL_URL_SETTING_KEY])),
            ));

    let contentUrl = softDisplay;
    if (!hasOssThumb) {
        const preview = await resolveMjSplitSlotPreviewDisplayUrl(
            display || remote,
            params.taskId,
            params.taskId,
        );
        if (preview) {
            contentUrl = preview;
        } else if (remote && /^https?:\/\//i.test(remote) && !isOssPublicHttpUrl(remote)) {
            // 非 OSS 的供应商回传链可临时作预览；OSS 裸 images/ 禁止上屏。
            // 本地缓存模式禁止远程原图上屏（MJ 合成图一解码即卡死画布），等磁盘 preview / 切宫格。
            try {
                const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
                if (!isCanvasLocalCacheMode()) {
                    contentUrl = remote;
                }
            } catch {
                contentUrl = remote;
            }
        }
    }

    // 无可展示预览：保持 generating，等待切宫格回填，避免空壳调色盘 + 假完成
    if (!String(contentUrl || '').trim()) {
        return;
    }

    const list = (params.nodesRef?.current ?? params.nodesFallback) ?? [];
    const snap = list.find((n) => n.id === params.node.id) || params.node;
    const baseSettings = { ...(snap.settings as Record<string, unknown>) };
    const sizeLabel =
        typeof params.previewActualSize === 'string' && params.previewActualSize.trim()
            ? params.previewActualSize.trim()
            : undefined;

    if (contentUrl && !ossSettings) {
        registerDisplayUrlAssetId(contentUrl, params.taskId);
    }

    // 复合图占位上屏即摘生成壳；切四图在后台继续，不挡预览
    try {
        const { setGenerationNodeVisual } = await import('../app/generation/generationCanvasEffects');
        setGenerationNodeVisual(params.updateNode, params.node.id, false);
    } catch {
        /* ignore */
    }

    params.updateNode(params.node.id, {
        isGenerating: false,
        content: contentUrl,
        _contentAssetId: ossSettings ? undefined : params.taskId,
        settings: {
            ...baseSettings,
            isGenerating: false,
            progress: 100,
            error: null,
            _pendingRemoteResultUrl: remote,
            mjNeedsSplit: true,
            ...(sizeLabel ? { previewActualSize: sizeLabel, previewSize: sizeLabel } : {}),
            ...(ossSettings || {}),
            _contentAssetId: ossSettings ? undefined : params.taskId,
            generatedImages: [
                {
                    id: `${params.taskId}_mj_pending`,
                    thumbUrl: contentUrl,
                    fullUrl: remote || display,
                    createdAt: Date.now(),
                    assetId: params.taskId,
                },
            ],
        },
    });
}

/** MJ 切图完成后：右侧 4 张 output + 清空绘画节点内嵌预览（无侧输出时回退节点内画廊） */
export async function finalizeMjSplitCompactGenPreview(params: {
    sourceNode: CanvasNode;
    taskId: string;
    splitDisplayUrls: string[];
    splitAssetIds: string[];
    displayUrls: string[];
    remoteUrls: string[];
    slots: GenBatchOutputSlot[];
    ossIdPrefix: string;
    compositeDisplayUrl: string;
    compositeRemoteUrl: string;
    compositePreviewActualSize?: string;
    compositeOssSettings?: Record<string, unknown>;
    nodes: CanvasNode[];
    nodesRef?: { current: CanvasNode[] | null };
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    generateId?: () => string;
    preResolvedSlots?: GenBatchOutputSlot[];
}): Promise<boolean> {
    let appliedSideOutput = false;
    if (
        params.setNodes &&
        params.generateId &&
        shouldUseMjSplitSideOutput(params.sourceNode) &&
        params.splitDisplayUrls.length > 0
    ) {
        const pre =
            (Array.isArray(params.preResolvedSlots) && params.preResolvedSlots.length > 0
                ? params.preResolvedSlots
                : undefined) ??
            (Array.isArray(params.slots) && params.slots.length > 0 ? params.slots : undefined);
        appliedSideOutput = await applyMjSplitSideOutput({
            sourceNode: params.sourceNode,
            splitDisplayUrls: params.splitDisplayUrls,
            splitAssetIds: params.splitAssetIds,
            ossIdPrefix: params.ossIdPrefix,
            preResolvedSlots: pre,
            nodes: params.nodes,
            nodesRef: params.nodesRef,
            setNodes: params.setNodes,
            updateNode: params.updateNode,
            generateId: params.generateId,
            historyTaskId: params.taskId,
        });
    }

    await syncMjSplitToCompactGenNodePreview({
        node: params.sourceNode,
        taskId: params.taskId,
        splitAssetIds: params.splitAssetIds,
        displayUrls: params.displayUrls,
        remoteUrls: params.remoteUrls,
        slots: params.slots,
        compositeDisplayUrl: params.compositeDisplayUrl,
        compositeRemoteUrl: params.compositeRemoteUrl,
        compositePreviewActualSize: params.compositePreviewActualSize,
        compositeOssSettings: params.compositeOssSettings,
        appliedSideOutput,
        updateNode: params.updateNode,
        nodesRef: params.nodesRef,
        nodesFallback: params.nodes,
    });

    return appliedSideOutput;
}

/** MJ 2×2 切图完成后：紧凑绘画节点右侧 4 宫格 output（与批量回传同一套逻辑） */
export async function applyMjSplitSideOutput(params: {
    sourceNode: CanvasNode;
    splitDisplayUrls: string[];
    splitAssetIds: string[];
    ossIdPrefix: string;
    nodes: CanvasNode[];
    nodesRef?: { current: CanvasNode[] | null };
    setNodes: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    generateId: () => string;
    /** 已解析 OSS 的 slots，避免重复上传 */
    preResolvedSlots?: GenBatchOutputSlot[];
    historyTaskId?: string;
}): Promise<boolean> {
    if (!shouldUseMjSplitSideOutput(params.sourceNode)) return false;
    if (params.splitDisplayUrls.length === 0) return false;

    // 空数组 [] 在 JS 里是 truthy，不能当作「已解析」——否则外侧 0 张
    const preSlots =
        Array.isArray(params.preResolvedSlots) && params.preResolvedSlots.length > 0
            ? params.preResolvedSlots
            : undefined;
    const { slots, ephemeralBlobUrls } = preSlots
        ? {
              slots: preSlots,
              ephemeralBlobUrls: params.splitDisplayUrls.filter((u) => u.startsWith('blob:')),
          }
        : await resolveMjSplitSlotsForSideOutput(
              params.splitDisplayUrls,
              params.splitAssetIds,
              params.ossIdPrefix,
          );

    await applyGenBatchSideOutputToSourceNode({
        sourceNode: params.sourceNode,
        slots,
        nodes: params.nodes,
        nodesRef: params.nodesRef,
        setNodes: params.setNodes,
        updateNode: params.updateNode,
        generateId: params.generateId,
        logLabel: `MJ 切图 ${slots.length} 张`,
        historyTaskId: params.historyTaskId,
    });

    const seen = new Set<string>();
    for (const u of ephemeralBlobUrls) {
        if (!u || seen.has(u)) continue;
        seen.add(u);
        revokeBlobUrl(u);
    }

    return true;
}
