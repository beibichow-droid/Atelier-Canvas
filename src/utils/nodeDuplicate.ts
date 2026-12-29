import type { CanvasNode, Connection, NodeSettings } from '../types';
import { shouldClearHiddenUpstreamPrompt } from './genNodeUpstreamText';
import {
    HISTORY_SOURCE_TASK_ID_SETTING_KEY,
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_UPLOADING_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    SOURCE_REMOTE_RESULT_URL_SETTING_KEY,
    getInputImageDisplayUrl,
    isOssPublicHttpUrl,
} from './globalOssMaterial';
import { PREVIEW_MJ_OSS_REMOTE_URLS_KEY } from './ossNodeSettingsKeys';
import { getAssetIdForDisplayBlobUrl } from './helpers';
import { peekOssSessionDisplayUrl } from './ossUrlLocalCache';

/** 生成结果型媒体节点：Alt+拖拽 / Ctrl+C·V 复制时清空内容，复制品为「未生成」的新节点 */
const GEN_MEDIA_NODE_TYPES = new Set<string>([
    'gen-image',
    'gen-video',
    // 去除背景：content 是生成结果，复制品不应继承源节点画面（应重新生成）
    'image-wash',
    'image-upscale',
    'fal-rembg',
    'virtual-try-on',
    'video-relight',
]);

/**
 * Alt+拖拽 / Ctrl+C·V 复制绘画·视频节点时，从 settings 移除「素材内容」相关字段：
 * 输出分辨率标签、媒体 URL、blob/asset 引用、OSS 缓存、参考图与生成结果等。
 * 同时移除同节点多次回图的版本历史（generationVersions），避免复制节点继承源节点「N ^」与画廊。
 * 保留 modelId、ratio、resolution(720p 等)、duration 等生成配置，以及源节点外框 width/height
 *（勿回退默认 1:1 / 250×250，避免空态副本比例框与上一节点不一致）。
 */
const GEN_DUPLICATE_STRIP_SETTINGS_KEYS = new Set<string>([
    'progress',
    'status',
    'isGenerating',
    'error',
    'errorMsg',
    '_agentRunning',
    '_executeTrigger',
    'washOriginalUrl',
    'washOriginalAssetId',
    'upscaleOriginalUrl',
    'upscaleOriginalAssetId',
    'generatedImages',
    'generatedImageUrl',
    'mjImages',
    'previewMjImages',
    'batchImages',
    'selectedMjImageIndex',
    '_mjAssetIds',
    '_mjPreviewAssetIds',
    '_contentAssetId',
    '_selectedImageAssetId',
    '_selectedVideoAssetId',
    '_localCacheAssetId',
    '_assetId',
    '_blobUrl',
    /** 轻壳缩略图：不清则 Alt 复制后仍显示源节点画面 */
    '_canvasDisplayPreviewUrl',
    '_pendingRemoteResultUrl',
    '_thumbnailAssetId',
    '_compactOriginalRelPath',
    '_projectFullAssetKey',
    '_projectId',
    OSS_REMOTE_URL_SETTING_KEY,
    OSS_THUMBNAIL_URL_SETTING_KEY,
    OSS_URL_ONLY_MODE_KEY,
    OSS_UPLOADING_SETTING_KEY,
    'previewSize',
    'previewActualSize',
    'imageSize',
    'previewSourceModel',
    'previewGridRows',
    'previewGridCols',
    'previewSourceNodeId',
    'previewSourceNodeType',
    'disableThumbnailCreationOnImport',
    'outputContent',
    'pendingVideoFile',
    'showVideoSegmentSelector',
    'klingVideoSegment',
    'wan26AudioSegment',
    '_autoCreatedPreviewId',
    'selectedPreviewId',
    'referenceImages',
    // inputImageOrder / seedanceMaterials / seedanceDismissedMaterialIds：
    // 保留并由 remapDuplicatedGenReferenceBindings 按 idMap 重写，避免 Alt 复制后参考条顺序乱掉
    'mjOrefUrl',
    'mjSrefUrl',
    'lastSavedUrls',
    'savedFiles',
    'hasCustomSize',
    'savedNodeWidth',
    'savedNodeHeight',
    /** 紧凑生图/视频：同节点多次回图版本列表，复制节点应从零开始计数 */
    'generationVersions',
    'activeGenerationVersionIndex',
    'compactResultsExpanded',
    '_preGenerateSnapshot',
    /** 批量回传右侧 output 节点 id 列表，复制后须独立创建 */
    '_batchOutputInputImageIds',
    'mjNeedsSplit',
    'mjSplitError',
    'generatedImageUrl',
    'videoPosterUrl',
    /** 视频成片秒播链：不清则 Alt 复制后仍播上一个节点的 mp4 */
    '_localVideoPlaybackUrl',
    '_useCanvasPreviewDisplay',
    '_globalOssUrlOnly',
    '_compactPreviewUrl',
    '_localPreviewUrl',
    '_originalUrl',
    'selectedPreviewImage',
    'selectedPreviewVideo',
    'previewMjVideos',
    'thumbnailUrl',
    'remoteTaskId',
    /** 全局 OSS 成片链：不清则空副本会按同一 URL 从历史补露营封面 */
    'previewOssRemoteUrl',
    SOURCE_REMOTE_RESULT_URL_SETTING_KEY,
    PREVIEW_MJ_OSS_REMOTE_URLS_KEY,
    'videoUrl',
    HISTORY_SOURCE_TASK_ID_SETTING_KEY,
    'lastSaved',
]);

function stripGenSettings(settings: NodeSettings | undefined): NodeSettings | undefined {
    if (!settings) return undefined;
    const next: NodeSettings = { ...settings };
    for (const key of GEN_DUPLICATE_STRIP_SETTINGS_KEYS) {
        delete next[key];
    }
    return Object.keys(next).length > 0 ? next : undefined;
}

/** 将绘画/视频/去除背景等生成结果型节点还原为「未生成、无参考图」的初始展示状态 */
export function stripGenNodeForDuplicate(node: CanvasNode): CanvasNode {
    if (!GEN_MEDIA_NODE_TYPES.has(node.type)) return node;

    // 外框尺寸跟源节点走（含空态比例定框后的 16:9 / 9:16 等），不重置为默认 1:1
    return {
        ...node,
        content: '',
        previewType: undefined,
        isGenerating: false,
        extractingFrames: false,
        isMasking: false,
        errorMsg: undefined,
        thumbnailUrl: undefined,
        videoPosterUrl: undefined,
        videoFileName: undefined,
        videoMeta: undefined,
        previewMjImages: undefined,
        previewMjVideos: undefined,
        selectedPreviewImage: undefined,
        selectedPreviewVideo: undefined,
        _contentAssetId: undefined,
        _previewMjAssetIds: undefined,
        _selectedImageAssetId: undefined,
        _selectedVideoAssetId: undefined,
        _localFilePath: undefined,
        frames: undefined,
        selectedKeyframes: undefined,
        settings: stripGenSettings(node.settings),
    };
}

function collectInputImageLocalAssetId(node: CanvasNode): string {
    const st = (node.settings || {}) as Record<string, unknown>;
    return String(
        (node as { _contentAssetId?: string })._contentAssetId ||
            st._localCacheAssetId ||
            st._contentAssetId ||
            st._assetId ||
            ''
    ).trim();
}

/** 复制时从 OSS 会话缓存复用 blob（缩略图 / 原图 / content 多候选） */
function peekInputImageOssSessionBlob(node: CanvasNode): string | null {
    const st = (node.settings || {}) as Record<string, unknown>;
    const candidates = [
        getInputImageDisplayUrl(node),
        typeof node.content === 'string' ? node.content : '',
        typeof st[OSS_THUMBNAIL_URL_SETTING_KEY] === 'string'
            ? st[OSS_THUMBNAIL_URL_SETTING_KEY]
            : '',
        typeof st[OSS_REMOTE_URL_SETTING_KEY] === 'string' ? st[OSS_REMOTE_URL_SETTING_KEY] : '',
    ];
    for (const raw of candidates) {
        const url = String(raw || '').trim();
        if (!isOssPublicHttpUrl(url)) continue;
        const hit = peekOssSessionDisplayUrl(url);
        if (hit) return hit;
    }
    return null;
}

/** 图片输入节点复制：优先复用源节点 blob / OSS 会话缓存，避免 Alt+拖拽重复 fetch */
function reuseInputImageOssSessionForDuplicate(node: CanvasNode): CanvasNode {
    if (node.type !== 'input-image') return node;
    const st = (node.settings || {}) as Record<string, unknown>;
    const localAssetId = collectInputImageLocalAssetId(node);
    const settingsBlob = typeof st._blobUrl === 'string' ? st._blobUrl.trim() : '';
    if (settingsBlob.startsWith('blob:') || settingsBlob.startsWith('data:')) {
        return {
            ...node,
            content: settingsBlob,
            ...(localAssetId ? { _contentAssetId: localAssetId } : {}),
        };
    }
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content.startsWith('blob:') || content.startsWith('data:')) {
        const mappedAssetId = content.startsWith('blob:')
            ? getAssetIdForDisplayBlobUrl(content)
            : null;
        const assetId = localAssetId || mappedAssetId || undefined;
        return assetId ? { ...node, _contentAssetId: assetId } : node;
    }
    const sessionBlob = peekInputImageOssSessionBlob(node);
    if (!sessionBlob) return node;
    return {
        ...node,
        content: sessionBlob,
        ...(localAssetId ? { _contentAssetId: localAssetId } : {}),
    };
}

export type PrepareDuplicateContext = {
    connections?: Connection[];
    nodes?: CanvasNode[];
    /** 复制前的源节点 id；传入的 node.id 已换成新 id 时必须传 */
    sourceId?: string;
};

/** 复制/粘贴/Alt+拖拽时统一处理节点（含 custom-agent 运行时字段） */
export function prepareNodeForDuplicate(node: CanvasNode, ctx?: PrepareDuplicateContext): CanvasNode {
    let next = stripGenNodeForDuplicate(node);
    next = reuseInputImageOssSessionForDuplicate(next);

    if (node.type === 'text-node' || node.type === 'gen-speech' || node.type === 'gen-music') {
        const settings = { ...(next.settings || {}) } as NodeSettings;
        delete settings.textNodeComposerOpen;
        delete settings.speechComposerOpen;
        delete settings.speechPromptOpen;
        delete settings.musicComposerOpen;
        next = { ...next, settings };
    }

    if (node.type === 'custom-agent') {
        const settings = { ...(next.settings || {}) } as NodeSettings;
        settings._agentRunning = false;
        settings._executeTrigger = undefined;
        delete settings.outputContent;
        delete settings.progress;
        delete settings.status;
        delete settings.isGenerating;
        next = {
            ...next,
            isGenerating: false,
            errorMsg: undefined,
            settings,
        };
    }

    const sourceId = String(ctx?.sourceId || node.id || '').trim();
    if (
        sourceId &&
        shouldClearHiddenUpstreamPrompt(
            { ...next, id: sourceId, prompt: next.prompt ?? node.prompt },
            ctx?.connections,
            ctx?.nodes,
        )
    ) {
        next = { ...next, prompt: '' };
    }

    return next;
}

const SEEDANCE_CONN_ID_RE = /^seedance-conn-(.+)-(\d+)$/;

function remapSeedanceConnId(id: string, idMap: Map<string, string>): string {
    const m = SEEDANCE_CONN_ID_RE.exec(String(id || '').trim());
    if (!m) return id;
    const newFrom = idMap.get(m[1]);
    return newFrom ? `seedance-conn-${newFrom}-${m[2]}` : id;
}

function collectNodeDisplayUrlCandidates(node: CanvasNode): string[] {
    const st = (node.settings || {}) as Record<string, unknown>;
    const out: string[] = [];
    const push = (raw: unknown) => {
        const u = String(raw || '').trim();
        if (u) out.push(u);
    };
    push(node.content);
    push(getInputImageDisplayUrl(node));
    push(st._blobUrl);
    push(st[OSS_THUMBNAIL_URL_SETTING_KEY]);
    push(st[OSS_REMOTE_URL_SETTING_KEY]);
    return out;
}

/**
 * Alt/粘贴后：按 old→new 节点 id 与展示 URL 重写参考条顺序字段。
 * - seedance-conn-{from}-{idx} → 新 from
 * - inputImageOrder 中的旧 content/展示 URL → 新节点对应 URL
 */
export function remapDuplicatedGenReferenceBindings(
    newNodes: CanvasNode[],
    originals: CanvasNode[],
    idMap: Map<string, string>,
): CanvasNode[] {
    if (newNodes.length === 0 || idMap.size === 0) return newNodes;

    const urlRemap = new Map<string, string>();
    for (const orig of originals) {
        const newId = idMap.get(orig.id);
        if (!newId) continue;
        const neu = newNodes.find((n) => n.id === newId);
        if (!neu) continue;
        if (
            orig.type !== 'input-image' &&
            orig.type !== 'video-input' &&
            orig.type !== 'gen-image' &&
            orig.type !== 'gen-video' &&
            orig.type !== 'preview'
        ) {
            continue;
        }
        const oldUrls = collectNodeDisplayUrlCandidates(orig);
        const newUrls = collectNodeDisplayUrlCandidates(neu);
        const primaryNew = newUrls[0];
        if (!primaryNew) continue;
        for (const oldUrl of oldUrls) {
            if (oldUrl && oldUrl !== primaryNew) urlRemap.set(oldUrl, primaryNew);
        }
    }

    return newNodes.map((node) => {
        if (!GEN_MEDIA_NODE_TYPES.has(node.type)) return node;
        const st = { ...((node.settings || {}) as Record<string, unknown>) };
        let changed = false;

        const mats = st.seedanceMaterials as
            | Array<{ id?: string; url?: string; [k: string]: unknown }>
            | undefined;
        if (Array.isArray(mats) && mats.length > 0) {
            const nextMats = mats.map((m) => {
                const oldId = String(m.id || '');
                const nextId = remapSeedanceConnId(oldId, idMap);
                const oldUrl = String(m.url || '').trim();
                const nextUrl = (oldUrl && urlRemap.get(oldUrl)) || oldUrl;
                if (nextId === oldId && nextUrl === oldUrl) return m;
                changed = true;
                return { ...m, id: nextId, ...(nextUrl ? { url: nextUrl } : null) };
            });
            st.seedanceMaterials = nextMats;
        }

        const dismissed = st.seedanceDismissedMaterialIds as string[] | undefined;
        if (Array.isArray(dismissed) && dismissed.length > 0) {
            const nextDismissed = dismissed.map((id) => remapSeedanceConnId(id, idMap));
            if (nextDismissed.some((id, i) => id !== dismissed[i])) {
                st.seedanceDismissedMaterialIds = nextDismissed;
                changed = true;
            }
        }

        const order = st.inputImageOrder as string[] | undefined;
        if (Array.isArray(order) && order.length > 0 && urlRemap.size > 0) {
            const nextOrder = order.map((u) => {
                const key = String(u || '').trim();
                return (key && urlRemap.get(key)) || u;
            });
            if (nextOrder.some((u, i) => u !== order[i])) {
                st.inputImageOrder = nextOrder;
                changed = true;
            }
        }

        return changed ? { ...node, settings: st as NodeSettings } : node;
    });
}
