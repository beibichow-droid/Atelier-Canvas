import type { CanvasNode, Connection, NodeGroup } from '../../types';
import { resolveProjectAssetRefs } from './resolveProjectAssetRefs';
import type { ProjectPayload } from './projectTypes';
import {
    getProjectPayload,
    getProjectAutosavePatch,
    isProjectFilesystemAvailable,
} from '../../utils/projectStore';
import { hydrateProjectData, containsBase64Media } from '../../utils/blobSerialization';
import { isGlobalOssUploadEnabled } from '../../utils/mediaHostingOss';
import { sanitizeCanvasNodeOnLoad } from '../../utils/globalOssMaterial';
import {
    loadProjectAssetManifest,
    inferManifestFromPayload,
    hydrateProjectCanonicalAssetsToAssetStore,
    realignGenNodesAfterProjectOpen,
    resyncInputImageDisplayAfterProjectOpen,
    resyncCanvasLightShellPreviewAfterProjectOpen,
    canvasLightShellPreviewNeedsResync,
    normalizeGenNodeDisplayNames,
    type ProjectAssetManifest,
} from '../../utils/projectAssetManifest';
import { reviveProjectNodesMediaAfterOpen } from '../../utils/projectLocalAssetResolve';
import {
    hydrateLocalRefAssetsBeforeOpen,
    applyStableLocalPreviewHints,
    isLocalRefProjectPayload,
} from '../../utils/projectLocalRefPersist';
import { stripEphemeralGenerationStateFromNodes } from '../../utils/projectOpenGenerationReconcile';
import { migrateCanvasNodesOnProjectOpen } from '../../utils/editImageHistoryLocalCache';
import { applyProjectAutosavePatch, parseProjectAutosavePatch } from '../../utils/projectAutosavePatch';

export type ProjectInsertRequest = {
    id: string;
    isCurrent: () => boolean;
    progress: (percent: number, message: string) => void;
};

export type PreparedProjectInsertMedia = {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
};

/** Load/hydrate a source project for append. No React writes, identity, view, or history. */
export async function prepareProjectInsert(request: ProjectInsertRequest): Promise<PreparedProjectInsertMedia | null> {
    const { id, isCurrent, progress } = request;
    if (!isCurrent()) return null;
    const [payloadStr, autosavePatchStr] = await Promise.all([
        getProjectPayload(id),
        getProjectAutosavePatch(id),
    ]);
    if (!isCurrent()) return null;
    if (!payloadStr) {
        throw new Error(
            isProjectFilesystemAvailable()
                ? '项目数据不存在或已被删除'
                : '请先在「本地存储管理」中启用资源缓存目录。项目文件位于缓存目录下的 project management 文件夹。'
        );
    }
    let payload: ProjectPayload = JSON.parse(payloadStr);
    payload = applyProjectAutosavePatch(payload, parseProjectAutosavePatch(autosavePatchStr));
    const localRefPayload = isLocalRefProjectPayload(payload);
    const hasProjectAssetRefs =
        !localRefPayload &&
        (payloadStr.includes('__projectAsset') || Boolean(autosavePatchStr?.includes('__projectAsset')));

    if (localRefPayload) {
        progress(10, '正在准备引用式素材索引...');
        await hydrateLocalRefAssetsBeforeOpen(payload);
        if (!isCurrent()) return null;
    }

    const [manifest] = await Promise.all([
        (async () => {
            if (localRefPayload) return null;
            let next: ProjectAssetManifest | null = await loadProjectAssetManifest(id);
            if (!next) next = inferManifestFromPayload(payload, id);
            return next;
        })(),
        hasProjectAssetRefs
            ? resolveProjectAssetRefs(payload, id, (message) => progress(15, message))
            : Promise.resolve(0),
    ]);
    if (!isCurrent()) return null;

    const [dataFromHydrate] = await Promise.all([
        (async () => {
            if (!localRefPayload && containsBase64Media(payload)) {
                progress(20, '正在还原画布素材...');
                const { data } = await hydrateProjectData(payload);
                return data;
            }
            return payload;
        })(),
        !localRefPayload && manifest
            ? hydrateProjectCanonicalAssetsToAssetStore(id, manifest)
            : Promise.resolve(0),
    ]);
    if (!isCurrent()) return null;
    payload = dataFromHydrate;

    let insertNodes = payload.nodes || [];
    if (localRefPayload) {
        progress(40, '正在套用稳态预览...');
        insertNodes = await applyStableLocalPreviewHints(insertNodes);
        if (!isCurrent()) return null;
        insertNodes = await reviveProjectNodesMediaAfterOpen(insertNodes, id);
    } else {
        progress(45, '正在从本地缓存恢复素材...');
        insertNodes = await reviveProjectNodesMediaAfterOpen(insertNodes, id);
    }
    if (!isCurrent()) return null;
    progress(50, '正在插入...');
    insertNodes = normalizeGenNodeDisplayNames(
        realignGenNodesAfterProjectOpen(insertNodes, manifest, id)
    );

    if (manifest || isGlobalOssUploadEnabled()) {
        await Promise.all([
            manifest
                ? (async () => {
                    insertNodes = await resyncInputImageDisplayAfterProjectOpen(insertNodes, manifest, id);
                })()
                : Promise.resolve(),
            Promise.resolve().then(() => {
                if (isGlobalOssUploadEnabled()) {
                    insertNodes = insertNodes.map((node) => sanitizeCanvasNodeOnLoad(node));
                }
            }),
        ]);
        if (!isCurrent()) return null;
    }
    if (!isGlobalOssUploadEnabled() && canvasLightShellPreviewNeedsResync(insertNodes)) {
        insertNodes = await resyncCanvasLightShellPreviewAfterProjectOpen(insertNodes, id);
        if (!isCurrent()) return null;
    }

    insertNodes = migrateCanvasNodesOnProjectOpen(stripEphemeralGenerationStateFromNodes(insertNodes));
    return isCurrent() ? {
        nodes: insertNodes,
        connections: payload.connections || [],
        groups: payload.groups || [],
    } : null;
}
