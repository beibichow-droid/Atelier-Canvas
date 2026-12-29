import type { MutableRefObject } from 'react';
import { assetStore } from './assetStore';
import {
    createThumbnailForAi,
    getAssetIdForDisplayBlobUrl,
    registerDisplayUrlAssetId,
    sniffImageMimeFromUint8,
} from './helpers';
import { fetchRemoteImageAsBlob, readFileAsBlob, inferMimeFromPath, bytesToBlob } from './tauriBinaryIpc';
import {
    isGlobalOssUploadEnabled,
    isOssBareOriginalImageUrl,
    isOssPublicHttpUrl,
    OSS_URL_ONLY_MODE_KEY,
} from './globalOssMaterial';
import type { InputImageCanvasDropResult } from './inputImageCanvasDrop';

const CODEX_INPUT_THUMB_MAX = 256;

export type CodexImageBridgeResult = {
    content: string;
    settings: Record<string, unknown>;
    nodeName?: string;
    _contentAssetId?: string;
};

/** Chat Agent 本轮用户附件（优先用本地 asset，避免网关 URL 在画布上裂开） */
export type ChatAgentImageAssetHint = {
    assetId: string;
    /** 公网原图 images/；Agent 入画布优先用这条 */
    url?: string;
    /** 公网缩略图 thumbnails/；画布 content 用这条，禁止把 -list.webp 写进 images/ */
    displayUrl?: string;
    name?: string;
    /** 对话附件类型：默认 image；视频分析时传 video */
    kind?: 'image' | 'video';
    /** 当前消息附件 vs 对话里更早的用户图（仍可用 refId，不进画布） */
    source?: 'this_turn' | 'history';
};

function stripFileProtocol(value: string): string {
    const raw = String(value || '').trim();
    if (!raw.toLowerCase().startsWith('file://')) return raw;
    try {
        const url = new URL(raw);
        return decodeURIComponent(url.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    } catch {
        return decodeURIComponent(raw.replace(/^file:\/\//i, '').replace(/^\/([A-Za-z]:)/, '$1'));
    }
}

function isLikelyLocalImagePath(value: string): boolean {
    const raw = stripFileProtocol(value);
    if (/^[A-Za-z]:[\\/]/.test(raw)) return true;
    if (/^\\\\/.test(raw)) return true;
    return /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(raw) && !/^https?:\/\//i.test(raw);
}

function isGatewayOrRemoteImageUrl(value: string): boolean {
    const raw = String(value || '').trim();
    if (!raw) return false;
    if (raw.includes('/v1/files/')) return true;
    if (/^https?:\/\//i.test(raw)) return true;
    return false;
}

function mimeFromFileName(fileName?: string): string | null {
    const lower = String(fileName || '').toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.bmp')) return 'image/bmp';
    if (lower.endsWith('.avif')) return 'image/avif';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    return null;
}

async function normalizeImageBlob(blob: Blob, hints?: { fileName?: string; source?: string }): Promise<Blob> {
    if (blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') return blob;

    const ab = await blob.arrayBuffer();
    const head = new Uint8Array(ab.slice(0, Math.min(ab.byteLength, 16)));
    const sniffed = sniffImageMimeFromUint8(head);
    const fromName = mimeFromFileName(hints?.fileName);
    const sourceLower = String(hints?.source || '').toLowerCase();
    const fromSource =
        sourceLower.includes('.png')
            ? 'image/png'
            : sourceLower.includes('.webp')
              ? 'image/webp'
              : sourceLower.includes('.gif')
                ? 'image/gif'
                : sourceLower.includes('.jpg') || sourceLower.includes('.jpeg')
                  ? 'image/jpeg'
                  : null;
    const type = sniffed || fromName || fromSource || 'image/png';
    return new Blob([ab], { type });
}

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

async function readLocalImageBlob(filePath: string): Promise<Blob | null> {
    try {
        const blob = await readFileAsBlob(filePath);
        if (blob.size > 0) return blob;
    } catch {
        /* Local Skill 指定读取目录往往不在 read_file_bytes 白名单里 */
    }
    try {
        const { readFile } = await import('@tauri-apps/plugin-fs');
        const win = /^[a-zA-Z]:\//.test(filePath.replace(/\\/g, '/'))
            ? filePath.replace(/\//g, '\\')
            : filePath;
        const bytes = await readFile(win);
        if (!bytes?.byteLength) return null;
        const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        return bytesToBlob(raw, inferMimeFromPath(filePath));
    } catch {
        return null;
    }
}

async function blobFromContent(content: string): Promise<{ blob: Blob; source: string } | null> {
    const raw = String(content || '').trim();
    if (!raw) return null;

    if (raw.startsWith('data:image') || raw.startsWith('blob:')) {
        const res = await fetch(raw);
        if (!res.ok) return null;
        const blob = await normalizeImageBlob(await res.blob(), { source: raw });
        return blob.size > 0 ? { blob, source: raw } : null;
    }

    if (/^https?:\/\//i.test(raw)) {
        const blob = await normalizeImageBlob(await fetchRemoteImageAsBlob(raw), { source: raw });
        return blob.size > 0 ? { blob, source: raw } : null;
    }

    if (raw.toLowerCase().startsWith('file://') || isLikelyLocalImagePath(raw)) {
        const filePath = stripFileProtocol(raw);
        const loaded = await readLocalImageBlob(filePath);
        if (!loaded?.size) return null;
        const blob = await normalizeImageBlob(loaded, {
            fileName: filePath,
            source: filePath,
        });
        return blob.size > 0 ? { blob, source: filePath } : null;
    }

    return null;
}

async function buildCodexImageBridgeFromBlob(
    blob: Blob,
    payload: Record<string, unknown>,
    assetId: string,
    source: string,
): Promise<CodexImageBridgeResult | null> {
    const normalized = await normalizeImageBlob(blob, {
        fileName: typeof payload.nodeName === 'string' ? payload.nodeName : undefined,
        source,
    });
    if (!normalized?.size || !normalized.type.startsWith('image/')) return null;

    if (isGlobalOssUploadEnabled()) {
        let tempBlobUrl = '';
        try {
            tempBlobUrl = URL.createObjectURL(normalized);
            const { resolveLocalUrlForInputImageCanvas } = await import('./inputImageCanvasDrop');
            const drop = await resolveLocalUrlForInputImageCanvas(tempBlobUrl, {
                nodeName: typeof payload.nodeName === 'string' ? payload.nodeName : undefined,
            });
            const remote = String(drop?.settings?._ossRemoteUrl || '').trim();
            const display = String(drop?.content || '').trim();
            if (
                drop?.mediaType === 'image' &&
                (isOssPublicHttpUrl(remote) || isOssPublicHttpUrl(display))
            ) {
                return dropResultToCodexBridge(
                    drop,
                    payload,
                    remote || display || source,
                );
            }
        } catch (err) {
            console.warn('[CodexImageBridge] 全局 OSS 上传失败，回退本地 blob:', err);
        } finally {
            if (tempBlobUrl) {
                try {
                    URL.revokeObjectURL(tempBlobUrl);
                } catch {
                    /* ignore */
                }
            }
        }
    }

    await assetStore.saveBlobAsset(assetId, normalized, source, 'local');

    // 对齐画布本地入图：content = 磁盘 preview（convertFileSrc），禁止长期挂 blob:
    try {
        const { resolveLocalUrlForInputImageCanvas } = await import('./inputImageCanvasDrop');
        const drop = await resolveLocalUrlForInputImageCanvas(`asset://${assetId}`, {
            assetId,
            nodeName: typeof payload.nodeName === 'string' ? payload.nodeName : undefined,
        });
        if (drop?.mediaType === 'image') {
            return dropResultToCodexBridge(drop, payload, source);
        }
    } catch (err) {
        console.warn('[CodexImageBridge] 本地稳态预览失败，回退缩略图:', err);
    }

    let displayUrl = '';
    let fullObjectUrl = '';
    try {
        fullObjectUrl = URL.createObjectURL(normalized);
        const { url } = await createThumbnailForAi(fullObjectUrl, CODEX_INPUT_THUMB_MAX);
        displayUrl = url;
    } catch {
        displayUrl = URL.createObjectURL(normalized);
    } finally {
        if (fullObjectUrl) {
            try {
                URL.revokeObjectURL(fullObjectUrl);
            } catch {
                /* ignore */
            }
        }
    }

    if (displayUrl.startsWith('blob:')) {
        registerDisplayUrlAssetId(displayUrl, assetId);
    }

    const settings: Record<string, unknown> = {
        ...(payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
            ? (payload.settings as Record<string, unknown>)
            : {}),
        mediaType: 'image',
        disableThumbnailCreationOnImport: true,
        _assetId: assetId,
        _contentAssetId: assetId,
        _localCacheAssetId: assetId,
        _codexSourceUrl: source,
    };

    return {
        content: displayUrl,
        settings,
        nodeName: typeof payload.nodeName === 'string' ? payload.nodeName : undefined,
        _contentAssetId: assetId,
    };
}

function pickOssUrlCandidate(...candidates: Array<string | undefined | null>): string {
    for (const candidate of candidates) {
        const value = String(candidate || '').trim();
        if (value && isOssPublicHttpUrl(value)) return value;
    }
    return '';
}

/** 全局 OSS 回传：清掉节点上残留的本地 assetId，避免历史被标成「本地缓存」。 */
export function clearCodexLocalAssetSettings(
    settings: Record<string, unknown>,
): Record<string, unknown> {
    return {
        ...settings,
        _globalOssUrlOnly: true,
        [OSS_URL_ONLY_MODE_KEY]: true,
        _assetId: undefined,
        _contentAssetId: undefined,
        _localCacheAssetId: undefined,
        _thumbnailAssetId: undefined,
        _blobUrl: undefined,
        _canvasDisplayPreviewUrl: undefined,
        _mjAssetIds: undefined,
        _mjPreviewAssetIds: undefined,
    };
}

export function isCodexOssBridgeResult(
    bridged: Pick<CodexImageBridgeResult, 'content' | 'settings'>,
): boolean {
    const settings = bridged.settings || {};
    const remote = String(settings._ossRemoteUrl || '').trim();
    const display = String(bridged.content || '').trim();
    const urlOnly = settings[OSS_URL_ONLY_MODE_KEY] === true || settings._globalOssUrlOnly === true;
    return urlOnly && (isOssPublicHttpUrl(remote) || isOssPublicHttpUrl(display));
}

function dropResultToCodexBridge(
    drop: InputImageCanvasDropResult,
    payload: Record<string, unknown>,
    sourceUrl?: string,
): CodexImageBridgeResult {
    let settings: Record<string, unknown> = {
        ...(payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
            ? (payload.settings as Record<string, unknown>)
            : {}),
        ...drop.settings,
    };
    if (sourceUrl) settings._codexSourceUrl = sourceUrl;

    const provisional: CodexImageBridgeResult = {
        content: drop.content,
        settings,
        nodeName: drop.nodeName || (typeof payload.nodeName === 'string' ? payload.nodeName : undefined),
    };
    if (isCodexOssBridgeResult(provisional)) {
        settings = clearCodexLocalAssetSettings(settings);
        return {
            ...provisional,
            settings,
            _contentAssetId: undefined,
        };
    }

    const localAssetId = String(
        settings._localCacheAssetId || settings._contentAssetId || settings._assetId || '',
    ).trim();

    return {
        ...provisional,
        settings,
        _contentAssetId: localAssetId || undefined,
    };
}

/** 全局 OSS / 图床 HTTPS：与历史/预览「发送到画布」一致，避免误落本地 blob */
async function resolveCodexBridgeFromOssUrl(
    ossUrl: string,
    payload: Record<string, unknown>,
    options?: { assetId?: string },
): Promise<CodexImageBridgeResult | null> {
    const normalized = String(ossUrl || '').trim();
    if (!isOssPublicHttpUrl(normalized)) return null;

    try {
        const { resolveUrlForInputImageCanvas } = await import('./inputImageCanvasDrop');
        const drop = await resolveUrlForInputImageCanvas(normalized, {
            nodeName: typeof payload.nodeName === 'string' ? payload.nodeName : undefined,
            assetId: isGlobalOssUploadEnabled() ? undefined : options?.assetId,
        });
        if (!drop || drop.mediaType !== 'image') return null;
        return dropResultToCodexBridge(drop, payload, normalized);
    } catch (err) {
        console.warn('[CodexImageBridge] OSS input-image 归一化失败:', err);
        return null;
    }
}

async function resolveFromAssetId(
    assetId: string,
    payload: Record<string, unknown>,
): Promise<CodexImageBridgeResult | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    // 全局 OSS 模式：先把本地资产上传 OSS，用 OSS URL 入画布（避免「开了全局 OSS 仍走本地缓存」）。
    // buildCodexImageBridgeFromBlob 内部 OSS 上传失败时会自动回退本地落盘。
    if (isGlobalOssUploadEnabled()) {
        try {
            const blob = await assetStore.getAssetBlob(id);
            if (blob?.size) {
                const fromOss = await buildCodexImageBridgeFromBlob(blob, payload, id, `asset://${id}`);
                if (fromOss) return fromOss;
            }
        } catch (err) {
            console.warn('[CodexImageBridge] 全局 OSS 上传本地资产失败，回退本地入图:', id, err);
        }
    }
    // 优先走画布本地入图路径：只挂 preview convertFileSrc，不先把原图 Blob 拉进堆
    try {
        const { resolveLocalUrlForInputImageCanvas } = await import('./inputImageCanvasDrop');
        const drop = await resolveLocalUrlForInputImageCanvas(`asset://${id}`, {
            assetId: id,
            nodeName: typeof payload.nodeName === 'string' ? payload.nodeName : undefined,
        });
        if (drop?.mediaType === 'image') {
            return dropResultToCodexBridge(drop, payload, `asset://${id}`);
        }
    } catch (err) {
        console.warn('[CodexImageBridge] assetId 稳态入画布失败，回退读盘:', id, err);
    }
    try {
        const blob = await assetStore.getAssetBlob(id);
        if (!blob?.size) return null;
        return buildCodexImageBridgeFromBlob(blob, payload, id, `asset://${id}`);
    } catch (err) {
        console.warn('[CodexImageBridge] 从 assetId 恢复失败:', id, err);
        return null;
    }
}

function pickChatAssetForPayload(
    rawContent: string,
    payload: Record<string, unknown>,
    chatAssets?: ChatAgentImageAssetHint[],
    assetCursor?: MutableRefObject<number>,
): ChatAgentImageAssetHint | null {
    if (!chatAssets?.length) return null;

    const explicitId = String(
        payload.assetId ||
            payload._assetId ||
            payload._contentAssetId ||
            payload._localCacheAssetId ||
            '',
    ).trim();
    if (explicitId) {
        const matched = chatAssets.find((item) => item.assetId === explicitId);
        if (matched) return matched;
    }

    const indexRaw = payload.imageIndex ?? payload.attachmentIndex ?? payload.chatImageIndex;
    if (typeof indexRaw === 'number' && indexRaw >= 1 && indexRaw <= chatAssets.length) {
        return chatAssets[indexRaw - 1];
    }

    const trimmed = String(rawContent || '').trim();
    if (trimmed) {
        const matched = chatAssets.find(
            (item) => item.url && urlsLooselyMatch(trimmed, item.url),
        );
        if (matched?.assetId) return matched;
        if (isGatewayOrRemoteImageUrl(trimmed)) {
            if (assetCursor && assetCursor.current < chatAssets.length) {
                return chatAssets[assetCursor.current++];
            }
            if (chatAssets.length === 1 && chatAssets[0].assetId) {
                return chatAssets[0];
            }
        }
    }

    if (assetCursor && assetCursor.current < chatAssets.length) {
        return chatAssets[assetCursor.current++];
    }

    if (chatAssets.length === 1 && chatAssets[0].assetId) {
        return chatAssets[0];
    }
    return null;
}

/**
 * Chat Agent / Codex 创建 input-image：
 * - 图床/OSS HTTPS → 与「发送到画布」一致走 OSS 逻辑
 * - 本地 asset / data / blob / 路径 → 走本地缓存
 */
export async function resolveCanvasAgentInputImagePayload(
    payload: Record<string, unknown>,
    chatAssets?: ChatAgentImageAssetHint[],
    assetCursor?: MutableRefObject<number>,
): Promise<CodexImageBridgeResult | null> {
    const explicitId = String(
        payload.assetId ||
            payload._assetId ||
            payload._contentAssetId ||
            payload._localCacheAssetId ||
            '',
    ).trim();

    const rawContent = String(
        payload.content ||
            payload.url ||
            payload.imageUrl ||
            payload.filePath ||
            payload.path ||
            '',
    ).trim();

    const chatAsset = pickChatAssetForPayload(rawContent, payload, chatAssets, assetCursor);
    const ossUrl = pickOssUrlCandidate(
        chatAsset?.url,
        rawContent,
        typeof payload.url === 'string' ? payload.url : undefined,
        typeof payload.imageUrl === 'string' ? payload.imageUrl : undefined,
        typeof payload.content === 'string' ? payload.content : undefined,
        chatAsset?.displayUrl,
    );
    if (ossUrl) {
        if (isGlobalOssUploadEnabled() && chatAsset?.url && chatAsset?.displayUrl) {
            try {
                const { buildInputImageCanvasDropFromOss } = await import('./inputImageCanvasDrop');
                const remote = isOssBareOriginalImageUrl(chatAsset.url)
                    ? chatAsset.url
                    : pickOssUrlCandidate(chatAsset.url, ossUrl);
                const display = pickOssUrlCandidate(chatAsset.displayUrl) || remote;
                if (display && isOssPublicHttpUrl(display)) {
                    const drop = buildInputImageCanvasDropFromOss(display, remote || display, {
                        nodeName: typeof payload.nodeName === 'string' ? payload.nodeName : undefined,
                    });
                    if (drop?.mediaType === 'image') {
                        return dropResultToCodexBridge(drop, payload, remote || display);
                    }
                }
            } catch (err) {
                console.warn('[CodexImageBridge] Chat OSS 成对入画布失败，回退单 URL:', err);
            }
        }
        const fromOss = await resolveCodexBridgeFromOssUrl(ossUrl, payload, {
            assetId: explicitId || chatAsset?.assetId,
        });
        if (fromOss) return fromOss;
    }

    if (explicitId) {
        const fromAsset = await resolveFromAssetId(explicitId, payload);
        if (fromAsset) return fromAsset;
    }

    if (chatAsset?.assetId) {
        const fromChat = await resolveFromAssetId(chatAsset.assetId, payload);
        if (fromChat) return fromChat;
    }

    if (!rawContent && chatAsset?.assetId) {
        return resolveFromAssetId(chatAsset.assetId, payload);
    }

    return resolveCodexInputImagePayload(payload);
}

/**
 * Codex 本地桥 create_node(input-image) 可能传入 Windows 路径 / file:// / HTTP / data / blob。
 * OSS HTTPS 走 OSS 节点；其余统一转成画布 content=缩略图 blob，settings/_contentAssetId=原图缓存 id。
 */
export async function resolveCodexInputImagePayload(payload: Record<string, unknown>): Promise<CodexImageBridgeResult | null> {
    const rawContent = String(
        payload.content ||
            payload.url ||
            payload.imageUrl ||
            payload.filePath ||
            payload.path ||
            '',
    ).trim();
    if (!rawContent) return null;

    const ossUrl = pickOssUrlCandidate(rawContent);
    if (ossUrl) {
        const explicitId = String(
            payload.assetId || payload._assetId || payload._contentAssetId || payload._localCacheAssetId || '',
        ).trim();
        const fromOss = await resolveCodexBridgeFromOssUrl(ossUrl, payload, {
            assetId: explicitId || undefined,
        });
        if (fromOss) return fromOss;
    }

    const loaded = await blobFromContent(rawContent);
    if (!loaded?.blob?.size) return null;

    const explicitId = String(payload.assetId || payload._assetId || payload._contentAssetId || '').trim();
    const existingDisplayAssetId = getAssetIdForDisplayBlobUrl(rawContent);
    const assetId =
        explicitId ||
        existingDisplayAssetId ||
        `codex_input_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const result = await buildCodexImageBridgeFromBlob(loaded.blob, payload, assetId, loaded.source);
    if (!result) return null;

    if (rawContent.startsWith('blob:')) {
        result.settings._blobUrl = rawContent;
    }
    return result;
}
