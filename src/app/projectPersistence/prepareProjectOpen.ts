import type { CanvasNode, HistoryItem } from '../../types';
import type { ProjectAssetManifest } from '../../utils/projectAssetManifest';
import { applyProjectAutosavePatch, parseProjectAutosavePatch } from '../../utils/projectAutosavePatch';
import { yieldToMain } from '../../utils/yieldToMain';
import type { ProjectPayload } from './projectTypes';
import type { ProjectOpenPorts } from './projectOpenPorts';

export type ProjectOpenRequest = {
    id: string;
    localCacheOpen: boolean;
    isCurrent: () => boolean;
    progress: (percent: number, message: string) => void;
    history: () => HistoryItem[];
};
export type PreparedProjectOpen = {
    payload: ProjectPayload;
    nodes: CanvasNode[];
    manifest: ProjectAssetManifest | null;
    shell: boolean;
    inputImageDisplayNeedsResync: boolean;
};

/** 超过此字符长度的项目 JSON：parse 前后让出主线程（无法真流式 parse 时的最小补丁） */
export const PROJECT_OPEN_LARGE_JSON_CHARS = 512 * 1024;
/** 节点数超过此值时，打开流水线各重阶段之间让出一帧 */
export const PROJECT_OPEN_CHUNK_NODE_THRESHOLD = 80;

/**
 * 大 JSON：parse 前/后 yield，避免长时间占满主线程。
 * 不引入流式 JSON 依赖；语义仍是一次 JSON.parse。
 */
export async function parseProjectPayloadJson(raw: string): Promise<unknown> {
    const large = raw.length >= PROJECT_OPEN_LARGE_JSON_CHARS;
    if (large) await yieldToMain();
    const parsed = JSON.parse(raw) as unknown;
    if (large) await yieldToMain();
    return parsed;
}

async function yieldBetweenOpenStages(nodeCount: number): Promise<void> {
    if (nodeCount >= PROJECT_OPEN_CHUNK_NODE_THRESHOLD) {
        await yieldToMain();
    }
}

export function normalizeOpenedNodes(nodes: CanvasNode[], manifest: ProjectAssetManifest | null, id: string, p: ProjectOpenPorts) {
    return p.migrateCanvasNodesOnProjectOpen(p.stripEphemeralGenerationStateFromNodes(
        p.normalizeGenNodeDisplayNames(p.realignGenNodesAfterProjectOpen(nodes, manifest, id))));
}

/** Prepare an isolated document. No React setters, project identity or history writes. */
export async function prepareProjectOpen(r: ProjectOpenRequest, p: ProjectOpenPorts): Promise<PreparedProjectOpen | null> {
    const { id, localCacheOpen, isCurrent, progress } = r;
    if (!isCurrent()) return null;
    p.clearProjectMediaResolveCaches();
    if (localCacheOpen) p.clearProjectOpenBlobDisplayCaches({ notifyUi: false });
    p.clearOssUrlPriorityQueue();
    const [raw, patch] = await Promise.all([p.getProjectPayload(id), p.getProjectAutosavePatch(id)]);
    if (!isCurrent()) return null;
    if (!raw) throw new Error(p.isProjectFilesystemAvailable() ? '项目数据不存在或已被删除' :
        '请先在「本地存储管理」中启用资源缓存目录。项目文件位于缓存目录下的 project management 文件夹。');
    const parsed = await parseProjectPayloadJson(raw);
    if (!isCurrent()) return null;
    let payload: ProjectPayload = applyProjectAutosavePatch(parsed as ProjectPayload, parseProjectAutosavePatch(patch));
    const localRefs = p.isLocalRefProjectPayload(payload);
    const assetRefs = !localRefs && (raw.includes('__projectAsset') || Boolean(patch?.includes('__projectAsset')));
    const initialNodeCount = Array.isArray(payload.nodes) ? payload.nodes.length : 0;
    await yieldBetweenOpenStages(initialNodeCount);
    if (!isCurrent()) return null;
    if (localRefs && localCacheOpen) {
        progress(40, '正在打开画布...');
        let nodes = normalizeOpenedNodes(payload.nodes || [], null, id, p);
        await p.remapLocalRefAssetsToCurrentCache(payload).catch(() => {});
        if (!isCurrent()) return null;
        await yieldBetweenOpenStages(nodes.length);
        if (!isCurrent()) return null;
        nodes = await p.applyStableLocalPreviewHints(nodes);
        return isCurrent() ? { payload, nodes, manifest: null, shell: true, inputImageDisplayNeedsResync: false } : null;
    }
    if (localRefs) {
        await p.hydrateLocalRefAssetsBeforeOpen(payload);
        if (!isCurrent()) return null;
        payload = { ...payload, nodes: await p.applyStableLocalPreviewHints(payload.nodes || []) };
        if (!isCurrent()) return null;
    }
    const [manifest] = await Promise.all([
        (async () => localRefs ? null : (await p.loadProjectAssetManifest(id)) || p.inferManifestFromPayload(payload, id))(),
        assetRefs ? p.resolveProjectAssetRefs(payload, id, message => { if (isCurrent()) progress(15, message); }) : Promise.resolve(0),
    ]);
    if (!isCurrent()) return null;
    await yieldBetweenOpenStages(initialNodeCount);
    if (!isCurrent()) return null;
    if (!localRefs && p.containsBase64Media(payload)) {
        progress(20, '正在还原画布素材...');
        payload = (await p.hydrateProjectData(payload)).data;
        if (!isCurrent()) return null;
    }
    if (p.projectNodesNeedMediaReviveAfterOpen(payload.nodes || [])) progress(65, '正在从本地缓存恢复素材...');
    let nodes = await p.reviveProjectNodesMediaAfterOpen(payload.nodes || [], id);
    if (!isCurrent()) return null;
    progress(70, '正在应用...');
    await yieldBetweenOpenStages(nodes.length);
    if (!isCurrent()) return null;
    nodes = p.normalizeGenNodeDisplayNames(p.realignGenNodesAfterProjectOpen(nodes, manifest, id));
    if (!localCacheOpen) {
        nodes = nodes.map(p.sanitizeCanvasNodeOnLoad);
        try {
            progress(72, '正在同步视频封面...');
            const tools = await p.loadOssTools();
            if (!isCurrent()) return null;
            nodes = tools.mergeOssGenVideoPostersFromHistory(nodes, r.history());
        } catch (error) { p.warn('[ProjectManager] 合并历史视频封面失败:', error); }
    }
    nodes = p.migrateCanvasNodesOnProjectOpen(p.stripEphemeralGenerationStateFromNodes(nodes));
    const needsResync = Boolean(manifest && p.inputImageNodesNeedDisplayResync(nodes, manifest));
    if (localCacheOpen && manifest && needsResync) {
        nodes = await p.resyncInputImageDisplayAfterProjectOpen(nodes, manifest, id);
        if (!isCurrent()) return null;
    }
    if (localCacheOpen && p.canvasLightShellPreviewNeedsResync(nodes)) {
        progress(68, '正在重建轻壳缩略图...');
        nodes = await p.resyncCanvasLightShellPreviewAfterProjectOpen(nodes, id);
        if (!isCurrent()) return null;
    }
    await p.frame(); if (!isCurrent()) return null;
    await p.frame();
    return isCurrent() ? { payload, nodes, manifest, shell: false, inputImageDisplayNeedsResync: needsResync } : null;
}
