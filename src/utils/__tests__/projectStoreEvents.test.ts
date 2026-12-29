import { afterEach, expect, it, vi } from 'vitest';
import type { ProjectAutosavePatch } from '../projectAutosavePatch';
import { saveProject, saveProjectAutosavePatch, updateProjectName, deleteProject } from '../projectStore';
import { saveProjectToFilesystem, saveProjectAutosavePatchToFilesystem, updateProjectNameInFilesystem, deleteProjectFromFilesystem } from '../projectFileStore';

vi.mock('../projectFileStore');
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('refreshes project consumers only after successful durable changes', async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal('window', { dispatchEvent });
    let finish!: () => void;
    vi.mocked(saveProjectToFilesystem).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const saving = saveProject('saved', '我的幻兽', '{}', 4);
    expect(dispatchEvent).not.toHaveBeenCalled();
    finish();
    await saving;
    expect(dispatchEvent.mock.calls.map(([event]) => event.type)).toEqual(['projects-changed']);

    vi.mocked(saveProjectAutosavePatchToFilesystem).mockResolvedValueOnce({ bytes: 100, upsertCount: 0 });
    const patch: ProjectAutosavePatch = { version: 1, baseSnapshotId: 'snapshot', updatedAt: 20, nodeCount: 4, upserts: [], deletedIds: [] };
    expect(await saveProjectAutosavePatch('saved', '我的幻兽', patch)).toEqual({ bytes: 100, upsertCount: 0 });
    vi.mocked(updateProjectNameInFilesystem).mockResolvedValueOnce({ id: 'saved', name: '新名称', updatedAt: 30, nodeCount: 4 });
    expect(await updateProjectName('saved', '新名称')).toMatchObject({ name: '新名称' });
    await deleteProject('saved');
    expect(dispatchEvent).toHaveBeenCalledTimes(4);

    vi.mocked(saveProjectToFilesystem).mockRejectedValueOnce(new Error('磁盘写入失败'));
    await expect(saveProject('failed', '失败', '{}', 0)).rejects.toThrow('磁盘写入失败');
    vi.mocked(deleteProjectFromFilesystem).mockRejectedValueOnce(new Error('删除失败'));
    await expect(deleteProject('failed')).rejects.toThrow('删除失败');
    vi.mocked(updateProjectNameInFilesystem).mockResolvedValueOnce(null);
    expect(await updateProjectName('missing', '失败')).toBeNull();
    expect(dispatchEvent).toHaveBeenCalledTimes(4);
});
