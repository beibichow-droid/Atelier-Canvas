import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { deleteProject, updateProjectName } from '../../utils/projectStore';
import { closeStudioProject, copyStudioCanvasPath, deleteStudioProject, registerStudioProjectActions, renameStudioProject, revealStudioCanvasInExplorer, STUDIO_PROJECT_DELETED_EVENT, studioCanvasDisplayPath } from './studioProjectActions';
import { getStudioActiveCanvasId, getStudioView, openStudioProject, setStudioActiveCanvasId } from './studioShellStore';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: { getDirectoryPathTauri: vi.fn() } }));
vi.mock('../../utils/projectStore', () => ({
    deleteProject: vi.fn(),
    updateProjectName: vi.fn(),
    formatProjectManagementFullPath: (base: string) => `${base}/project management`,
    getProjectManagementRelativePath: () => 'project management',
}));

describe('studio project actions', () => {
    const meta = { id: 'project-1', name: '新名称', nodeCount: 1, updatedAt: 2 };
    const disposers: Array<() => void> = [];
    beforeEach(() => {
        vi.resetAllMocks();
        setStudioActiveCanvasId(null);
        vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue('D:/cache');
    });
    afterEach(() => { disposers.splice(0).forEach((dispose) => dispose()); });

    it('renames through local storage before the canvas mounts and trims input', async () => {
        vi.mocked(updateProjectName).mockResolvedValue(meta);
        expect(await renameStudioProject(meta.id, ' 新名称 ')).toEqual(meta);
        expect(updateProjectName).toHaveBeenCalledWith(meta.id, '新名称');
    });

    it('rejects blank names without writing', async () => {
        await expect(renameStudioProject(meta.id, '  ')).rejects.toThrow('请输入项目名称');
        expect(updateProjectName).not.toHaveBeenCalled();
    });

    it('reports an unavailable project instead of claiming a rename succeeded', async () => {
        vi.mocked(updateProjectName).mockResolvedValue(null);
        await expect(renameStudioProject(meta.id, meta.name)).rejects.toThrow('项目不可用');
    });

    it('propagates storage deletion failures', async () => {
        vi.mocked(deleteProject).mockRejectedValue(new Error('目录不可写'));
        await expect(deleteStudioProject(meta.id)).rejects.toThrow('目录不可写');
    });

    it('shows native string deletion errors and keeps the active canvas on failure', async () => {
        setStudioActiveCanvasId(meta.id);
        vi.mocked(deleteProject).mockRejectedValue('拒绝访问。(os error 5)');
        await expect(deleteStudioProject(meta.id)).rejects.toEqual(new Error('拒绝访问。(os error 5)'));
        expect(getStudioActiveCanvasId()).toBe(meta.id);
    });

    it('routes both operations through the mounted canvas to synchronize active project state', async () => {
        const actions = { rename: vi.fn().mockResolvedValue(meta), delete: vi.fn().mockResolvedValue(undefined) };
        disposers.push(registerStudioProjectActions(actions));
        expect(await renameStudioProject(meta.id, ' 新名称 ')).toEqual(meta);
        await deleteStudioProject(meta.id);
        expect(actions.rename).toHaveBeenCalledWith(meta.id, meta.name);
        expect(actions.delete).toHaveBeenCalledWith(meta.id);
        expect(updateProjectName).not.toHaveBeenCalled();
        expect(deleteProject).not.toHaveBeenCalled();
    });

    it('does not bypass canvas save protection when a runtime operation fails', async () => {
        disposers.push(registerStudioProjectActions({
            rename: vi.fn().mockRejectedValue(new Error('保存中')),
            delete: vi.fn().mockRejectedValue(new Error('保存中')),
        }));
        await expect(renameStudioProject(meta.id, meta.name)).rejects.toThrow('保存中');
        await expect(deleteStudioProject(meta.id)).rejects.toThrow('保存中');
        expect(updateProjectName).not.toHaveBeenCalled();
        expect(deleteProject).not.toHaveBeenCalled();
    });

    it('keeps the latest registration when an earlier canvas unmounts', async () => {
        const old = registerStudioProjectActions({ rename: vi.fn(), delete: vi.fn() });
        const current = { rename: vi.fn().mockResolvedValue(meta), delete: vi.fn() };
        disposers.push(registerStudioProjectActions(current));
        old();
        await renameStudioProject(meta.id, meta.name);
        expect(current.rename).toHaveBeenCalledOnce();
    });

    it('returns to storage after canvas cleanup and emits fallback deleted event', async () => {
        const dispose = registerStudioProjectActions({ rename: vi.fn(), delete: vi.fn() });
        dispose();
        const fakeWindow = new EventTarget();
        vi.stubGlobal('window', fakeWindow);
        const deletedIds: string[] = [];
        const onDeleted = (event: Event) => deletedIds.push((event as CustomEvent<{ id: string }>).detail.id);
        fakeWindow.addEventListener(STUDIO_PROJECT_DELETED_EVENT, onDeleted);
        try {
            await deleteStudioProject(meta.id);
        } finally {
            fakeWindow.removeEventListener(STUDIO_PROJECT_DELETED_EVENT, onDeleted);
            vi.unstubAllGlobals();
        }
        expect(deleteProject).toHaveBeenCalledWith(meta.id);
        expect(deletedIds).toEqual([meta.id]);
    });

    it('copies the local canvas folder path and can reveal it in Explorer', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.assign(navigator, { clipboard: { writeText } });
        expect(studioCanvasDisplayPath(meta.id)).toBe('D:/cache/project management/project-1');
        await copyStudioCanvasPath(meta.id);
        expect(writeText).toHaveBeenCalledWith('D:/cache/project management/project-1');
        await revealStudioCanvasInExplorer(meta.id);
        expect(invoke).toHaveBeenCalledWith('open_folder_in_explorer', { path: 'D:/cache/project management/project-1' });
        vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue(null);
        await expect(revealStudioCanvasInExplorer(meta.id)).rejects.toThrow('本地路径');
    });

    it('closes the open canvas through the mounted canvas then returns home', async () => {
        const close = vi.fn().mockResolvedValue(undefined);
        disposers.push(registerStudioProjectActions({ rename: vi.fn(), delete: vi.fn(), close }));
        openStudioProject(meta.id, meta.name);
        await closeStudioProject(meta.id);
        expect(close).toHaveBeenCalledWith(meta.id);
        expect(getStudioActiveCanvasId()).toBeNull();
        expect(getStudioView()).toBe('home');
    });
});
