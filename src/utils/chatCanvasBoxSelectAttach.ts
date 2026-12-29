/**
 * 框选工具栏「发送到对话」：把画布素材按从左到右写入对话附件。
 * OSS 模式走公网原图 URL；本地缓存模式优先 assetId 引用（与右键「发送到对话」一致）。
 */

import type { CanvasNode, NodeGroup } from '../types';
import { resolveNodeWorldPosition } from './boxSelectDragChrome';
import { getIsChatOpen } from './chatPanelOpenStore';
import { getChatComposerFiles, setChatComposerFiles } from './chatComposerStore';
import { contentStore } from './contentStore';
import { isCanvasInputVideo } from './chatCanvasMedia';
import {
    buildShotBreakdownComposerChip,
    collectShotBreakdownNodesFromSelection,
    expandShotBreakdownMarqueeSelection,
    shotBreakdownChipDedupeKey,
} from './shotBreakdownChat';
import { tUi } from '../i18n/uiLanguage';


/** 与 ChatPanel 附件上限对齐 */
export const CHAT_BOX_SELECT_MAX_ATTACHMENTS = 14;

const ATTACHABLE_NODE_TYPES = new Set([
    'input-image',
    'gen-image',
    'gen-video',
    'preview',
    'video-input',
]);

type ChatBoxSelectPendingFile = File & {
    displayName?: string;
    preview?: string;
    isImage?: boolean;
    isVideo?: boolean;
    isAudio?: boolean;
    isText?: boolean;
    content?: string;
    _pendingToken?: string;
    _assetId?: string;
    url?: string;
    _ossRemoteUrl?: string;
    _canvasNodeId?: string;
    _chipKind?: string;
};

/** 框选松手可能 window+canvas 双次结算；串行化避免第二轮在占位写入前再跑一遍 */
let attachTail: Promise<void> = Promise.resolve();
const inflightCanvasNodeIds = new Set<string>();

function normalizeDedupeUrl(url: string): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    try {
        const parsed = new URL(raw);
        return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    } catch {
        return raw.split('?')[0]?.split('#')[0] || raw;
    }
}

export function chatAttachmentDedupeKeys(file: ChatBoxSelectPendingFile): string[] {
    const keys: string[] = [];
    const chipKind = String(file._chipKind || '').trim();
    const nodeId = String(file._canvasNodeId || '').trim();
    if (chipKind && nodeId) keys.push(shotBreakdownChipDedupeKey(nodeId));
    if (nodeId) keys.push(`node:${nodeId}`);
    const assetId = String(file._assetId || '').trim();
    if (assetId) keys.push(`asset:${assetId}`);
    const oss = String(file._ossRemoteUrl || file.url || '').trim();
    const ossKey = normalizeDedupeUrl(oss);
    if (ossKey && /^(https?:\/\/|local-asset:\/\/)/i.test(oss)) keys.push(`url:${ossKey}`);
    return keys;
}

export function canvasNodeQuickDedupeKeys(node: CanvasNode): string[] {
    const keys = [`node:${node.id}`];
    const assetId = readCanvasAssetId(node);
    if (assetId) keys.push(`asset:${assetId}`);
    const st = readSettings(node);
    const oss = String(st._ossRemoteUrl || st._ossRemoteOriginalUrl || '').trim();
    const ossKey = normalizeDedupeUrl(oss);
    if (ossKey) keys.push(`url:${ossKey}`);
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    const contentKey = normalizeDedupeUrl(content);
    if (contentKey && /^(https?:\/\/|local-asset:\/\/)/i.test(content)) keys.push(`url:${contentKey}`);
    return keys;
}

function sourceDedupeKeys(source: CanvasNodeChatMediaSource): string[] {
    const keys = [`node:${source.nodeId}`];
    if (source.assetId) keys.push(`asset:${source.assetId}`);
    const ossKey = normalizeDedupeUrl(source.ossRemoteUrl || '');
    if (ossKey) keys.push(`url:${ossKey}`);
    const sourceKey = normalizeDedupeUrl(source.sourceUrl || '');
    if (sourceKey && /^(https?:\/\/|local-asset:\/\/)/i.test(source.sourceUrl)) keys.push(`url:${sourceKey}`);
    return keys;
}

function collectExistingDedupeKeys(files: File[]): Set<string> {
    const keys = new Set<string>();
    for (const file of files) {
        for (const key of chatAttachmentDedupeKeys(file as ChatBoxSelectPendingFile)) keys.add(key);
    }
    return keys;
}

/** 去掉已在对话附件里、或本批重复的画布节点（同节点 / 同 asset / 同 OSS URL） */
export function filterNewBoxSelectChatNodes(
    nodes: CanvasNode[],
    existingFiles: File[],
    inflightIds: ReadonlySet<string> = inflightCanvasNodeIds,
): CanvasNode[] {
    const existing = collectExistingDedupeKeys(existingFiles);
    const out: CanvasNode[] = [];
    for (const node of nodes) {
        if (inflightIds.has(node.id)) continue;
        const keys = canvasNodeQuickDedupeKeys(node);
        if (keys.some((key) => existing.has(key))) continue;
        for (const key of keys) existing.add(key);
        out.push(node);
    }
    return out;
}

export type CanvasNodeChatMediaSource = {
    nodeId: string;
    name: string;
    mimeType: string;
    isImage: boolean;
    isVideo: boolean;
    isAudio?: boolean;
    sourceUrl: string;
    assetId?: string;
    ossRemoteUrl?: string;
    seededPreview?: string;
};

function readSettings(node: CanvasNode): Record<string, unknown> {
    return (node.settings || {}) as Record<string, unknown>;
}

function readCanvasAssetId(node: CanvasNode): string {
    const st = readSettings(node);
    return String(
        (typeof st._localCacheAssetId === 'string' && st._localCacheAssetId.trim()) ||
            (typeof st._assetId === 'string' && st._assetId.trim()) ||
            (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) ||
            (typeof (node as { _contentAssetId?: string })._contentAssetId === 'string' &&
                (node as { _contentAssetId?: string })._contentAssetId?.trim()) ||
            '',
    ).trim();
}

function pendingMediaKind(node: CanvasNode): 'image' | 'video' | 'audio' {
    const st = readSettings(node);
    if (st.mediaType === 'audio') return 'audio';
    if (node.type === 'input-image') return isCanvasInputVideo(st.mediaType, st._ossRemoteUrl || node.content) ? 'video' : 'image';
    if (node.type === 'gen-video' || node.type === 'video-input' || st.mediaType === 'video') return 'video';
    return 'image';
}

function fileNameForNode(node: CanvasNode, kind: 'image' | 'video' | 'audio'): string {
    const ext = kind === 'video' ? 'mp4' : kind === 'audio' ? 'mp3' : 'png';
    const raw = String(node.nodeName || '').trim();
    if (raw && /\.[a-z0-9]{2,8}$/i.test(raw)) return raw;
    if (raw) return `${raw}.${ext}`;
    if (kind === 'video') return `CanvasVideo-${node.id.slice(0, 8)}.mp4`;
    if (kind === 'audio') return `CanvasAudio-${node.id.slice(0, 8)}.mp3`;
    return `CanvasImage-${node.id.slice(0, 8)}.png`;
}

function mimeTypeForKind(kind: 'image' | 'video' | 'audio'): string {
    if (kind === 'video') return 'video/mp4';
    if (kind === 'audio') return 'audio/mpeg';
    return 'image/png';
}

async function resolveMaybeContentRef(url: string): Promise<string> {
    const value = String(url || '').trim();
    if (!value || !contentStore.isContentRef(value)) return value;
    try {
        await contentStore.init();
        const resolved = await contentStore.get(contentStore.extractId(value));
        return String(resolved || '').trim() || value;
    } catch (err) {
        console.warn('[Chat] 框选素材 content_ref 解析失败:', err);
        return value;
    }
}

export function isChatBoxSelectAttachableNode(node: CanvasNode | undefined | null): node is CanvasNode {
    return Boolean(node && ATTACHABLE_NODE_TYPES.has(node.type));
}

/** 框选命中顺序：画布可见位置从左到右，同列则从上到下 */
export function sortCanvasNodesLeftToRight(nodes: CanvasNode[]): CanvasNode[] {
    return [...nodes].sort((a, b) => {
        const pa = resolveNodeWorldPosition(a.id, { x: a.x, y: a.y });
        const pb = resolveNodeWorldPosition(b.id, { x: b.x, y: b.y });
        if (pa.x !== pb.x) return pa.x - pb.x;
        if (pa.y !== pb.y) return pa.y - pb.y;
        return a.id.localeCompare(b.id);
    });
}

export function collectBoxSelectChatMediaNodes(nodeIds: string[], nodes: CanvasNode[]): CanvasNode[] {
    if (!nodeIds.length || !nodes.length) return [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const selected: CanvasNode[] = [];
    for (const id of nodeIds) {
        const node = byId.get(id);
        if (isChatBoxSelectAttachableNode(node)) selected.push(node);
    }
    return sortCanvasNodesLeftToRight(selected);
}

/** 框选命中的拉片源（节点本身或其产出图/视频/音频），尚未写入对话的才返回 */
export function collectNewShotBreakdownChatChips(
    nodeIds: string[],
    nodes: CanvasNode[],
    existingFiles: File[],
): CanvasNode[] {
    const existing = collectExistingDedupeKeys(existingFiles);
    const out: CanvasNode[] = [];
    for (const source of collectShotBreakdownNodesFromSelection(nodeIds, nodes)) {
        if (!buildShotBreakdownComposerChip(source)) continue;
        const keys = [shotBreakdownChipDedupeKey(source.id), `node:${source.id}`];
        if (keys.some((key) => existing.has(key))) continue;
        for (const key of keys) existing.add(key);
        out.push(source);
    }
    return out;
}

export async function resolveCanvasNodeChatMediaSource(
    node: CanvasNode,
): Promise<CanvasNodeChatMediaSource | null> {
    const {
        collectInputImageOssOriginalCandidates,
        getInputImageOssRemoteUrl,
        getInputImagePrimaryAssetId,
        getInputImageDisplayUrl,
        getGenNodeOssOriginalUrl,
        getGenNodeOssDisplayUrl,
        isGlobalOssUrlOnlyNode,
        isOssPublicHttpUrl,
        OSS_REMOTE_URL_SETTING_KEY,
    } = await import('./globalOssMaterial');
    const { getGenImageVideoOutputUrlAndAssetId } = await import('./genNodeOutputUrl');
    const { isVideoUrl } = await import('./image');
    const { getCanvasNodeThumbSyncUrl } = await import('./canvasNodeThumbUrl');
    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
    const { acceptChatListDisplayUrl } = await import('./chatLocalMedia');

    const st = readSettings(node);
    const localMode = isCanvasLocalCacheMode();
    const contentRaw = typeof node.content === 'string' ? node.content.trim() : '';
    const content = await resolveMaybeContentRef(contentRaw);
    const thumb = getCanvasNodeThumbSyncUrl(node);

    let ossRemote = '';
    let displayUrl = '';
    let localAssetId = '';
    const isAudio = st.mediaType === 'audio';
    let isVideo = false;

    if (node.type === 'input-image') {
        ossRemote =
            collectInputImageOssOriginalCandidates(node)[0] ||
            getInputImageOssRemoteUrl(node) ||
            '';
        displayUrl = getInputImageDisplayUrl(node) || thumb || content;
        localAssetId = getInputImagePrimaryAssetId(node) || readCanvasAssetId(node);
        isVideo = isCanvasInputVideo(st.mediaType, ossRemote || content || displayUrl);
    } else if (node.type === 'gen-image' || node.type === 'gen-video') {
        const resolved = getGenImageVideoOutputUrlAndAssetId(node);
        ossRemote = getGenNodeOssOriginalUrl(node) || '';
        displayUrl =
            getGenNodeOssDisplayUrl(node) ||
            thumb ||
            String(resolved?.url || '').trim() ||
            content;
        localAssetId = resolved?.assetId || readCanvasAssetId(node);
        isVideo =
            !isAudio &&
            (node.type === 'gen-video' ||
                st.mediaType === 'video' ||
                isVideoUrl(ossRemote || displayUrl || content));
    } else if (node.type === 'preview' || node.type === 'video-input') {
        ossRemote = String(st[OSS_REMOTE_URL_SETTING_KEY] || st._ossRemoteUrl || '').trim();
        if (ossRemote && !isOssPublicHttpUrl(ossRemote)) ossRemote = '';
        displayUrl = thumb || content;
        localAssetId = readCanvasAssetId(node);
        isVideo =
            !isAudio &&
            (node.type === 'video-input' ||
                st.mediaType === 'video' ||
                isVideoUrl(ossRemote || displayUrl || content));
    } else {
        return null;
    }

    const sourceUrl = await resolveMaybeContentRef(ossRemote || displayUrl || content);
    if (!sourceUrl && !localAssetId) return null;

    const useLocalAsset = localMode && Boolean(localAssetId) && !isGlobalOssUrlOnlyNode(node);
    const publicOss =
        (ossRemote && isOssPublicHttpUrl(ossRemote) ? ossRemote : '') ||
        (isOssPublicHttpUrl(sourceUrl) ? sourceUrl : '');
    const kind: 'image' | 'video' | 'audio' = isAudio ? 'audio' : isVideo ? 'video' : 'image';
    const name = fileNameForNode(node, kind);

    return {
        nodeId: node.id,
        name,
        mimeType: mimeTypeForKind(kind),
        isImage: kind === 'image',
        isVideo: kind === 'video',
        isAudio: kind === 'audio',
        sourceUrl,
        assetId: useLocalAsset ? localAssetId : undefined,
        ossRemoteUrl: publicOss || undefined,
        seededPreview:
            kind === 'audio'
                ? undefined
                : acceptChatListDisplayUrl(displayUrl) || acceptChatListDisplayUrl(thumb) || undefined,
    };
}

function replacePendingChatFile(pendingToken: string, nextFile: ChatBoxSelectPendingFile | null): void {
    setChatComposerFiles((prev) => {
        const idx = prev.findIndex((f) => (f as ChatBoxSelectPendingFile)._pendingToken === pendingToken);
        if (idx < 0) {
            if (!nextFile || prev.length >= CHAT_BOX_SELECT_MAX_ATTACHMENTS) return prev;
            const keys = chatAttachmentDedupeKeys(nextFile);
            const existing = collectExistingDedupeKeys(prev);
            if (keys.some((key) => existing.has(key))) return prev;
            return [...prev, nextFile];
        }
        if (!nextFile) {
            return prev.filter((_, i) => i !== idx);
        }
        const next = [...prev];
        next[idx] = nextFile;
        return next;
    });
}

async function attachBoxSelectedCanvasNodesToChatImpl(
    nodeIds: string[],
    nodes: CanvasNode[],
    groups: NodeGroup[] = [],
): Promise<void> {
    if (!getIsChatOpen() || !nodeIds.length) return;

    const expandedIds = [
        ...expandShotBreakdownMarqueeSelection(new Set(nodeIds), nodes, groups),
    ];
    const composerFiles = getChatComposerFiles();
    const chipSources = collectNewShotBreakdownChatChips(expandedIds, nodes, composerFiles);
    const mediaNodes = filterNewBoxSelectChatNodes(
        collectBoxSelectChatMediaNodes(expandedIds, nodes),
        composerFiles,
    );
    if (!chipSources.length && !mediaNodes.length) return;

    const currentCount = composerFiles.length;
    const remaining = Math.max(0, CHAT_BOX_SELECT_MAX_ATTACHMENTS - currentCount);
    if (remaining <= 0) {
        alert(tUi("最多只能上传{0}个文件，当前已有{1}个", CHAT_BOX_SELECT_MAX_ATTACHMENTS, currentCount));
        return;
    }

    const chipBatch = chipSources.slice(0, remaining);
    const mediaRoom = Math.max(0, remaining - chipBatch.length);
    const batch = mediaNodes.slice(0, mediaRoom);
    if (chipSources.length + mediaNodes.length > remaining) {
        alert(
            tUi("最多只能上传{0}个文件，已按从左到右加入{1}个，其余已忽略", CHAT_BOX_SELECT_MAX_ATTACHMENTS, remaining),
        );
    }

    if (chipBatch.length) {
        setChatComposerFiles((prev) => {
            let room = Math.max(0, CHAT_BOX_SELECT_MAX_ATTACHMENTS - prev.length);
            if (room <= 0) return prev;
            const existing = collectExistingDedupeKeys(prev);
            const extras: ChatBoxSelectPendingFile[] = [];
            for (const source of chipBatch) {
                if (room <= 0) break;
                const chip = buildShotBreakdownComposerChip(source, {
                    selectedIds: expandedIds,
                    nodes,
                    groups,
                });
                if (!chip) continue;
                const keys = [shotBreakdownChipDedupeKey(source.id), `node:${source.id}`];
                if (keys.some((key) => existing.has(key))) continue;
                extras.push(chip as ChatBoxSelectPendingFile);
                for (const key of keys) existing.add(key);
                room--;
            }
            return extras.length ? [...extras, ...prev] : prev;
        });
    }

    if (!batch.length) return;

    for (const node of batch) inflightCanvasNodeIds.add(node.id);

    try {
        const stamp = Date.now();
        const pending = batch.map((node, i) => ({
            node,
            token: `box_${node.id}_${stamp}_${i}`,
            index: i,
        }));

        setChatComposerFiles((prev) => {
            let room = Math.max(0, CHAT_BOX_SELECT_MAX_ATTACHMENTS - prev.length);
            if (room <= 0) return prev;
            const existing = collectExistingDedupeKeys(prev);
            const extras: ChatBoxSelectPendingFile[] = [];
            for (const item of pending) {
                if (room <= 0) break;
                const keys = canvasNodeQuickDedupeKeys(item.node);
                if (keys.some((key) => existing.has(key))) continue;
                const kind = pendingMediaKind(item.node);
                extras.push({
                    name: fileNameForNode(item.node, kind),
                    displayName: fileNameForNode(item.node, kind),
                    type: mimeTypeForKind(kind),
                    isImage: kind === 'image',
                    isVideo: kind === 'video',
                    isAudio: kind === 'audio',
                    _pendingToken: item.token,
                    _canvasNodeId: item.node.id,
                } as ChatBoxSelectPendingFile);
                for (const key of keys) existing.add(key);
                room--;
            }
            return extras.length ? [...prev, ...extras] : prev;
        });

        const { buildChatComposerMediaFromUrl } = await import('./chatLocalMedia');

        for (const item of pending) {
            if (!getIsChatOpen()) {
                replacePendingChatFile(item.token, null);
                continue;
            }
            try {
                const source = await resolveCanvasNodeChatMediaSource(item.node);
                if (!source) {
                    replacePendingChatFile(item.token, null);
                    continue;
                }

                const others = getChatComposerFiles().filter(
                    (f) => (f as ChatBoxSelectPendingFile)._pendingToken !== item.token,
                );
                const existing = collectExistingDedupeKeys(others);
                if (sourceDedupeKeys(source).some((key) => existing.has(key))) {
                    replacePendingChatFile(item.token, null);
                    continue;
                }

                if (source.seededPreview) {
                    setChatComposerFiles((prev) => {
                        const idx = prev.findIndex(
                            (f) => (f as ChatBoxSelectPendingFile)._pendingToken === item.token,
                        );
                        if (idx < 0) return prev;
                        const old = prev[idx] as ChatBoxSelectPendingFile;
                        const next = [...prev];
                        next[idx] = {
                            ...old,
                            name: source.name,
                            displayName: source.name,
                            type: source.mimeType,
                            preview: source.seededPreview,
                            isImage: source.isImage,
                            isVideo: source.isVideo,
                            isAudio: source.isAudio,
                            _canvasNodeId: source.nodeId,
                        } as ChatBoxSelectPendingFile;
                        return next;
                    });
                }

                const attachment = await buildChatComposerMediaFromUrl({
                    sourceUrl: source.sourceUrl,
                    assetId: source.assetId,
                    seededPreview: source.seededPreview,
                    name: source.name,
                    isImage: source.isImage,
                    isVideo: source.isVideo,
                    isAudio: source.isAudio,
                    mimeType: source.mimeType,
                    index: (stamp + item.index) % 100000,
                    ossRemoteUrl: source.ossRemoteUrl,
                });
                if (!attachment) {
                    replacePendingChatFile(item.token, null);
                    continue;
                }
                replacePendingChatFile(item.token, {
                    ...attachment,
                    _pendingToken: undefined,
                    _canvasNodeId: source.nodeId,
                } as unknown as ChatBoxSelectPendingFile);
            } catch (err) {
                console.warn('[Chat] 框选素材添加到对话失败:', err);
                replacePendingChatFile(item.token, null);
            }
        }
    } finally {
        for (const node of batch) inflightCanvasNodeIds.delete(node.id);
    }
}

/**
 * 把框选到的画布媒体写入 Composer，顺序为画布从左到右。
 * 同一节点 / 同一本地资产 / 同一 OSS URL 不会重复加入。
 * Chat 关闭时 no-op；调用前请先 openChatPanel()。
 */
export function attachBoxSelectedCanvasNodesToChat(
    nodeIds: string[],
    nodes: CanvasNode[],
    groups: NodeGroup[] = [],
): Promise<void> {
    const next = attachTail.then(
        () => attachBoxSelectedCanvasNodesToChatImpl(nodeIds, nodes, groups),
        () => attachBoxSelectedCanvasNodesToChatImpl(nodeIds, nodes, groups),
    );
    attachTail = next.then(
        () => undefined,
        () => undefined,
    );
    return next;
}
