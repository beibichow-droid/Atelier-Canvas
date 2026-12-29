/**
 * 统一素材准备入口：解析 local-asset:// / assetId / blob: / data: / https / asset.localhost。
 * 有本地磁盘文件时优先返回 local-file，不要提前读成 Blob。
 * 保持「活 blob 优先于旧 node.id 磁盘文件」：仅当 displayUrl→assetId 映射一致时才升级磁盘。
 */

import { getAssetIdForDisplayBlobUrl } from '../helpers';
import { isRemoteHttpUrl, isTauriAssetProtocolUrl } from '../canvasStorageMode';
import { lookupModelAssetCapability } from './modelAssetCapability';
import { resolveEffectiveApiAssetTransportMode, getApiAssetTransportMode } from './apiAssetTransportMode';
import { assertInlineBase64Allowed, assertInlineBase64DataUrlAllowed } from './base64Limits';
import type {
    ApiAssetTransportMode,
    PrepareAssetForModelOptions,
    PreparedModelAsset,
} from './types';

function decodeLocalAssetId(ref: string): string | null {
    const t = String(ref || '').trim();
    if (!t.startsWith('local-asset://')) return null;
    const raw = t.replace(/^local-asset:\/\//, '').trim();
    if (!raw) return null;
    try {
        return decodeURIComponent(raw) || raw;
    } catch {
        return raw;
    }
}

function looksLikeBareAssetId(ref: string): boolean {
    const t = String(ref || '').trim();
    if (!t || t.includes('://') || t.startsWith('blob:') || t.startsWith('data:')) return false;
    if (/^https?:\/\//i.test(t)) return false;
    if (isTauriAssetProtocolUrl(t)) return false;
    // 常见 assetId：无路径分隔或仅含安全字符
    return /^[A-Za-z0-9_.:-]+$/.test(t) && t.length >= 4;
}

async function tryLocalFileFromAssetId(
    assetId: string,
): Promise<Extract<PreparedModelAsset, { type: 'local-file' }> | null> {
    const id = String(assetId || '').trim();
    if (!id) return null;
    try {
        const { localCacheManager } = await import('../../hooks/useCacheDirectory');
        const abs = await localCacheManager.getAssetSourcePath(id);
        if (!abs) return null;
        const meta = localCacheManager.getAssetManifestMeta(id);
        // 确认文件存在（不读内容）
        try {
            const { exists } = await import('@tauri-apps/plugin-fs');
            if (!(await exists(abs))) return null;
        } catch {
            // 非 Tauri 或 fs 不可用：仍返回路径元数据，由适配器决定
        }
        return {
            type: 'local-file',
            assetId: id,
            absolutePath: abs,
            mimeType: meta?.mimeType || 'application/octet-stream',
            size: meta?.size ?? 0,
        };
    } catch {
        return null;
    }
}

function mimeFromDataUrl(dataUrl: string): string {
    const m = /^data:([^;,]+)/i.exec(String(dataUrl || ''));
    return m?.[1] || 'application/octet-stream';
}

function guessFileName(mime: string, fallback: string): string {
    const m = String(mime || '').toLowerCase();
    if (m.includes('png')) return `${fallback}.png`;
    if (m.includes('webp')) return `${fallback}.webp`;
    if (m.includes('jpeg') || m.includes('jpg')) return `${fallback}.jpg`;
    if (m.includes('mp4')) return `${fallback}.mp4`;
    if (m.includes('webm')) return `${fallback}.webm`;
    return fallback;
}

/**
 * 仅在适配器明确要求 Blob / Base64 时调用：把 PreparedModelAsset 物化为 Blob。
 * 视频默认拒绝（除非 allowReadVideoBlob）。
 */
export async function materializePreparedAssetBlob(
    prepared: PreparedModelAsset,
    opts?: {
        allowReadVideoBlob?: boolean;
        /** 远程 URL 是否走 2048px JPEG 压缩；OSS 原图直发 multipart 时传 false，保留原字节、不进 Canvas 解码。 */
        compressRemote?: boolean;
    },
): Promise<Blob> {
    if (prepared.type === 'blob') return prepared.blob;
    if (prepared.type === 'base64') {
        assertInlineBase64DataUrlAllowed(prepared.dataUrl);
        const res = await fetch(prepared.dataUrl);
        if (!res.ok) throw new Error('data URL 读取失败');
        return res.blob();
    }
    if (prepared.type === 'url') {
        if (isTauriAssetProtocolUrl(prepared.url)) {
            throw new Error('asset.localhost URL 请先经 local-file / 磁盘路径物化，禁止当作远程下载');
        }
        const { getBlobFromUrl } = await import('../../hooks/useGeneration/helpers');
        const blob = await getBlobFromUrl(prepared.url, { compressForApi: opts?.compressRemote ?? true });
        if (blob.type.startsWith('video/') && !opts?.allowReadVideoBlob) {
            throw new Error('本地/远程视频不得为传输前检查自动读入 JS Blob');
        }
        return blob;
    }
    if (prepared.type === 'local-file') {
        if (prepared.mimeType.startsWith('video/') && !opts?.allowReadVideoBlob) {
            throw new Error('本地视频不得为传输前检查自动读入 JS Blob；请使用 direct-file 或临时上传适配器显式读盘');
        }
        const { readFileAsBlob } = await import('../tauriBinaryIpc');
        return readFileAsBlob(prepared.absolutePath);
    }
    throw new Error(`无法物化 file-id 为 Blob: ${prepared.fileId}`);
}

export async function prepareAssetForModel(
    options: PrepareAssetForModelOptions,
): Promise<PreparedModelAsset> {
    const assetRef = String(options.assetRef || '').trim();
    if (!assetRef) throw new Error('assetRef 为空');

    const modelId = String(options.modelId || '').trim();
    const capability = lookupModelAssetCapability(modelId);
    const requested: ApiAssetTransportMode =
        options.requestedTransportMode || getApiAssetTransportMode();
    const effective = resolveEffectiveApiAssetTransportMode(requested, capability);
    const purpose = options.purpose || 'image-reference';
    const allowVideoBlob = options.allowReadVideoBlob === true;

    const explicitId = String(options.assetId || '').trim();
    const fromLocalScheme = decodeLocalAssetId(assetRef);
    const mappedFromBlob = assetRef.startsWith('blob:') ? getAssetIdForDisplayBlobUrl(assetRef) : null;

    // ——— blob: / data:：活内容优先 ———
    if (assetRef.startsWith('blob:') || assetRef.startsWith('data:')) {
        if (assetRef.startsWith('data:')) {
            const mime = mimeFromDataUrl(assetRef);
            if (mime.startsWith('video/') && !allowVideoBlob) {
                throw new Error('不允许将大型视频 data URL 作为内联素材；请改用临时 OSS 或 multipart 文件');
            }
            // 粗估：data URL 长度
            if (effective === 'base64' || capability?.inputType === 'base64') {
                assertInlineBase64DataUrlAllowed(assetRef);
                return { type: 'base64', dataUrl: assetRef, mimeType: mime };
            }
            const res = await fetch(assetRef);
            if (!res.ok) throw new Error('data URL 读取失败');
            const blob = await res.blob();
            assertInlineBase64Allowed(blob.size, mime);
            return {
                type: 'blob',
                blob,
                fileName: guessFileName(mime, 'inline'),
                mimeType: mime || blob.type || 'application/octet-stream',
                liveDisplayBlob: true,
            };
        }

        // Base64 本地发参已有明确 assetId 时先走磁盘。旧逻辑先 fetch 活 blob，
        // 会把整张原图读入 JS，之后即使压成几十 KB 也已经产生数百 MB 峰值。
        if (effective === 'base64' && explicitId) {
            const local = await tryLocalFileFromAssetId(explicitId);
            if (local) return local;
        }

        // blob: — 先取活 blob；仅 mapped assetId 才升级磁盘（禁止 node.id 抢先）
        let liveBlob: Blob | null = null;
        try {
            const res = await fetch(assetRef);
            if (res.ok) {
                const b = await res.blob();
                if (b.size > 0) liveBlob = b;
            }
        } catch {
            /* 失效 */
        }

        if (liveBlob) {
            if (liveBlob.type.startsWith('video/') && !allowVideoBlob) {
                // 有映射磁盘时返回 local-file，避免把视频读进堆仅用于「准备」
                if (mappedFromBlob) {
                    const local = await tryLocalFileFromAssetId(mappedFromBlob);
                    if (local) return local;
                }
                throw new Error('视频 blob 不应在 prepare 阶段整包持有；请提供 assetId / local-file');
            }

            if (mappedFromBlob && purpose !== 'video-reference') {
                const local = await tryLocalFileFromAssetId(mappedFromBlob);
                // 升级磁盘：仅当有效映射存在；仍标记 live 路径已校验
                if (local && effective === 'direct-file') {
                    return local;
                }
                if (local && (effective === 'temporary-oss' || effective === 'base64')) {
                    // 临时 URL / base64 适配器会按需读盘；返回 local-file 避免双份 blob
                    return local;
                }
            }

            return {
                type: 'blob',
                blob: liveBlob,
                fileName: guessFileName(liveBlob.type, 'live'),
                mimeType: liveBlob.type || 'application/octet-stream',
                liveDisplayBlob: true,
                assetId: mappedFromBlob || undefined,
            };
        }

        // 失效 blob：仅用映射 / 显式 assetId / hints（hints 不应是「仅 node.id」抢先策略的唯一来源由调用方保证）
        const recoveryIds = [mappedFromBlob, explicitId, ...(options.assetIdHints || [])]
            .map((x) => String(x || '').trim())
            .filter(Boolean);
        for (const id of recoveryIds) {
            const local = await tryLocalFileFromAssetId(id);
            if (local) return local;
        }
        throw new Error('参考图 Blob URL 已失效且无法从本地缓存恢复');
    }

    // 图片引用已给出公网原图时，节点上一次生成遗留的 assetId 不能覆盖它。
    const publicUrl = isRemoteHttpUrl(assetRef);
    if (publicUrl && purpose === 'image-reference') {
        return { type: 'url', url: assetRef, temporary: false };
    }
    // ——— local-asset:// 或裸 assetId ———
    const preferredId = purpose === 'image-reference' ? fromLocalScheme || explicitId : explicitId || fromLocalScheme;
    const assetId = preferredId || (looksLikeBareAssetId(assetRef) ? assetRef : '');
    if (assetId) {
        const local = await tryLocalFileFromAssetId(assetId);
        if (local) {
            if (local.mimeType.startsWith('video/') && effective === 'base64') {
                throw new Error('不允许大型视频转 Base64');
            }
            return local;
        }
        // 视频且禁止读 Blob：无磁盘则失败；图片则继续走活 blob / assetStore 解析，勿硬抛
        if (purpose === 'video-reference' && !allowVideoBlob) {
            throw new Error(`本地视频未落盘或路径不可用: ${assetId}`);
        }
        // 图片：磁盘暂无（换图未落盘 / 仅 IDB）→ 落到下方 resolveOriginalImageBlobForGenApi
    }

    // ——— Tauri asset.localhost：反查 assetId 得 local-file ———
    if (isTauriAssetProtocolUrl(assetRef)) {
        for (const id of [explicitId, ...(options.assetIdHints || [])].map((x) => String(x || '').trim()).filter(Boolean)) {
            const local = await tryLocalFileFromAssetId(id);
            if (local) return local;
        }
        throw new Error('asset.localhost 无法反查磁盘路径：请传入 assetId');
    }

    // ——— 公网 / 其它 http(s) ———
    if (publicUrl) {
        return { type: 'url', assetId: explicitId || undefined, url: assetRef, temporary: false };
    }

    // ——— 回退：走原图 Blob 解析（图片）；保持活 blob 语义由 resolveOriginalImageBlobForGenApi 保证 ———
    if (purpose === 'video-reference' && !allowVideoBlob) {
        throw new Error(`无法解析视频素材引用（禁止自动读 Blob）: ${assetRef.slice(0, 80)}`);
    }

    const resolveRef =
        assetId && !assetRef.startsWith('blob:') && !assetRef.startsWith('data:') && !/^https?:\/\//i.test(assetRef)
            ? assetRef.startsWith('local-asset://')
                ? assetRef
                : `local-asset://${assetId}`
            : assetRef;

    const { resolveOriginalImageBlobForGenApi } = await import('../agentAliyunOssMedia');
    const blob = await resolveOriginalImageBlobForGenApi(resolveRef, {
        assetId: assetId || undefined,
        assetIdHints: options.assetIdHints,
        sourceNode: options.sourceNode as never,
        nodes: options.nodes as never,
    });
    return {
        type: 'blob',
        blob,
        fileName: guessFileName(blob.type, 'resolved'),
        mimeType: blob.type || 'image/png',
        liveDisplayBlob: assetRef.startsWith('blob:'),
        assetId: assetId || mappedFromBlob || undefined,
    };
}
