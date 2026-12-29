import type { CanvasNode } from '../../types';
import { getProjectAssetBlob, getProjectAutosavePatch, getProjectPayload, listProjects, saveProject, type ProjectMeta } from '../../utils/projectStore';
import { applyProjectAutosavePatch, createProjectSnapshotId, parseProjectAutosavePatch } from '../../utils/projectAutosavePatch';
import { collectLocalCacheAssetIdsFromNode, isLocalRefProjectPayload, prepareLocalCacheReferencePayload, type LocalRefProjectFields } from '../../utils/projectLocalRefPersist';
import { stripEphemeralGenerationStateFromNodes } from '../../utils/projectOpenGenerationReconcile';
import { cloneJsonCompatible } from './cloneProjectSnapshot';
import type { ProjectPayload } from './projectTypes';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { assetStore } from '../../utils/assetStore';
import { contentStore } from '../../utils/contentStore';
import { isOssPublicHttpUrl, resolveNodeDownloadUrl } from '../../utils/globalOssMaterial';
import { parseProjectScopedAssetId } from '../../utils/projectAssetManifest';
import { enqueueAutosaveWrite } from '../../utils/autosaveWriteQueue';

/** Menus describe content only; project selection and persistence belong to the host. */
export type CanvasTransferContent =
    | { kind: 'nodes'; nodes: CanvasNode[] }
    | { kind: 'preview'; url: string; type: string; sourceNode?: CanvasNode; selectedUrls?: string[]; selectedIndices?: number[]; assetId?: string; prompt?: string };

export type CanvasTransferProject = { id: string; name: string; canvases: ProjectMeta[] };

export function groupCanvasTransferTargets(
    projects: { id: string; name: string; canvasIds: string[] }[], canvases: ProjectMeta[], sourceId: string | null,
): CanvasTransferProject[] {
    const available = new Map(canvases.filter(canvas => canvas.id !== sourceId).map(canvas => [canvas.id, canvas]));
    const assigned = new Set(projects.flatMap(project => project.canvasIds));
    const groups = projects.map(project => ({
        id: project.id, name: project.name,
        canvases: project.canvasIds.flatMap(id => available.has(id) ? [available.get(id)!] : []),
    }));
    const unassigned = [...available.values()].filter(canvas => !assigned.has(canvas.id));
    if (unassigned.length) groups.push({ id: '__unassigned__', name: '未归档画布', canvases: unassigned });
    return groups;
}

async function prepareTransferNodes(content: CanvasTransferContent): Promise<CanvasNode[]> {
    if (content.kind === 'nodes') return cloneJsonCompatible(content.nodes);
    const { buildGenNodeInputImageDrop, buildGenNodeVideoDrop, resolveUrlForInputImageCanvas, defaultCanvasNodeSizeForMediaDrop } = await import('../../utils/inputImageCanvasDrop');
    const source = content.sourceNode;
    const urls = content.selectedUrls?.length ? content.selectedUrls : [content.url];
    const mediaType = content.type === 'video' ? 'video' : content.type === 'audio' ? 'audio' : 'image';
    const nodes: CanvasNode[] = [];
    for (let i = 0; i < urls.length; i++) {
        const matched = source?.previewMjImages?.indexOf(urls[i]) ?? -1;
        const index = content.selectedIndices?.[i] ?? (matched >= 0 ? matched : Number(source?.settings?.selectedMjImageIndex ?? 0));
        const assetId = source?._previewMjAssetIds?.[index] || content.assetId || source?._contentAssetId;
        let drop = mediaType === 'video' && source?.type === 'gen-video'
            ? await buildGenNodeVideoDrop(source, urls[i], index)
            : mediaType === 'image' && source && ['gen-image', 'gen-video'].includes(source.type)
                ? await buildGenNodeInputImageDrop(source, urls[i], index)
                : null;
        const originalUrl = source ? resolveNodeDownloadUrl(source, urls[i], { mediaType, imageIndex: index }) : urls[i];
        if (!drop && mediaType === 'image') {
            drop = await resolveUrlForInputImageCanvas(originalUrl, { assetId, nodeName: source?.nodeName });
        }
        if (!drop && mediaType !== 'image') {
            drop = { content: originalUrl, mediaType, settings: { mediaType, ...(assetId ? { _assetId: assetId } : {}) } };
        }
        if (!drop) throw new Error('无法读取原始素材，请重新打开素材后再试');
        nodes.push({
            id: crypto.randomUUID(), type: 'input-image', x: (i % 3) * 340, y: Math.floor(i / 3) * 300,
            ...defaultCanvasNodeSizeForMediaDrop(mediaType),
            content: drop.content, settings: drop.settings, prompt: content.prompt || source?.prompt || '',
            nodeName: source?.nodeName, ...(drop.videoPosterUrl ? { videoPosterUrl: drop.videoPosterUrl } : {}),
        });
    }
    return nodes;
}

async function ensureTransferOriginal(node: CanvasNode): Promise<void> {
    const settings = { ...node.settings };
    const mediaType = settings.mediaType === 'video' ? 'video' : settings.mediaType === 'audio' ? 'audio' : 'image';
    let original = resolveNodeDownloadUrl(node, String(settings._mosaicRefFull || settings._blobUrl || node.content || ''), { mediaType });
    if (isOssPublicHttpUrl(original)) return;
    const ids = collectLocalCacheAssetIdsFromNode(node);
    let assetId = ids.find(id => localCacheManager.hasAsset(id));
    if (!assetId) {
        let blob: Blob | null = null;
        for (const id of ids) {
            const scoped = parseProjectScopedAssetId(id);
            blob = scoped ? await getProjectAssetBlob(scoped.projectId, scoped.assetKey) : (await assetStore.getAssetRecord(id))?.blob || null;
            if (blob?.size) break;
        }
        if (!blob?.size) {
            if (contentStore.isContentRef(original)) original = await contentStore.get(contentStore.extractId(original)) || '';
            if (original) {
                const response = await fetch(original);
                if (response.ok) blob = await response.blob();
            }
        }
        if (!blob?.size) throw new Error('无法读取原始素材，未发送');
        assetId = `local_transfer_${crypto.randomUUID()}`;
        if (!await localCacheManager.saveAsset(assetId, blob, blob.type || 'application/octet-stream', original, 'local')) {
            throw new Error('原始素材保存失败，未发送');
        }
    }
    node._contentAssetId = assetId;
    node.settings = { ...settings, _assetId: assetId, _contentAssetId: assetId, _localCacheAssetId: assetId };
}

/** Append to the saved document without opening it or owning live canvas state. */
export async function sendContentToCanvas({
    content, targetId, sourceId, assertCanWrite,
}: {
    content: CanvasTransferContent; targetId: string; sourceId: string | null; assertCanWrite: () => void;
}): Promise<{ name: string; count: number }> {
    if (targetId === sourceId) throw new Error('请选择其他画布');
    assertCanWrite();
    await localCacheManager.ensureRestored();
    if (!localCacheManager.isAvailable()) throw new Error('请先在本地存储管理中启用并授权资源缓存目录');
    await localCacheManager.ensureManifestLoaded();
    const incoming: { nodes: CanvasNode[] } & LocalRefProjectFields = {
        nodes: stripEphemeralGenerationStateFromNodes(await prepareTransferNodes(content)),
    };
    if (!incoming.nodes.length) throw new Error('没有可发送的内容');
    for (const node of incoming.nodes) await ensureTransferOriginal(node);
    // Only serialize the incoming media. Existing target media stays untouched.
    await prepareLocalCacheReferencePayload(incoming);
    for (const node of incoming.nodes) {
        const original = resolveNodeDownloadUrl(node, node.content || '', { mediaType: node.settings?.mediaType as 'image' | 'video' | 'audio' | undefined });
        if (!isOssPublicHttpUrl(original) && !collectLocalCacheAssetIdsFromNode(node).some(id => localCacheManager.hasAsset(id))) {
            throw new Error('原始素材尚未保存，未发送，请等待素材保存后重试');
        }
    }
    assertCanWrite();
    return enqueueAutosaveWrite(async () => {
        const [canvases, raw, patch] = await Promise.all([listProjects(), getProjectPayload(targetId), getProjectAutosavePatch(targetId)]);
        const target = canvases.find(canvas => canvas.id === targetId);
        if (!target || !raw) throw new Error('目标画布不存在或已被删除');
        const payload = applyProjectAutosavePatch(JSON.parse(raw) as ProjectPayload, parseProjectAutosavePatch(patch));
        if (!Array.isArray(payload.nodes)) throw new Error('目标画布数据无法识别');
        const minX = Math.min(...incoming.nodes.map(node => node.x));
        const minY = Math.min(...incoming.nodes.map(node => node.y));
        const right = payload.nodes.reduce((value, node) => Math.max(value, node.x + (node.width || 250)), 0);
        incoming.nodes = incoming.nodes.map(node => ({
            ...node, id: crypto.randomUUID(), x: node.x - minX + right + 80, y: node.y - minY + 80,
        }));
        const next = {
            ...payload, __snapshotId: createProjectSnapshotId(), nodes: [...payload.nodes, ...incoming.nodes],
            ...(isLocalRefProjectPayload(payload) ? {
                assetIdToLocalPath: { ...payload.assetIdToLocalPath, ...incoming.assetIdToLocalPath },
            } : {}),
        };
        const body = JSON.stringify(next);
        // A background save or a project switch during media IO must not overwrite newer data.
        const [latest, latestPatch] = await Promise.all([getProjectPayload(targetId), getProjectAutosavePatch(targetId)]);
        if (latest !== raw || latestPatch !== patch) throw new Error('目标画布刚刚更新，请重新发送');
        assertCanWrite();
        await saveProject(targetId, target.name, body, next.nodes.length);
        return { name: target.name, count: incoming.nodes.length };
    });
}
