import { invoke } from '@tauri-apps/api/core';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { deleteProject, formatProjectManagementFullPath, getProjectManagementRelativePath, updateProjectName, type ProjectMeta } from '../../utils/projectStore';
import {
    canOfferCloudMediaCleanup,
    deletePlannedOwnedOssKeys,
    planOwnedOssMediaDeletionForProject,
    type ProjectDeleteProgress,
} from '../../utils/projectCloudMediaCleanup';
import { toastInfo, toastSuccess, toastWarning } from '../../utils/toastStore';
import { goStudioHome, getStudioActiveCanvasId, setStudioActiveCanvasId } from './studioShellStore';

export const STUDIO_PROJECT_DELETED_EVENT = 'studio-project-deleted';

export type StudioProjectActions = {
    rename(id: string, name: string): Promise<ProjectMeta>;
    delete(id: string): Promise<void>;
    close?(id: string): Promise<void>;
    onDeletedFallback?(id: string): void;
};

let canvasActions: StudioProjectActions | null = null;

export function registerStudioProjectActions(actions: StudioProjectActions): () => void {
    canvasActions = actions;
    return () => { if (canvasActions === actions) canvasActions = null; };
}

export async function renameStudioProject(id: string, name: string): Promise<ProjectMeta> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('请输入项目名称');
    if (canvasActions) return canvasActions.rename(id, trimmed);
    const meta = await updateProjectName(id, trimmed);
    if (!meta) throw new Error('项目不可用，请检查本地存储目录');
    return meta;
}

export async function deleteStudioProject(
    id: string,
    options?: {
        deleteCloudMedia?: boolean;
        onProgress?: (p: ProjectDeleteProgress) => void;
    },
): Promise<void> {
    const onProgress = options?.onProgress;
    const shouldCleanupCloud = Boolean(options?.deleteCloudMedia) && canOfferCloudMediaCleanup();
    // 删除本地文件前先核对当前画布与其他画布的本人 OSS 引用，避免误删共用文件
    const plan = shouldCleanupCloud ? await planOwnedOssMediaDeletionForProject(id, undefined, onProgress) : null;

    onProgress?.({ phase: 'deleting-local', current: 0, total: 0, message: '正在删除本地画布…' });
    const usedCanvasActions = Boolean(canvasActions);
    try {
        if (canvasActions) await canvasActions.delete(id);
        else await deleteProject(id);
    } catch (cause) {
        throw cause instanceof Error ? cause : new Error(typeof cause === 'string' && cause.trim() ? cause : '删除画布失败，请重试');
    }
    if (getStudioActiveCanvasId() === id) setStudioActiveCanvasId(null);
    // 若模块热更新等原因导致未走画布桥接，仍通知已挂载画布清空当前被删项目，避免画面残留
    if (!usedCanvasActions && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(STUDIO_PROJECT_DELETED_EVENT, { detail: { id } }));
    }

    if (!plan) return;
    if (plan.totalFound === 0) {
        toastInfo('已删除画布（未发现你当前图床下的云端素材）');
        return;
    }
    if (plan.keysToDelete.length === 0) {
        toastInfo(`已删除画布（${plan.skippedSharedCount} 个云端素材正被其他画布引用，已自动保留）`);
        return;
    }
    const result = await deletePlannedOwnedOssKeys(plan.keysToDelete, undefined, 4, onProgress);
    const sharedSuffix = plan.skippedSharedCount > 0
        ? `，已保留 ${plan.skippedSharedCount} 个其他画布共用文件`
        : '';
    if (result.failedCount > 0) {
        toastWarning(`已删除画布，云端已清理 ${result.deletedCount} 个，失败 ${result.failedCount} 个${sharedSuffix}`);
    } else {
        toastSuccess(`已删除画布，并清理云端 ${result.deletedCount} 个素材${sharedSuffix}`);
    }
}

export function studioCanvasDirectoryPath(id: string): string | null {
    const base = localCacheManager.getDirectoryPathTauri();
    if (!base || !id) return null;
    return `${formatProjectManagementFullPath(base)}/${id}`;
}

export function studioCanvasDisplayPath(id: string): string {
    return studioCanvasDirectoryPath(id) ?? `${getProjectManagementRelativePath()}/${id}`;
}

export async function copyStudioCanvasPath(id: string): Promise<string> {
    const path = studioCanvasDisplayPath(id);
    if (!navigator.clipboard?.writeText) throw new Error('当前环境无法复制路径');
    await navigator.clipboard.writeText(path);
    return path;
}

export async function revealStudioCanvasInExplorer(id: string): Promise<void> {
    const path = studioCanvasDirectoryPath(id);
    if (!path) throw new Error('当前没有可打开的本地路径，请先在设置中启用资源缓存目录');
    await invoke('open_folder_in_explorer', { path });
}

export async function closeStudioProject(id: string): Promise<void> {
    if (canvasActions?.close) await canvasActions.close(id);
    if (getStudioActiveCanvasId() === id) setStudioActiveCanvasId(null);
    goStudioHome();
}
