import type { CanvasNode, HistoryItem } from '../types';
import { assetStore } from './assetStore';
import {
    buildHistoryItemPatchFromGlobalOss,
    isGlobalOssUploadEnabled,
    probeHttpImageDimensions,
    tryResolveGenResultForGlobalOss,
} from './globalOssMaterial';
import { getBlobFromUrl } from '../hooks/useGeneration/helpers';
import {
    PREVIEW_CALLBACK_MAX_DIM,
    PREVIEW_CALLBACK_QUALITY,
    downloadUrlToLocal,
    getImageDimensionsFromBlob,
    getOriginalDimensionsForDisplayUrl,
    registerDisplayUrlAssetId,
    resizeBlobForDisplay,
} from './helpers';
import { calcInputImageNodeDisplaySize } from './imageOptimizer';
import { createNode } from './nodeFactory';
import { thumbnailStore } from './thumbnailStore';
import {
    getCanvasInputImageThumbSyncUrl,
    pickInputImageFullShellSeedDisplayUrl,
} from './canvasNodeThumbUrl';

type PreparedExpandPreview = {
    primaryDisplayUrl: string | null;
    primaryAssetId: string | null;
    primaryThumbnailAssetId: string | null;
    previewActualSize: { width: number; height: number } | null;
    displayUrls: string[];
    assetIds: string[];
    thumbnailAssetIds: string[];
    originalUrls: string[];
    ossSettings?: Record<string, unknown>;
    /** 全局 OSS URL-only 模式：历史/预览不走本地 asset */
    usedOss?: boolean;
    historyPatch?: Partial<HistoryItem>;
};

export function buildExpandCompletionHistoryItem(
    prepared: PreparedExpandPreview,
    base: Omit<
        HistoryItem,
        'url' | 'thumbnailUrl' | 'originalUrl' | 'mjImages' | '_assetId' | '_thumbnailAssetId' | '_mjAssetIds' | '_localCacheReady' | 'ossUploaded' | '_globalOssUrlOnly' | '_ossRemoteUrl' | '_ossThumbnailUrl' | 'width' | 'height'
    >,
): HistoryItem {
    if (prepared.historyPatch) {
        return { ...base, ...prepared.historyPatch } as HistoryItem;
    }
    return {
        ...base,
        url: prepared.primaryDisplayUrl || '',
        thumbnailUrl: prepared.primaryDisplayUrl || undefined,
        originalUrl: prepared.originalUrls[0],
        mjImages: prepared.displayUrls.length > 1 ? prepared.displayUrls : undefined,
        _assetId: prepared.primaryAssetId || undefined,
        _thumbnailAssetId: prepared.primaryThumbnailAssetId || undefined,
        _mjAssetIds: prepared.assetIds.length > 1 ? prepared.assetIds : undefined,
        _localCacheReady: true,
    } as HistoryItem;
}

function safeNodeNameBase(sourceNode?: CanvasNode): string {
    const raw = (sourceNode?.nodeName || sourceNode?.prompt || '').trim();
    return raw || '图片';
}

export function getExpandPreviewNodeName(nodes: CanvasNode[], sourceNode?: CanvasNode): string {
    const base = `${safeNodeNameBase(sourceNode)}_智能扩图`;
    const existing = new Set(nodes.map((n) => String(n.nodeName || '').trim()).filter(Boolean));
    if (!existing.has(base)) return base;
    for (let i = 1; i < 2000; i++) {
        const candidate = `${safeNodeNameBase(sourceNode)}_${i}_智能扩图`;
        if (!existing.has(candidate)) return candidate;
    }
    return `${base}_${Date.now()}`;
}

/** 智能扩图下游结果窗：对齐图片增强（topaz）预览壳，非普通上传空态 */
export function isExpandResultInputImageNode(node: CanvasNode | undefined | null): boolean {
    if (!node || node.type !== 'input-image') return false;
    const st = (node.settings || {}) as Record<string, unknown>;
    if (st._eraseResultNode === true) return false;
    if (st._expandResultNode === true) return true;
    if (typeof st.expandModelId === 'string' && st.expandModelId) return true;
    if (typeof st.expandModelName === 'string' && st.expandModelName) return true;
    if (
        (node as CanvasNode & { _expandPending?: boolean })._expandPending &&
        String(node.nodeName || '').includes('智能扩图')
    ) {
        return true;
    }
    // 仅空结果窗靠名字识别；历史里拖进来的成片（有 content）按普通图片
    return (
        String(node.nodeName || '').includes('智能扩图') &&
        !String((node as { content?: string }).content || '').trim()
    );
}

/** 智能擦除下游结果窗：与扩图同款 input-image 预览壳，不走 preview */
export function isEraseResultInputImageNode(node: CanvasNode | undefined | null): boolean {
    if (!node || node.type !== 'input-image') return false;
    const st = (node.settings || {}) as Record<string, unknown>;
    if (st._eraseResultNode === true || st._eraseResultNode === 'true') return true;
    if (typeof st.eraserModelName === 'string' && st.eraserModelName && st._eraseResultNode !== false) {
        // 创建时会写入 eraserModelName；配合节点名可识别失败后的空结果窗
        if (String(node.nodeName || '').includes('智能擦除')) return true;
    }
    if (
        (node as CanvasNode & { _expandPending?: boolean })._expandPending &&
        String(node.nodeName || '').includes('智能擦除')
    ) {
        return true;
    }
    // 仅空结果窗靠名字识别；历史里拖进来的成片（有 content）按普通图片
    return (
        String(node.nodeName || '').includes('智能擦除') &&
        !st._expandResultNode &&
        !String((node as { content?: string }).content || '').trim()
    );
}

/** 扩图 / 擦除下游结果窗（单层预览壳，非上传空态） */
export function isAuxImageResultInputImageNode(node: CanvasNode | undefined | null): boolean {
    return isExpandResultInputImageNode(node) || isEraseResultInputImageNode(node);
}

type ExpandPendingNode = CanvasNode & {
    _expandPending?: boolean;
    _expandTaskStartTime?: number;
};

/** 扩图 / 擦除结果窗生成中：节点字段或 settings 任一即可（避免 setNodes 丢自定义字段后闪上传空态） */
export function isAuxImageResultPending(node: CanvasNode | undefined | null): boolean {
    if (!node || !isAuxImageResultInputImageNode(node)) return false;
    const extra = node as ExpandPendingNode;
    const st = (node.settings || {}) as Record<string, unknown>;
    const pending = extra._expandPending === true || st._expandPending === true;
    const start = extra._expandTaskStartTime ?? st._expandTaskStartTime;
    return pending && typeof start === 'number';
}

/** 清掉扩图/擦除结果窗的生成中标记（节点字段 + settings，避免只清一层后动画残留） */
export function clearAuxResultPendingFields(
    node: CanvasNode,
    extraSettings?: Record<string, unknown>,
): CanvasNode {
    return {
        ...node,
        _expandPending: undefined,
        _expandTaskStartTime: undefined,
        settings: {
            ...(node.settings || {}),
            ...(extraSettings || {}),
            _expandPending: undefined,
            _expandTaskStartTime: undefined,
            _auxPendingPlaceholderUrl: undefined,
        },
    } as CanvasNode;
}

/** API 已返回远程图：立刻上屏并结束生产动画，本地缓存稍后再补 */
export function applyExpandRemoteResultPreview(
    node: CanvasNode,
    remoteUrl: string,
    expandSettings: Record<string, unknown>,
): CanvasNode {
    const url = String(remoteUrl || '').trim();
    return clearAuxResultPendingFields(
        {
            ...node,
            content: url || node.content,
            nodeName: node.nodeName || '智能扩图',
        } as CanvasNode,
        {
            ...expandSettings,
            mediaType: 'image',
            _expandResultNode: true,
        },
    );
}

function pickAuxPendingPlaceholderUrl(sourceNode?: CanvasNode): string {
    if (!sourceNode) return '';
    const seed = pickInputImageFullShellSeedDisplayUrl(sourceNode);
    if (seed) return seed;
    const sync = getCanvasInputImageThumbSyncUrl(sourceNode);
    if (sync) return sync;
    const thumb = typeof sourceNode.thumbnailUrl === 'string' ? sourceNode.thumbnailUrl.trim() : '';
    if (thumb) return thumb;
    const preview = String(
        ((sourceNode.settings || {}) as Record<string, unknown>)._canvasDisplayPreviewUrl || '',
    ).trim();
    return preview;
}

/** 智能扩图生成中：不要把上游底图垫进生产动画（扩幅后比例不同，垫原图会穿帮） */
export function shouldHideAuxPendingSourcePreview(node: CanvasNode | undefined | null): boolean {
    return isExpandResultInputImageNode(node) && isAuxImageResultPending(node);
}

export function pickAuxGenerationOverlaySrc(
    node: CanvasNode,
    candidate?: string | null,
): string | undefined {
    if (shouldHideAuxPendingSourcePreview(node)) return undefined;
    const url = String(candidate || '').trim();
    return url || undefined;
}

/** 擦除结果窗可沿用源图缩略图作底；扩图禁止垫上游底图 */
function applyAuxResultPendingVisual(
    child: CanvasNode,
    sourceNode?: CanvasNode,
    startTime?: number,
    options?: { seedSourcePreview?: boolean },
): void {
    const startedAt = typeof startTime === 'number' ? startTime : Date.now();
    (child as ExpandPendingNode)._expandPending = true;
    (child as ExpandPendingNode)._expandTaskStartTime = startedAt;
    const seedSourcePreview = options?.seedSourcePreview !== false;
    if (!seedSourcePreview) {
        child.settings = {
            ...(child.settings || {}),
            _expandPending: true,
            _expandTaskStartTime: startedAt,
            _auxPendingPlaceholderUrl: undefined,
            _canvasDisplayPreviewUrl: undefined,
        };
        return;
    }
    const srcSettings = (sourceNode?.settings || {}) as Record<string, unknown>;
    const placeholder = pickAuxPendingPlaceholderUrl(sourceNode);
    const srcW = sourceNode?.width;
    const srcH = sourceNode?.height;
    if (typeof srcW === 'number' && srcW > 0) child.width = srcW;
    if (typeof srcH === 'number' && srcH > 0) child.height = srcH;
    const srcThumb = typeof sourceNode?.thumbnailUrl === 'string' ? sourceNode.thumbnailUrl.trim() : '';
    if (srcThumb) child.thumbnailUrl = srcThumb;
    child.settings = {
        ...(child.settings || {}),
        _expandPending: true,
        _expandTaskStartTime: startedAt,
        _auxPendingPlaceholderUrl: placeholder || undefined,
        _canvasDisplayPreviewUrl:
            typeof srcSettings._canvasDisplayPreviewUrl === 'string' &&
            String(srcSettings._canvasDisplayPreviewUrl).trim()
                ? String(srcSettings._canvasDisplayPreviewUrl).trim()
                : placeholder || undefined,
        _useCanvasPreviewDisplay: true,
        ...(srcSettings.previewActualSize
            ? { previewActualSize: srcSettings.previewActualSize }
            : {}),
        ...(srcSettings.imageSize ? { imageSize: srcSettings.imageSize } : {}),
        ...(srcSettings.previewSize ? { previewSize: srcSettings.previewSize } : {}),
    };
}

export function getErasePreviewNodeName(nodes: CanvasNode[], sourceNode?: CanvasNode): string {
    const base = `${safeNodeNameBase(sourceNode)}_智能擦除`;
    const existing = new Set(nodes.map((n) => String(n.nodeName || '').trim()).filter(Boolean));
    if (!existing.has(base)) return base;
    for (let i = 1; i < 2000; i++) {
        const candidate = `${safeNodeNameBase(sourceNode)}_${i}_智能擦除`;
        if (!existing.has(candidate)) return candidate;
    }
    return `${base}_${Date.now()}`;
}

/**
 * 智能扩图下游结果节点：input-image + 图片增强同款预览壳，
 * 不走 preview，也不显示「选择文件」上传空态。
 */
export function createExpandResultInputImageNode(params: {
    id: string;
    sourceNode?: CanvasNode;
    existingNodes: CanvasNode[];
    modelId?: string;
    modelName?: string;
    pending?: boolean;
    nodeName?: string;
    startTime?: number;
}): CanvasNode {
    const { id, sourceNode, existingNodes, modelId, modelName, pending = false, nodeName, startTime } = params;
    const originX = sourceNode ? sourceNode.x + (sourceNode.width || 260) + 80 : 100;
    const originY = sourceNode ? sourceNode.y : 100;
    const name =
        nodeName ||
        (pending ? '智能扩图' : getExpandPreviewNodeName(existingNodes, sourceNode));
    const child = createNode(
        id,
        'input-image',
        originX,
        originY,
        name,
        {
            mediaType: 'image',
            _expandResultNode: true,
            expandModelId: modelId,
            expandModelName: modelName,
            blockUpstreamPassthrough: true,
        },
        existingNodes,
    );
    child.width = 250;
    child.height = 250;
    child.content = '';
    if (pending) {
        applyAuxResultPendingVisual(child, sourceNode, startTime, { seedSourcePreview: false });
    }
    return child;
}

/** 扩图完成后写回 input-image 内容与包边尺寸 */
export function buildExpandResultInputImagePatch(
    prepared: PreparedExpandPreview,
    expandSettings: Record<string, unknown>,
    prevSettings?: Record<string, unknown>,
): Partial<CanvasNode> {
    const size = prepared.previewActualSize
        ? calcInputImageNodeDisplaySize(
              prepared.previewActualSize.width,
              prepared.previewActualSize.height,
          )
        : null;
    return {
        content: prepared.primaryDisplayUrl || '',
        ...(size ? { width: size.width, height: size.height } : {}),
        _contentAssetId: prepared.usedOss ? undefined : prepared.primaryAssetId || undefined,
        _thumbnailAssetId: prepared.usedOss ? undefined : prepared.primaryThumbnailAssetId || undefined,
        _expandPending: undefined,
        _expandTaskStartTime: undefined,
        settings: {
            ...(prevSettings || {}),
            ...expandSettings,
            mediaType: 'image',
            _expandResultNode: true,
            blockUpstreamPassthrough: true,
            _expandPending: undefined,
            _expandTaskStartTime: undefined,
            _auxPendingPlaceholderUrl: undefined,
            ...(prepared.ossSettings || {}),
            _contentAssetId: prepared.usedOss ? undefined : prepared.primaryAssetId || undefined,
            _thumbnailAssetId: prepared.usedOss
                ? undefined
                : prepared.primaryThumbnailAssetId || undefined,
            ...(prepared.previewActualSize
                ? {
                      previewActualSize: `${prepared.previewActualSize.width}×${prepared.previewActualSize.height}`,
                      previewSize: `${prepared.previewActualSize.width}×${prepared.previewActualSize.height}`,
                  }
                : {}),
        },
    } as Partial<CanvasNode>;
}

/**
 * 智能擦除下游结果节点：input-image + 与扩图同款预览壳，
 * 不走 preview，也不显示「选择文件」上传空态。
 */
export function createEraseResultInputImageNode(params: {
    id: string;
    sourceNode?: CanvasNode;
    existingNodes: CanvasNode[];
    modelId?: string;
    modelName?: string;
    pending?: boolean;
    nodeName?: string;
    startTime?: number;
}): CanvasNode {
    const { id, sourceNode, existingNodes, modelId, modelName, pending = false, nodeName, startTime } = params;
    const originX = sourceNode ? sourceNode.x + (sourceNode.width || 260) + 80 : 100;
    const originY = sourceNode ? sourceNode.y : 100;
    const name =
        nodeName ||
        (pending ? '智能擦除' : getErasePreviewNodeName(existingNodes, sourceNode));
    const child = createNode(
        id,
        'input-image',
        originX,
        originY,
        name,
        {
            mediaType: 'image',
            _eraseResultNode: true,
            eraserModelId: modelId,
            eraserModelName: modelName,
        },
        existingNodes,
    );
    child.width = 250;
    child.height = 250;
    child.content = '';
    if (pending) {
        applyAuxResultPendingVisual(child, sourceNode, startTime);
    }
    return child;
}

/** 擦除完成后写回 input-image 内容与包边尺寸（对齐扩图结果窗） */
export function buildEraseResultInputImagePatch(
    prepared: PreparedExpandPreview,
    eraseSettings: Record<string, unknown>,
    prevSettings?: Record<string, unknown>,
): Partial<CanvasNode> {
    const size = prepared.previewActualSize
        ? calcInputImageNodeDisplaySize(
              prepared.previewActualSize.width,
              prepared.previewActualSize.height,
          )
        : null;
    return {
        content: prepared.primaryDisplayUrl || '',
        ...(size ? { width: size.width, height: size.height } : {}),
        _contentAssetId: prepared.usedOss ? undefined : prepared.primaryAssetId || undefined,
        _thumbnailAssetId: prepared.usedOss ? undefined : prepared.primaryThumbnailAssetId || undefined,
        _expandPending: undefined,
        _expandTaskStartTime: undefined,
        settings: {
            ...(prevSettings || {}),
            ...eraseSettings,
            mediaType: 'image',
            _eraseResultNode: true,
            _expandPending: undefined,
            _expandTaskStartTime: undefined,
            _auxPendingPlaceholderUrl: undefined,
            ...(prepared.ossSettings || {}),
            _contentAssetId: prepared.usedOss ? undefined : prepared.primaryAssetId || undefined,
            _thumbnailAssetId: prepared.usedOss
                ? undefined
                : prepared.primaryThumbnailAssetId || undefined,
            ...(prepared.previewActualSize
                ? {
                      previewActualSize: `${prepared.previewActualSize.width}×${prepared.previewActualSize.height}`,
                      previewSize: `${prepared.previewActualSize.width}×${prepared.previewActualSize.height}`,
                      imageSize: `${prepared.previewActualSize.width}×${prepared.previewActualSize.height}`,
                  }
                : {}),
        },
    } as Partial<CanvasNode>;
}

async function resolveExpandUrlForDisplay(
    previewNodeId: string,
    remoteUrl: string,
    index: number,
    now: number
): Promise<{
    displayUrl: string;
    assetId: string | null;
    thumbnailAssetId: string | null;
    originalUrl: string;
} | null> {
    const trimmed = String(remoteUrl || '').trim();
    if (!trimmed) return null;

    let originalBlob: Blob | null = null;
    try {
        originalBlob = await getBlobFromUrl(trimmed, { compressForApi: false });
    } catch (e) {
        console.warn('[expandResultPreview] 下载扩图结果失败:', e);
        return null;
    }
    if (!originalBlob?.size) return null;

    const assetId = `expand_${previewNodeId}_img${index}_${now}`;
    const previewAssetId = `preview_${assetId}`;
    try {
        await downloadUrlToLocal(trimmed, assetId, `expand_${previewNodeId}_${index}.png`);
    } catch {
        await assetStore.saveBlobAsset(assetId, originalBlob, trimmed);
    }
    const displayBlob = await resizeBlobForDisplay(
        originalBlob,
        PREVIEW_CALLBACK_MAX_DIM,
        PREVIEW_CALLBACK_QUALITY,
    );
    await assetStore.saveBlobAsset(previewAssetId, displayBlob, previewAssetId, 'thumbnails', {
        silent: true,
    });
    const displayUrl =
        (await assetStore.getAssetUrl(previewAssetId)) || URL.createObjectURL(displayBlob);
    registerDisplayUrlAssetId(displayUrl, assetId);
    return {
        displayUrl,
        assetId,
        thumbnailAssetId: previewAssetId,
        originalUrl: trimmed,
    };
}

export async function prepareExpandPreviewDisplayUrls(
    previewNodeId: string,
    urls: string[]
): Promise<PreparedExpandPreview> {
    await assetStore.init();
    const trimmedUrls = urls.map((u) => String(u || '').trim()).filter(Boolean);
    if (trimmedUrls.length === 0) {
        return {
            primaryDisplayUrl: null,
            primaryAssetId: null,
            primaryThumbnailAssetId: null,
            previewActualSize: null,
            displayUrls: [],
            assetIds: [],
            thumbnailAssetIds: [],
            originalUrls: [],
        };
    }

    if (isGlobalOssUploadEnabled()) {
        const ossPack = await tryResolveGenResultForGlobalOss(trimmedUrls, previewNodeId, false);
        if (ossPack) {
            const w = ossPack.imageWidth;
            const h = ossPack.imageHeight;
            let previewActualSize: { width: number; height: number } | null =
                typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0
                    ? { width: w, height: h }
                    : null;
            if (!previewActualSize && ossPack.remoteUrls[0]) {
                previewActualSize = await probeHttpImageDimensions(ossPack.remoteUrls[0]);
            }
            const historyPatch = buildHistoryItemPatchFromGlobalOss(ossPack, {
                mjImages: ossPack.displayUrls.length > 1 ? ossPack.displayUrls : undefined,
            });
            return {
                primaryDisplayUrl: ossPack.displayUrls[0] || null,
                primaryAssetId: null,
                primaryThumbnailAssetId: null,
                previewActualSize,
                displayUrls: ossPack.displayUrls,
                assetIds: [],
                thumbnailAssetIds: [],
                originalUrls: ossPack.remoteUrls,
                ossSettings: ossPack.ossSettings,
                usedOss: true,
                historyPatch,
            };
        }
    }

    const now = Date.now();
    const displayUrls: string[] = [];
    const assetIds: string[] = [];
    const thumbnailAssetIds: string[] = [];
    const originalUrls: string[] = [];
    let previewActualSize: { width: number; height: number } | null = null;

    for (let i = 0; i < trimmedUrls.length; i++) {
        const resolved = await resolveExpandUrlForDisplay(previewNodeId, trimmedUrls[i], i, now);
        if (!resolved) continue;
        displayUrls.push(resolved.displayUrl);
        originalUrls.push(resolved.originalUrl);
        if (resolved.assetId) assetIds.push(resolved.assetId);
        if (resolved.thumbnailAssetId) thumbnailAssetIds.push(resolved.thumbnailAssetId);

        const remoteForDims = resolved.originalUrl;
        const dims =
            (await probeHttpImageDimensions(remoteForDims)) ||
            (resolved.assetId ? await readCachedOriginalDimensions(resolved.assetId) : null) ||
            getOriginalDimensionsForDisplayUrl(resolved.displayUrl) ||
            (await readImageDimensions(resolved.displayUrl));

        if (i === 0) {
            if (dims && dims.width > 0 && dims.height > 0) previewActualSize = dims;
            if (resolved.assetId) {
                try {
                    const blob = await assetStore.getAssetBlob(resolved.assetId);
                    if (blob) {
                        const dataUrl = await new Promise<string>((resolve, reject) => {
                            const fr = new FileReader();
                            fr.onload = () => resolve(String(fr.result || ''));
                            fr.onerror = () => reject(new Error('read blob failed'));
                            fr.readAsDataURL(blob);
                        });
                        if (dataUrl.startsWith('data:image')) {
                            await thumbnailStore.storeWithThumbnails(resolved.assetId, dataUrl);
                        }
                    }
                } catch {
                    /* ignore */
                }
            }
        }
    }

    return {
        primaryDisplayUrl: displayUrls[0] || null,
        primaryAssetId: assetIds[0] || null,
        primaryThumbnailAssetId: thumbnailAssetIds[0] || null,
        previewActualSize,
        displayUrls,
        assetIds,
        thumbnailAssetIds,
        originalUrls,
        usedOss: false,
    };
}

async function readImageDimensions(url: string): Promise<{ width: number; height: number } | null> {
    return probeHttpImageDimensions(url);
}

async function readCachedOriginalDimensions(assetId: string): Promise<{ width: number; height: number } | null> {
    if (!assetId) return null;
    const blob = await assetStore.getAssetBlob(assetId);
    if (!blob || !blob.type.startsWith('image/')) return null;
    const dimensions = await getImageDimensionsFromBlob(blob);
    return dimensions.width > 0 && dimensions.height > 0 ? dimensions : null;
}
