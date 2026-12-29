import type { CanvasNode, Connection } from '../../types';
import { isTeachingMode, isTeachingVisible, markTeachingRecords, mergeTeachingRecords } from '../../utils/teachingMode';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { isGlobalOssUploadEnabled, sanitizeCanvasNodeForProjectSave, sanitizeCanvasNodeOnLoad } from '../../utils/globalOssMaterial';
import { hydrateLocalRefAssetsBeforeOpen, prepareLocalCacheReferencePayload, type LocalRefProjectFields } from '../../utils/projectLocalRefPersist';
import { reviveProjectNodesMediaAfterOpen } from '../../utils/projectLocalAssetResolve';
import { getCompactGenResultEntries } from '../../utils/compactGenVersions';
import { freezeLibraryGenerationNode, hydrateLibraryGenerationNodes } from './contentLibraryMedia';

export const STUDIO_GENERATION_WORKSPACE_ID = 'studio-generation-workspace';
export const STUDIO_GENERATION_STORAGE_KEY = 'qiaodoumayi_studio_generation_workspace_v1';
export type StudioGenerationWorkspaceData = LocalRefProjectFields & {
    version: 1;
    updatedAt: number;
    nodes: CanvasNode[];
    connections: Connection[];
};

export function parseStudioGenerationWorkspace(raw: string | null): StudioGenerationWorkspaceData | null {
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value?.version !== 1 || !Array.isArray(value.nodes) || !Array.isArray(value.connections)) throw new Error('创作记录格式无法读取，已保留原文件。');
    const ids = new Set(value.nodes.map((node: CanvasNode) => node.id));
    return { ...value, connections: value.connections.filter((edge: Connection) => ids.has(edge.from) && ids.has(edge.to)) };
}

/** Dedicated document key; never reads or writes project snapshots or the active canvas. */
export async function loadStudioGenerationWorkspace(storageKey = STUDIO_GENERATION_STORAGE_KEY, workspaceId = STUDIO_GENERATION_WORKSPACE_ID): Promise<StudioGenerationWorkspaceData> {
    await localCacheManager.ensureRestored();
    const disk = await localCacheManager.readDiskLocalStorageEntry(storageKey);
    const browser = localStorage.getItem(storageKey);
    if (browser === '__QDMY_DISK_V1__' && !disk) throw new Error('创作记录位于缓存目录，请连接原缓存目录后重新打开。');
    const candidates = [disk, browser].filter(raw => raw && raw !== '__QDMY_DISK_V1__').map(raw => parseStudioGenerationWorkspace(raw)!);
    const payload = candidates.sort((a, b) => b.updatedAt - a.updatedAt)[0] || { version: 1 as const, updatedAt: 0, nodes: [], connections: [] };
    payload.nodes = payload.nodes.filter(isTeachingVisible);
    const visibleIds = new Set(payload.nodes.map(node => node.id));
    payload.connections = payload.connections.filter(edge => visibleIds.has(edge.from) && visibleIds.has(edge.to));
    await hydrateLocalRefAssetsBeforeOpen(payload);
    const regular = await reviveProjectNodesMediaAfterOpen(payload.nodes.filter(node => !node.settings?._libraryMedia).map(sanitizeCanvasNodeOnLoad), workspaceId, { preserveOpenCache: true });
    const regularById = new Map(regular.map(node => [node.id, node]));
    payload.nodes = await hydrateLibraryGenerationNodes(payload.nodes.map(node => regularById.get(node.id) || node));
    payload.nodes = payload.nodes.map(node => {
        if (!node.isGenerating && !node.settings?.isGenerating && !(node.settings?.studioGeneration && !node.settings?.studioGenerationSettled && !node.errorMsg && !getCompactGenResultEntries(node).length)) return node;
        return { ...node, isGenerating: false, errorMsg: getCompactGenResultEntries(node).length ? undefined : '上次任务未完成，可从生成历史找回结果或重试。', settings: { ...node.settings, isGenerating: false, progress: undefined } };
    });
    return payload;
}

export async function saveStudioGenerationWorkspace(nodes: CanvasNode[], connections: Connection[], storageKey = STUDIO_GENERATION_STORAGE_KEY): Promise<void> {
    if (isTeachingMode()) {
        const disk = await localCacheManager.readDiskLocalStorageEntry(storageKey);
        const browser = localStorage.getItem(storageKey);
        const previous = [disk, browser].filter(raw => raw && raw !== '__QDMY_DISK_V1__')
            .map(raw => parseStudioGenerationWorkspace(raw)!).sort((a, b) => b.updatedAt - a.updatedAt)[0];
        const hiddenIds = new Set(previous?.nodes.filter(node => !isTeachingVisible(node)).map(node => node.id));
        nodes = mergeTeachingRecords(previous?.nodes || [], markTeachingRecords(nodes, previous?.nodes || []));
        connections = [...(previous?.connections || []).filter(edge => hiddenIds.has(edge.from) && hiddenIds.has(edge.to)), ...connections];
    }
    const payload: StudioGenerationWorkspaceData = JSON.parse(JSON.stringify({ version: 1, updatedAt: Date.now(), nodes, connections }));
    const archived = new Map(nodes.filter(node => node.settings?._libraryMedia).map(node => [node.id, freezeLibraryGenerationNode(node)]));
    payload.nodes = payload.nodes.filter(node => !archived.has(node.id));
    if (isGlobalOssUploadEnabled()) payload.nodes = payload.nodes.map(sanitizeCanvasNodeForProjectSave);
    else await prepareLocalCacheReferencePayload(payload);
    const regular = new Map(payload.nodes.map(node => [node.id, node]));
    payload.nodes = nodes.map(node => archived.get(node.id) || regular.get(node.id) || node);
    const json = JSON.stringify(payload);
    if (localCacheManager.isAvailable()) await localCacheManager.writeDiskLocalStorageEntry(storageKey, json);
    localStorage.setItem(storageKey, json);
}
