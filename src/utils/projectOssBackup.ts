import { isProjectVisibleInTeaching } from './teachingMode';
/**
 * 项目管理 OSS 备份：复用「设置 → 画布功能 → 图床」阿里云 OSS 凭证，独立配置云端文件夹名（默认 project management）。
 */

import {
  loadMediaHostingOssConfig,
  type MediaHostingOssConfig,
} from './mediaHostingOss';
import {
  assertMediaHostingBackupReady,
  isMediaHostingNotFoundError,
  mediaHostingDeleteObject,
  mediaHostingGetBytes,
  mediaHostingListObjectKeys,
  mediaHostingPutBytes,
} from './mediaHostingBackupStorage';
import type { ProjectMeta } from './projectFileStore';
import type { ProjectAssetManifest } from './projectAssetManifest';
import {
  collectProjectFilesForOssUpload,
  listProjectRelativePathsOnDisk,
  writeProjectRelativeFileFromBytes,
  upsertLocalProjectIndexFromDisk,
  clearProjectAutosavePatchFromFilesystem,
  INDEX_FILENAME,
  PROJECT_MANAGEMENT_DIR_NAME,
} from './projectFileStore';
import { PROJECT_AUTOSAVE_PATCH_FILENAME } from './projectAutosavePatch';

type OssProjectsIndexFile = {
  version: number;
  projects: ProjectMeta[];
};

/** OSS 对象 404 / NoSuchKey */
function isOssNotFoundError(e: unknown): boolean {
  return isMediaHostingNotFoundError(e);
}

function getOssIndexObjectKey(root: string): string {
  return `${root.replace(/\/+$/, '')}/${INDEX_FILENAME}`.replace(/\/+/g, '/');
}

/** 读取云端 projects-index.json（与 PUT/GET 对象同签名，不调用 List API） */
async function readOssProjectsIndex(cfg: MediaHostingOssConfig, root: string): Promise<ProjectMeta[] | null> {
  const indexKey = getOssIndexObjectKey(root);
  try {
    const bytes = await mediaHostingGetBytes(indexKey, cfg);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as OssProjectsIndexFile;
    return Array.isArray(parsed?.projects) ? parsed.projects : [];
  } catch (e) {
    if (isOssNotFoundError(e)) return null;
    throw e;
  }
}

export const PROJECT_OSS_BACKUP_STORAGE_KEY = 'qiaodoumayi_project_oss_backup';
export const PROJECT_OSS_BACKUP_CHANGED_EVENT = 'qiaodoumayi-project-oss-backup-changed';
export const PROJECT_OSS_SYNC_LS_PREFIX = 'qiaodoumayi_project_oss_sync_';

/** 曾确认存在于云端的项目 id（上传/下载/扫描成功时累积；刷新时与索引合并，List 失败时仍可尝试拉取） */
const PROJECT_OSS_KNOWN_CLOUD_IDS_KEY = 'qiaodoumayi_project_oss_known_cloud_ids';

export function getKnownCloudProjectIds(): string[] {
  try {
    const raw = localStorage.getItem(PROJECT_OSS_KNOWN_CLOUD_IDS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? arr.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
  } catch {
    return [];
  }
}

export function rememberKnownCloudProjectIds(ids: string[]): void {
  if (!ids.length) return;
  const set = new Set(getKnownCloudProjectIds());
  ids.forEach((id) => set.add(id));
  try {
    localStorage.setItem(PROJECT_OSS_KNOWN_CLOUD_IDS_KEY, JSON.stringify([...set]));
  } catch {
    /* ignore */
  }
}

/** 云端真实删除后，从本地「已知云端项目」登记中移除 */
export function forgetKnownCloudProjectId(projectId: string): void {
  const next = getKnownCloudProjectIds().filter((id) => id !== projectId);
  try {
    if (next.length === 0) localStorage.removeItem(PROJECT_OSS_KNOWN_CLOUD_IDS_KEY);
    else localStorage.setItem(PROJECT_OSS_KNOWN_CLOUD_IDS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

/** 与本地 project management 文件夹对应的 OSS 子目录名（用户可改） */
export const DEFAULT_PROJECT_OSS_FOLDER_NAME = 'project management';

export type ProjectOssBackupSettings = {
  /** 是否启用项目管理 OSS 备份 */
  enabled: boolean;
  /** OSS 上的文件夹名（前缀下的子目录），默认 project management */
  folderName: string;
};

export type ProjectListTab = 'local' | 'cloud';

export type CloudProjectMeta = ProjectMeta & {
  source: 'cloud';
  /** 本地是否也有副本 */
  hasLocal: boolean;
};

/** OSS 上传/下载/刷新进度（供项目管理面板展示） */
export type OssTransferProgress = {
  percent: number;
  message: string;
};

export type OssProgressCallback = (p: OssTransferProgress) => void;

function getDefaultSettings(): ProjectOssBackupSettings {
  return {
    enabled: false,
    folderName: DEFAULT_PROJECT_OSS_FOLDER_NAME,
  };
}

export function loadProjectOssBackupSettings(): ProjectOssBackupSettings {
  try {
    const raw = localStorage.getItem(PROJECT_OSS_BACKUP_STORAGE_KEY);
    if (!raw) return getDefaultSettings();
    const p = JSON.parse(raw) as Partial<ProjectOssBackupSettings>;
    return {
      enabled: Boolean(p.enabled),
      folderName: String(p.folderName ?? DEFAULT_PROJECT_OSS_FOLDER_NAME).trim() || DEFAULT_PROJECT_OSS_FOLDER_NAME,
    };
  } catch {
    return getDefaultSettings();
  }
}

export function saveProjectOssBackupSettings(next: ProjectOssBackupSettings): void {
  const normalized: ProjectOssBackupSettings = {
    enabled: Boolean(next.enabled),
    folderName: String(next.folderName ?? DEFAULT_PROJECT_OSS_FOLDER_NAME).trim() || DEFAULT_PROJECT_OSS_FOLDER_NAME,
  };
  localStorage.setItem(PROJECT_OSS_BACKUP_STORAGE_KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent(PROJECT_OSS_BACKUP_CHANGED_EVENT));
}

/**
 * 项目管理 OSS 根路径：仅使用面板里配置的文件夹名（默认 project management），
 * 不拼接「设置 → 画布功能 → 图床 → 阿里云 OSS」里的前缀，避免 Bucket 里出现二级目录。
 * 图生视频等其它功能仍走 mediaHostingOss 自己的 prefix。
 */
export function buildProjectOssRootPrefix(
  _ossCfg: MediaHostingOssConfig,
  folderName: string
): string {
  const folder = (folderName || DEFAULT_PROJECT_OSS_FOLDER_NAME).trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return folder === '' ? '' : `${folder}/`;
}

export function buildProjectOssObjectKey(rootPrefix: string, projectId: string, relativePath: string): string {
  const root = rootPrefix.replace(/^\/+/, '').replace(/\/+$/, '');
  const rel = relativePath.replace(/^\/+/, '');
  return `${root}/${projectId}/${rel}`.replace(/\/+/g, '/');
}

/** 解析 Tauri invoke 抛错（多为字符串，不是 Error 实例） */
export function formatOssInvokeError(e: unknown): string {
  if (typeof e === 'string' && e.trim()) return e;
  if (e && typeof e === 'object') {
    const msg = (e as { message?: string }).message;
    if (msg && String(msg).trim()) return String(msg);
  }
  const s = String(e ?? '').trim();
  return s || '读取云端失败';
}

export function assertOssCredentialsReady(): MediaHostingOssConfig {
  return assertMediaHostingBackupReady();
}

const OSS_PROJECT_ID_RE = /^project_(?:teaching_)?\d+_[a-z0-9]+$/i;

/** 从 OSS 对象 key / 公共前缀中解析项目 id（兼容索引遗漏、仅删本地未删云端） */
function discoverProjectIdsFromOssList(root: string, keys: string[], prefixes: string[]): string[] {
  const ids = new Set<string>();
  const prefix = `${root.replace(/^\/+|\/+$/g, '')}/`;
  for (const value of [...keys, ...prefixes]) {
    const key = value.replace(/\\/g, '/');
    if (!key.startsWith(prefix)) continue;
    const relative = key.slice(prefix.length);
    const slash = relative.indexOf('/');
    if (slash < 0) continue;
    const id = relative.slice(0, slash);
    if (OSS_PROJECT_ID_RE.test(id)) ids.add(id);
  }
  return [...ids];
}

export function markProjectOssSynced(projectId: string): void {
  try {
    localStorage.setItem(`${PROJECT_OSS_SYNC_LS_PREFIX}${projectId}`, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function getProjectOssSyncedAt(projectId: string): number | null {
  try {
    const v = localStorage.getItem(`${PROJECT_OSS_SYNC_LS_PREFIX}${projectId}`);
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function clearProjectOssSynced(projectId: string): void {
  try {
    localStorage.removeItem(`${PROJECT_OSS_SYNC_LS_PREFIX}${projectId}`);
  } catch {
    /* ignore */
  }
}


/** 从云端索引 + payload 校验，得到已备份项目 id（不调用 List） */
export async function fetchOssUploadedProjectIds(): Promise<Set<string>> {
  const cfg = assertOssCredentialsReady();
  const settings = loadProjectOssBackupSettings();
  const root = buildProjectOssRootPrefix(cfg, settings.folderName);
  const { uploadedIds } = await fetchCloudProjectsFromOssIndex(cfg, root, new Set());
  return uploadedIds;
}

/**
 * 以 OSS 实际文件为准同步本地「已备份」标记：云端没有的去掉标记，有的补上。
 * 返回当前云端已上传项目 id 集合（供本地列表展示「已备份」标签）。
 */
export async function syncOssBackupMarksFromCloud(localProjects: ProjectMeta[]): Promise<Set<string>> {
  const uploaded = await fetchOssUploadedProjectIds();
  return syncOssBackupMarksFromIds(uploaded, localProjects);
}

async function rewriteCloudProjectsIndex(
  cfg: MediaHostingOssConfig,
  root: string,
  projects: ProjectMeta[]
): Promise<void> {
  const indexBody = JSON.stringify(
    { version: 1, projects: [...projects].sort((a, b) => b.updatedAt - a.updatedAt) },
    null,
    2
  );
  await mediaHostingPutBytes(getOssIndexObjectKey(root), new TextEncoder().encode(indexBody), 'application/json', cfg);
}

const OSS_ASSET_EXT_TRY = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'webm', 'wav', 'mp3', 'bin'] as const;

/**
 * 收集要删除的 OSS 对象 key。
 * 优先 List 扫描 `{root}{projectId}/` 下全部对象（真删整个云端文件夹）；
 * List 失败时回退 manifest / 本地副本推断。
 */
async function collectOssKeysForProjectDelete(
  cfg: MediaHostingOssConfig,
  root: string,
  projectId: string
): Promise<string[]> {
  const keySet = new Set<string>();
  const addRel = (rel: string) => {
    const r = rel.replace(/^\/+/, '').trim();
    if (r) keySet.add(buildProjectOssObjectKey(root, projectId, r));
  };

  const listPrefix = `${root.replace(/\/+$/, '')}/${projectId}/`;

  // 目录占位对象也是实际对象；漏删会让下一次扫描重新发现已删除的项目。
  try {
    const { keys } = await mediaHostingListObjectKeys(listPrefix, cfg);
    for (const key of keys) {
      const k = key.replace(/\\/g, '/').trim();
      if (!k.startsWith(listPrefix)) continue;
      keySet.add(k);
    }
    return [...keySet];
  } catch (e) {
    console.warn('[projectOssBackup] OSS List 扫描失败，合并 manifest 与本地路径:', e);
  }

  try {
    const localRels = await listProjectRelativePathsOnDisk(projectId);
    localRels.forEach(addRel);
  } catch (e) {
    console.warn('[projectOssBackup] 读取本地项目文件列表失败:', e);
  }

  keySet.add(listPrefix);
  addRel('payload.json');
  addRel('meta.json');
  addRel(PROJECT_AUTOSAVE_PATCH_FILENAME);
  addRel('assets/assets-manifest.json');

  try {
    const manifestBytes = await mediaHostingGetBytes(buildProjectOssObjectKey(root, projectId, 'assets/assets-manifest.json'), cfg);
    const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as ProjectAssetManifest;
    const used = new Set<string>();
    for (const e of manifest.entries || []) {
      if (!e?.assetKey || used.has(e.assetKey)) continue;
      used.add(e.assetKey);
      for (const ext of OSS_ASSET_EXT_TRY) {
        addRel(`assets/${e.assetKey}.${ext}`);
      }
    }
  } catch (e) {
    if (!isOssNotFoundError(e)) throw e;
  }

  try {
    const localFiles = await collectProjectFilesForOssUpload(projectId);
    for (const f of localFiles) addRel(f.relativePath);
  } catch {
    /* ignore */
  }

  return [...keySet];
}

/** 删除 OSS 上该项目的全部文件，并更新云端索引 */
export async function deleteProjectFromOss(
  projectId: string,
  localProjects: ProjectMeta[],
  onProgress?: (message: string) => void
): Promise<void> {
  const cfg = assertOssCredentialsReady();
  const settings = loadProjectOssBackupSettings();
  const root = buildProjectOssRootPrefix(cfg, settings.folderName);

  const keys = await collectOssKeysForProjectDelete(cfg, root, projectId);
  onProgress?.(`正在删除云端 ${keys.length} 个文件...`);
  let lastHardError: string | null = null;
  for (let i = 0; i < keys.length; i++) {
    onProgress?.(`删除 ${i + 1}/${keys.length}: ${keys[i].split('/').pop() || keys[i]}`);
    try {
      await mediaHostingDeleteObject(keys[i], cfg);
    } catch (e) {
      if (isOssNotFoundError(e)) continue;
      lastHardError = formatOssInvokeError(e);
    }
  }
  if (lastHardError) throw new Error(lastHardError);

  const indexProjects = (await readOssProjectsIndex(cfg, root)) || [];
  const remaining = indexProjects.filter((p) => p.id !== projectId);
  await rewriteCloudProjectsIndex(cfg, root, remaining);
  clearProjectOssSynced(projectId);
  forgetKnownCloudProjectId(projectId);
  onProgress?.('云端项目已永久删除');
}

export type CloudProjectsFetchResult = {
  projects: CloudProjectMeta[];
  uploadedIds: Set<string>;
  /** OSS ListObjects 是否成功（失败时仅合并索引 + 本地已知 id） */
  listScanOk: boolean;
  listScanError?: string;
};

/** 根据 OSS 扫描结果同步本地「已备份」标记 */
export function syncOssBackupMarksFromIds(
  uploadedIds: Set<string>,
  localProjects: ProjectMeta[]
): Set<string> {
  for (const p of localProjects) {
    if (uploadedIds.has(p.id)) markProjectOssSynced(p.id);
    else clearProjectOssSynced(p.id);
  }
  return uploadedIds;
}

const CLOUD_META_FETCH_CONCURRENCY = 8;
const CLOUD_DOWNLOAD_CONCURRENCY = 4;

async function runPool<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const size = Math.min(Math.max(1, limit), items.length);
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (;;) {
        const index = cursor++;
        if (index >= items.length) return;
        await worker(items[index], index);
      }
    })
  );
}

function cloudIndexSignature(projects: ProjectMeta[]): string {
  return [...projects]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => `${p.id}\t${p.name}\t${p.updatedAt}\t${p.nodeCount ?? ''}`)
    .join('\n');
}

async function readCloudProjectMetaFile(
  cfg: MediaHostingOssConfig,
  root: string,
  projectId: string
): Promise<ProjectMeta | null> {
  try {
    const metaBytes = await mediaHostingGetBytes(buildProjectOssObjectKey(root, projectId, 'meta.json'), cfg);
    const parsed = JSON.parse(new TextDecoder().decode(metaBytes)) as ProjectMeta;
    return {
      id: parsed.id || projectId,
      name: parsed.name || projectId,
      updatedAt: parsed.updatedAt || Date.now(),
      nodeCount: parsed.nodeCount ?? 0,
    };
  } catch (e) {
    if (isOssNotFoundError(e)) return null;
    throw e;
  }
}

/**
 * 云端列表：projects-index.json + 一层目录扫描合并。
 * 只列项目文件夹，不下载画布 payload，也不逐个拉取素材。
 */
async function fetchCloudProjectsFromOssIndex(
  cfg: MediaHostingOssConfig,
  root: string,
  localIds: Set<string>
): Promise<CloudProjectsFetchResult> {
  let listScanOk = false;
  let listScanError: string | undefined;
  let listedIds: string[] = [];

  const [indexProjects, listed] = await Promise.all([
    readOssProjectsIndex(cfg, root),
    mediaHostingListObjectKeys(root, cfg, { delimiter: '/' })
      .then((result) => ({ ok: true as const, ...result }))
      .catch((e: unknown) => {
        console.warn('[projectOssBackup] OSS 目录扫描失败，仅使用 projects-index.json:', e);
        return { ok: false as const, error: formatOssInvokeError(e), keys: [] as string[], prefixes: [] as string[] };
      }),
  ]);

  const indexById = new Map<string, ProjectMeta>();
  for (const p of indexProjects ?? []) {
    if (p?.id) indexById.set(p.id, p);
  }

  if (listed.ok) {
    listScanOk = true;
    listedIds = discoverProjectIdsFromOssList(root, listed.keys, listed.prefixes);
  } else {
    listScanError = listed.error;
  }

  const candidateIds = new Set<string>(listScanOk ? listedIds : indexById.keys());
  if (!listScanOk) {
    for (const id of getKnownCloudProjectIds()) candidateIds.add(id);
  }
  if (!listed.ok && candidateIds.size === 0) {
    throw new Error(listed.error);
  }

  const resolved = new Map<string, ProjectMeta>();
  // 索引也可能包含旧版本补出的空卡片，必须校验真实 meta，不能把素材目录当作项目。
  await runPool([...candidateIds], CLOUD_META_FETCH_CONCURRENCY, async (projectId) => {
    const meta = await readCloudProjectMetaFile(cfg, root, projectId);
    if (meta) resolved.set(projectId, meta);
  });

  const metas: CloudProjectMeta[] = [];
  const uploadedIds = new Set<string>();
  const indexEntries: ProjectMeta[] = [];

  for (const projectId of candidateIds) {
    const meta = resolved.get(projectId);
    if (!meta) {
      forgetKnownCloudProjectId(projectId);
      clearProjectOssSynced(projectId);
      continue;
    }
    uploadedIds.add(projectId);
    indexEntries.push(meta);
    metas.push({
      ...meta,
      source: 'cloud',
      hasLocal: localIds.has(projectId),
    });
  }

  if (indexEntries.length > 0) {
    rememberKnownCloudProjectIds(indexEntries.map((p) => p.id));
  }
  const indexUnchanged = cloudIndexSignature(indexProjects ?? []) === cloudIndexSignature(indexEntries);
  if (listScanOk && !indexUnchanged) {
    try {
      await rewriteCloudProjectsIndex(cfg, root, indexEntries);
    } catch (e) {
      console.warn('[projectOssBackup] 回写云端 projects-index.json 失败:', e);
    }
  }

  return {
    projects: metas.filter(isProjectVisibleInTeaching).sort((a, b) => b.updatedAt - a.updatedAt),
    uploadedIds,
    listScanOk,
    listScanError,
  };
}

/** 上传单个项目全部文件；云端索引只合并「OSS 上已有 + 当前项」，不推送本地全量列表 */
export async function uploadProjectToOss(
  projectId: string,
  localProjects: ProjectMeta[],
  onProgress?: OssProgressCallback
): Promise<void> {
  const cfg = assertOssCredentialsReady();
  const settings = loadProjectOssBackupSettings();
  const root = buildProjectOssRootPrefix(cfg, settings.folderName);

  onProgress?.({ percent: 2, message: '正在收集本地项目文件...' });
  const files = await collectProjectFilesForOssUpload(projectId);
  if (files.length === 0) {
    throw new Error('本地未找到该项目文件，请先保存到项目管理');
  }

  const uploadSpan = 88;
  onProgress?.({ percent: 5, message: `准备上传 ${files.length} 个文件到 OSS...` });
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const key = buildProjectOssObjectKey(root, projectId, f.relativePath);
    const pct = 5 + Math.round(((i + 1) / files.length) * uploadSpan);
    onProgress?.({
      percent: Math.min(93, pct),
      message: `上传 ${i + 1}/${files.length}: ${f.relativePath}`,
    });
    await mediaHostingPutBytes(key, f.bytes, f.mime, cfg);
  }
  if (!files.some((file) => file.relativePath === PROJECT_AUTOSAVE_PATCH_FILENAME)) {
    try {
      await mediaHostingDeleteObject(
        buildProjectOssObjectKey(root, projectId, PROJECT_AUTOSAVE_PATCH_FILENAME),
        cfg,
      );
    } catch (error) {
      if (!isOssNotFoundError(error)) throw error;
    }
  }

  onProgress?.({ percent: 95, message: '正在更新云端项目索引...' });
  const indexMap = new Map<string, ProjectMeta>();
  const existing = await readOssProjectsIndex(cfg, root);
  if (existing) {
    for (const p of existing) {
      if (p?.id) indexMap.set(p.id, p);
    }
  }
  const current = localProjects.find((p) => p.id === projectId);
  if (current) indexMap.set(projectId, current);
  await rewriteCloudProjectsIndex(cfg, root, [...indexMap.values()]);

  markProjectOssSynced(projectId);
  rememberKnownCloudProjectIds([projectId]);
  onProgress?.({ percent: 100, message: '上传完成' });
}

/** 云端列表：索引 + OSS 目录扫描；刷新后回写 projects-index.json */
export async function fetchCloudProjectsIndex(localProjects: ProjectMeta[]): Promise<CloudProjectsFetchResult> {
  const cfg = assertOssCredentialsReady();
  const settings = loadProjectOssBackupSettings();
  const root = buildProjectOssRootPrefix(cfg, settings.folderName);
  const localIds = new Set(localProjects.map((p) => p.id));
  return fetchCloudProjectsFromOssIndex(cfg, root, localIds);
}

/** 按 manifest 猜测素材扩展名并 GET 下载 */
async function tryDownloadOssAssetByKey(
  cfg: MediaHostingOssConfig,
  root: string,
  projectId: string,
  assetKey: string
): Promise<boolean> {
  for (const ext of OSS_ASSET_EXT_TRY) {
    const rel = `assets/${assetKey}.${ext}`;
    try {
      const bytes = await mediaHostingGetBytes(buildProjectOssObjectKey(root, projectId, rel), cfg);
      await writeProjectRelativeFileFromBytes(projectId, rel, bytes);
      return true;
    } catch (e) {
      if (isOssNotFoundError(e)) continue;
      throw e;
    }
  }
  return false;
}

async function downloadProjectFromOssByManifest(
  cfg: MediaHostingOssConfig,
  root: string,
  projectId: string,
  onProgress?: OssProgressCallback
): Promise<void> {
  const relPaths: string[] = ['payload.json', 'meta.json'];
  let autosavePatchBytes: Uint8Array | null = null;
  try {
    autosavePatchBytes = await mediaHostingGetBytes(
      buildProjectOssObjectKey(root, projectId, PROJECT_AUTOSAVE_PATCH_FILENAME),
      cfg,
    );
    relPaths.push(PROJECT_AUTOSAVE_PATCH_FILENAME);
  } catch (e) {
    if (!isOssNotFoundError(e)) throw e;
    await clearProjectAutosavePatchFromFilesystem(projectId);
  }
  let manifest: ProjectAssetManifest | null = null;
  try {
    const manifestBytes = await mediaHostingGetBytes(
      buildProjectOssObjectKey(root, projectId, 'assets/assets-manifest.json'),
      cfg
    );
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as ProjectAssetManifest;
    relPaths.push('assets/assets-manifest.json');
  } catch (e) {
    if (!isOssNotFoundError(e)) throw e;
  }

  const assetKeys = new Set<string>();
  if (manifest?.entries?.length) {
    for (const e of manifest.entries) {
      if (e?.assetKey) assetKeys.add(e.assetKey);
    }
  }
  const totalSteps = Math.max(1, relPaths.length + assetKeys.size);
  let step = 0;
  const bump = (message: string) => {
    step += 1;
    const percent = Math.min(99, Math.round((step / totalSteps) * 100));
    onProgress?.({ percent, message });
  };

  let downloaded = 0;
  for (const rel of relPaths) {
    bump(`下载 ${step}/${totalSteps}: ${rel}`);
    const bytes =
      rel === PROJECT_AUTOSAVE_PATCH_FILENAME && autosavePatchBytes
        ? autosavePatchBytes
        : await mediaHostingGetBytes(buildProjectOssObjectKey(root, projectId, rel), cfg);
    await writeProjectRelativeFileFromBytes(projectId, rel, bytes);
    downloaded += 1;
  }

  if (assetKeys.size > 0) {
    for (const assetKey of assetKeys) {
      bump(`下载素材 ${step}/${totalSteps}: ${assetKey}`);
      await tryDownloadOssAssetByKey(cfg, root, projectId, assetKey);
    }
  }

  if (downloaded === 0) {
    throw new Error('云端未找到该项目（无 payload.json）');
  }
}

function cloudProjectRelativePath(root: string, projectId: string, objectKey: string): string | null {
  const prefix = `${root.replace(/^\/+|\/+$/g, '')}/${projectId}/`;
  const key = objectKey.replace(/\\/g, '/');
  if (!key.startsWith(prefix) || key.endsWith('/')) return null;
  const rel = key.slice(prefix.length);
  return rel ? rel : null;
}

/** 从 OSS 下载项目到本地。全部文件写完后才返回，调用方再进入画布。 */
export async function downloadProjectFromOss(
  projectId: string,
  onProgress?: OssProgressCallback
): Promise<void> {
  const cfg = assertOssCredentialsReady();
  const settings = loadProjectOssBackupSettings();
  const root = buildProjectOssRootPrefix(cfg, settings.folderName);

  onProgress?.({ percent: 2, message: '正在读取云端项目文件...' });

  let listedRels: string[] | null = null;
  try {
    const prefix = `${root.replace(/\/+$/, '')}/${projectId}/`;
    const { keys } = await mediaHostingListObjectKeys(prefix, cfg);
    const rels = new Set<string>();
    for (const key of keys) {
      const rel = cloudProjectRelativePath(root, projectId, key);
      if (rel) rels.add(rel);
    }
    listedRels = [...rels];
  } catch (e) {
    console.warn('[projectOssBackup] 列出项目文件失败，改用清单下载:', e);
  }

  if (listedRels && listedRels.includes('payload.json')) {
    listedRels.sort((a, b) => {
      const rank = (rel: string) => (rel === 'payload.json' ? 0 : rel === 'meta.json' ? 1 : 2);
      return rank(a) - rank(b) || a.localeCompare(b);
    });
    const total = listedRels.length;
    let done = 0;
    await runPool(listedRels, CLOUD_DOWNLOAD_CONCURRENCY, async (rel) => {
      try {
        const bytes = await mediaHostingGetBytes(buildProjectOssObjectKey(root, projectId, rel), cfg);
        await writeProjectRelativeFileFromBytes(projectId, rel, bytes);
      } catch (e) {
        if (rel === 'payload.json' || !isOssNotFoundError(e)) throw e;
      }
      done += 1;
      onProgress?.({
        percent: Math.min(99, Math.round((done / total) * 100)),
        message: `下载 ${done}/${total}: ${rel.split('/').pop() || rel}`,
      });
    });
  } else {
    await downloadProjectFromOssByManifest(cfg, root, projectId, onProgress);
  }

  markProjectOssSynced(projectId);
  rememberKnownCloudProjectIds([projectId]);
  // 写入本地 projects-index，云端下载后「本地」列表立即显示项目名
  await upsertLocalProjectIndexFromDisk(projectId);
  onProgress?.({ percent: 100, message: '同步到本地完成' });
}

export function formatProjectOssFolderHint(folderName: string, ossCfg?: MediaHostingOssConfig): string {
  const cfg = ossCfg || loadMediaHostingOssConfig();
  const root = buildProjectOssRootPrefix(cfg, folderName);
  return `OSS 路径：${cfg.bucket || '(bucket)'}/${root}（独立于工具前缀）`;
}

export { PROJECT_MANAGEMENT_DIR_NAME, INDEX_FILENAME };
