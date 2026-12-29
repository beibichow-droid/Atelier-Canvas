/**
 * 项目管理存储入口
 * - 数据保存在资源缓存目录下的 project management 文件夹（本地磁盘），不写入 IndexedDB
 * - 首次检测到旧版 IndexedDB 数据且本地尚无对应项目时，自动迁移到本地文件夹（一次性）
 */

import {
  listProjectsFromFilesystem,
  getProjectPayloadFromFilesystem,
  getProjectAutosavePatchFromFilesystem,
  saveProjectToFilesystem,
  saveProjectAutosavePatchToFilesystem,
  updateProjectNameInFilesystem,
  deleteProjectFromFilesystem,
  saveProjectAssetToFilesystem,
  saveProjectAssetBlobToFilesystem,
  getProjectAssetFromFilesystem,
  getProjectAssetBlobFromFilesystem,
  getProjectAssetTextFromFilesystem,
  getProjectAssetAbsolutePath,
  verifyProjectPayloadOnFilesystem,
  verifyProjectAssetOnFilesystem,
  deleteProjectAssetsFromFilesystem,
  generateProjectId as generateProjectIdImpl,
  isProjectFilesystemAvailable,
  type ProjectMeta,
} from './projectFileStore';
import { sha256Blob } from './projectAssetHash';
import { isProjectVisibleInTeaching } from './teachingMode';
import type { ProjectAutosavePatch } from './projectAutosavePatch';

export type { ProjectMeta };
export const generateProjectId = generateProjectIdImpl;
export const PROJECTS_CHANGED_EVENT = 'projects-changed';

function notifyProjectsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PROJECTS_CHANGED_EVENT));
}

export {
  isProjectFilesystemAvailable,
  formatProjectManagementFullPath,
  getProjectManagementRelativePath,
  ensureProjectManagementRootExists,
} from './projectFileStore';

const LEGACY_DB_NAME = 'qiaodoumayi_projects';
const LEGACY_DB_VERSION = 2;
const LEGACY_META = 'project_meta';
const LEGACY_PAYLOAD = 'project_payload';
const LEGACY_ASSETS = 'project_assets';
const MIGRATION_LS_KEY = 'qiaodoumayi_projects_migrated_to_fs_v1';
/** 仅在旧版项目与引用素材全部迁移并回读验证后标记。 */
const LEGACY_IDB_DELETED_KEY = 'qiaodoumayi_legacy_project_idb_deleted_v1';

function collectProjectAssetKeys(obj: unknown, out: Set<string> = new Set(), depth = 0): Set<string> {
  if (depth > 20) return out;
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    const r = obj as Record<string, unknown>;
    if (r.__projectAsset === true && typeof r.key === 'string') {
      out.add(r.key);
      return out;
    }
    for (const v of Object.values(r)) {
      collectProjectAssetKeys(v, out, depth + 1);
    }
  } else if (Array.isArray(obj)) {
    obj.forEach((i) => collectProjectAssetKeys(i, out, depth + 1));
  }
  return out;
}

function openLegacyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LEGACY_DB_NAME, LEGACY_DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(LEGACY_META)) {
        const metaStore = db.createObjectStore(LEGACY_META, { keyPath: 'id' });
        metaStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(LEGACY_PAYLOAD)) {
        db.createObjectStore(LEGACY_PAYLOAD, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(LEGACY_ASSETS)) {
        const assetsStore = db.createObjectStore(LEGACY_ASSETS, { keyPath: 'id' });
        assetsStore.createIndex('projectId', 'projectId', { unique: false });
      }
    };
  });
}

type LegacySnapshot = {
  metaKeys: IDBValidKey[];
  payloadKeys: IDBValidKey[];
  assetCount: number;
};

function readLegacyKeys(db: IDBDatabase, storeName: string): Promise<IDBValidKey[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).openKeyCursor();
    const keys: IDBValidKey[] = [];
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      keys.push(cursor.primaryKey);
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => resolve(keys);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error(`Legacy ${storeName} key scan aborted`));
  });
}

function readLegacyRecord<T>(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).get(key);
    request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
    request.onerror = () => reject(request.error);
    tx.onabort = () => reject(tx.error || new Error(`Legacy ${storeName} read aborted`));
  });
}

function countLegacyRecords(db: IDBDatabase, storeName: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).count();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.onabort = () => reject(tx.error || new Error(`Legacy ${storeName} count aborted`));
  });
}

async function readLegacySnapshot(): Promise<LegacySnapshot> {
  const db = await openLegacyDb();
  try {
    const [metaKeys, payloadKeys, assetCount] = await Promise.all([
      readLegacyKeys(db, LEGACY_META),
      readLegacyKeys(db, LEGACY_PAYLOAD),
      countLegacyRecords(db, LEGACY_ASSETS),
    ]);
    return { metaKeys, payloadKeys, assetCount };
    /* Previous getAll-based implementation intentionally disabled: it copied every
       legacy payload and asset into the renderer heap at once.
    return await new Promise((resolve, reject) => {
      const tx = db.transaction([LEGACY_META, LEGACY_PAYLOAD, LEGACY_ASSETS], 'readonly');
      const metaReq = tx.objectStore(LEGACY_META).getAll();
      const payloadReq = tx.objectStore(LEGACY_PAYLOAD).getAll();
      const assetReq = tx.objectStore(LEGACY_ASSETS).getAll();
      tx.oncomplete = () => {
        const metas = new Map<string, ProjectMeta>();
        const payloads = new Map<string, string>();
        const assets = new Map<string, string>();
        for (const meta of metaReq.result as ProjectMeta[]) if (meta?.id) metas.set(meta.id, meta);
        for (const row of payloadReq.result as Array<{ id: string; payload: string }>) {
          if (row?.id && typeof row.payload === 'string') payloads.set(row.id, row.payload);
        }
        for (const row of assetReq.result as Array<{ id: string; data: string }>) {
          if (row?.id && typeof row.data === 'string') assets.set(row.id, row.data);
        }
        resolve({ metas, payloads, assets });
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('旧项目数据库读取事务已中止'));
    }); */
  } finally {
    db.close();
  }
}

let migrationPromise: Promise<void> | null = null;
let migrationComplete = false;

function deleteLegacyProjectIndexedDb(): Promise<boolean> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(false);
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(LEGACY_DB_NAME);
    req.onsuccess = () => {
      console.log('[projectStore] 已删除完成迁移的旧版项目管理 IndexedDB:', LEGACY_DB_NAME);
      resolve(true);
    };
    req.onerror = () => resolve(false);
    req.onblocked = () => resolve(false);
  });
}

async function deleteVerifiedLegacyProjectIndexedDb(): Promise<boolean> {
  const deleted = await deleteLegacyProjectIndexedDb();
  if (!deleted) return false;
  try {
    localStorage.setItem(LEGACY_IDB_DELETED_KEY, '1');
    localStorage.setItem(MIGRATION_LS_KEY, '1');
  } catch {
    /* ignore */
  }
  return true;
}

async function legacyDatabaseStillExists(): Promise<boolean | null> {
  const databases = indexedDB.databases;
  if (typeof databases !== 'function') return null;
  try {
    const entries = await databases.call(indexedDB);
    return entries.some((entry) => entry.name === LEGACY_DB_NAME);
  } catch {
    return null;
  }
}

async function tryMigrateLegacyProjectsFromIndexedDb(): Promise<boolean> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return false;
  try {
    if (localStorage.getItem(LEGACY_IDB_DELETED_KEY) === '1') {
      const stillExists = await legacyDatabaseStillExists();
      if (stillExists !== true) { migrationComplete = true; return false; }
    }
  } catch {
    return false;
  }
  if (!isProjectFilesystemAvailable()) return false;

  const db = await openLegacyDb();
  try {
    const snapshot = await readLegacySnapshot();
    const payloadIds = new Set(snapshot.payloadKeys.map(String));
    const metas = new Map<string, ProjectMeta>();

    for (const key of snapshot.metaKeys) {
      const meta = await readLegacyRecord<ProjectMeta>(db, LEGACY_META, key);
      if (meta?.id) metas.set(meta.id, meta);
    }
    for (const projectId of metas.keys()) {
      if (!payloadIds.has(projectId)) return false;
    }
    if (snapshot.payloadKeys.length === 0 && snapshot.assetCount > 0) return false;

    // One project payload and one asset are materialized at a time. This keeps
    // migration peak memory proportional to the largest asset, not the whole DB.
    for (const payloadKey of snapshot.payloadKeys) {
      const row = await readLegacyRecord<{ id: string; payload: string }>(
        db,
        LEGACY_PAYLOAD,
        payloadKey,
      );
      if (!row?.id || typeof row.payload !== 'string') return false;

      const projectId = row.id;
      const payload = row.payload;
      const meta = metas.get(projectId) || {
        id: projectId,
        name: projectId,
        updatedAt: Date.now(),
        nodeCount: 0,
      };
      let parsed: unknown;
      try {
        parsed = JSON.parse(payload);
      } catch {
        return false;
      }

      for (const key of collectProjectAssetKeys(parsed)) {
        const assetRow = await readLegacyRecord<{ id: string; data: string }>(
          db,
          LEGACY_ASSETS,
          `${projectId}:${key}`,
        );
        if (!assetRow?.data || typeof assetRow.data !== 'string') return false;

        const sourceBlob = await fetch(assetRow.data).then((response) => response.blob());
        const expectedHash = await sha256Blob(sourceBlob);
        await saveProjectAssetBlobToFilesystem(projectId, key, sourceBlob, undefined, expectedHash);
        if (!(await verifyProjectAssetOnFilesystem(projectId, key, expectedHash))) return false;
      }

      await saveProjectToFilesystem(projectId, meta.name, payload, meta.nodeCount ?? 0);
      if (!(await verifyProjectPayloadOnFilesystem(projectId, payload))) return false;
    }

    return true;
  } finally {
    db.close();
  }
}

function runMigrationOnce(): Promise<void> {
  if (migrationComplete) return Promise.resolve();
  if (!migrationPromise) {
    migrationPromise = (async () => {
      try {
        const migrated = await tryMigrateLegacyProjectsFromIndexedDb();
        if (migrated) migrationComplete = await deleteVerifiedLegacyProjectIndexedDb();
      } catch (e) {
        console.warn('[projectStore] IDB migration:', e);
      } finally {
        migrationPromise = null;
      }
    })();
  }
  return migrationPromise;
}

/** 列出所有项目（仅元数据） */
export async function listProjects(): Promise<ProjectMeta[]> {
  await runMigrationOnce();
  return (await listProjectsFromFilesystem()).filter(isProjectVisibleInTeaching);
}

/** 读取项目 payload JSON 字符串 */
export async function getProjectPayload(id: string): Promise<string | null> {
  await runMigrationOnce();
  return getProjectPayloadFromFilesystem(id);
}

/** Read the incremental sidecar; callers apply it after parsing payload.json once. */
export async function getProjectAutosavePatch(id: string): Promise<string | null> {
  await runMigrationOnce();
  return getProjectAutosavePatchFromFilesystem(id);
}

/** 保存项目（元数据 + payload） */
export async function saveProject(
  id: string,
  name: string,
  payload: string,
  nodeCount: number
): Promise<void> {
  await saveProjectToFilesystem(id, name, payload, nodeCount);
  notifyProjectsChanged();
}

export async function saveProjectAutosavePatch(
  id: string,
  name: string,
  patch: ProjectAutosavePatch,
): Promise<{ bytes: number; upsertCount: number }> {
  const result = await saveProjectAutosavePatchToFilesystem(id, name, patch);
  notifyProjectsChanged();
  return result;
}

/** 仅更新项目显示名（不重写 payload） */
export async function updateProjectName(id: string, name: string): Promise<ProjectMeta | null> {
  const meta = await updateProjectNameInFilesystem(id, name);
  if (meta) notifyProjectsChanged();
  return meta;
}

/** 删除项目（含本地素材目录） */
export async function deleteProject(id: string): Promise<void> {
  await deleteProjectFromFilesystem(id);
  notifyProjectsChanged();
}

/** 保存单个大体积素材文件（data URL） */
export async function saveProjectAsset(projectId: string, assetKey: string, data: string): Promise<void> {
  await saveProjectAssetToFilesystem(projectId, assetKey, data);
}

/** 保存单个大体积素材文件（Blob，本地缓存快路径） */
export async function saveProjectAssetBlob(
  projectId: string,
  assetKey: string,
  blob: Blob,
  sourcePath?: string,
  expectedHash?: string,
): Promise<void> {
  await saveProjectAssetBlobToFilesystem(projectId, assetKey, blob, sourcePath, expectedHash);
}

/**
 * 读取素材为可展示 URL（convertFileSrc / blob:）。
 * 不再返回 data: base64，避免 ExternalStringData 暴涨。
 */
export async function getProjectAsset(projectId: string, assetKey: string): Promise<string | null> {
  return getProjectAssetFromFilesystem(projectId, assetKey);
}

/** 读取素材为 Blob（校验 / 上传 / 需二进制时） */
export async function getProjectAssetBlob(projectId: string, assetKey: string): Promise<Blob | null> {
  return getProjectAssetBlobFromFilesystem(projectId, assetKey);
}

/** 按文本读取素材（JSON 等）；不经 data URL */
export async function getProjectAssetText(projectId: string, assetKey: string): Promise<string | null> {
  return getProjectAssetTextFromFilesystem(projectId, assetKey);
}

/** 素材磁盘绝对路径（Tauri convertFileSrc 用） */
export async function getProjectAssetPath(projectId: string, assetKey: string): Promise<string | null> {
  return getProjectAssetAbsolutePath(projectId, assetKey);
}

/** 仅删除某项目的 assets 子目录（一般删除整项目时不必单独调用） */
export async function deleteProjectAssets(projectId: string): Promise<void> {
  await deleteProjectAssetsFromFilesystem(projectId);
}
