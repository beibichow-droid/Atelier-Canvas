/**
 * 剧本创作 OSS 备份：按单个剧本上传/下载，目录默认 Screenwriting/
 * 结构：Screenwriting/scripts-index.json + Screenwriting/{scriptId}/project.json
 */

import { type MediaHostingOssConfig } from './mediaHostingOss';
import {
  assertMediaHostingBackupReady,
  isMediaHostingNotFoundError,
  mediaHostingDeleteObject,
  mediaHostingGetBytes,
  mediaHostingListObjectKeys,
  mediaHostingPutBytes,
} from './mediaHostingBackupStorage';
import {
  buildScreenwritingIndex,
  loadScriptProjectFromFilesystem,
  saveAllScriptsToFilesystem,
  SCRIPTS_INDEX_FILENAME,
  SCRIPT_PROJECT_FILE,
  listScriptRelativePathsOnDisk,
  type ScreenwritingScriptMeta,
} from './screenwritingFileStore';
import {
  readScreenwritingFromLocalStorage,
  writeScreenwritingToLocalStorage,
  type ScreenwritingFileV1,
} from '../hooks/scriptWriterCacheSync';

export const SCREENWRITING_OSS_BACKUP_STORAGE_KEY = 'qiaodoumayi_screenwriting_oss_backup';
export const SCREENWRITING_OSS_BACKUP_CHANGED_EVENT = 'qiaodoumayi-screenwriting-oss-backup-changed';
export const SCREENWRITING_OSS_RESTORED_EVENT = 'qiaodoumayi-screenwriting-restored';
export const SCREENWRITING_OSS_SYNC_LS_PREFIX = 'qiaodoumayi_screenwriting_oss_sync_';

export const DEFAULT_SCREENWRITING_OSS_FOLDER_NAME = 'Screenwriting';

/** 曾确认存在于云端的剧本 id */
const SCREENWRITING_OSS_KNOWN_CLOUD_IDS_KEY = 'qiaodoumayi_screenwriting_oss_known_cloud_ids';

export type ScreenwritingOssBackupSettings = {
  enabled: boolean;
  folderName: string;
};

export type ScriptListTab = 'local' | 'cloud';

export type CloudScriptMeta = ScreenwritingScriptMeta & {
  source: 'cloud';
  hasLocal: boolean;
};

export type ScreenwritingOssProgress = {
  percent: number;
  message: string;
};

export type ScreenwritingOssProgressCallback = (p: ScreenwritingOssProgress) => void;

export type CloudScriptsFetchResult = {
  scripts: CloudScriptMeta[];
  uploadedIds: Set<string>;
  listScanOk: boolean;
  listScanError?: string;
};

function getDefaultSettings(): ScreenwritingOssBackupSettings {
  return { enabled: false, folderName: DEFAULT_SCREENWRITING_OSS_FOLDER_NAME };
}

export function loadScreenwritingOssBackupSettings(): ScreenwritingOssBackupSettings {
  try {
    const raw = localStorage.getItem(SCREENWRITING_OSS_BACKUP_STORAGE_KEY);
    if (!raw) return getDefaultSettings();
    const p = JSON.parse(raw) as Partial<ScreenwritingOssBackupSettings>;
    return {
      enabled: Boolean(p.enabled),
      folderName:
        String(p.folderName ?? DEFAULT_SCREENWRITING_OSS_FOLDER_NAME).trim() ||
        DEFAULT_SCREENWRITING_OSS_FOLDER_NAME,
    };
  } catch {
    return getDefaultSettings();
  }
}

export function saveScreenwritingOssBackupSettings(next: ScreenwritingOssBackupSettings): void {
  const normalized: ScreenwritingOssBackupSettings = {
    enabled: Boolean(next.enabled),
    folderName:
      String(next.folderName ?? DEFAULT_SCREENWRITING_OSS_FOLDER_NAME).trim() ||
      DEFAULT_SCREENWRITING_OSS_FOLDER_NAME,
  };
  localStorage.setItem(SCREENWRITING_OSS_BACKUP_STORAGE_KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent(SCREENWRITING_OSS_BACKUP_CHANGED_EVENT));
}

export function buildScreenwritingOssRootPrefix(
  _ossCfg: MediaHostingOssConfig,
  folderName: string
): string {
  const folder = (folderName || DEFAULT_SCREENWRITING_OSS_FOLDER_NAME)
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  return folder === '' ? '' : `${folder}/`;
}

export function buildScreenwritingOssObjectKey(rootPrefix: string, fileName: string): string {
  const root = rootPrefix.replace(/^\/+/, '').replace(/\/+$/, '');
  const name = fileName.replace(/^\/+/, '');
  return `${root}/${name}`.replace(/\/+/g, '/');
}

export function buildScriptOssObjectKey(
  rootPrefix: string,
  scriptId: string,
  relativePath: string
): string {
  const root = rootPrefix.replace(/^\/+/, '').replace(/\/+$/, '');
  const rel = relativePath.replace(/^\/+/, '');
  return `${root}/${scriptId}/${rel}`.replace(/\/+/g, '/');
}

export function formatScreenwritingOssInvokeError(e: unknown): string {
  if (typeof e === 'string' && e.trim()) return e;
  if (e && typeof e === 'object') {
    const msg = (e as { message?: string }).message;
    if (msg && String(msg).trim()) return String(msg);
  }
  return String(e ?? '').trim() || '读取云端失败';
}

export function assertScreenwritingOssCredentialsReady(): MediaHostingOssConfig {
  return assertMediaHostingBackupReady();
}

export function getKnownCloudScriptIds(): string[] {
  try {
    const raw = localStorage.getItem(SCREENWRITING_OSS_KNOWN_CLOUD_IDS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? arr.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
  } catch {
    return [];
  }
}

function rememberKnownCloudScriptIds(ids: string[]): void {
  if (!ids.length) return;
  const set = new Set(getKnownCloudScriptIds());
  ids.forEach((id) => set.add(id));
  try {
    localStorage.setItem(SCREENWRITING_OSS_KNOWN_CLOUD_IDS_KEY, JSON.stringify([...set]));
  } catch {
    /* ignore */
  }
}

function forgetKnownCloudScriptId(scriptId: string): void {
  const next = getKnownCloudScriptIds().filter((id) => id !== scriptId);
  try {
    if (next.length === 0) localStorage.removeItem(SCREENWRITING_OSS_KNOWN_CLOUD_IDS_KEY);
    else localStorage.setItem(SCREENWRITING_OSS_KNOWN_CLOUD_IDS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function markScriptOssSynced(scriptId: string): void {
  try {
    localStorage.setItem(`${SCREENWRITING_OSS_SYNC_LS_PREFIX}${scriptId}`, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function getScriptOssSyncedAt(scriptId: string): number | null {
  try {
    const v = localStorage.getItem(`${SCREENWRITING_OSS_SYNC_LS_PREFIX}${scriptId}`);
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function clearScriptOssSynced(scriptId: string): void {
  try {
    localStorage.removeItem(`${SCREENWRITING_OSS_SYNC_LS_PREFIX}${scriptId}`);
  } catch {
    /* ignore */
  }
}

export function syncScriptOssBackupMarksFromIds(
  uploadedIds: Set<string>,
  localScripts: ScreenwritingScriptMeta[],
  options?: { clearMissing?: boolean }
): Set<string> {
  for (const s of localScripts) {
    if (uploadedIds.has(s.id)) markScriptOssSynced(s.id);
    else if (options?.clearMissing) clearScriptOssSynced(s.id);
  }
  return uploadedIds;
}

function withScreenwritingOssTimeout<T>(promise: Promise<T>, label: string, ms = 45000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${label}超时（${Math.round(ms / 1000)}s）`)), ms)
    ),
  ]);
}

function getOssIndexObjectKey(root: string): string {
  return buildScreenwritingOssObjectKey(root, SCRIPTS_INDEX_FILENAME);
}

async function readOssScriptsIndex(
  cfg: MediaHostingOssConfig,
  root: string
): Promise<ScreenwritingScriptMeta[] | null> {
  try {
    const bytes = await mediaHostingGetBytes(getOssIndexObjectKey(root), cfg);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      scripts?: ScreenwritingScriptMeta[];
    };
    return Array.isArray(parsed?.scripts) ? parsed.scripts : [];
  } catch (e) {
    if (isMediaHostingNotFoundError(e)) return null;
    throw e;
  }
}

async function rewriteCloudScriptsIndex(
  cfg: MediaHostingOssConfig,
  root: string,
  scripts: ScreenwritingScriptMeta[]
): Promise<void> {
  const body = JSON.stringify(
    {
      version: 1,
      scripts: [...scripts].sort((a, b) => b.updatedAt - a.updatedAt),
    },
    null,
    2
  );
  await mediaHostingPutBytes(getOssIndexObjectKey(root), new TextEncoder().encode(body), 'application/json', cfg);
}

function getLocallySyncedScriptIds(): string[] {
  try {
    const prefix = SCREENWRITING_OSS_SYNC_LS_PREFIX;
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix) && k.length > prefix.length)
      .map((k) => k.slice(prefix.length))
      .filter((id) => id.length > 0);
  } catch {
    return [];
  }
}

async function readScriptMetaFromOss(
  cfg: MediaHostingOssConfig,
  root: string,
  scriptId: string,
  fallback?: ScreenwritingScriptMeta,
  objectKeyOverride?: string
): Promise<ScreenwritingScriptMeta | null> {
  try {
    const objectKey =
      objectKeyOverride || buildScriptOssObjectKey(root, scriptId, SCRIPT_PROJECT_FILE);
    const bytes = await mediaHostingGetBytes(objectKey, cfg);
    const project = JSON.parse(new TextDecoder().decode(bytes)) as {
      id?: string;
      name?: string;
      episodes?: unknown[];
      updatedAt?: number;
    };
    return {
      id: project.id || scriptId,
      name: project.name || fallback?.name || scriptId,
      episodeCount: Array.isArray(project.episodes)
        ? project.episodes.length
        : fallback?.episodeCount ?? 0,
      updatedAt: project.updatedAt || fallback?.updatedAt || Date.now(),
    };
  } catch (e) {
    if (isMediaHostingNotFoundError(e)) return null;
    throw e;
  }
}

async function readLegacyScreenwritingStateMetas(
  cfg: MediaHostingOssConfig,
  root: string
): Promise<ScreenwritingScriptMeta[]> {
  try {
    const bytes = await mediaHostingGetBytes(
      buildScreenwritingOssObjectKey(root, 'screenwriting_state.json'),
      cfg
    );
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      projects?: Array<{ id?: string; name?: string; episodes?: unknown[]; updatedAt?: number }>;
    };
    if (!Array.isArray(parsed?.projects)) return [];
    return parsed.projects
      .filter((p) => p?.id)
      .map((p) => ({
        id: String(p.id),
        name: p.name || String(p.id),
        episodeCount: Array.isArray(p.episodes) ? p.episodes.length : 0,
        updatedAt: p.updatedAt || Date.now(),
      }));
  } catch (e) {
    if (isMediaHostingNotFoundError(e)) return [];
    throw e;
  }
}

function discoverScriptIdsFromOssList(
  keys: string[],
  prefixes: string[],
  root: string
): string[] {
  const ids = new Set<string>();
  const rootNorm = root.replace(/^\/+/, '').replace(/\/+$/, '');
  const skipNames = new Set([
    SCRIPTS_INDEX_FILENAME,
    'screenwriting_state.json',
    rootNorm,
    DEFAULT_SCREENWRITING_OSS_FOLDER_NAME,
  ]);

  const addFromPath = (raw: string) => {
    let p = raw.replace(/\\/g, '/').replace(/^\/+/, '');
    if (rootNorm && p.startsWith(`${rootNorm}/`)) {
      p = p.slice(rootNorm.length + 1);
    } else if (p === rootNorm) {
      return;
    }
    const parts = p.split('/').filter(Boolean);
    if (parts.length >= 2 && parts[parts.length - 1] === SCRIPT_PROJECT_FILE) {
      const id = parts[parts.length - 2];
      if (id && !skipNames.has(id)) ids.add(id);
      return;
    }
    if (parts.length === 1) {
      const id = parts[0];
      if (id && !id.includes('.') && !skipNames.has(id)) ids.add(id);
    }
  };

  keys.forEach(addFromPath);
  prefixes.forEach(addFromPath);
  return [...ids];
}

function scriptIdsFromProjectJsonKeys(keys: string[]): string[] {
  const ids = new Set<string>();
  for (const raw of keys) {
    const norm = raw.replace(/\\/g, '/').replace(/^\/+/, '');
    const m = norm.match(/([^/]+)\/project\.json$/);
    if (m?.[1]) ids.add(m[1]);
  }
  return [...ids];
}

function normalizeOssObjectKey(key: string): string {
  return key.replace(/\\/g, '/').replace(/^\/+/, '');
}

function projectJsonKeysFromList(keys: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const raw of keys) {
    const norm = normalizeOssObjectKey(raw);
    const m = norm.match(/([^/]+)\/project\.json$/);
    if (m?.[1]) map.set(m[1], norm);
  }
  return map;
}

async function listOssScriptObjects(
  root: string,
  cfg: MediaHostingOssConfig
): Promise<{ ids: string[]; projectKeys: Map<string, string>; listScanOk: boolean; listScanError?: string }> {
  try {
    const { keys, prefixes } = await withScreenwritingOssTimeout(
      mediaHostingListObjectKeys(root, cfg),
      '扫描云端目录'
    );
    const projectKeys = projectJsonKeysFromList(keys);
    const ids = new Set<string>(projectKeys.keys());
    discoverScriptIdsFromOssList(keys, prefixes, root).forEach((id) => ids.add(id));
    return { ids: [...ids], projectKeys, listScanOk: true };
  } catch (e) {
    return {
      ids: [],
      projectKeys: new Map(),
      listScanOk: false,
      listScanError: formatScreenwritingOssInvokeError(e),
    };
  }
}

async function getScriptProjectPayload(scriptId: string): Promise<unknown> {
  const disk = await loadScriptProjectFromFilesystem(scriptId);
  if (disk) return disk;
  const snap = readScreenwritingFromLocalStorage();
  const found = (snap.projects as Array<{ id?: string }>).find((p) => p?.id === scriptId);
  if (found) return found;
  throw new Error('本地未找到该剧本，请先编辑并保存');
}

export async function uploadScriptToOss(
  scriptId: string,
  localScripts: ScreenwritingScriptMeta[],
  onProgress?: ScreenwritingOssProgressCallback
): Promise<void> {
  const cfg = assertScreenwritingOssCredentialsReady();
  const settings = loadScreenwritingOssBackupSettings();
  const root = buildScreenwritingOssRootPrefix(cfg, settings.folderName);

  onProgress?.({ percent: 5, message: '正在读取本地剧本...' });
  const project = await getScriptProjectPayload(scriptId);
  const payload = JSON.stringify(project, null, 2);
  const bytes = new TextEncoder().encode(payload);

  onProgress?.({ percent: 40, message: '正在上传到云端...' });
  const uploadedKey = buildScriptOssObjectKey(root, scriptId, SCRIPT_PROJECT_FILE);
  await withScreenwritingOssTimeout(
    mediaHostingPutBytes(uploadedKey, bytes, 'application/json', cfg),
    '上传剧本'
  );

  onProgress?.({ percent: 90, message: '正在更新云端索引...' });
  const p = project as { id?: string; name?: string; episodes?: unknown[]; updatedAt?: number };
  const freshMeta: ScreenwritingScriptMeta = {
    id: scriptId,
    name: p.name || localScripts.find((s) => s.id === scriptId)?.name || scriptId,
    episodeCount: Array.isArray(p.episodes) ? p.episodes.length : 0,
    updatedAt: p.updatedAt || Date.now(),
  };
  const indexMap = new Map<string, ScreenwritingScriptMeta>();
  for (const s of localScripts) {
    if (s.id === scriptId || getScriptOssSyncedAt(s.id) != null) {
      indexMap.set(s.id, s.id === scriptId ? freshMeta : s);
    }
  }
  indexMap.set(scriptId, freshMeta);
  await withScreenwritingOssTimeout(
    rewriteCloudScriptsIndex(cfg, root, [...indexMap.values()]),
    '更新云端索引'
  );

  markScriptOssSynced(scriptId);
  rememberKnownCloudScriptIds([scriptId]);
  onProgress?.({ percent: 100, message: '上传完成' });
}

export async function downloadScriptFromOss(
  scriptId: string,
  onProgress?: ScreenwritingOssProgressCallback
): Promise<ScreenwritingFileV1> {
  const cfg = assertScreenwritingOssCredentialsReady();
  const settings = loadScreenwritingOssBackupSettings();
  const root = buildScreenwritingOssRootPrefix(cfg, settings.folderName);

  onProgress?.({ percent: 10, message: '正在从云端拉取剧本...' });
  let bytes: Uint8Array;
  try {
    bytes = await mediaHostingGetBytes(buildScriptOssObjectKey(root, scriptId, SCRIPT_PROJECT_FILE), cfg);
  } catch (e) {
    throw new Error(
      `拉取云端剧本失败：${formatScreenwritingOssInvokeError(e)}`
    );
  }

  onProgress?.({ percent: 50, message: '正在解析剧本数据...' });
  const project = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  if (!project || typeof project !== 'object' || !(project as { id?: string }).id) {
    throw new Error('云端剧本数据格式不正确');
  }

  onProgress?.({ percent: 70, message: '正在写入本地...' });
  const snap = readScreenwritingFromLocalStorage();
  const projects = [...(snap.projects as unknown[])];
  const idx = projects.findIndex((p) => (p as { id?: string })?.id === scriptId);
  if (idx >= 0) projects[idx] = project;
  else projects.unshift(project);

  const meta = buildScreenwritingIndex(
    projects as Array<{ id: string; name: string; episodes?: unknown[]; updatedAt: number }>,
    snap.currentProjectId || scriptId,
    snap.customStyles
  );
  const next: ScreenwritingFileV1 = {
    version: 1,
    currentProjectId: meta.currentProjectId || scriptId,
    customStyles: snap.customStyles,
    projects,
  };

  writeScreenwritingToLocalStorage(next);
  await saveAllScriptsToFilesystem(projects, next.currentProjectId, next.customStyles);
  markScriptOssSynced(scriptId);
  rememberKnownCloudScriptIds([scriptId]);

  window.dispatchEvent(new CustomEvent(SCREENWRITING_OSS_RESTORED_EVENT, { detail: next }));
  onProgress?.({ percent: 100, message: '已同步到本地' });
  return next;
}

export async function deleteScriptFromOss(
  scriptId: string,
  localScripts: ScreenwritingScriptMeta[],
  onProgress?: (message: string) => void
): Promise<void> {
  const cfg = assertScreenwritingOssCredentialsReady();
  const settings = loadScreenwritingOssBackupSettings();
  const root = buildScreenwritingOssRootPrefix(cfg, settings.folderName);

  const keySet = new Set<string>();
  const addRel = (rel: string) => {
    const r = rel.replace(/^\/+/, '').trim();
    if (r) keySet.add(buildScriptOssObjectKey(root, scriptId, r));
  };

  try {
    const localRels = await listScriptRelativePathsOnDisk(scriptId);
    localRels.forEach(addRel);
  } catch {
    addRel(SCRIPT_PROJECT_FILE);
  }

  try {
    const listPrefix = `${root.replace(/\/+$/, '')}/${scriptId}/`;
    const { keys } = await mediaHostingListObjectKeys(listPrefix, cfg);
    keys.forEach((k) => keySet.add(k.replace(/\\/g, '/')));
  } catch {
    /* fallback to local rels */
  }

  const keys = [...keySet];
  for (let i = 0; i < keys.length; i++) {
    onProgress?.(`删除 ${i + 1}/${keys.length}`);
    try {
      await mediaHostingDeleteObject(keys[i], cfg);
    } catch (e) {
      if (!isMediaHostingNotFoundError(e)) throw e;
    }
  }

  clearScriptOssSynced(scriptId);
  forgetKnownCloudScriptId(scriptId);

  const indexScripts = (await readOssScriptsIndex(cfg, root)) || [];
  const remaining = indexScripts.filter((s) => s.id !== scriptId);
  await rewriteCloudScriptsIndex(cfg, root, remaining);
  onProgress?.('云端剧本已删除');
}

export async function fetchCloudScriptsIndex(
  localScripts: ScreenwritingScriptMeta[]
): Promise<CloudScriptsFetchResult> {
  const cfg = assertScreenwritingOssCredentialsReady();
  const settings = loadScreenwritingOssBackupSettings();
  const root = buildScreenwritingOssRootPrefix(cfg, settings.folderName);
  const localIds = new Set(localScripts.map((s) => s.id));
  const localById = new Map(localScripts.map((s) => [s.id, s]));

  const indexScripts = (await readOssScriptsIndex(cfg, root)) ?? [];
  const indexById = new Map<string, ScreenwritingScriptMeta>();
  indexScripts.forEach((s) => indexById.set(s.id, s));

  const { ids: scannedIds, projectKeys, listScanOk, listScanError } = await listOssScriptObjects(root, cfg);

  const candidateIds = new Set<string>();
  if (listScanOk) {
    scannedIds.forEach((id) => candidateIds.add(id));
  } else {
    indexById.forEach((_, id) => candidateIds.add(id));
    getKnownCloudScriptIds().forEach((id) => candidateIds.add(id));
  }

  if (listScanOk && candidateIds.size === 0) {
    const legacy = await readLegacyScreenwritingStateMetas(cfg, root);
    legacy.forEach((m) => candidateIds.add(m.id));
  }

  const scripts: CloudScriptMeta[] = [];
  const uploadedIds = new Set<string>();
  const indexEntries: ScreenwritingScriptMeta[] = [];

  for (const scriptId of candidateIds) {
    const fallback = indexById.get(scriptId) ?? localById.get(scriptId);
    const exactKey = projectKeys.get(scriptId);
    if (listScanOk && !exactKey) continue;

    let meta = await readScriptMetaFromOss(cfg, root, scriptId, fallback, exactKey);
    if (!meta) continue;

    uploadedIds.add(scriptId);
    indexEntries.push(meta);
    scripts.push({
      ...meta,
      source: 'cloud',
      hasLocal: localIds.has(scriptId),
    });
  }

  scripts.sort((a, b) => b.updatedAt - a.updatedAt);
  syncScriptOssBackupMarksFromIds(uploadedIds, localScripts, { clearMissing: listScanOk });
  rememberKnownCloudScriptIds([...uploadedIds]);

  if (indexEntries.length > 0) {
    try {
      await rewriteCloudScriptsIndex(cfg, root, indexEntries);
    } catch (e) {
      console.warn('[screenwritingOssBackup] 回写云端 scripts-index.json 失败:', e);
    }
  }

  return { scripts, uploadedIds, listScanOk, listScanError };
}

/** @deprecated 全量上传，保留兼容 */
export async function uploadScreenwritingToOss(onProgress?: ScreenwritingOssProgressCallback): Promise<void> {
  const snap = readScreenwritingFromLocalStorage();
  const metas = (snap.projects as Array<{ id: string; name: string; episodes?: unknown[]; updatedAt: number }>).map(
    (p) => ({
      id: p.id,
      name: p.name,
      episodeCount: Array.isArray(p.episodes) ? p.episodes.length : 0,
      updatedAt: p.updatedAt,
    })
  );
  for (let i = 0; i < metas.length; i++) {
    const m = metas[i];
    onProgress?.({
      percent: Math.round(((i + 1) / metas.length) * 100),
      message: `上传 ${m.name} (${i + 1}/${metas.length})`,
    });
    await uploadScriptToOss(m.id, metas);
  }
}

/** @deprecated 全量恢复，保留兼容 */
export async function downloadScreenwritingFromOss(onProgress?: ScreenwritingOssProgressCallback): Promise<void> {
  const cfg = assertScreenwritingOssCredentialsReady();
  const settings = loadScreenwritingOssBackupSettings();
  const root = buildScreenwritingOssRootPrefix(cfg, settings.folderName);
  const { scripts } = await fetchCloudScriptsIndex([]);
  if (!scripts.length) throw new Error('云端暂无剧本');
  for (let i = 0; i < scripts.length; i++) {
    onProgress?.({
      percent: Math.round(((i + 1) / scripts.length) * 100),
      message: `恢复 ${scripts[i].name} (${i + 1}/${scripts.length})`,
    });
    await downloadScriptFromOss(scripts[i].id);
  }
}

export async function checkScreenwritingCloudBackupExists(): Promise<boolean> {
  try {
    const { scripts } = await fetchCloudScriptsIndex([]);
    return scripts.length > 0;
  } catch {
    return false;
  }
}

export function getScreenwritingOssLastSyncedAt(): number | null {
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(SCREENWRITING_OSS_SYNC_LS_PREFIX));
    let max = 0;
    for (const k of keys) {
      const n = Number(localStorage.getItem(k));
      if (Number.isFinite(n) && n > max) max = n;
    }
    return max > 0 ? max : null;
  } catch {
    return null;
  }
}
