import type { Dispatch, SetStateAction } from 'react';
import { ANNOTATION_EDIT_PROMPT_TEXT } from '../config/prompts';
import type { CanvasNode, Connection } from '../types';
import {
    getCompactGenViewportResizePatch,
    parseCompactGenViewportRatio,
} from '../components/nodes/genImageVideo/utils/compactPreviewUtils';
import { requestCompactGenPromptAutoOpen } from './compactGenPromptAutoOpen';
import { contentStore } from './contentStore';
import type { ImageAnnotationDocument } from './imageAnnotationTypes';
import { calcInputImageNodeDisplaySize } from './imageOptimizer';
import { persistReplacedInputImageToLocalCache } from './inputImageReplaceLocalCache';
import { withIsolatedToolDispatchSettings } from './mediaToolDispatch';
import { createNode } from './nodeFactory';
import {
    buildUrlOnlyNodePatch,
    isGlobalOssUploadEnabled,
    uploadGlobalMaterialImage,
} from './globalOssMaterial';

type SaveAnnotationDownstreamParams = {
    blob: Blob;
    annotationDocument: ImageAnnotationDocument;
    sourceNode: CanvasNode;
    nodes: CanvasNode[];
    connections: Connection[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    /** 覆盖默认「按标注修改」提示词 */
    prompt?: string;
    modelId?: string;
    resolution?: string;
    annotatedNodeName?: string;
    isolatedSettings?: Record<string, unknown>;
    openPrompt?: boolean;
};

type AnnotatedMediaPersist = {
    content: string;
    width?: number;
    height?: number;
    settings: Record<string, unknown>;
    contentAssetId?: string;
};

export type SaveAnnotationDownstreamResult = {
    annotatedNode: CanvasNode;
    genNode: CanvasNode;
};

function annotationBaseSettings(
    annotationDocument: ImageAnnotationDocument,
    sourceNodeId: string,
): Record<string, unknown> {
    return {
        mediaType: 'image',
        blockUpstreamPassthrough: true,
        imageAnnotationDocument: annotationDocument,
        imageAnnotationSourceNodeId: sourceNodeId,
        imageAnnotationUpdatedAt: Date.now(),
    };
}

function gcdPositive(a: number, b: number): number {
    let x = Math.round(Math.abs(a));
    let y = Math.round(Math.abs(b));
    while (y) {
        const t = y;
        y = x % y;
        x = t;
    }
    return x || 1;
}

/** 从源节点推导下游 gen-image 的比例标签（如 16:9 / 3:4）。 */
function resolveAnnotationEditRatioLabel(sourceNode: CanvasNode): string | null {
    const settings = (sourceNode.settings || {}) as Record<string, unknown>;
    const fromSettings =
        (typeof settings.ratio === 'string' && settings.ratio.trim()) ||
        (typeof settings.gptImage2AspectRatio === 'string' &&
            settings.gptImage2AspectRatio.trim()) ||
        (typeof settings.gptImage2CustomSize === 'string' &&
            settings.gptImage2CustomSize.trim()) ||
        '';
    if (fromSettings && fromSettings.toLowerCase() !== 'auto' && fromSettings !== '自适应') {
        if (parseCompactGenViewportRatio(fromSettings)) return fromSettings;
    }

    const w = Number(sourceNode.width);
    const h = Number(sourceNode.height);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    const g = gcdPositive(w, h);
    const rw = Math.max(1, Math.round(w / g));
    const rh = Math.max(1, Math.round(h / g));
    if (rw > 64 || rh > 64) {
        const aspect = w / h;
        const presets: Array<{ label: string; value: number }> = [
            { label: '1:1', value: 1 },
            { label: '3:2', value: 1.5 },
            { label: '2:3', value: 2 / 3 },
            { label: '4:3', value: 4 / 3 },
            { label: '3:4', value: 0.75 },
            { label: '16:9', value: 16 / 9 },
            { label: '9:16', value: 9 / 16 },
        ];
        let best = presets[0];
        let bestDiff = Math.abs(aspect - best.value);
        for (const p of presets) {
            const d = Math.abs(aspect - p.value);
            if (d < bestDiff) {
                best = p;
                bestDiff = d;
            }
        }
        return best.label;
    }
    return `${rw}:${rh}`;
}

async function persistAnnotatedImage(
    blob: Blob,
    annotatedNodeId: string,
    annotationDocument: ImageAnnotationDocument,
    sourceNodeId: string,
): Promise<AnnotatedMediaPersist> {
    const baseSettings = annotationBaseSettings(annotationDocument, sourceNodeId);

    if (isGlobalOssUploadEnabled()) {
        try {
            const file = new File([blob], `annotation-${annotatedNodeId}.png`, {
                type: blob.type || 'image/png',
            });
            const result = await uploadGlobalMaterialImage(file);
            const patch = buildUrlOnlyNodePatch(result, baseSettings);
            const w = result.imageWidth;
            const h = result.imageHeight;
            const size =
                typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0
                    ? calcInputImageNodeDisplaySize(w, h)
                    : null;
            return {
                content: String(patch.content || result.displayUrl || ''),
                width: size?.width,
                height: size?.height,
                settings: (patch.settings || {}) as Record<string, unknown>,
            };
        } catch (error) {
            console.warn('[imageAnnotationSave] OSS 上传失败，回退本地缓存:', error);
        }
    }

    const objectUrl = URL.createObjectURL(blob);
    try {
        const stored = await contentStore.storeImageUrlAsRef(objectUrl);
        const local = await persistReplacedInputImageToLocalCache(annotatedNodeId, blob, {
            fileName: `annotation-${annotatedNodeId}.png`,
        });
        const intrinsic = local?.intrinsic;
        const size =
            intrinsic && intrinsic.width > 0 && intrinsic.height > 0
                ? calcInputImageNodeDisplaySize(intrinsic.width, intrinsic.height)
                : null;
        const settings: Record<string, unknown> = {
            ...baseSettings,
        };
        if (local) {
            settings._localCacheAssetId = local.assetId;
            settings._assetId = local.assetId;
            settings._contentAssetId = local.assetId;
            if (local.previewUrl) {
                settings._canvasDisplayPreviewUrl = local.previewUrl;
                settings._useCanvasPreviewDisplay = true;
            }
            if (intrinsic) {
                settings.imageSize = `${intrinsic.width}×${intrinsic.height}`;
                settings.hasCustomSize = undefined;
            }
        }
        return {
            content: local?.durableContent || local?.previewUrl || stored,
            width: size?.width,
            height: size?.height,
            settings,
            contentAssetId: local?.assetId,
        };
    } finally {
        try {
            URL.revokeObjectURL(objectUrl);
        } catch {
            /* ignore */
        }
    }
}

/**
 * 标注保存：建「标注」图 + 下游生图。
 * 仅连线 源→标注→gen（不直连原图到 gen，避免参考条重复缩略图）；不自动发送。
 */
export async function saveAnnotationAsDownstreamGenImage({
    blob,
    annotationDocument,
    sourceNode,
    nodes,
    connections,
    generateId,
    setNodes,
    setConnections,
    setSelectedNodeId,
    prompt,
    modelId,
    resolution,
    annotatedNodeName,
    isolatedSettings,
    openPrompt = true,
}: SaveAnnotationDownstreamParams): Promise<SaveAnnotationDownstreamResult> {
    const annotatedNodeId = generateId();
    const genNodeId = generateId();
    const persisted = await persistAnnotatedImage(
        blob,
        annotatedNodeId,
        annotationDocument,
        sourceNode.id,
    );
    const outbound = connections.filter((connection) => connection.from === sourceNode.id).length;
    const annotatedX = sourceNode.x + sourceNode.width + 80;
    const annotatedY = sourceNode.y + outbound * 48;
    const annotatedNode = createNode(
        annotatedNodeId,
        'input-image',
        annotatedX,
        annotatedY,
        annotatedNodeName || '标注',
        persisted.settings,
        nodes,
    );
    annotatedNode.content = persisted.content;
    annotatedNode.previewType = 'image';
    annotatedNode.width = persisted.width || sourceNode.width;
    annotatedNode.height = persisted.height || sourceNode.height;
    if (persisted.contentAssetId) {
        annotatedNode._contentAssetId = persisted.contentAssetId;
    }

    const genNode = createNode(
        genNodeId,
        'gen-image',
        annotatedX + (annotatedNode.width || sourceNode.width) + 80,
        annotatedY,
        undefined,
        undefined,
        [...nodes, annotatedNode],
    );
    genNode.prompt = prompt || ANNOTATION_EDIT_PROMPT_TEXT;

    const ratioLabel = resolveAnnotationEditRatioLabel(sourceNode);
    const ratioPatch = ratioLabel
        ? getCompactGenViewportResizePatch(genNode, ratioLabel)
        : null;
    genNode.settings = withIsolatedToolDispatchSettings(
        {
            ...(genNode.settings || {}),
            ...(ratioLabel ? { ratio: ratioLabel } : {}),
            ...(modelId ? { model: modelId } : {}),
            ...(resolution ? { resolution } : {}),
        },
        {
            imageAnnotationSourceNodeId: annotatedNodeId,
            annotationEditMode: true,
            ...(isolatedSettings || {}),
        },
    );
    if (ratioPatch) {
        genNode.x = ratioPatch.x;
        genNode.y = ratioPatch.y;
        genNode.width = ratioPatch.width;
        genNode.height = ratioPatch.height;
    }

    setNodes((current) => [...current, annotatedNode, genNode]);
    // 只连标注节点到下游，避免原图 + 标注双重参考条
    setConnections((current) => [
        ...current,
        { id: generateId(), from: sourceNode.id, to: annotatedNodeId },
        { id: generateId(), from: annotatedNodeId, to: genNodeId },
    ]);
    if (openPrompt) requestCompactGenPromptAutoOpen(genNodeId);
    setSelectedNodeId?.(genNodeId);

    return { annotatedNode, genNode };
}
