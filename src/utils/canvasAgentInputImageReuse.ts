import type { CodexImageBridgeResult } from './codexImageBridge';
import { isOssPublicHttpUrl } from './globalOssMaterial';
import type { CanvasNode } from '../types';
import { collectReferenceUrlsFromSourceNode, resolveNodeReferenceAssetId } from './resolveNodeReferenceUrl';

const INPUT_IMAGE_REFERENCE_TYPES = new Set(['input-image', 'preview']);

function urlsLooselyMatch(a: string, b: string): boolean {
    const left = String(a || '').trim();
    const right = String(b || '').trim();
    if (!left || !right) return false;
    if (left === right) return true;
    try {
        const la = new URL(left);
        const rb = new URL(right);
        if (la.pathname && rb.pathname && la.pathname === rb.pathname) return true;
    } catch {
        /* ignore */
    }
    return left.includes(right) || right.includes(left);
}

export function extractInputImageAssetFingerprint(node: CanvasNode): {
    assetId?: string;
    ossUrl?: string;
} {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const assetId = String(
        node._contentAssetId ||
            settings._contentAssetId ||
            settings._assetId ||
            settings._localCacheAssetId ||
            '',
    ).trim();
    const ossUrl = String(
        settings._ossRemoteUrl || settings._codexSourceUrl || settings._ossThumbnailUrl || '',
    ).trim();
    return {
        assetId: assetId || undefined,
        ossUrl: ossUrl && isOssPublicHttpUrl(ossUrl) ? ossUrl : undefined,
    };
}

export function inputImagePayloadMatchesNode(
    imagePayload: CodexImageBridgeResult,
    node: CanvasNode,
): boolean {
    if (!INPUT_IMAGE_REFERENCE_TYPES.has(node.type)) return false;

    const nodeFp = extractInputImageAssetFingerprint(node);
    const payloadAssetId = String(
        imagePayload._contentAssetId ||
            imagePayload.settings?._contentAssetId ||
            imagePayload.settings?._assetId ||
            imagePayload.settings?._localCacheAssetId ||
            '',
    ).trim();
    if (payloadAssetId && nodeFp.assetId && payloadAssetId === nodeFp.assetId) {
        return true;
    }

    const payloadOss = String(
        imagePayload.settings?._ossRemoteUrl ||
            imagePayload.settings?._codexSourceUrl ||
            imagePayload.content ||
            '',
    ).trim();
    if (payloadOss && nodeFp.ossUrl && urlsLooselyMatch(payloadOss, nodeFp.ossUrl)) {
        return true;
    }

    if (
        payloadOss &&
        isOssPublicHttpUrl(payloadOss) &&
        typeof node.content === 'string' &&
        urlsLooselyMatch(payloadOss, node.content)
    ) {
        return true;
    }

    return false;
}

/** 画布上是否已有与待创建参考图相同的 input-image / preview 节点 */
export function findReusableInputImageNode(
    nodes: CanvasNode[],
    imagePayload: CodexImageBridgeResult,
): CanvasNode | null {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const node = nodes[i];
        if (inputImagePayloadMatchesNode(imagePayload, node)) {
            return node;
        }
    }
    return null;
}

const CANVAS_IMAGE_SOURCE_TYPES = new Set(['input-image', 'preview', 'gen-image']);

function normalizeLocalPath(value: string): string {
    return value.replace(/^file:\/\/\/?/i, '').replace(/\\/g, '/').toLowerCase();
}

/** Every string a canvas image node can be referred to by: shown URL, remote copy, source file, asset id. */
function canvasImageIdentities(node: CanvasNode): { urls: string[]; assetIds: string[] } {
    const settings = (node.settings || {}) as Record<string, unknown>;
    const urls = [
        ...collectReferenceUrlsFromSourceNode(node),
        node.content,
        settings._ossRemoteUrl,
        settings._ossThumbnailUrl,
        settings._codexSourceUrl,
        settings._blobUrl,
        settings._canvasDisplayPreviewUrl,
    ].map((value) => (typeof value === 'string' ? value.trim() : '')).filter(Boolean);
    const assetIds = [
        resolveNodeReferenceAssetId(node),
        extractInputImageAssetFingerprint(node).assetId,
        settings._localCacheAssetId,
    ].map((value) => (typeof value === 'string' ? value.trim() : '')).filter(Boolean);
    return { urls, assetIds };
}

/**
 * Before uploading, find an image already on the canvas that the payload points at
 * (its node id, displayed URL, OSS copy, original file path or asset id).
 */
export function findCanvasImageNodeForPayload(
    nodes: CanvasNode[],
    payload: Record<string, unknown>,
): CanvasNode | null {
    const read = (key: string) => (typeof payload[key] === 'string' ? String(payload[key]).trim() : '');
    const sourceNodeId = read('sourceNodeId') || read('fromNodeId');
    if (sourceNodeId) {
        const node = nodes.find((item) => item.id === sourceNodeId);
        if (node && CANVAS_IMAGE_SOURCE_TYPES.has(node.type)) return node;
    }
    const urls = ['content', 'url', 'imageUrl', 'filePath', 'path'].map(read).filter(Boolean);
    const assetIds = ['assetId', '_assetId', '_contentAssetId', '_localCacheAssetId'].map(read).filter(Boolean);
    if (!urls.length && !assetIds.length) return null;
    const isPath = (value: string) => !/^(https?|blob|data):/i.test(value);
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const node = nodes[i];
        if (!CANVAS_IMAGE_SOURCE_TYPES.has(node.type)) continue;
        const identity = canvasImageIdentities(node);
        if (assetIds.some((id) => identity.assetIds.includes(id))) return node;
        const matched = urls.some((url) => identity.urls.some((known) => {
            if (url === known) return true;
            if (isPath(url) && isPath(known)) return normalizeLocalPath(url) === normalizeLocalPath(known);
            if (url.startsWith('data:') || known.startsWith('data:')) return false;
            return /^https?:/i.test(url) && /^https?:/i.test(known) && urlsLooselyMatch(url, known);
        }));
        if (matched) return node;
    }
    return null;
}
