import type { ProjectMeta } from '../../utils/projectStore';
import type { ProjectSaveMode, SaveProjectOptions } from '../../hooks/useProjectManager';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import type { createProjectOpenActions } from '../projectLifecycle/projectOpenActions';

/** UI commands only. Document replacement and persistence remain with their existing owners. */
export interface ProjectPanelRuntime {
    projectId: string | null;
    projectName: string | null;
    projects: ProjectMeta[];
    document: GenerationDocumentSession;
    /** Legacy owners only; receipt-aware persistence owns clean publication centrally. */
    getSignature?(): string;
    markClean?(): void;
    save(name: string, id?: string, options?: SaveProjectOptions): Promise<string | null>;
    refreshList(options?: { force?: boolean }): Promise<ProjectMeta[]>;
    insert(id: string): Promise<void>;
    deleteLocal(id: string): Promise<void>;
    clearSynced(id: string): Promise<void>;
    cloudListFetched: boolean;
    refreshCloudList(): Promise<unknown>;
    upload(id: string): Promise<void>;
    download(id: string): Promise<void>;
    deleteCloud(id: string): Promise<void>;
    open: ReturnType<typeof createProjectOpenActions>['open'];
    close(): void;
    success(message: string): void;
    error(message: string): void;
}

export function createProjectPanelActions(read: () => ProjectPanelRuntime) {
    let pendingRefresh: Promise<ProjectMeta[]> | undefined;
    async function attempt(r: ProjectPanelRuntime, operation: () => Promise<void>, success: string, fallback: string) {
        try {
            await operation();
            r.success(success);
            return true;
        } catch (error) {
            r.error((error as Error)?.message || fallback);
            return false;
        }
    }
    async function save(name: string, id: string | undefined, mode: ProjectSaveMode | undefined, asNew: boolean) {
        const r = read(), lease = r.document.lease();
        if (!lease.isCurrent() || lease.projectId !== r.projectId) {
            r.error('项目正在切换，请加载完成后再保存');
            return false;
        }
        const signature = r.getSignature?.();
        return attempt(r, async () => {
            const savedId = await r.save(name, id, { saveMode: mode });
            if (!savedId) throw new Error('项目未保存，请重试');
            // Saving is asynchronous: never mark a replacement document or later edits clean.
            // Save-as may publish a new identity; leave that new session to normal autosave.
            if (lease.isCurrent() && signature !== undefined && r.getSignature?.() === signature) r.markClean?.();
        }, asNew ? '已另存为新项目' : '项目已保存', asNew ? '另存为失败' : '保存失败');
    }
    async function refreshAfterLocalChange(r: ProjectPanelRuntime) {
        await r.refreshList();
        // A cloud tab may have been fetched while the operation was in flight.
        const latest = read();
        if (latest.cloudListFetched) await latest.refreshCloudList();
    }
    return {
        close: () => read().close(),
        refresh() {
            // Stable callback prevents App commits from restarting ProjectPanel's mount effect.
            // Coalesce overlapping mounts (including StrictMode), not subsequent explicit refreshes.
            if (!pendingRefresh) {
                const r = read();
                pendingRefresh = Promise.resolve().then(() => r.refreshList({ force: true }))
                    .catch(error => { r.error((error as Error)?.message || '刷新项目列表失败'); return read().projects; })
                    .finally(() => { pendingRefresh = undefined; });
            }
            return pendingRefresh;
        },
        saveCurrent(mode?: ProjectSaveMode) {
            const r = read();
            if (!r.projectId || !r.projectName) {
                r.error('请先点击「另存为」保存当前工作流');
                return Promise.resolve(false);
            }
            return save(r.projectName, r.projectId, mode, false);
        },
        saveAs: (name: string, mode?: ProjectSaveMode) => save(name, undefined, mode, true),
        saveFromShortcut(fallbackName: string) {
            const r = read();
            // Ctrl+S preserves an existing id even if its metadata name has not loaded yet.
            const name = r.projectId && r.projectName ? r.projectName : fallbackName || '未命名项目';
            return save(name, r.projectId || undefined, 'workflow+assets', false);
        },
        open: (id: string, name?: string) => read().open(id, name, 'panel'),
        openCloud: (id: string, name?: string) => read().open(id, name, 'cloud'),
        async insert(id: string) {
            const r = read();
            await attempt(r, () => r.insert(id), '项目已插入到画布', '插入失败');
        },
        deleteLocal(id: string) {
            const r = read();
            return attempt(r, async () => {
                await r.deleteLocal(id);
                await r.clearSynced(id);
                await refreshAfterLocalChange(r);
            }, '已删除本地项目（云端副本保留）', '删除失败');
        },
        async upload(id: string) {
            const r = read();
            await attempt(r, () => r.upload(id), '已上传到云端', '上传失败');
        },
        async download(id: string) {
            const r = read();
            await attempt(r, async () => {
                await r.download(id);
                await refreshAfterLocalChange(r);
            }, '已从云端下载到本地，可点「本地打开」', '下载失败');
        },
        deleteCloud(id: string) {
            const r = read();
            return attempt(r, () => r.deleteCloud(id), '已从 OSS 永久删除该项目（含文件夹内全部文件）', '删除云端项目失败');
        },
    };
}

export type ProjectPanelActions = ReturnType<typeof createProjectPanelActions>;
