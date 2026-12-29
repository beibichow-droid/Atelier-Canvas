import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { loadMediaHostingOssConfig } from '../mediaHostingOss';
import { collectProjectFilesForOssUpload, type ProjectMeta } from '../projectFileStore';
import {
  deleteProjectFromOss, fetchCloudProjectsIndex, getKnownCloudProjectIds,
  getProjectOssSyncedAt, markProjectOssSynced, rememberKnownCloudProjectIds,
  PROJECT_OSS_BACKUP_STORAGE_KEY, uploadProjectToOss,
} from '../projectOssBackup';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../tauriProxy', () => ({ isTauriEnvironment: () => true }));
vi.mock('../mediaHostingOss', async (importOriginal) => ({
  ...await importOriginal<typeof import('../mediaHostingOss')>(),
  loadMediaHostingOssConfig: vi.fn(),
}));
vi.mock('../projectFileStore', () => ({
  INDEX_FILENAME: 'projects-index.json', PROJECT_MANAGEMENT_DIR_NAME: 'project management',
  collectProjectFilesForOssUpload: vi.fn(async () => []),
  listProjectRelativePathsOnDisk: vi.fn(async () => []),
  writeProjectRelativeFileFromBytes: vi.fn(), upsertLocalProjectIndexFromDisk: vi.fn(),
  clearProjectAutosavePatchFromFilesystem: vi.fn(),
}));

const root = 'project management/';
const indexKey = `${root}projects-index.json`;
const real: ProjectMeta = { id: 'project_17787410969_real', name: '正常画布', nodeCount: 6, updatedAt: 1 };
const ghost: ProjectMeta = { id: 'project_17794602944_ghost', name: 'project_17794602944_ghost', nodeCount: 0, updatedAt: 2 };
const objects = new Map<string, Uint8Array>();
const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const putMeta = (meta: ProjectMeta, prefix = root) => objects.set(`${prefix}${meta.id}/meta.json`, json(meta));
const putIndex = (projects: ProjectMeta[]) => objects.set(indexKey, json({ version: 1, projects }));
const readIndex = () => JSON.parse(new TextDecoder().decode(objects.get(indexKey))).projects;

// Exercise the real Qiniu storage adapter; only the native IPC and local disk are replaced.
async function nativeCall(command: string, payload?: any): Promise<any> {
  const args = payload.args;
  if (command === 'qiniu_list_objects') {
    const keys: string[] = [], prefixes = new Set<string>();
    for (const key of objects.keys()) {
      if (!key.startsWith(args.prefix)) continue;
      const slash = args.delimiter ? key.indexOf('/', args.prefix.length) : -1;
      if (slash < 0) keys.push(key);
      else prefixes.add(key.slice(0, slash + 1));
    }
    return { keys, prefixes: [...prefixes] };
  }
  if (command === 'qiniu_get_object_bucket') {
    const bytes = objects.get(args.object_key);
    if (!bytes) throw new Error('七牛云 S3 下载 HTTP 404: NoSuchKey');
    return { body_base64: Buffer.from(bytes).toString('base64') };
  }
  if (command === 'qiniu_put_object') {
    objects.set(args.object_key, Buffer.from(args.body_base64, 'base64'));
    return;
  }
  if (command === 'qiniu_delete_object') {
    objects.delete(args.object_key); // Native Qiniu deletion also accepts an already missing object.
    return;
  }
  throw new Error(`Unexpected native command: ${command}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  objects.clear();
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  localStorage.setItem(PROJECT_OSS_BACKUP_STORAGE_KEY, JSON.stringify({ enabled: true, folderName: 'project management' }));
  vi.mocked(loadMediaHostingOssConfig).mockReturnValue({
    provider: 'qiniu', endpoint: 'z0', bucket: 'fixture', accessKeyId: 'fixture',
    accessKeySecret: 'fixture', qiniuDomain: 'https://fixture.invalid',
  });
  vi.mocked(invoke).mockImplementation(nativeCall);
  vi.mocked(collectProjectFilesForOssUpload).mockResolvedValue([]);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Qiniu project discovery and deletion', () => {
  it('removes previously indexed phantom cards and does not recreate them on refresh', async () => {
    putMeta(real); putIndex([real, ghost]);
    objects.set(`${root}${ghost.id}/`, new Uint8Array());
    objects.set(`${root}${ghost.id}/assets/node.png`, new Uint8Array([1]));
    rememberKnownCloudProjectIds([real.id, ghost.id]); markProjectOssSynced(ghost.id);
    for (let i = 0; i < 2; i++) {
      const result = await fetchCloudProjectsIndex([real]);
      expect(result.projects).toEqual([{ ...real, source: 'cloud', hasLocal: true }]);
      expect([...result.uploadedIds]).toEqual([real.id]);
      expect(readIndex()).toEqual([real]);
    }
    expect(getKnownCloudProjectIds()).toEqual([real.id]);
    expect(getProjectOssSyncedAt(ghost.id)).toBeNull();
    expect(objects.has(`${root}${ghost.id}/assets/node.png`)).toBe(true);
  });

  it('ignores loose assets, partial id matches and ids inside unrelated subdirectories', async () => {
    putMeta(real);
    for (const key of [
      `${root}${ghost.id}.png`, `${root}${ghost.id}_copy/assets/node.png`,
      `${root}materials/${ghost.id}/node.png`, `${root}${ghost.id}/assets/node.png`,
    ]) objects.set(key, new Uint8Array([1]));
    const result = await fetchCloudProjectsIndex([]);
    expect(result.projects.map(p => p.id)).toEqual([real.id]);
    expect(readIndex()).toEqual([real]);
  });

  it('preserves real zero-node projects and reads ids relative to a custom root', async () => {
    const prefix = 'project_123_folder/';
    localStorage.setItem(PROJECT_OSS_BACKUP_STORAGE_KEY, JSON.stringify({ enabled: true, folderName: prefix }));
    putMeta(ghost, prefix);
    const result = await fetchCloudProjectsIndex([]);
    expect(result.projects).toEqual([{ ...ghost, source: 'cloud', hasLocal: false }]);
  });

  it('validates cached ids when listing fails without overwriting the remote index', async () => {
    putMeta(real); putIndex([real, ghost]); rememberKnownCloudProjectIds([ghost.id]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(invoke).mockImplementation((command, payload) => {
      if (command === 'qiniu_list_objects') return Promise.reject(new Error('list unavailable'));
      return nativeCall(command, payload);
    });
    const result = await fetchCloudProjectsIndex([]);
    expect(result.listScanOk).toBe(false);
    expect(result.projects.map(p => p.id)).toEqual([real.id]);
    expect(readIndex()).toEqual([real, ghost]);
  });

  it('keeps the index on a metadata permission failure', async () => {
    putMeta(real); putIndex([real]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(invoke).mockImplementation((command, payload) => {
      if (command.startsWith('qiniu_get_object') && (payload as any).args.object_key.endsWith('/meta.json')) {
        return Promise.reject(new Error('HTTP 403: AccessDenied'));
      }
      return nativeCall(command, payload);
    });
    await expect(fetchCloudProjectsIndex([])).rejects.toThrow('403');
    expect(readIndex()).toEqual([real]);
  });

  it('deletes folder marker objects along with project files and stays deleted after refresh', async () => {
    putMeta(real); putMeta(ghost); putIndex([real, ghost]);
    objects.set(`${root}${ghost.id}/`, new Uint8Array());
    objects.set(`${root}${ghost.id}/assets/`, new Uint8Array());
    objects.set(`${root}${ghost.id}/assets/node.png`, new Uint8Array([1]));
    rememberKnownCloudProjectIds([real.id, ghost.id]); markProjectOssSynced(ghost.id);
    await deleteProjectFromOss(ghost.id, []);
    expect([...objects.keys()].filter(key => key.startsWith(`${root}${ghost.id}/`))).toEqual([]);
    expect(readIndex()).toEqual([real]);
    expect(getKnownCloudProjectIds()).toEqual([real.id]);
    expect(getProjectOssSyncedAt(ghost.id)).toBeNull();
    expect((await fetchCloudProjectsIndex([])).projects.map(p => p.id)).toEqual([real.id]);
  });

  it('cleans stale index entries when all remote objects are already gone', async () => {
    putIndex([ghost]); rememberKnownCloudProjectIds([ghost.id]); markProjectOssSynced(ghost.id);
    await deleteProjectFromOss(ghost.id, []);
    expect(readIndex()).toEqual([]);
    expect(getKnownCloudProjectIds()).toEqual([]);
    expect(getProjectOssSyncedAt(ghost.id)).toBeNull();
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === 'qiniu_delete_object')).toEqual([]);
  });

  it('does not delete objects returned outside the selected project prefix', async () => {
    putMeta(real); putIndex([real]);
    vi.mocked(invoke).mockImplementation((command, payload) => command === 'qiniu_list_objects'
      ? Promise.resolve({ keys: [`${root}${real.id}/meta.json`], prefixes: [] })
      : nativeCall(command, payload));
    await deleteProjectFromOss(ghost.id, []);
    expect(objects.has(`${root}${real.id}/meta.json`)).toBe(true);
    expect(readIndex()).toEqual([real]);
  });

  it('reports partial deletion failure and retains index and sync state for retry', async () => {
    putMeta(ghost); putIndex([ghost]);
    const deniedKey = `${root}${ghost.id}/assets/node.png`;
    objects.set(deniedKey, new Uint8Array([1]));
    rememberKnownCloudProjectIds([ghost.id]); markProjectOssSynced(ghost.id);
    vi.mocked(invoke).mockImplementation((command, payload) => command === 'qiniu_delete_object' && (payload as any).args.object_key === deniedKey
      ? Promise.reject(new Error('HTTP 403: AccessDenied')) : nativeCall(command, payload));
    await expect(deleteProjectFromOss(ghost.id, [])).rejects.toThrow('403');
    expect(readIndex()).toEqual([ghost]);
    expect(getKnownCloudProjectIds()).toEqual([ghost.id]);
    expect(getProjectOssSyncedAt(ghost.id)).not.toBeNull();
  });

  it('retains local sync state if updating the cloud index fails', async () => {
    putIndex([ghost]); rememberKnownCloudProjectIds([ghost.id]); markProjectOssSynced(ghost.id);
    vi.mocked(invoke).mockImplementation((command, payload) => command === 'qiniu_put_object'
      ? Promise.reject(new Error('index write failed')) : nativeCall(command, payload));
    await expect(deleteProjectFromOss(ghost.id, [])).rejects.toThrow('index write failed');
    expect(readIndex()).toEqual([ghost]);
    expect(getKnownCloudProjectIds()).toEqual([ghost.id]);
    expect(getProjectOssSyncedAt(ghost.id)).not.toBeNull();
  });

  it('keeps manifest-based deletion available when listing is denied', async () => {
    putMeta(ghost); putIndex([ghost]);
    objects.set(`${root}${ghost.id}/`, new Uint8Array());
    objects.set(`${root}${ghost.id}/assets/assets-manifest.json`, json({ entries: [{ assetKey: 'node' }] }));
    objects.set(`${root}${ghost.id}/assets/node.png`, new Uint8Array([1]));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(invoke).mockImplementation((command, payload) => command === 'qiniu_list_objects'
      ? Promise.reject(new Error('list unavailable')) : nativeCall(command, payload));
    await deleteProjectFromOss(ghost.id, []);
    expect([...objects.keys()]).toEqual([indexKey]);
    expect(readIndex()).toEqual([]);
  });

  it('preserves normal uploads and discovers the resulting backup', async () => {
    const files = [
      { relativePath: 'meta.json', bytes: json(real), mime: 'application/json' },
      { relativePath: 'payload.json', bytes: json({ nodes: [] }), mime: 'application/json' },
    ];
    vi.mocked(collectProjectFilesForOssUpload).mockResolvedValue(files);
    await uploadProjectToOss(real.id, [real]);
    expect(readIndex()).toEqual([real]);
    expect((await fetchCloudProjectsIndex([real])).projects).toEqual([{ ...real, source: 'cloud', hasLocal: true }]);
  });
});
