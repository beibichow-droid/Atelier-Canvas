import type { CanvasNode, Connection, NodeGroup } from '../types';
import { GROUP_COLORS } from '../types';
import { createNode } from './nodeFactory';
import { generateGroupId } from './groupHelpers';
import { calcInputImageNodeDisplaySize } from './imageOptimizer';
import { parseImageSizeString } from './cropAspectRatioRecommend';
import { getVideoMetadata } from './image';
import { OSS_REMOTE_URL_SETTING_KEY } from './ossNodeSettingsKeys';
import {
    extractFrameFromVideo,
    persistExtractedFrameForInputImage,
    stabilizeBlobUrlForVideoExtraction,
} from './videoFrameExtract';
import type { ShotBreakdownResult, ShotBreakdownStoryboardItem } from './shotBreakdown';
import {
    SHOT_BREAKDOWN_CARD_GAP,
    SHOT_BREAKDOWN_GROUP_GAP_Y,
    SHOT_BREAKDOWN_GROUP_TITLE_PAD,
    SHOT_BREAKDOWN_ORIGIN_GAP_X,
    formatMusicNodeName,
    formatStoryboardCardName,
    pickClosestKeyframeUrl,
    planShotBreakdownCanvas,
    type CameraClipPlan,
    type ShotBreakdownCanvasPlan,
} from './shotBreakdownGroups';

const VIDEO_IDENTITY_KEYS = [
    OSS_REMOTE_URL_SETTING_KEY,
    '_ossRemoteUrl',
    '_assetId',
    '_contentAssetId',
    '_localFilePath',
] as const;

export type ShotBreakdownWriteback = {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
    outputNodeIds: string[];
    outputGroupIds: string[];
};

function copyVideoIdentity(source: CanvasNode, playUrl: string): {
    content: string;
    videoPosterUrl?: string;
    videoFileName?: string;
    videoMeta?: { duration: number; w: number; h: number };
    _contentAssetId?: string;
    settings: Record<string, unknown>;
} {
    const st = (source.settings || {}) as Record<string, unknown>;
    const settings: Record<string, unknown> = { mediaType: 'video' };
    for (const key of VIDEO_IDENTITY_KEYS) {
        if (st[key] != null && st[key] !== '') settings[key] = st[key];
    }
    return {
        content: playUrl || source.content || '',
        videoPosterUrl: source.videoPosterUrl,
        videoFileName: source.videoFileName,
        videoMeta: source.videoMeta,
        _contentAssetId: source._contentAssetId,
        settings,
    };
}

function cardSize(w: number, h: number): { width: number; height: number } {
    const vw = w > 0 ? w : 720;
    const vh = h > 0 ? h : 1280;
    return calcInputImageNodeDisplaySize(vw, vh);
}

function groupFrame(
    nodeIds: string[],
    placed: CanvasNode[],
    extraTop = SHOT_BREAKDOWN_GROUP_TITLE_PAD,
): { x: number; y: number; width: number; height: number } {
    const members = placed.filter((n) => nodeIds.includes(n.id));
    if (!members.length) return { x: 0, y: 0, width: 0, height: 0 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of members) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
    }
    const pad = 20;
    return {
        x: minX - pad,
        y: minY - pad - extraTop,
        width: maxX - minX + pad * 2,
        height: maxY - minY + pad * 2 + extraTop,
    };
}

function makeGroup(name: string, nodeIds: string[], placed: CanvasNode[], now: number): NodeGroup {
    const frame = groupFrame(nodeIds, placed);
    return {
        id: generateGroupId(),
        name,
        color: GROUP_COLORS[0],
        nodeIds: [...nodeIds],
        frameX: frame.x,
        frameY: frame.y,
        frameWidth: frame.width,
        frameHeight: frame.height,
        createdAt: now,
        updatedAt: now,
    };
}

async function resolveShotStill(opts: {
    extractUrl: string | null;
    timeSec: number;
    shotNo: number;
    source: CanvasNode;
    posterUrl?: string;
}): Promise<{ content: string; settings: Record<string, unknown> }> {
    const closest = pickClosestKeyframeUrl(opts.source.selectedKeyframes, opts.timeSec);
    if (opts.extractUrl) {
        try {
            const dataUrl = await extractFrameFromVideo(opts.extractUrl, opts.timeSec, {
                preserveOriginal: false,
                maxSide: 720,
                quality: 0.86,
            });
            return persistExtractedFrameForInputImage(dataUrl, `s${opts.shotNo}`, { sourceNodeId: opts.source.id });
        } catch {
            /* 回退已有关键帧 / 封面 */
        }
    }
    if (closest) {
        try {
            return await persistExtractedFrameForInputImage(closest, `s${opts.shotNo}`, { sourceNodeId: opts.source.id });
        } catch {
            return { content: closest, settings: { mediaType: 'image' } };
        }
    }
    if (opts.posterUrl) return { content: opts.posterUrl, settings: { mediaType: 'image' } };
    return { content: '', settings: { mediaType: 'image' } };
}

function placeRow(
    startX: number,
    y: number,
    count: number,
    size: { width: number; height: number },
): Array<{ x: number; y: number }> {
    return Array.from({ length: count }, (_, i) => ({
        x: startX + i * (size.width + SHOT_BREAKDOWN_CARD_GAP),
        y,
    }));
}

export async function resolveBreakdownExtractionUrl(
    sourceNode: CanvasNode,
    playUrl: string,
): Promise<{ url: string | null; revoke: (() => void) | null }> {
    const st = (sourceNode.settings || {}) as Record<string, unknown>;

    // 1. 本地磁盘绝对路径（Tauri 环境）
    const localPath = String(
        st._localFilePath ||
        st.localFilePath ||
        sourceNode._localFilePath ||
        '',
    ).trim();
    if (localPath) {
        try {
            const { readFileAsBlob } = await import('./tauriBinaryIpc');
            const blob = await readFileAsBlob(localPath);
            if (blob && blob.size > 0) {
                const typed = blob.type?.startsWith('video/') ? blob : new Blob([blob], { type: 'video/mp4' });
                const blobUrl = URL.createObjectURL(typed);
                return {
                    url: blobUrl,
                    revoke: () => {
                        try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
                    },
                };
            }
        } catch {
            /* 回退 */
        }
    }

    // 2. assetStore 本地缓存素材
    const assetId = String(
        sourceNode._contentAssetId ||
        st._contentAssetId ||
        st._assetId ||
        st.assetId ||
        '',
    ).trim();
    if (assetId) {
        try {
            const { assetStore } = await import('./assetStore');
            await assetStore.init();
            const blob = await assetStore.getAssetBlob(assetId);
            if (blob && blob.size > 0) {
                const typed = blob.type?.startsWith('video/') ? blob : new Blob([blob], { type: 'video/mp4' });
                const blobUrl = URL.createObjectURL(typed);
                return {
                    url: blobUrl,
                    revoke: () => {
                        try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
                    },
                };
            }
        } catch {
            /* 回退 */
        }
    }

    // 3. playUrl 本身是 blob:
    const candidateUrl = playUrl || String(sourceNode.content || '').trim() || String(st._blobUrl || '').trim();
    if (candidateUrl.startsWith('blob:')) {
        try {
            const stable = await stabilizeBlobUrlForVideoExtraction(candidateUrl);
            return stable;
        } catch {
            return { url: candidateUrl, revoke: null };
        }
    }

    // 4. HTTP(S) 远程链接：尝试 fetch 成 blob（转同源 blob 彻底规避 CORS 及 Canvas Tainted 问题）
    if (/^https?:\/\//i.test(candidateUrl)) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 30000);
            const resp = await fetch(candidateUrl, { signal: controller.signal });
            clearTimeout(timeoutId);
            if (resp.ok) {
                const blob = await resp.blob();
                if (blob && blob.size > 0) {
                    const typed = blob.type?.startsWith('video/') ? blob : new Blob([blob], { type: 'video/mp4' });
                    const blobUrl = URL.createObjectURL(typed);
                    return {
                        url: blobUrl,
                        revoke: () => {
                            try { URL.revokeObjectURL(blobUrl); } catch { /* ignore */ }
                        },
                    };
                }
            }
        } catch {
            /* fetch 失败，直接回退使用原 URL 尝试抽帧 */
        }
        return { url: candidateUrl, revoke: null };
    }

    return { url: candidateUrl || null, revoke: null };
}

export async function materializeShotBreakdownCanvas(opts: {
    sourceNode: CanvasNode;
    videoSource: CanvasNode;
    playUrl: string;
    result: ShotBreakdownResult;
    generateId: () => string;
    existingNodes: CanvasNode[];
}): Promise<ShotBreakdownWriteback> {
    const plan: ShotBreakdownCanvasPlan = planShotBreakdownCanvas(opts.result);
    const now = Date.now();
    const originX = opts.sourceNode.x + opts.sourceNode.width + SHOT_BREAKDOWN_ORIGIN_GAP_X;
    let cursorY = opts.sourceNode.y;
    const poster = opts.videoSource.videoPosterUrl;
    const identity = copyVideoIdentity(opts.videoSource, opts.playUrl);

    let extractUrl: string | null = null;
    let revoke: (() => void) | null = null;
    try {
        const extracted = await resolveBreakdownExtractionUrl(opts.videoSource, opts.playUrl);
        extractUrl = extracted.url;
        revoke = extracted.revoke;
    } catch {
        extractUrl = opts.playUrl;
    }

    const created: CanvasNode[] = [];
    const connections: Connection[] = [];
    const groups: NodeGroup[] = [];
    const existing = [...opts.existingNodes];

    const connectFromSource = (toId: string) => {
        connections.push({ id: opts.generateId(), from: opts.sourceNode.id, to: toId });
    };

    const stillCache = new Map<string, { content: string; settings: Record<string, unknown> }>();
    const stillFor = async (shot: ShotBreakdownStoryboardItem | { shotNo: number; keyframeAtSec: number }) => {
        const key = `${shot.shotNo}:${shot.keyframeAtSec}`;
        const cached = stillCache.get(key);
        if (cached) return cached;
        const still = await resolveShotStill({
            extractUrl,
            timeSec: shot.keyframeAtSec,
            shotNo: shot.shotNo,
            source: opts.videoSource,
            posterUrl: poster,
        });
        stillCache.set(key, still);
        return still;
    };

    try {
        const meta = opts.videoSource.videoMeta;
        let probedDurationSec = 0;
        let dimensions = meta && Number.isFinite(meta.w) && meta.w > 0 && Number.isFinite(meta.h) && meta.h > 0
            ? { w: meta.w, h: meta.h }
            : parseImageSizeString(opts.videoSource.settings?.imageSize);
        if (!dimensions && extractUrl) {
            try {
                const probed = await getVideoMetadata(extractUrl);
                if (probed.w > 0 && probed.h > 0) dimensions = probed;
                if (Number.isFinite(probed.duration) && probed.duration > 0) {
                    probedDurationSec = Math.round(probed.duration * 10) / 10;
                }
            } catch {
                /* 元数据不可读时保留源节点比例 */
            }
        }
        const vw = dimensions?.w || opts.videoSource.width;
        const vh = dimensions?.h || opts.videoSource.height;
        const size = cardSize(vw, vh);

        for (const cluster of plan.clusters) {
            const slots = placeRow(originX, cursorY, cluster.shots.length, size);
            const memberIds: string[] = [];
            for (let i = 0; i < cluster.shots.length; i++) {
                const shot = cluster.shots[i];
                const still = await stillFor(shot);
                const id = opts.generateId();
                const node = createNode(
                    id,
                    'input-image',
                    slots[i].x,
                    slots[i].y,
                    formatStoryboardCardName(shot),
                    {
                        ...still.settings,
                        mediaType: 'image',
                        imageSize: still.settings.imageSize || `${vw}×${vh}`,
                        hasCustomSize: true,
                        shotBreakdownRole: 'storyboard',
                        shotBreakdownSourceNodeId: opts.sourceNode.id,
                        shotNo: shot.shotNo,
                    },
                    [...existing, ...created],
                );
                node.content = still.content;
                node.prompt = shot.promptZh || shot.content;
                node.width = size.width;
                node.height = size.height;
                created.push(node);
                memberIds.push(id);
                connectFromSource(id);
            }
            if (memberIds.length) {
                groups.push(makeGroup(cluster.name, memberIds, created, now));
                const frame = groupFrame(memberIds, created);
                cursorY = frame.y + frame.height + SHOT_BREAKDOWN_GROUP_GAP_Y;
            }
        }

        if (plan.cameraClips.length) {
            const slots = placeRow(originX, cursorY, plan.cameraClips.length, size);
            const memberIds: string[] = [];
            for (let i = 0; i < plan.cameraClips.length; i++) {
                const clip: CameraClipPlan = plan.cameraClips[i];
                const still = await stillFor({ shotNo: clip.shotNo, keyframeAtSec: clip.keyframeAtSec });
                const id = opts.generateId();
                const node = createNode(
                    id,
                    'input-image',
                    slots[i].x,
                    slots[i].y,
                    clip.name,
                    {
                        ...identity.settings,
                        mediaType: 'video',
                        imageSize: `${vw}×${vh}`,
                        hasCustomSize: true,
                        shotBreakdownRole: 'camera',
                        shotBreakdownSourceNodeId: opts.sourceNode.id,
                        shotBreakdownClipStart: clip.startSec,
                        shotBreakdownClipEnd: clip.endSec,
                        shotNo: clip.shotNo,
                    },
                    [...existing, ...created],
                );
                node.content = identity.content;
                node.prompt = [clip.cameraMove, clip.subjectAction].filter(Boolean).join(' · ');
                node.videoPosterUrl = still.content || identity.videoPosterUrl;
                node.videoFileName = clip.name;
                node.videoMeta = {
                    duration: clip.durationSec,
                    w: vw,
                    h: vh,
                };
                if (identity._contentAssetId) node._contentAssetId = identity._contentAssetId;
                node.width = size.width;
                node.height = size.height;
                created.push(node);
                memberIds.push(id);
                connectFromSource(id);
            }
            if (memberIds.length) {
                groups.push(makeGroup('动态｜运镜动作参考', memberIds, created, now));
                const frame = groupFrame(memberIds, created);
                cursorY = frame.y + frame.height + SHOT_BREAKDOWN_GROUP_GAP_Y;
            }
        }

        if (plan.music) {
            const musicSize = { width: 444, height: 250 };
            const id = opts.generateId();
            const musicAudioUrl = opts.playUrl || identity.content || '';
            const musicDurationSec = plan.music.durationSec > 0 ? plan.music.durationSec : probedDurationSec;
            const musicName = plan.music.durationSec > 0 ? plan.music.name : formatMusicNodeName(musicDurationSec);
            const node = createNode(
                id,
                'input-image',
                originX,
                cursorY,
                musicName,
                {
                    ...identity.settings,
                    mediaType: 'audio',
                    hasCustomSize: true,
                    shotBreakdownRole: 'music',
                    shotBreakdownSourceNodeId: opts.sourceNode.id,
                    musicTitle: musicName,
                    duration: musicDurationSec,
                    audioUrl: musicAudioUrl,
                    _audioUrl: musicAudioUrl,
                },
                [...existing, ...created],
            );
            node.content = musicAudioUrl;
            node.prompt = plan.music.summary;
            node.videoPosterUrl = undefined;
            node.previewType = 'audio';
            if (identity._contentAssetId) node._contentAssetId = identity._contentAssetId;
            node.width = musicSize.width;
            node.height = musicSize.height;
            created.push(node);
            connectFromSource(id);
            groups.push(makeGroup(plan.music.groupName, [id], created, now));
        }
    } finally {
        try {
            revoke?.();
        } catch {
            /* ignore */
        }
    }

    return {
        nodes: created,
        connections,
        groups,
        outputNodeIds: created.map((n) => n.id),
        outputGroupIds: groups.map((g) => g.id),
    };
}
