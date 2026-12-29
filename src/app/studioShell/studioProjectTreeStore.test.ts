import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { exists, readFile } from '@tauri-apps/plugin-fs';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { saveProject } from '../../utils/projectStore';
import { reconcileStudioCanvasOrder, reorderStudioCanvasOrder, sortStudioHomeCanvases } from './studioProjectTreeStore';
import { createStudioProjectCanvas, createStudioWorkspaceWithCanvas, appendStudioWorkspace, adoptUnassignedCanvases, assignCanvasToExistingProject, moveStudioCanvas, nextStudioDefaultName, parseStudioProjects, parseStudioProjectsFile, pickStudioCanvases, preferredStudioProject, readStudioProjects, reorderStudioProjects, sortStudioCanvases, togglePinnedCanvasId, writeStudioProjects } from './studioProjectTreeStore';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: vi.fn(), readFile: vi.fn() }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: { isAvailable: vi.fn(), getDirectoryPathTauri: vi.fn(), getDirectoryHandle: vi.fn() } }));
vi.mock('../../utils/projectFileStore', () => ({ PROJECT_MANAGEMENT_DIR_NAME: 'project management' }));
vi.mock('../../utils/projectStore', () => ({
    ensureProjectManagementRootExists: vi.fn(),
    formatProjectManagementFullPath: (base: string) => `${base}/project management`,
    generateProjectId: (() => { let n = 0; return () => `canvas-${++n}`; })(),
    saveProject: vi.fn(),
}));

const projects = [{ id: 'a', name: '角色设计', canvasIds: ['one', 'two'], collapsed: false }, { id: 'b', name: '分镜', canvasIds: [], collapsed: true }];
afterEach(() => vi.unstubAllGlobals());

it('orders home cards by sidebar pins, folders and manual order instead of recent edits', () => {
    const rows = ['loose', 'a1', 'a2', 'b1', 'pin'].map((id, index) => ({ id, updatedAt: index }));
    const file = {
        projects: [
            { id: 'a', name: 'A', canvasIds: ['a1', 'a2'], collapsed: true },
            { id: 'b', name: 'B', canvasIds: ['b1', 'pin'], collapsed: false, pinned: true },
        ],
        pinnedCanvasIds: ['pin', 'deleted'],
        canvasOrder: ['loose', 'a2', 'a1', 'b1', 'pin'],
    };
    const expected = ['pin', 'b1', 'a2', 'a1', 'loose'];
    expect(sortStudioHomeCanvases(rows, file).map(row => row.id)).toEqual(expected);
    expect(sortStudioHomeCanvases(rows.map(row => ({ ...row, updatedAt: row.id === 'a1' ? 999 : 0 })), file).map(row => row.id)).toEqual(expected);
    expect(sortStudioHomeCanvases(rows, { projects: [], pinnedCanvasIds: [], canvasOrder: ['a2', 'a1', 'b1', 'pin', 'loose'] }).slice(0, 3).map(row => row.id)).toEqual(['a2', 'a1', 'b1']);
});

it('retains hidden project folders and pins while teaching folders are added and deleted', async () => {
    vi.stubGlobal('localStorage', { getItem: () => '1' });
    vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
    vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue('D:/fixture');
    vi.mocked(exists).mockResolvedValue(true);
    let raw = JSON.stringify({ version: 1, projects, pinnedCanvasIds: ['one'], canvasOrder: ['two', 'one'] });
    vi.mocked(readFile).mockImplementation(async () => new TextEncoder().encode(raw));
    vi.mocked(invoke).mockImplementation(async (_command, args) => { raw = (args as { body: string }).body; });
    expect(await readStudioProjects()).toEqual([]);
    await writeStudioProjects([{ id: 'lesson', name: '教学', canvasIds: ['project_teaching_1'], collapsed: false }], ['project_teaching_1']);
    expect(JSON.parse(raw).projects).toHaveLength(3);
    expect((await readStudioProjects()).map(item => item.id)).toEqual(['lesson']);
    await writeStudioProjects([]);
    expect(JSON.parse(raw)).toMatchObject({ projects, pinnedCanvasIds: ['one'], canvasOrder: ['two', 'one'] });
});
describe('studio project hierarchy', () => {
    beforeEach(() => vi.clearAllMocks());
    it('roundtrips hierarchy and collapsed state', () => {
        expect(parseStudioProjects(JSON.stringify({ version: 1, projects }))).toEqual(projects);
    });
    it('rejects corrupt or ambiguous memberships instead of overwriting them', () => {
        expect(() => parseStudioProjects('bad')).toThrow();
        expect(() => parseStudioProjects(JSON.stringify({ version: 2, projects }))).toThrow();
        expect(() => parseStudioProjects(JSON.stringify({ version: 1, projects: [projects[0], { ...projects[1], canvasIds: ['one'] }] }))).toThrow();
    });
    it('reorders a project within the same pin group and keeps the source list', () => {
        const pinned = [{ ...projects[0], pinned: true }, { id: 'c', name: '设定', canvasIds: [], collapsed: false, pinned: true }, projects[1]];
        const next = reorderStudioProjects(pinned, 'c', 'a', 'before');
        expect(next.map(project => project.id)).toEqual(['c', 'a', 'b']);
        expect(pinned.map(project => project.id)).toEqual(['a', 'c', 'b']);
        expect(reorderStudioProjects(pinned, 'c', 'b', 'after')).toBe(pinned);
        expect(reorderStudioProjects(projects, 'missing', 'a', 'before')).toBe(projects);
    });
    it('moves a canvas once without mutating other canvases or source state', () => {
        const next = moveStudioCanvas(projects, 'one', 'b');
        expect(next[0].canvasIds).toEqual(['two']);
        expect(next[1].canvasIds).toEqual(['one']);
        expect(projects[0].canvasIds).toEqual(['one', 'two']);
        expect(moveStudioCanvas(next, 'one', 'b')).toEqual(next);
        expect(moveStudioCanvas(next, 'one', '')[1].canvasIds).toEqual([]);
        expect(() => moveStudioCanvas(next, 'one', 'missing')).toThrow();
    });
    it('persists manual canvas order and retains it when a workspace is created', async () => {
        const rows = [{ id: 'one', updatedAt: 3 }, { id: 'two', updatedAt: 2 }, { id: 'three', updatedAt: 1 }];
        const order = reorderStudioCanvasOrder(rows, [], 'three', 'one', 'before');
        expect(order).toEqual(['three', 'one', 'two']);
        expect(reorderStudioCanvasOrder(rows, order, 'three', 'two', 'after')).toEqual(['one', 'two', 'three']);
        expect(sortStudioCanvases([{ id: 'one', updatedAt: 99 }, ...rows.slice(1)], order).map(row => row.id)).toEqual(order);
        expect(reorderStudioCanvasOrder(rows, order, 'missing', 'one', 'before')).toBe(order);
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue('D:/fixture');
        await writeStudioProjects(projects, ['two'], order);
        const body = vi.mocked(invoke).mock.calls[0][1].body;
        expect(parseStudioProjectsFile(body)).toEqual({ projects, pinnedCanvasIds: ['two'], canvasOrder: order });
        vi.mocked(exists).mockResolvedValue(true);
        vi.mocked(readFile).mockResolvedValue(new TextEncoder().encode(body));
        await createStudioWorkspaceWithCanvas();
        expect(JSON.parse(vi.mocked(invoke).mock.calls[1][1].body).canvasOrder).toEqual(order);
    });
    it('keeps existing canvas positions through autosaves and puts newly saved canvases first', () => {
        const rows = [{ id: 'one', updatedAt: 3 }, { id: 'two', updatedAt: 2 }, { id: 'three', updatedAt: 1 }];
        const order = reconcileStudioCanvasOrder(rows, []);
        const saved = [{ ...rows[2], updatedAt: 99 }, ...rows.slice(0, 2)];
        expect(sortStudioCanvases(saved, reconcileStudioCanvasOrder(saved, order)).map(row => row.id)).toEqual(['one', 'two', 'three']);
        const withNew = [{ id: 'new', updatedAt: 100 }, ...saved];
        expect(reconcileStudioCanvasOrder(withNew, order)).toEqual(['new', 'one', 'two', 'three']);
        const manual = reorderStudioCanvasOrder(withNew, reconcileStudioCanvasOrder(withNew, order), 'three', 'one', 'before');
        expect(reconcileStudioCanvasOrder(saved, manual)).toEqual(['new', 'three', 'one', 'two']);
    });
    it('creates independently saved empty canvases with distinct identities and snapshots', async () => {
        const a = await createStudioProjectCanvas('草图');
        const b = await createStudioProjectCanvas('分镜');
        expect(a).not.toBe(b);
        const calls = vi.mocked(saveProject).mock.calls;
        const first = JSON.parse(calls[0][2]);
        const second = JSON.parse(calls[1][2]);
        expect(calls[0].slice(0, 2)).toEqual([a, '草图']);
        expect(first.nodes).toEqual([]);
        expect(first.__snapshotId).not.toBe(second.__snapshotId);
        expect(first.view).toEqual({ x: 0, y: 0, zoom: 1 });
    });
    it('does not report a created canvas when its save fails', async () => {
        vi.mocked(saveProject).mockRejectedValueOnce(new Error('磁盘已满'));
        await expect(createStudioProjectCanvas('草图')).rejects.toThrow('磁盘已满');
    });
    it('numbers default workspace names and attaches the new canvas', () => {
        expect(nextStudioDefaultName([], '未命名项目')).toBe('未命名项目');
        expect(nextStudioDefaultName(['未命名项目'], '未命名项目')).toBe('未命名项目 2');
        expect(nextStudioDefaultName(['未命名项目', '未命名项目 2'], '未命名项目')).toBe('未命名项目 3');
        const first = appendStudioWorkspace([], 'c1');
        expect(first.project.name).toBe('未命名项目');
        expect(first.project.canvasIds).toEqual(['c1']);
        const second = appendStudioWorkspace(first.projects, 'c2');
        expect(second.projects).toHaveLength(1);
        expect(second.project).toMatchObject({ id: first.project.id, canvasIds: ['c1', 'c2'] });
        const pinned = [{ id: 'plain', name: '普通', canvasIds: ['old'], collapsed: false }, { id: 'pin', name: '置顶', canvasIds: ['kept'], collapsed: true, pinned: true }];
        expect(preferredStudioProject(pinned)?.id).toBe('pin');
        expect(appendStudioWorkspace(pinned, 'fresh').project).toMatchObject({ id: 'pin', canvasIds: ['kept', 'fresh'], collapsed: false });
    });
    it('files a new canvas into the existing project and leaves it unarchived when none exists', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue('D:/fixture');
        vi.mocked(exists).mockResolvedValue(false);
        expect(await assignCanvasToExistingProject('loose')).toBe(false);
        expect(invoke).not.toHaveBeenCalled();

        const saved = { version: 1, projects: [{ ...projects[1], pinned: true }, projects[0]], pinnedCanvasIds: ['one'] };
        vi.mocked(exists).mockResolvedValue(true);
        vi.mocked(readFile).mockResolvedValue(new TextEncoder().encode(JSON.stringify(saved)));
        expect(await assignCanvasToExistingProject('one')).toBe(false);
        expect(await assignCanvasToExistingProject('fresh')).toBe(true);
        const written = JSON.parse(vi.mocked(invoke).mock.calls.at(-1)![1].body);
        expect(written.projects).toHaveLength(2);
        expect(written.projects[0]).toMatchObject({ id: 'b', canvasIds: ['fresh'], collapsed: false, pinned: true });
        expect(written.projects[1].canvasIds).toEqual(['one', 'two']);
        expect(written.pinnedCanvasIds).toEqual(['one']);
    });
    it('turns loose cached canvases into a renameable project without touching canvases already grouped', () => {
        const next = adoptUnassignedCanvases(projects, ['old-a', 'old-b'], ' 旧缓存 ');
        expect(next).toHaveLength(3);
        expect(next[2]).toMatchObject({ name: '旧缓存', canvasIds: ['old-a', 'old-b'], collapsed: false });
        expect(next[2].pinned).toBeUndefined();
        expect(projects).toHaveLength(2);
        expect(adoptUnassignedCanvases(projects, ['old-a'], '旧缓存', true)[2].pinned).toBe(true);
        expect(adoptUnassignedCanvases(projects, [], '旧缓存')).toBe(projects);
        expect(() => adoptUnassignedCanvases(projects, ['one'], '重复')).toThrow('已经在其他项目里');
    });
    it('persists a default workspace plus canvas and keeps their identities', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue('D:/fixture');
        vi.mocked(exists).mockResolvedValue(false);
        const created = await createStudioWorkspaceWithCanvas();
        expect(created.canvasName).toBe('未命名画布');
        expect(created.project.name).toBe('未命名项目');
        expect(created.project.canvasIds).toEqual([created.canvasId]);
        expect(vi.mocked(saveProject).mock.calls[0].slice(0, 2)).toEqual([created.canvasId, '未命名画布']);
        const written = JSON.parse(vi.mocked(invoke).mock.calls[0][1].body);
        expect(written.projects).toEqual([created.project]);
    });
    it('writes hierarchy atomically beside the existing canvas files', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue('D:/fixture');
        await writeStudioProjects(projects);
        expect(invoke).toHaveBeenCalledWith('write_text_file_atomic', { path: 'D:/fixture/project management/studio-projects.json', body: JSON.stringify({ version: 1, projects }, null, 2) });
        await writeStudioProjects(projects, ['one', 'one']);
        expect(invoke).toHaveBeenCalledWith('write_text_file_atomic', { path: 'D:/fixture/project management/studio-projects.json', body: JSON.stringify({ version: 1, projects, pinnedCanvasIds: ['one'] }, null, 2) });
    });
    it('loads saved hierarchy and distinguishes missing files from failed reads', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue('D:/fixture');
        vi.mocked(exists).mockResolvedValue(false);
        expect(await readStudioProjects()).toEqual([]);
        vi.mocked(exists).mockResolvedValue(true);
        vi.mocked(readFile).mockResolvedValue(new TextEncoder().encode(JSON.stringify({ version: 1, projects })));
        expect(await readStudioProjects()).toEqual(projects);
        vi.mocked(readFile).mockRejectedValueOnce(new Error('无权限'));
        await expect(readStudioProjects()).rejects.toThrow('无权限');
    });
    it('rejects writes when local storage is unavailable', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(false);
        await expect(writeStudioProjects(projects)).rejects.toThrow('授权');
        expect(invoke).not.toHaveBeenCalled();
    });
    it('reads and writes hierarchy through an authorized browser directory', async () => {
        vi.mocked(localCacheManager.isAvailable).mockReturnValue(true);
        vi.mocked(localCacheManager.getDirectoryPathTauri).mockReturnValue(null);
        const body = JSON.stringify({ version: 1, projects });
        const stream = { write: vi.fn(), close: vi.fn(), abort: vi.fn() };
        const file = { getFile: vi.fn().mockResolvedValue({ text: async () => body }), createWritable: vi.fn().mockResolvedValue(stream) };
        const getFileHandle = vi.fn().mockResolvedValue(file);
        vi.mocked(localCacheManager.getDirectoryHandle).mockReturnValue({ getDirectoryHandle: vi.fn().mockResolvedValue({ getFileHandle }) } as unknown as FileSystemDirectoryHandle);
        expect(await readStudioProjects()).toEqual(projects);
        await writeStudioProjects(projects);
        expect(getFileHandle).toHaveBeenCalledWith('studio-projects.json', { create: true });
        expect(stream.write).toHaveBeenCalledWith(JSON.stringify({ version: 1, projects }, null, 2));
        expect(stream.close).toHaveBeenCalledOnce();
        expect(stream.abort).not.toHaveBeenCalled();
        stream.write.mockRejectedValueOnce(new Error('磁盘已满'));
        stream.abort.mockResolvedValueOnce(undefined);
        await expect(writeStudioProjects(projects)).rejects.toThrow('磁盘已满');
        expect(stream.abort).toHaveBeenCalledOnce();
        expect(stream.close).toHaveBeenCalledOnce();
    });
});

it('preserves pinned projects while loading older unpinned directories', () => {
    const data = { version: 1, projects: [{ ...projects[0], pinned: true }, projects[1]] };
    expect(parseStudioProjects(JSON.stringify(data))).toEqual(data.projects);
});

it('keeps pinned canvases at the top in pin order', () => {
    expect(parseStudioProjectsFile(JSON.stringify({ version: 1, projects, pinnedCanvasIds: ['two', 'ghost', 'two', 1] }))).toEqual({
        projects,
        pinnedCanvasIds: ['two', 'ghost'],
    });
    expect(togglePinnedCanvasId(['two'], 'one')).toEqual(['one', 'two']);
    expect(togglePinnedCanvasId(['one', 'two'], 'one')).toEqual(['two']);
    const rows = [
        { id: 'one', updatedAt: 3 },
        { id: 'two', updatedAt: 2 },
        { id: 'three', updatedAt: 1 },
    ];
    expect(sortStudioCanvases(rows, ['two', 'one']).map(row => row.id)).toEqual(['two', 'one', 'three']);
    expect(pickStudioCanvases(rows, ['two', 'ghost', 'one']).map(row => row.id)).toEqual(['two', 'one']);
});
