/**
 * 纯七牛云零服务器画布分享存储与本地分享记录管理。
 *
 * 复用现有七牛云原语（mediaHostingPutBytes / mediaHostingDeleteObject），
 * 不依赖任何后端服务器，不读取或上传任何生成历史和密钥。
 */

import { invoke } from '@tauri-apps/api/core';
import {
    getMediaHostingProvider,
    getQiniuDomainConfigWarning,
    getQiniuPublicUrlScheme,
    isMediaHostingConfigured,
    loadMediaHostingOssConfig,
    normalizeQiniuDomain,
    normalizeQiniuRegion,
    type MediaHostingOssConfig,
} from './mediaHostingOss';
import {
    isMediaHostingNotFoundError,
    mediaHostingDeleteObject,
    mediaHostingPutBytes,
} from './mediaHostingBackupStorage';
import {
    buildCanvasShareMediaObjectKey,
    buildCanvasShareSnapshotObjectKey,
    buildCanvasShareSnapshotUrl,
    decodeCanvasShareCode,
    encodeCanvasShareCode,
    generateCanvasShareId,
} from './canvasShareCode';
import {
    buildSharedCanvasSnapshot,
    isAudioMediaUrl,
    isVideoMediaUrl,
    parseSharedCanvasSnapshot,
    recoverVideoUrlFromSnapshotProcess,
    type CanvasShareSourceDocument,
    type SharedCanvasSnapshotV1,
} from './canvasShareSnapshot';
import { resolveGlobalOssThumbnailToOriginalUrl } from './globalOssMaterial';
import type { CanvasNode } from '../types';
import { fetchRemoteImageAsBlob } from './tauriBinaryIpc';
import { isTauriEnvironment } from './tauriProxy';

export const CANVAS_SHARE_RECORDS_KEY = 'qiaodoumayi_canvas_shares_v1';
export const CANVAS_SHARE_RECORDS_EVENT = 'qiaodoumayi-canvas-shares-changed';

export type CanvasShareRecord = {
    shareId: string;
    shareCode: string;
    projectId: string | null;
    projectName: string;
    isPublic: boolean;
    nodeCount: number;
    mediaCount: number;
    skippedLocalMediaCount: number;
    createdAt: number;
    updatedAt: number;
};

type ShareListeners = Set<() => void>;
const listeners: ShareListeners = new Set();

function emitRecordsChanged(): void {
    listeners.forEach((fn) => fn());
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(CANVAS_SHARE_RECORDS_EVENT));
    }
}

export function subscribeCanvasShareRecords(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

let cachedRecords: CanvasShareRecord[] | null = null;

export function listCanvasShareRecords(): CanvasShareRecord[] {
    if (cachedRecords) return cachedRecords;
    try {
        const raw = localStorage.getItem(CANVAS_SHARE_RECORDS_KEY);
        if (!raw) {
            cachedRecords = [];
            return cachedRecords;
        }
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) {
            cachedRecords = [];
            return cachedRecords;
        }
        cachedRecords = parsed
            .filter((item): item is CanvasShareRecord => Boolean(item && typeof item === 'object' && typeof (item as CanvasShareRecord).shareId === 'string' && typeof (item as CanvasShareRecord).shareCode === 'string'))
            .sort((a, b) => b.updatedAt - a.updatedAt);
        return cachedRecords;
    } catch {
        cachedRecords = [];
        return cachedRecords;
    }
}

function saveCanvasShareRecords(records: CanvasShareRecord[]): void {
    const sorted = [...records].sort((a, b) => b.updatedAt - a.updatedAt);
    cachedRecords = sorted;
    try {
        localStorage.setItem(CANVAS_SHARE_RECORDS_KEY, JSON.stringify(sorted));
    } catch {
        /* ignore quota errors */
    }
    emitRecordsChanged();
}

export function getCanvasShareRecordForProject(projectId: string | null): CanvasShareRecord | null {
    if (!projectId) return null;
    return listCanvasShareRecords().find((r) => r.projectId === projectId) ?? null;
}

export function getQiniuShareReadiness(): {
    ready: boolean;
    warning?: string;
    reason?: string;
} {
    const cfg = loadMediaHostingOssConfig();
    const provider = getMediaHostingProvider(cfg);
    if (provider !== 'qiniu') {
        return {
            ready: false,
            reason: '当前图床不是七牛云。请在「设置 → 画布功能 → 图床」切换到七牛云并填写配置。',
        };
    }
    if (!isMediaHostingConfigured(cfg)) {
        return {
            ready: false,
            reason: '请先在「设置 → 画布功能 → 图床 → 七牛云」填写 Bucket、区域、外链域名和密钥。',
        };
    }
    if (!isTauriEnvironment()) {
        return {
            ready: false,
            reason: '七牛云公开分享需在桌面端（Tauri / Electron）中使用。',
        };
    }
    const domainWarn = getQiniuDomainConfigWarning(cfg.qiniuDomain);
    if (domainWarn) {
        return { ready: false, reason: domainWarn };
    }
    const host = normalizeQiniuDomain(cfg.qiniuDomain);
    const scheme = getQiniuPublicUrlScheme(host);
    return {
        ready: true,
        warning: scheme === 'http' ? '当前为七牛测试域名（30 天有效），建议绑定自定义 HTTPS 域名以长期稳定分享。' : undefined,
    };
}

function assertQiniuShareReady(): MediaHostingOssConfig {
    const readiness = getQiniuShareReadiness();
    if (!readiness.ready) {
        throw new Error(readiness.reason || '七牛云配置尚未就绪');
    }
    return loadMediaHostingOssConfig();
}

function upsertRecord(record: CanvasShareRecord): CanvasShareRecord {
    const next = listCanvasShareRecords().filter((item) => item.shareId !== record.shareId);
    next.unshift(record);
    saveCanvasShareRecords(next);
    return record;
}

const MAX_SHARE_LOCAL_BASE64_BYTES = 8 * 1024 * 1024;

function isLocalFetchableUrl(url: string): boolean {
    const lower = url.trim().toLowerCase();
    return (
        lower.startsWith('blob:') ||
        lower.startsWith('asset:') ||
        lower.includes('asset.localhost') ||
        lower.includes('tauri.localhost')
    );
}

function isPublicPlayableHttp(url: unknown): boolean {
    if (typeof url !== 'string') return false;
    const lower = url.trim().toLowerCase();
    if (!/^https?:\/\//.test(lower)) return false;
    return !(
        lower.includes('asset.localhost') ||
        lower.includes('tauri.localhost') ||
        lower.includes('qiniucs.com') ||
        lower.includes('localhost:') ||
        lower.includes('127.0.0.1')
    );
}

function guessVideoAudioMimeAndExt(url: string, blobType: string, kind: 'video' | 'audio'): { mime: string; ext: string } {
    const m = blobType.toLowerCase();
    if (kind === 'audio') {
        if (m.includes('wav') || /\.wav(\?|$)/i.test(url)) return { mime: 'audio/wav', ext: 'wav' };
        if (m.includes('m4a') || /\.m4a(\?|$)/i.test(url)) return { mime: 'audio/mp4', ext: 'm4a' };
        if (m.includes('ogg') || /\.ogg(\?|$)/i.test(url)) return { mime: 'audio/ogg', ext: 'ogg' };
        if (m.includes('flac') || /\.flac(\?|$)/i.test(url)) return { mime: 'audio/flac', ext: 'flac' };
        return { mime: 'audio/mpeg', ext: 'mp3' };
    }
    if (m.includes('webm') || /\.webm(\?|$)/i.test(url)) return { mime: 'video/webm', ext: 'webm' };
    if (m.includes('quicktime') || /\.mov(\?|$)/i.test(url)) return { mime: 'video/quicktime', ext: 'mov' };
    return { mime: 'video/mp4', ext: 'mp4' };
}

/**
 * 若视频/音频节点在分享人本地为非公开远端链或小体积本地文件，
 * 发布时自动浅拷贝上传到 shared-canvases/<shareId>/m/，确保查看者可正常播放，且不修改原画布节点。
 * - HTTP(S) 链接一律走 Rust `qiniu_put_object_from_url`（零 JS 堆占用、无 Base64 膨胀）；
 * - 本地文件（asset.localhost / blob:）受限于当前 Base64 JSON IPC，仅放行 <= 8MB，避免大图/长视频把 JS 堆打爆卡死。
 */
async function ensureShareableVideoAndAudioNodes(
    nodes: CanvasNode[],
    shareId: string,
    scheme: 'http' | 'https',
    domain: string,
    cfg: MediaHostingOssConfig,
): Promise<{ nodes: CanvasNode[]; skippedOversizedLocalCount: number; failedUploadCount: number }> {
    const clonedNodes = [...nodes];
    let uploadSeq = 0;
    let skippedOversizedLocalCount = 0;
    let failedUploadCount = 0;

    for (let i = 0; i < clonedNodes.length; i += 1) {
        const node = clonedNodes[i];
        const st = (node.settings ?? {}) as Record<string, unknown>;
        const isVideoNode = node.type === 'video-input' || node.type === 'gen-video' || node.previewType === 'video';
        const isAudioNode = node.type === 'gen-music' || node.type === 'gen-speech' || node.previewType === 'audio';
        if (!isVideoNode && !isAudioNode) continue;

        const kind: 'video' | 'audio' = isVideoNode ? 'video' : 'audio';
        const genImages = Array.isArray(st.generatedImages)
            ? (st.generatedImages as Array<{ fullUrl?: unknown; videoUrl?: unknown; originalUrl?: unknown; url?: unknown; thumbUrl?: unknown }>)
            : [];
        const versionCandidates: unknown[] = [];
        if (Array.isArray(st.generationVersions) && st.generationVersions.length > 0) {
            const versions = st.generationVersions as Array<Record<string, unknown>>;
            const activeIdx = Math.max(0, Math.min(Number(st.activeGenerationVersionIndex ?? 0), versions.length - 1));
            const ordered = [versions[activeIdx], ...versions.filter((_, idx) => idx !== activeIdx)];
            for (const ver of ordered) {
                if (!ver || typeof ver !== 'object') continue;
                versionCandidates.push(ver._ossRemoteUrl, ver.videoUrl, ver.fullUrl, ver.url, ver.content);
            }
        }
        const rawCandidates = [
            st._ossRemoteUrl,
            st.previewOssRemoteUrl,
            st._sourceRemoteResultUrl,
            st.videoUrl,
            st.klingVideoUrl,
            st.remoteVideoUrl,
            st._remoteVideoUrl,
            st.originalResultUrl,
            st.audioUrl,
            st._localVideoPlaybackUrl,
            node.selectedPreviewVideo,
            ...(Array.isArray(node.previewMjVideos) ? node.previewMjVideos : []),
            ...(Array.isArray(node.previewMjImages) ? node.previewMjImages : []),
            ...genImages.flatMap((g) => [g?.fullUrl, g?.videoUrl, g?.originalUrl, g?.url, g?.thumbUrl]),
            ...versionCandidates,
            st._ossThumbnailUrl,
            node.videoPosterUrl,
            st.videoPosterUrl,
            node.content,
            st._pendingRemoteResultUrl,
        ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

        const allCandidates: string[] = [];
        const seenCandidates = new Set<string>();
        const pushCandidate = (u: string | null | undefined) => {
            if (!u) return;
            const trimmed = u.trim();
            if (!trimmed || seenCandidates.has(trimmed)) return;
            seenCandidates.add(trimmed);
            allCandidates.push(trimmed);
        };
        for (const u of rawCandidates) {
            pushCandidate(u);
            if (kind === 'video') {
                const recovered = recoverVideoUrlFromSnapshotProcess(u);
                if (recovered) pushCandidate(recovered);
                const mapped = resolveGlobalOssThumbnailToOriginalUrl(u);
                if (mapped) pushCandidate(mapped);
            }
        }

        const alreadyPublic = allCandidates.some((u) => {
            if (!isPublicPlayableHttp(u)) return false;
            return kind === 'video' ? isVideoMediaUrl(u) : isAudioMediaUrl(u);
        });
        if (alreadyPublic) continue;

        const remoteHttpCandidate = allCandidates.find(
            (u) => /^https?:\/\//i.test(u) && !isLocalFetchableUrl(u) && (kind === 'video' ? isVideoMediaUrl(u) : isAudioMediaUrl(u)),
        );
        const localCandidate = allCandidates.find((u) => isLocalFetchableUrl(u));
        if (!remoteHttpCandidate && !localCandidate) continue;

        try {
            if (remoteHttpCandidate) {
                const { mime, ext } = guessVideoAudioMimeAndExt(remoteHttpCandidate, '', kind);
                uploadSeq += 1;
                // 路径含 /videos/ 或 /audio/，确保 Rust rehost_accept_for_object_key 发送正确 Accept 头
                const subDir = kind === 'video' ? 'videos' : 'audio';
                const key = buildCanvasShareMediaObjectKey(shareId, `${subDir}/${kind === 'video' ? 'vid' : 'aud'}_${uploadSeq}.${ext}`);
                // Rust 端直接流式拉取并上传七牛，避免原视频进入 WebView JS 堆与 Base64 序列化
                await invoke<unknown>('qiniu_put_object_from_url', {
                    args: {
                        region: normalizeQiniuRegion(cfg.endpoint),
                        bucket: cfg.bucket.trim(),
                        object_key: key,
                        access_key_id: cfg.accessKeyId.trim(),
                        access_key_secret: cfg.accessKeySecret.trim(),
                        domain,
                        source_url: remoteHttpCandidate,
                        content_type: mime,
                    },
                });
                const publicUrl = `${scheme}://${domain}/${key}`;
                clonedNodes[i] = {
                    ...node,
                    settings: {
                        ...st,
                        _ossRemoteUrl: publicUrl,
                        ...(kind === 'audio' ? { audioUrl: publicUrl } : { videoUrl: publicUrl }),
                    },
                };
                continue;
            }

            if (localCandidate) {
                const headLen = await fetch(localCandidate, { method: 'HEAD' })
                    .then((r) => Number(r.headers.get('content-length') || '0'))
                    .catch(() => 0);
                if (headLen > MAX_SHARE_LOCAL_BASE64_BYTES) {
                    skippedOversizedLocalCount += 1;
                    console.warn('[canvasShareStorage] 跳过超过 8MB 的本地音视频补传，避免 JS 堆膨胀卡死:', node.id, headLen);
                    continue;
                }
                const res = await fetch(localCandidate);
                if (!res.ok) {
                    failedUploadCount += 1;
                    continue;
                }
                const blob = await res.blob();
                if (!blob.size || blob.size > MAX_SHARE_LOCAL_BASE64_BYTES) {
                    if (blob.size > MAX_SHARE_LOCAL_BASE64_BYTES) {
                        skippedOversizedLocalCount += 1;
                        console.warn('[canvasShareStorage] 跳过超过 8MB 的本地音视频补传，避免 JS 堆膨胀卡死:', node.id, blob.size);
                    }
                    continue;
                }
                const { mime, ext } = guessVideoAudioMimeAndExt(localCandidate, blob.type, kind);
                uploadSeq += 1;
                const subDir = kind === 'video' ? 'videos' : 'audio';
                const key = buildCanvasShareMediaObjectKey(shareId, `${subDir}/${kind === 'video' ? 'vid' : 'aud'}_${uploadSeq}.${ext}`);
                const bytes = new Uint8Array(await blob.arrayBuffer());
                await mediaHostingPutBytes(key, bytes, mime, cfg);
                const publicUrl = `${scheme}://${domain}/${key}`;
                clonedNodes[i] = {
                    ...node,
                    settings: {
                        ...st,
                        _ossRemoteUrl: publicUrl,
                        ...(kind === 'audio' ? { audioUrl: publicUrl } : { videoUrl: publicUrl }),
                    },
                };
            }
        } catch (err) {
            failedUploadCount += 1;
            console.warn('[canvasShareStorage] 补传本地音视频到分享空间失败:', node.id, err);
        }
    }

    return { nodes: clonedNodes, skippedOversizedLocalCount, failedUploadCount };
}

export async function publishCanvasShare(input: {
    projectId: string | null;
    source: CanvasShareSourceDocument;
    existingShareId?: string;
    resetCode?: boolean;
}): Promise<CanvasShareRecord> {
    const cfg = assertQiniuShareReady();
    const existing = input.existingShareId
        ? listCanvasShareRecords().find((r) => r.shareId === input.existingShareId)
        : input.projectId
          ? getCanvasShareRecordForProject(input.projectId)
          : null;

    const now = Date.now();
    const replacingOldId = Boolean(existing && input.resetCode);
    const shareId = replacingOldId || !existing ? generateCanvasShareId() : existing.shareId;
    const createdAt = existing && !replacingOldId ? existing.createdAt : now;

    const domain = normalizeQiniuDomain(cfg.qiniuDomain);
    const scheme = getQiniuPublicUrlScheme(domain);
    const ensured = await ensureShareableVideoAndAudioNodes(
        input.source.nodes,
        shareId,
        scheme,
        domain,
        cfg,
    );

    const built = buildSharedCanvasSnapshot(
        {
            ...input.source,
            nodes: ensured.nodes,
        },
        {
            bucket: cfg.bucket,
            accessKeyId: cfg.accessKeyId,
            accessKeySecret: cfg.accessKeySecret,
            qiniuDomain: cfg.qiniuDomain,
        },
        {
            createdAt,
            updatedAt: now,
            resolveOriginalUrl: resolveGlobalOssThumbnailToOriginalUrl,
        },
    );

    const objectKey = buildCanvasShareSnapshotObjectKey(shareId);
    await mediaHostingPutBytes(objectKey, built.jsonBytes, 'application/json', cfg);

    // 若用户选择重置分享码，上传新快照成功后再删除旧快照，确保无缝切换
    if (replacingOldId && existing) {
        try {
            await mediaHostingDeleteObject(buildCanvasShareSnapshotObjectKey(existing.shareId), cfg);
        } catch (e) {
            if (!isMediaHostingNotFoundError(e)) {
                console.warn('[canvasShareStorage] 清理旧分享快照失败:', e);
            }
        }
    }

    const shareCode = encodeCanvasShareCode({ scheme, domain, shareId });

    const record: CanvasShareRecord = {
        shareId,
        shareCode,
        projectId: input.projectId,
        projectName: built.snapshot.projectName,
        isPublic: true,
        nodeCount: built.nodeCount,
        mediaCount: built.mediaCount,
        skippedLocalMediaCount: Math.max(
            built.skippedLocalMediaCount,
            ensured.skippedOversizedLocalCount + ensured.failedUploadCount,
        ),
        createdAt,
        updatedAt: now,
    };

    if (replacingOldId && existing) {
        const filtered = listCanvasShareRecords().filter((item) => item.shareId !== existing.shareId);
        filtered.unshift(record);
        saveCanvasShareRecords(filtered);
        return record;
    }

    return upsertRecord(record);
}

/** 设为不公开：删除七牛上的 snapshot.json，原画布图片不受任何影响 */
export async function unpublishCanvasShare(shareId: string): Promise<CanvasShareRecord> {
    const cfg = assertQiniuShareReady();
    const record = listCanvasShareRecords().find((r) => r.shareId === shareId);
    if (!record) {
        throw new Error('未找到对应的分享记录');
    }
    try {
        await mediaHostingDeleteObject(buildCanvasShareSnapshotObjectKey(shareId), cfg);
    } catch (e) {
        if (!isMediaHostingNotFoundError(e)) throw e;
    }
    return upsertRecord({
        ...record,
        isPublic: false,
        updatedAt: Date.now(),
    });
}

/** 移除分享记录并删除云端快照 */
export async function removeCanvasShareRecord(shareId: string): Promise<void> {
    const record = listCanvasShareRecords().find((r) => r.shareId === shareId);
    if (!record) return;
    if (record.isPublic) {
        const readiness = getQiniuShareReadiness();
        if (!readiness.ready) {
            throw new Error(readiness.reason || '请先配置七牛云再删除云端公开快照');
        }
        const cfg = loadMediaHostingOssConfig();
        try {
            await mediaHostingDeleteObject(buildCanvasShareSnapshotObjectKey(shareId), cfg);
        } catch (e) {
            if (!isMediaHostingNotFoundError(e)) throw e;
        }
    }
    saveCanvasShareRecords(listCanvasShareRecords().filter((r) => r.shareId !== shareId));
}

function base64ToUtf8(b64: string): string {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
}

/** 通过分享码拉取只读画布快照（免 AK/SK、带时间戳绕过 CDN 缓存） */
export async function fetchCanvasShareByCode(rawCode: string): Promise<{
    shareCode: string;
    shareId: string;
    snapshot: SharedCanvasSnapshotV1;
}> {
    const decoded = decodeCanvasShareCode(rawCode);
    const url = buildCanvasShareSnapshotUrl(decoded, Date.now());
    let jsonText = '';

    if (isTauriEnvironment()) {
        try {
            const blob = await fetchRemoteImageAsBlob(url);
            jsonText = await blob.text();
        } catch {
            // 兜底：若二进制下载指令不可用，退回免鉴权 qiniu_get_object
            try {
                const res = await invoke<{ body_base64: string }>('qiniu_get_object', {
                    args: {
                        domain: decoded.domain,
                        object_key: buildCanvasShareSnapshotObjectKey(decoded.shareId),
                    },
                });
                jsonText = base64ToUtf8(String(res?.body_base64 || ''));
            } catch {
                throw new Error('该分享已设为不公开、已失效或分享码有误');
            }
        }
    } else {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) {
            throw new Error('该分享已设为不公开、已失效或分享码有误');
        }
        jsonText = await res.text();
    }

    if (!jsonText.trim().startsWith('{')) {
        throw new Error('该分享已设为不公开、已失效或分享码有误');
    }
    const snapshot = parseSharedCanvasSnapshot(jsonText);
    return {
        shareCode: String(rawCode || '').replace(/[\s\u200b\ufeff\u3000]+/g, ''),
        shareId: decoded.shareId,
        snapshot,
    };
}
