import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { normalizeOpenedNodes, type PreparedProjectOpen, type ProjectOpenRequest } from './prepareProjectOpen';
import type { ProjectOpenPorts } from './projectOpenPorts';
import { createProjectMediaPublisher } from './projectMediaPublication';

/** Best-effort resource completion after the initial document is published. Failure never rolls back that document. */
export async function completeProjectOpenMedia(r: ProjectOpenRequest, opened: PreparedProjectOpen,
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>, transition: (action: () => void) => void, p: ProjectOpenPorts): Promise<void> {
    if (!r.isCurrent()) return;
    const { id, isCurrent, localCacheOpen } = r, { nodes, manifest } = opened;
    if (opened.shell) {
        try {
            let recovered = await p.reviveProjectNodesMediaAfterOpen(nodes, id);
            if (!isCurrent()) return;
            recovered = normalizeOpenedNodes(recovered, null, id, p);
            if (p.canvasLightShellPreviewNeedsResync(recovered)) recovered = await p.resyncCanvasLightShellPreviewAfterProjectOpen(recovered, id);
            createProjectMediaPublisher(nodes, setNodes, isCurrent)(recovered);
        } catch (error) { p.warn('[useProjectManager] 引用式项目后台补媒体失败:', error); }
        return;
    }
    const canonical = async () => {
        if (!manifest) return;
        if (!localCacheOpen && opened.inputImageDisplayNeedsResync) {
            const synced = await p.resyncInputImageDisplayAfterProjectOpen(nodes, manifest, id);
            if (!isCurrent()) return;
            const publish = createProjectMediaPublisher(nodes, setNodes, isCurrent);
            transition(() => publish(synced));
        }
        if (isCurrent()) await p.hydrateProjectCanonicalAssetsToAssetStore(id, manifest);
    };
    const oss = async () => {
        if (localCacheOpen) return;
        await p.delay(400); if (!isCurrent()) return;
        const tools = await p.loadOssTools(); if (!isCurrent()) return;
        const publish = createProjectMediaPublisher(nodes, setNodes, isCurrent);
        await tools.backfillOssInputImageVideoPostersAfterProjectOpen(nodes, publish, { isCancelled: () => !isCurrent(), historyHint: r.history() });
    };
    await Promise.all([canonical().catch(() => {}), oss().catch(() => {})]);
}
