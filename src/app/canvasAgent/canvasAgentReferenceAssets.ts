import type { CanvasNode } from '../../types';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { LOCAL_ASSET_REF_PREFIX } from '../../utils/connectedReferenceStripUtils';
import { isGlobalOssUploadEnabled } from '../../utils/globalOssMaterial';
import {
    collectReferenceUrlsFromSourceNode,
    isValidReferenceUrl,
    resolveNodeReferenceAssetId,
} from '../../utils/resolveNodeReferenceUrl';

export interface CanvasAgentReferenceAssetRuntime {
    isLocalCacheMode: () => boolean;
    isGlobalOssEnabled: () => boolean;
    getAssetBlob: (assetId: string) => Promise<Blob | null | undefined>;
    uploadBlobUrl: (
        blobUrl: string,
        filename: string,
    ) => Promise<{ remoteUrl?: string } | null | undefined>;
    createObjectUrl: (blob: Blob) => string;
    revokeObjectUrl: (url: string) => void;
    warn: (...args: unknown[]) => void;
}

const defaultRuntime: CanvasAgentReferenceAssetRuntime = {
    isLocalCacheMode: isCanvasLocalCacheMode,
    isGlobalOssEnabled: isGlobalOssUploadEnabled,
    getAssetBlob: async (assetId) => {
        const { assetStore } = await import('../../utils/assetStore');
        return assetStore.getAssetBlob(assetId);
    },
    uploadBlobUrl: async (blobUrl, filename) => {
        const { uploadBlobUrlToGlobalMaterialImage } = await import(
            '../../utils/globalOssMaterial'
        );
        return uploadBlobUrlToGlobalMaterialImage(blobUrl, filename);
    },
    createObjectUrl: (blob) => URL.createObjectURL(blob),
    revokeObjectUrl: (url) => URL.revokeObjectURL(url),
    warn: (...args) => console.warn(...args),
};

function resolveReferenceFilename(node: CanvasNode | null | undefined): string {
    const baseName =
        String(node?.nodeName || 'ref')
            .replace(/[^\w\u4e00-\u9fff.-]+/g, '_')
            .slice(0, 60) || 'ref';
    return `${baseName}.png`;
}

/**
 * Produces a durable reference understood by the active storage backend.
 * Local mode keeps the asset token; OSS mode uploads only when the node has no
 * already usable URL. Failures retain the caller-provided fallback reference.
 */
export async function stabilizeCanvasAgentReferenceUrls(
    node: CanvasNode | null | undefined,
    fallback: readonly string[],
    runtime: CanvasAgentReferenceAssetRuntime = defaultRuntime,
): Promise<string[]> {
    let urls = collectReferenceUrlsFromSourceNode(node).filter(isValidReferenceUrl);
    const assetId = resolveNodeReferenceAssetId(node);
    if (assetId && runtime.isLocalCacheMode()) {
        return [`${LOCAL_ASSET_REF_PREFIX}${assetId}`];
    }
    if (urls.length === 0 && assetId && runtime.isGlobalOssEnabled()) {
        try {
            const blob = await runtime.getAssetBlob(assetId);
            if (blob?.size) {
                const tempUrl = runtime.createObjectUrl(blob);
                try {
                    const uploaded = await runtime.uploadBlobUrl(
                        tempUrl,
                        resolveReferenceFilename(node),
                    );
                    if (uploaded?.remoteUrl) urls = [uploaded.remoteUrl];
                } finally {
                    runtime.revokeObjectUrl(tempUrl);
                }
            }
        } catch (error) {
            runtime.warn('[CanvasAgent] 参考图 OSS 兜底上传失败:', error);
        }
    }
    return urls.length > 0 ? urls : [...fallback];
}
