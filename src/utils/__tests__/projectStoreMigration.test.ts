import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

const filesystem = vi.hoisted(() => ({
    generateProjectId: () => 'test',
    isProjectFilesystemAvailable: vi.fn(() => true),
    listProjectsFromFilesystem: vi.fn(async () => []),
    getProjectPayloadFromFilesystem: vi.fn(async () => null),
    saveProjectToFilesystem: vi.fn(async () => {}),
    verifyProjectPayloadOnFilesystem: vi.fn(async () => true),
}));
vi.mock('../projectFileStore', () => filesystem);
vi.mock('../teachingMode', () => ({ isProjectVisibleInTeaching: () => true }));

const dbName = 'qiaodoumayi_projects';
beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks();
    filesystem.verifyProjectPayloadOnFilesystem.mockResolvedValue(true);
    const values = new Map<string, string>();
    const indexedDB = new IDBFactory();
    vi.stubGlobal('indexedDB', indexedDB);
    vi.stubGlobal('window', { indexedDB });
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function seedLegacyProject() {
    await new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(dbName, 2);
        request.onupgradeneeded = () => {
            request.result.createObjectStore('project_meta', { keyPath: 'id' });
            request.result.createObjectStore('project_payload', { keyPath: 'id' }).put({ id: 'saved', payload: '{"nodes":[]}' });
            request.result.createObjectStore('project_assets', { keyPath: 'id' });
        };
        request.onsuccess = () => { request.result.close(); resolve(); };
        request.onerror = () => reject(request.error);
    });
}

it('does not repeat migration or deletion after successful verified cleanup', async () => {
    await seedLegacyProject();
    const deletion = vi.spyOn(indexedDB, 'deleteDatabase');
    const { listProjects, getProjectPayload } = await import('../projectStore');
    await Promise.all([listProjects(), getProjectPayload('saved')]);
    await listProjects();
    await getProjectPayload('saved');
    expect(filesystem.saveProjectToFilesystem).toHaveBeenCalledTimes(1);
    expect(deletion).toHaveBeenCalledTimes(1);
});

it('does not delete an already absent database on the next app session', async () => {
    localStorage.setItem('qiaodoumayi_legacy_project_idb_deleted_v1', '1');
    const deletion = vi.spyOn(indexedDB, 'deleteDatabase');
    const { listProjects } = await import('../projectStore');
    await listProjects(); await listProjects();
    expect(deletion).not.toHaveBeenCalled();
});

it('preserves unverified projects and allows migration to retry', async () => {
    await seedLegacyProject();
    filesystem.verifyProjectPayloadOnFilesystem.mockResolvedValueOnce(false);
    const deletion = vi.spyOn(indexedDB, 'deleteDatabase');
    const { listProjects } = await import('../projectStore');
    await listProjects();
    expect(deletion).not.toHaveBeenCalled();
    expect((await indexedDB.databases()).some(entry => entry.name === dbName)).toBe(true);
    await listProjects();
    expect(deletion).toHaveBeenCalledTimes(1);
});
