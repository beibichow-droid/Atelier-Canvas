/**
 * 将只读分享画布保存为查看者自己的独立项目：
 * - mode = 'local'：下载图片/音视频并写入新项目的本地 assets/ + assets-manifest.json
 * - mode = 'oss'：下载媒体后直传查看者自己配置的图床（七牛/阿里云/Cloudinary/POS），
 *   全程不经过中转，查看者密钥绝不接触分享人。
 */

import type { CanvasNode, Connection, NodeGroup } from '../types';
import type { ProjectPayload } from '../app/projectPersistence/projectTypes';
import {
    PROJECT_ASSET_REF,
    saveProjectAssetManifest,
    type ProjectAssetManifest,
} from './projectAssetManifest';
import {
    generateProjectId,
    saveProjectAssetBlobToFilesystem,
    saveProjectToFilesystem,
} from './projectFileStore';
import { PROJECTS_CHANGED_EVENT } from './projectStore';
import { STUDIO_PROJECTS_CHANGED_EVENT } from '../app/studioShell/studioProjectTreeStore';
import {
    isMediaHostingConfigured,
    loadMediaHostingOssConfig,
} from './mediaHostingOss';
import {
    uploadGlobalMaterialAudio,
    uploadGlobalMaterialImage,
    uploadGlobalMaterialVideo,
} from './globalOssMaterial';
import { fetchRemoteImageAsBlob } from './tauriBinaryIpc';
import { isTauriEnvironment } from './tauriProxy';
import {
    buildSharedNodeSettings,
    type SharedCanvasNodeV1,
    type SharedCanvasSnapshotV1,
    type SharedMediaKind,
} from './canvasShareSnapshot';

export type SharedCanvasImportMode = 'local' | 'oss';

export type SharedCanvasImportProgress = {
    current: number;
    total: number;
    message: string;
};

export type SharedCanvasImportResult = {
    projectId: string;
    projectName: string;
    mode: SharedCanvasImportMode;
    transferredCount: number;
    failedCount: number;
};

function inferExtFromMime(mime: string, url: string, kind: SharedMediaKind): string {
    const m = mime.toLowerCase();
    if (kind === 'video') {
        if (m.includes('webm')) return 'webm';
        if (m.includes('quicktime') || /\.mov(\?|$)/i.test(url)) return 'mov';
        return 'mp4';
    }
    if (kind === 'audio') {
        if (m.includes('wav')) return 'wav';
        if (m.includes('mp4') || m.includes('m4a') || /\.m4a(\?|$)/i.test(url)) return 'm4a';
        if (m.includes('ogg') || /\.ogg(\?|$)/i.test(url)) return 'ogg';
        if (m.includes('flac') || /\.flac(\?|$)/i.test(url)) return 'flac';
        return 'mp3';
    }
    if (m.includes('png')) return 'png';
    if (m.includes('webp')) return 'webp';
    if (m.includes('gif')) return 'gif';
    if (m.includes('jpeg') || m.includes('jpg')) return 'jpg';
    const match = url.match(/\.(png|webp|gif|jpe?g)(\?|$)/i);
    return match ? match[1].toLowerCase().replace('jpeg', 'jpg') : 'png';
}

function inferMimeFromUrl(url: string, fallbackType: string, kind: SharedMediaKind): string {
    if (kind === 'video') {
        if (fallbackType.startsWith('video/')) return fallbackType;
        if (/\.webm(\?|$)/i.test(url)) return 'video/webm';
        if (/\.mov(\?|$)/i.test(url)) return 'video/quicktime';
        return 'video/mp4';
    }
    if (kind === 'audio') {
        if (fallbackType.startsWith('audio/')) return fallbackType;
        if (/\.wav(\?|$)/i.test(url)) return 'audio/wav';
        if (/\.m4a(\?|$)/i.test(url)) return 'audio/mp4';
        if (/\.ogg(\?|$)/i.test(url)) return 'audio/ogg';
        if (/\.flac(\?|$)/i.test(url)) return 'audio/flac';
        return 'audio/mpeg';
    }
    if (fallbackType && fallbackType.startsWith('image/')) return fallbackType;
    if (/\.webp(\?|$)/i.test(url)) return 'image/webp';
    if (/\.png(\?|$)/i.test(url)) return 'image/png';
    if (/\.gif(\?|$)/i.test(url)) return 'image/gif';
    return 'image/jpeg';
}

async function downloadMediaBlob(url: string, kind: SharedMediaKind): Promise<Blob> {
    if (isTauriEnvironment()) {
        const blob = await fetchRemoteImageAsBlob(url);
        const mime = inferMimeFromUrl(url, blob.type, kind);
        return blob.type === mime ? blob : new Blob([blob], { type: mime });
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const mime = inferMimeFromUrl(url, blob.type, kind);
    return blob.type === mime ? blob : new Blob([blob], { type: mime });
}

function makeFreshId(prefix: string): string {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function importSharedCanvasProject(
    snapshot: SharedCanvasSnapshotV1,
    mode: SharedCanvasImportMode,
    onProgress?: (p: SharedCanvasImportProgress) => void,
): Promise<SharedCanvasImportResult> {
    if (mode === 'oss') {
        const cfg = loadMediaHostingOssConfig();
        if (!isMediaHostingConfigured(cfg)) {
            throw new Error('请先在「设置 → 画布功能 → 图床」中配置你自己的 OSS 后再转存');
        }
    }

    const projectId = generateProjectId();
    const projectName = `${snapshot.projectName || '分享画布'}（副本）`;

    const nodeIdMap = new Map<string, string>();
    snapshot.nodes.forEach((n) => nodeIdMap.set(n.id, makeFreshId('node')));
    const groupIdMap = new Map<string, string>();
    snapshot.groups.forEach((g) => groupIdMap.set(g.id, makeFreshId('group')));

    // 去重收集待下载的唯一媒体 URL
    const uniqueItems: Array<{ url: string; kind: SharedMediaKind }> = [];
    const seen = new Set<string>();
    for (const node of snapshot.nodes) {
        for (const item of node.media) {
            if (!seen.has(item.url)) {
                seen.add(item.url);
                uniqueItems.push({ url: item.url, kind: item.kind });
            }
        }
    }

    const total = uniqueItems.length;
    let done = 0;
    let failedCount = 0;
    let transferredCount = 0;

    const localAssetKeyByUrl = new Map<string, string>();
    const ossResultByUrl = new Map<string, { remoteUrl: string; displayUrl: string }>();

    for (let i = 0; i < uniqueItems.length; i += 1) {
        const { url, kind } = uniqueItems[i];
        done = i + 1;
        onProgress?.({
            current: done,
            total,
            message: mode === 'oss' ? `正在转存媒体 ${done}/${total}` : `正在保存媒体 ${done}/${total}`,
        });
        try {
            const blob = await downloadMediaBlob(url, kind);
            if (mode === 'oss') {
                const ext = inferExtFromMime(blob.type, url, kind);
                const file = new File([blob], `shared_${i + 1}.${ext}`, {
                    type: blob.type || inferMimeFromUrl(url, '', kind),
                });
                const uploaded =
                    kind === 'video'
                        ? await uploadGlobalMaterialVideo(file)
                        : kind === 'audio'
                          ? await uploadGlobalMaterialAudio(file)
                          : await uploadGlobalMaterialImage(file);
                ossResultByUrl.set(url, {
                    remoteUrl: uploaded.remoteUrl,
                    displayUrl: uploaded.displayUrl || uploaded.remoteUrl,
                });
            } else {
                const assetKey = `shared_${kind === 'video' ? 'vid' : kind === 'audio' ? 'aud' : 'img'}_${i + 1}`;
                await saveProjectAssetBlobToFilesystem(projectId, assetKey, blob);
                localAssetKeyByUrl.set(url, assetKey);
            }
            transferredCount += 1;
        } catch (err) {
            failedCount += 1;
            console.warn('[canvasShareImport] 处理媒体失败:', err);
        }
    }

    const manifestEntries: ProjectAssetManifest['entries'] = [];
    const canonicalFullByNode: Record<string, string> = {};

    const newNodes: CanvasNode[] = snapshot.nodes.map((sNode: SharedCanvasNodeV1) => {
        const newId = nodeIdMap.get(sNode.id)!;
        const primaryIndex = Math.min(
            Math.max(0, sNode.selectedMediaIndex ?? 0),
            Math.max(0, sNode.media.length - 1),
        );
        const primary = sNode.media[primaryIndex] ?? sNode.media[0];
        // 与分享预览共用白名单配置还原，确保转存后的视频/图片模型、模式、分辨率、时长与专有开关一致
        const settings = buildSharedNodeSettings(sNode, { isSharedPreview: false });

        const baseNode: CanvasNode = {
            id: newId,
            type: sNode.type,
            x: sNode.x,
            y: sNode.y,
            width: sNode.width,
            height: sNode.height,
            ...(sNode.title ? { nodeName: sNode.title } : {}),
            ...(sNode.prompt ? { prompt: sNode.prompt } : {}),
            ...(sNode.previewType ? { previewType: sNode.previewType } : {}),
            ...(sNode.videoMeta ? { videoMeta: sNode.videoMeta } : {}),
            settings,
        };

        if (sNode.text && (!primary || sNode.type === 'text-node' || sNode.type === 'novel-input' || sNode.type === 'character-description' || sNode.type === 'scene-description')) {
            baseNode.content = sNode.text;
        }

        if (primary) {
            if (mode === 'local') {
                const key = localAssetKeyByUrl.get(primary.url);
                if (key) {
                    const ref = { [PROJECT_ASSET_REF]: true as const, key };
                    if (!baseNode.content) {
                        baseNode.content = ref as unknown as string;
                        manifestEntries.push({ assetKey: key, nodeId: newId, field: 'content', role: 'content' });
                    }
                    canonicalFullByNode[newId] = key;
                    if (primary.kind === 'audio') {
                        baseNode.previewType = 'audio';
                    } else if (primary.kind === 'video') {
                        baseNode.previewType = 'video';
                    }
                    if (sNode.type === 'preview') {
                        if (primary.kind === 'video') {
                            baseNode.selectedPreviewVideo = ref as unknown as string;
                        } else if (primary.kind !== 'audio') {
                            baseNode.selectedPreviewImage = ref as unknown as string;
                        }
                    }
                    if (sNode.type === 'gen-image' || sNode.type === 'gen-video') {
                        const savedItems: Array<Record<string, unknown>> = [];
                        let mappedPrimaryIndex = 0;
                        sNode.media.forEach((m, idx) => {
                            const itemKey = localAssetKeyByUrl.get(m.url);
                            if (!itemKey) return;
                            const itemRef = { [PROJECT_ASSET_REF]: true as const, key: itemKey };
                            if (idx === primaryIndex) mappedPrimaryIndex = savedItems.length;
                            savedItems.push({
                                id: makeFreshId(`img_${idx}`),
                                fullUrl: itemRef,
                                thumbUrl: itemRef,
                                createdAt: Date.now(),
                                ...(m.kind === 'video' || m.kind === 'video-poster' ? { type: 'video' } : {}),
                            });
                        });
                        if (savedItems.length > 0) {
                            settings.selectedMjImageIndex = mappedPrimaryIndex;
                            settings.generatedImages = savedItems;
                        }
                    }
                }
            } else {
                const uploaded = ossResultByUrl.get(primary.url);
                if (uploaded) {
                    if (!baseNode.content) baseNode.content = uploaded.remoteUrl;
                    settings._ossRemoteUrl = uploaded.remoteUrl;
                    if (primary.kind === 'audio') {
                        settings.audioUrl = uploaded.remoteUrl;
                        baseNode.previewType = 'audio';
                    } else if (primary.kind === 'video') {
                        baseNode.previewType = 'video';
                        if (uploaded.displayUrl !== uploaded.remoteUrl) {
                            baseNode.videoPosterUrl = uploaded.displayUrl;
                            baseNode.thumbnailUrl = uploaded.displayUrl;
                            settings._ossThumbnailUrl = uploaded.displayUrl;
                        }
                    } else {
                        baseNode.thumbnailUrl = uploaded.displayUrl;
                        settings._ossThumbnailUrl = uploaded.displayUrl;
                    }
                    if (sNode.type === 'preview') {
                        if (primary.kind === 'video') {
                            baseNode.selectedPreviewVideo = uploaded.remoteUrl;
                            baseNode.previewMjVideos = sNode.media
                                .filter((m) => m.kind === 'video')
                                .map((m) => ossResultByUrl.get(m.url)?.remoteUrl)
                                .filter((u): u is string => Boolean(u));
                        } else if (primary.kind !== 'audio') {
                            baseNode.selectedPreviewImage = uploaded.remoteUrl;
                        }
                    }
                    if (sNode.type === 'gen-image' || sNode.type === 'gen-video') {
                        settings.selectedMjImageIndex = primaryIndex;
                        settings.generatedImages = sNode.media.map((m, idx) => {
                            const hit = ossResultByUrl.get(m.url) ?? uploaded;
                            return {
                                id: makeFreshId(`img_${idx}`),
                                fullUrl: hit.remoteUrl,
                                thumbUrl: hit.displayUrl,
                                createdAt: Date.now(),
                                ...(m.kind === 'video' || m.kind === 'video-poster' ? { type: 'video' } : {}),
                            };
                        });
                    }
                }
            }
        }

        if (sNode.media.length > 1 && sNode.type === 'preview') {
            baseNode.previewMjImages = sNode.media
                .filter((m) => m.kind === 'image' || m.kind === 'video-poster')
                .map((m) => (mode === 'oss' ? ossResultByUrl.get(m.url)?.remoteUrl : undefined))
                .filter((u): u is string => Boolean(u));
        }

        return baseNode;
    });

    const newConnections: Connection[] = snapshot.connections
        .map((c) => {
            const from = nodeIdMap.get(c.from);
            const to = nodeIdMap.get(c.to);
            if (!from || !to) return null;
            return {
                id: makeFreshId('conn'),
                from,
                to,
                ...(c.inputType ? { inputType: c.inputType } : {}),
                ...(c.referenceRole ? { referenceRole: c.referenceRole as Connection['referenceRole'] } : {}),
                ...(c.fromGroupId && groupIdMap.has(c.fromGroupId) ? { fromGroupId: groupIdMap.get(c.fromGroupId) } : {}),
                ...(c.fromGroupNodeIds
                    ? {
                          fromGroupNodeIds: c.fromGroupNodeIds
                              .map((nid) => nodeIdMap.get(nid))
                              .filter((nid): nid is string => Boolean(nid)),
                      }
                    : {}),
            } as Connection;
        })
        .filter((c): c is Connection => Boolean(c));

    const now = Date.now();
    const newGroups: NodeGroup[] = snapshot.groups.map((g) => ({
        id: groupIdMap.get(g.id)!,
        name: g.name,
        color: g.color,
        nodeIds: g.nodeIds.map((nid) => nodeIdMap.get(nid)).filter((nid): nid is string => Boolean(nid)),
        createdAt: now,
        updatedAt: now,
    }));

    const payload: ProjectPayload = {
        nodes: newNodes,
        connections: newConnections,
        groups: newGroups,
        view: snapshot.view,
        ...(snapshot.textBoxes ? { canvasTextBoxes: snapshot.textBoxes } : {}),
        ...(snapshot.doodleStrokes ? { canvasDoodleStrokes: snapshot.doodleStrokes } : {}),
    };

    if (mode === 'local' && manifestEntries.length > 0) {
        await saveProjectAssetManifest(projectId, {
            version: 1,
            projectId,
            updatedAt: now,
            entries: manifestEntries,
            canonicalFullByNode,
        });
    }

    onProgress?.({ current: total, total, message: '正在写入新项目…' });
    await saveProjectToFilesystem(projectId, projectName, JSON.stringify(payload), newNodes.length);

    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED_EVENT));
        window.dispatchEvent(new CustomEvent(STUDIO_PROJECTS_CHANGED_EVENT));
    }

    return {
        projectId,
        projectName,
        mode,
        transferredCount,
        failedCount,
    };
}
