/**
 * 项目管理 - 本地文件存储（位于资源缓存目录下的 project management 子文件夹）
 * 不写入浏览器 IndexedDB，大体积素材以独立文件形式保存，减轻 IDB 压力。
 */

import { invoke } from '@tauri-apps/api/core';
import { isTeachingMode } from './teachingMode';
import { localCacheManager } from '../hooks/useCacheDirectory';
import { exists, readDir, readFile, writeFile, writeTextFile, mkdir, remove } from '@tauri-apps/plugin-fs';
import { sha256Blob } from './projectAssetHash';
import { writeBlobToFileAtomic } from './tauriBinaryIpc';
import {
  PROJECT_AUTOSAVE_PATCH_FILENAME,
  mergeProjectAutosavePatches,
  parseProjectAutosavePatch,
  type ProjectAutosavePatch,
} from './projectAutosavePatch';
import {
  disableAutosaveCapacity,
  enqueueAutosaveWrite,
  isAutosaveCapacityDisabled,
  isAutosaveCapacityError,
} from './autosaveWriteQueue';

declare global {
    interface FileSystemDirectoryHandle {
        values(): AsyncIterableIterator<FileSystemHandle>;
        entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
        keys(): AsyncIterableIterator<string>;
    }
}

/** 桌面路径缓存（Tauri / Electron 旁路）：有绝对路径时用 plugin-fs，不依赖 window.__TAURI__ */
export function usesPathBasedProjectFs(): boolean {
  return !!localCacheManager.getDirectoryPathTauri();
}

/** 资源缓存根目录下的项目管理子目录（与设置页文案一致） */
export const PROJECT_MANAGEMENT_DIR_NAME = 'project management';

export const INDEX_FILENAME = 'projects-index.json';

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
  nodeCount: number;
}

interface ProjectsIndexFile {
  version: 1;
  projects: ProjectMeta[];
}

function joinPath(base: string, ...parts: string[]): string {
  const normalized = base.replace(/\\/g, '/').replace(/\/+$/, '');
  return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

export function generateProjectId(): string {
  return `project_${isTeachingMode() ? 'teaching_' : ''}${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isProjectFilesystemAvailable(): boolean {
  return localCacheManager.isAvailable();
}

export function getProjectManagementRelativePath(): string {
  return PROJECT_MANAGEMENT_DIR_NAME;
}

/** 用于设置页展示：缓存根路径 + 项目管理子目录 */
export function formatProjectManagementFullPath(cacheRootDisplay: string): string {
  const root = (cacheRootDisplay || '').replace(/[/\\]+$/, '');
  if (!root) return PROJECT_MANAGEMENT_DIR_NAME;
  return joinPath(root, PROJECT_MANAGEMENT_DIR_NAME);
}

function parseDataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const m = dataUrl.match(/^data:([^;,]+)(;base64)?,(.*)$/s);
  if (!m) return null;
  const mime = m[1].trim() || 'application/octet-stream';
  const isBase64 = m[2] === ';base64';
  const dataPart = m[3] || '';
  if (isBase64) {
    try {
      const binary = atob(dataPart);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return { mime, bytes };
    } catch {
      return null;
    }
  }
  const enc = new TextEncoder();
  return { mime, bytes: enc.encode(decodeURIComponent(dataPart)) };
}

function extFromMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  const sub = (mime.split('/')[1] || 'bin').replace(/[^a-zA-Z0-9]/g, '');
  return sub || 'bin';
}

/** 展示 URL 缓存：convertFileSrc / blob:（禁止再缓存 data: base64） */
const projectAssetDisplayUrlCache = new Map<string, string>();

function projectAssetDisplayCacheKey(projectId: string, assetKey: string): string {
  return `${projectId}\0${assetKey}`;
}

export function invalidateProjectAssetDisplayUrlCache(projectId?: string): void {
  if (!projectId) {
    for (const url of projectAssetDisplayUrlCache.values()) {
      if (url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          /* ignore */
        }
      }
    }
    projectAssetDisplayUrlCache.clear();
    return;
  }
  const prefix = `${projectId}\0`;
  for (const [key, url] of projectAssetDisplayUrlCache) {
    if (!key.startsWith(prefix)) continue;
    projectAssetDisplayUrlCache.delete(key);
    if (url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }
  }
}

// --- Tauri ---

async function tauriProjectRoot(): Promise<string | null> {
  const base = localCacheManager.getDirectoryPathTauri();
  if (!base) return null;
  return joinPath(base, PROJECT_MANAGEMENT_DIR_NAME);
}

/** 确保「project management」根目录存在（便于设置页「打开文件夹」在未保存过项目时也能成功） */
export async function ensureProjectManagementRootExists(): Promise<void> {
  if (!localCacheManager.isAvailable()) return;
  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (root) await mkdir(root, { recursive: true });
    return;
  }
  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return;
  await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: true });
}

async function tauriReadText(path: string): Promise<string | null> {
  try {
    const raw = await readFile(path);
    return typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
  } catch {
    return null;
  }
}

async function tauriWriteIndex(projects: ProjectMeta[], deletedIds: string[] = []): Promise<void> {
  const root = await tauriProjectRoot();
  if (!root) return;
  await mkdir(root, { recursive: true });
  const body: ProjectsIndexFile = { version: 1, projects: [...projects].sort((a, b) => b.updatedAt - a.updatedAt) };
  await invoke<string>('write_project_index_atomic', {
    path: joinPath(root, INDEX_FILENAME),
    body: JSON.stringify(body),
    deletedIds,
  });
}

async function tauriRebuildIndexFromDisk(): Promise<ProjectMeta[]> {
  const root = await tauriProjectRoot();
  if (!root) return [];
  await mkdir(root, { recursive: true });
  let entries: Awaited<ReturnType<typeof readDir>>;
  try {
    entries = await readDir(root);
  } catch {
    return [];
  }
  const projects: ProjectMeta[] = [];
  for (const e of entries) {
    if (!e.isDirectory) continue;
    const metaPath = joinPath(root, e.name, 'meta.json');
    const text = await tauriReadText(metaPath);
    if (!text) continue;
    try {
      projects.push(JSON.parse(text) as ProjectMeta);
    } catch {
      continue;
    }
  }
  await tauriWriteIndex(projects);
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function listProjectsFromFilesystem(): Promise<ProjectMeta[]> {
  if (!localCacheManager.isAvailable()) return [];

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return [];
    await mkdir(root, { recursive: true });
    const indexPath = joinPath(root, INDEX_FILENAME);
    
    // 【优化】尝试直接读索引文件，失败时才重建
    try {
      const indexText = await tauriReadText(indexPath);
      if (indexText) {
        try {
          const parsed = JSON.parse(indexText) as ProjectsIndexFile;
          if (parsed?.projects && Array.isArray(parsed.projects) && parsed.projects.length > 0) {
            return [...parsed.projects].sort((a, b) => b.updatedAt - a.updatedAt);
          }
        } catch {
          /* fall through rebuild */
        }
      }
    } catch {
      /* fall through rebuild */
    }
    return tauriRebuildIndexFromDisk();
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return [];

  let pmRoot: FileSystemDirectoryHandle;
  try {
    pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: true });
  } catch {
    return [];
  }

  // 【优化】浏览器模式：先读索引，避免全盘扫描
  try {
    const indexFh = await pmRoot.getFileHandle(INDEX_FILENAME, { create: false });
    const file = await indexFh.getFile();
    const text = await file.text();
    const parsed = JSON.parse(text) as ProjectsIndexFile;
    if (parsed?.projects && Array.isArray(parsed.projects) && parsed.projects.length > 0) {
      return [...parsed.projects].sort((a, b) => b.updatedAt - a.updatedAt);
    }
  } catch {
    /* rebuild */
  }

  return browserRebuildIndexFromDisk(pmRoot);
}

async function browserRebuildIndexFromDisk(pmRoot: FileSystemDirectoryHandle): Promise<ProjectMeta[]> {
  const projects: ProjectMeta[] = [];
  try {
    for await (const entry of pmRoot.values()) {
      if (entry.kind !== 'directory') continue;
      try {
        const dir = await pmRoot.getDirectoryHandle(entry.name);
        const metaFh = await dir.getFileHandle('meta.json', { create: false });
        const f = await metaFh.getFile();
        const text = await f.text();
        projects.push(JSON.parse(text) as ProjectMeta);
      } catch {
        continue;
      }
    }
  } catch (e) {
    console.warn('[projectFileStore] browserRebuildIndexFromDisk:', e);
  }
  await browserWriteIndex(pmRoot, projects);
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

async function browserWriteIndex(pmRoot: FileSystemDirectoryHandle, projects: ProjectMeta[]): Promise<void> {
  const body: ProjectsIndexFile = { version: 1, projects: [...projects].sort((a, b) => b.updatedAt - a.updatedAt) };
  const fh = await pmRoot.getFileHandle(INDEX_FILENAME, { create: true });
  const w = await fh.createWritable();
  // 【优化】去掉格式化空格，加快写入速度
  await w.write(JSON.stringify(body));
  await w.close();
}

async function browserUpdateIndex(updater: (list: ProjectMeta[]) => ProjectMeta[]): Promise<void> {
  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return;
  const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: true });
  let list: ProjectMeta[] = [];
  try {
    const idxFh = await pmRoot.getFileHandle(INDEX_FILENAME, { create: false });
    const t = await (await idxFh.getFile()).text();
    const p = JSON.parse(t) as ProjectsIndexFile;
    if (p?.projects) list = p.projects;
  } catch {
    list = await browserRebuildIndexFromDisk(pmRoot);
  }
  const next = updater(list);
  await browserWriteIndex(pmRoot, next);
}

export async function saveProjectToFilesystem(
  id: string,
  name: string,
  payload: string,
  nodeCount: number
): Promise<void> {
  if (!localCacheManager.isAvailable()) {
    throw new Error(
      '请先在「本地存储管理」中启用资源缓存目录并选择文件夹。项目管理数据将保存在该目录下的 project management 文件夹中。'
    );
  }

  const updatedAt = Date.now();
  const meta: ProjectMeta = { id, name, updatedAt, nodeCount };

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) throw new Error('资源缓存目录不可用');
    await mkdir(root, { recursive: true });
    const projDir = joinPath(root, id);
    await mkdir(projDir, { recursive: true });
    await invoke('write_text_file_atomic', { path: joinPath(projDir, 'meta.json'), body: JSON.stringify(meta, null, 2) });
    await invoke('write_text_file_atomic', { path: joinPath(projDir, 'payload.json'), body: payload });
    // payload.json is now the compact source of truth. A stale sidecar is also
    // snapshot-id guarded, but removing it keeps subsequent incremental writes small.
    await clearProjectAutosavePatchFromFilesystem(id);

    const indexPath = joinPath(root, INDEX_FILENAME);
    let list: ProjectMeta[] = [];
    const prevIndex = await tauriReadText(indexPath);
    if (prevIndex) {
      try {
        const p = JSON.parse(prevIndex) as ProjectsIndexFile;
        if (p?.projects) list = p.projects.filter((m) => m.id !== id);
      } catch {
        list = [];
      }
    }
    list.push(meta);
    await tauriWriteIndex(list);
    return;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) throw new Error('资源缓存目录不可用，请重新授权文件夹访问');

  const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: true });
  const projDir = await pmRoot.getDirectoryHandle(id, { create: true });

  const metaFh = await projDir.getFileHandle('meta.json', { create: true });
  const mw = await metaFh.createWritable();
  await mw.write(JSON.stringify(meta, null, 2));
  await mw.close();

  const payloadFh = await projDir.getFileHandle('payload.json', { create: true });
  const pw = await payloadFh.createWritable();
  await pw.write(payload);
  await pw.close();
  await clearProjectAutosavePatchFromFilesystem(id);

  await browserUpdateIndex((list) => {
    const rest = list.filter((m) => m.id !== id);
    rest.push(meta);
    return rest;
  });
}

/**
 * 仅更新项目显示名（meta.json + projects-index），不重写 payload。
 * 用于左上角改名后与项目管理列表同步。
 */
export async function updateProjectNameInFilesystem(
  id: string,
  name: string
): Promise<ProjectMeta | null> {
  if (!localCacheManager.isAvailable()) return null;
  const projectName = name.trim() || '未命名项目';
  const updatedAt = Date.now();

  const readExistingMeta = async (): Promise<Partial<ProjectMeta> | null> => {
    if (usesPathBasedProjectFs()) {
      const root = await tauriProjectRoot();
      if (!root) return null;
      const text = await tauriReadText(joinPath(root, id, 'meta.json'));
      if (!text) return null;
      try {
        return JSON.parse(text) as ProjectMeta;
      } catch {
        return null;
      }
    }
    const handle = localCacheManager.getDirectoryHandle();
    if (!handle) return null;
    try {
      const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
      const projDir = await pmRoot.getDirectoryHandle(id, { create: false });
      const metaFh = await projDir.getFileHandle('meta.json', { create: false });
      const text = await (await metaFh.getFile()).text();
      return JSON.parse(text) as ProjectMeta;
    } catch {
      return null;
    }
  };

  const prev = await readExistingMeta();
  if (!prev) return null;

  const meta: ProjectMeta = {
    id,
    name: projectName,
    updatedAt,
    nodeCount: typeof prev.nodeCount === 'number' ? prev.nodeCount : 0,
  };

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return null;
    const projDir = joinPath(root, id);
    await mkdir(projDir, { recursive: true });
    await invoke('write_text_file_atomic', {
      path: joinPath(projDir, 'meta.json'),
      body: JSON.stringify(meta, null, 2),
    });
    const indexPath = joinPath(root, INDEX_FILENAME);
    let list: ProjectMeta[] = [];
    const prevIndex = await tauriReadText(indexPath);
    if (prevIndex) {
      try {
        const p = JSON.parse(prevIndex) as ProjectsIndexFile;
        if (p?.projects) list = p.projects.filter((m) => m.id !== id);
      } catch {
        list = [];
      }
    }
    list.push(meta);
    await tauriWriteIndex(list);
    return meta;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return null;
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: true });
    const projDir = await pmRoot.getDirectoryHandle(id, { create: true });
    const metaFh = await projDir.getFileHandle('meta.json', { create: true });
    const mw = await metaFh.createWritable();
    await mw.write(JSON.stringify(meta, null, 2));
    await mw.close();
  } catch {
    return null;
  }
  await browserUpdateIndex((list) => {
    const rest = list.filter((m) => m.id !== id);
    rest.push(meta);
    return rest;
  });
  return meta;
}

/**
 * OSS/导入下载写入 meta.json、payload.json 后，合并进本地 projects-index.json，
 * 使「本地」项目管理列表立即显示项目名称（无需手动另存）。
 */
export async function upsertLocalProjectIndexFromDisk(projectId: string): Promise<ProjectMeta | null> {
  if (!localCacheManager.isAvailable()) return null;

  let metaText: string | null = null;
  let payloadText: string | null = null;
  let autosavePatchText: string | null = null;

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return null;
    metaText = await tauriReadText(joinPath(root, projectId, 'meta.json'));
    payloadText = await tauriReadText(joinPath(root, projectId, 'payload.json'));
    autosavePatchText = await tauriReadText(
      joinPath(root, projectId, PROJECT_AUTOSAVE_PATCH_FILENAME),
    );
  } else {
    const handle = localCacheManager.getDirectoryHandle();
    if (!handle) return null;
    try {
      const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
      const projDir = await pmRoot.getDirectoryHandle(projectId, { create: false });
      try {
        const metaFh = await projDir.getFileHandle('meta.json', { create: false });
        metaText = await (await metaFh.getFile()).text();
      } catch {
        /* no meta */
      }
      try {
        const payloadFh = await projDir.getFileHandle('payload.json', { create: false });
        payloadText = await (await payloadFh.getFile()).text();
      } catch {
        /* no payload */
      }
      try {
        const patchFh = await projDir.getFileHandle(PROJECT_AUTOSAVE_PATCH_FILENAME, {
          create: false,
        });
        autosavePatchText = await (await patchFh.getFile()).text();
      } catch {
        /* no autosave sidecar */
      }
    } catch {
      return null;
    }
  }

  if (!metaText) return null;

  let meta: ProjectMeta;
  try {
    meta = JSON.parse(metaText) as ProjectMeta;
  } catch {
    return null;
  }
  if (!meta.id) meta.id = projectId;

  if (payloadText) {
    try {
      const payload = JSON.parse(payloadText) as { __snapshotId?: string; nodes?: unknown[] };
      const sidecar = parseProjectAutosavePatch(autosavePatchText);
      if (sidecar && payload.__snapshotId === sidecar.baseSnapshotId) {
        meta.nodeCount = sidecar.nodeCount;
      } else if (Array.isArray(payload.nodes)) {
        meta.nodeCount = payload.nodes.length;
      }
    } catch {
      /* 保留 meta 内已有 nodeCount */
    }
  }
  if (!meta.updatedAt) meta.updatedAt = Date.now();

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return meta;
    const indexPath = joinPath(root, INDEX_FILENAME);
    let list: ProjectMeta[] = [];
    const prevIndex = await tauriReadText(indexPath);
    if (prevIndex) {
      try {
        const p = JSON.parse(prevIndex) as ProjectsIndexFile;
        if (p?.projects) list = p.projects;
      } catch {
        list = [];
      }
    }
    const rest = list.filter((m) => m.id !== meta.id);
    rest.push(meta);
    await tauriWriteIndex(rest);
    return meta;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return meta;
  await browserUpdateIndex((list) => {
    const rest = list.filter((m) => m.id !== meta.id);
    rest.push(meta);
    return rest;
  });
  return meta;
}

export async function getProjectPayloadFromFilesystem(id: string): Promise<string | null> {
  if (!localCacheManager.isAvailable()) return null;

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return null;
    return tauriReadText(joinPath(root, id, 'payload.json'));
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return null;
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const projDir = await pmRoot.getDirectoryHandle(id, { create: false });
    const fh = await projDir.getFileHandle('payload.json', { create: false });
    return await (await fh.getFile()).text();
  } catch {
    return null;
  }
}

export async function getProjectAutosavePatchFromFilesystem(id: string): Promise<string | null> {
  if (!localCacheManager.isAvailable()) return null;

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return null;
    return tauriReadText(joinPath(root, id, PROJECT_AUTOSAVE_PATCH_FILENAME));
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return null;
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const projDir = await pmRoot.getDirectoryHandle(id, { create: false });
    const fh = await projDir.getFileHandle(PROJECT_AUTOSAVE_PATCH_FILENAME, { create: false });
    return await (await fh.getFile()).text();
  } catch {
    return null;
  }
}

export async function clearProjectAutosavePatchFromFilesystem(id: string): Promise<void> {
  if (!localCacheManager.isAvailable()) return;
  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return;
    try {
      await remove(joinPath(root, id, PROJECT_AUTOSAVE_PATCH_FILENAME));
    } catch {
      /* missing sidecar */
    }
    return;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return;
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const projDir = await pmRoot.getDirectoryHandle(id, { create: false });
    await projDir.removeEntry(PROJECT_AUTOSAVE_PATCH_FILENAME);
  } catch {
    /* missing sidecar */
  }
}

export interface SavedProjectAutosavePatchInfo {
  bytes: number;
  upsertCount: number;
}

/**
 * Merge and atomically replace the compact autosave sidecar. Only entities that
 * changed since payload.json's snapshot are kept in this file.
 */
export function saveProjectAutosavePatchToFilesystem(
  id: string,
  name: string,
  incoming: ProjectAutosavePatch,
): Promise<SavedProjectAutosavePatchInfo> {
  return enqueueAutosaveWrite(async () => {
    if (isAutosaveCapacityDisabled()) throw new Error('autosave capacity disabled');
    try {
      return await writeMergedAutosavePatch(id, name, incoming);
    } catch (error) {
      if (isAutosaveCapacityError(error)) disableAutosaveCapacity();
      throw error;
    }
  });
}

/** 高频增量保存索引节流状态：避免每次拖拽/平移 600ms 防抖都重写整份 projects-index.json */
const lastIndexSyncMetaByProjectId = new Map<
  string,
  { name: string; nodeCount: number; syncedAt: number }
>();
const AUTOSAVE_INDEX_MIN_INTERVAL_MS = 20_000;

async function writeMergedAutosavePatch(
  id: string,
  name: string,
  incoming: ProjectAutosavePatch,
): Promise<SavedProjectAutosavePatchInfo> {
  if (!localCacheManager.isAvailable()) {
    throw new Error('项目文件系统不可用');
  }

  const previous = parseProjectAutosavePatch(await getProjectAutosavePatchFromFilesystem(id));
  const merged = mergeProjectAutosavePatches(previous, incoming);
  const body = JSON.stringify(merged);
  const updatedAt = merged.updatedAt;
  const normalizedName = name.trim() || '未命名项目';
  const meta: ProjectMeta = {
    id,
    name: normalizedName,
    updatedAt,
    nodeCount: merged.nodeCount,
  };

  const prevIndexSync = lastIndexSyncMetaByProjectId.get(id);
  const shouldSyncIndex =
    !prevIndexSync ||
    prevIndexSync.name !== normalizedName ||
    prevIndexSync.nodeCount !== merged.nodeCount ||
    updatedAt - prevIndexSync.syncedAt >= AUTOSAVE_INDEX_MIN_INTERVAL_MS;

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) throw new Error('资源缓存目录不可用');
    const projDir = joinPath(root, id);
    await mkdir(projDir, { recursive: true });
    // 高频增量自动保存走快速原子替换（.tmp + rename），跳过 .bak 拷贝与同步 fsync 阻塞
    await invoke('write_text_file_atomic', {
      path: joinPath(projDir, PROJECT_AUTOSAVE_PATCH_FILENAME),
      body,
      skipSync: true,
      skipBackup: true,
    });
    await invoke('write_text_file_atomic', {
      path: joinPath(projDir, 'meta.json'),
      body: JSON.stringify(meta, null, 2),
      skipSync: true,
      skipBackup: true,
    });

    if (shouldSyncIndex) {
      const indexPath = joinPath(root, INDEX_FILENAME);
      let list: ProjectMeta[] = [];
      const previousIndex = await tauriReadText(indexPath);
      if (previousIndex) {
        try {
          const parsed = JSON.parse(previousIndex) as ProjectsIndexFile;
          if (parsed?.projects) list = parsed.projects.filter((item) => item.id !== id);
        } catch {
          list = [];
        }
      }
      list.push(meta);
      await tauriWriteIndex(list);
      lastIndexSyncMetaByProjectId.set(id, {
        name: normalizedName,
        nodeCount: merged.nodeCount,
        syncedAt: updatedAt,
      });
    }
  } else {
    const handle = localCacheManager.getDirectoryHandle();
    if (!handle) throw new Error('资源缓存目录不可用，请重新授权文件夹访问');
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: true });
    const projDir = await pmRoot.getDirectoryHandle(id, { create: true });
    const patchFh = await projDir.getFileHandle(PROJECT_AUTOSAVE_PATCH_FILENAME, { create: true });
    const patchWriter = await patchFh.createWritable();
    await patchWriter.write(body);
    await patchWriter.close();
    const metaFh = await projDir.getFileHandle('meta.json', { create: true });
    const metaWriter = await metaFh.createWritable();
    await metaWriter.write(JSON.stringify(meta, null, 2));
    await metaWriter.close();
    if (shouldSyncIndex) {
      await browserUpdateIndex((list) => [...list.filter((item) => item.id !== id), meta]);
      lastIndexSyncMetaByProjectId.set(id, {
        name: normalizedName,
        nodeCount: merged.nodeCount,
        syncedAt: updatedAt,
      });
    }
  }

  return { bytes: body.length, upsertCount: merged.upserts.length };
}

export async function verifyProjectPayloadOnFilesystem(id: string, expected: string): Promise<boolean> {
  return (await getProjectPayloadFromFilesystem(id)) === expected;
}

function isMissingProjectDirectory(error: unknown): boolean {
  if (error instanceof Error && error.name === 'NotFoundError') return true;
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /^ENOENT\b|\(os error [23]\)\s*$/.test(message);
}

export async function deleteProjectFromFilesystem(id: string): Promise<void> {
  if (!localCacheManager.isAvailable()) throw new Error('项目文件系统不可用，请检查本地存储目录');
  invalidateProjectAssetFileIndex(id);

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) throw new Error('资源缓存目录不可用');
    const projDir = joinPath(root, id);
    try {
      await remove(projDir, { recursive: true });
    } catch (e) {
      // A stale index entry can outlive an empty project directory.
      if (!isMissingProjectDirectory(e)) throw e;
    }
    const indexPath = joinPath(root, INDEX_FILENAME);
    const prev = await tauriReadText(indexPath);
    if (prev) {
      let p: ProjectsIndexFile;
      try {
        p = JSON.parse(prev) as ProjectsIndexFile;
      } catch {
        await tauriRebuildIndexFromDisk();
        return;
      }
      if (p?.projects) {
        await tauriWriteIndex([], [id]);
      }
    }
    return;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) throw new Error('资源缓存目录不可用，请重新授权文件夹访问');
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    await pmRoot.removeEntry(id, { recursive: true });
  } catch (e) {
    if (!isMissingProjectDirectory(e)) throw e;
  }
  await browserUpdateIndex((list) => list.filter((m) => m.id !== id));
}

/** 项目 assets 文件名索引：assetKey → 磁盘文件名（避免每个素材 readDir / 遍历目录） */
const projectAssetFileIndex = new Map<string, Map<string, string>>();
const projectAssetFileIndexPending = new Map<string, Promise<Map<string, string>>>();

/** 批量写盘会话：复用 assets 目录句柄/路径，避免 100+ 次 getDirectoryHandle */
type ProjectAssetWriteSession = {
  projectId: string;
  tauriAssetsDir?: string;
  browserAssetsDir?: FileSystemDirectoryHandle;
  writtenAssetKeys: Set<string>;
};

let activeAssetWriteSession: ProjectAssetWriteSession | null = null;

export function beginProjectAssetWriteSession(projectId: string): void {
  // 【修复】防御性重置：若上一会话未正常 end（异常泄漏），强制丢弃残留的 writtenAssetKeys，
  // 避免后续同 projectId 素材被误判「已写过」而静默跳过落盘。
  if (activeAssetWriteSession) {
    console.warn(
      '[projectFileStore] 上一资产写会话未正常结束，已强制重置',
      { prevProjectId: activeAssetWriteSession.projectId, nextProjectId: projectId },
    );
  }
  activeAssetWriteSession = { projectId, writtenAssetKeys: new Set<string>() };
}

export function endProjectAssetWriteSession(): void {
  activeAssetWriteSession = null;
}

export function invalidateProjectAssetFileIndex(projectId?: string): void {
  if (projectId) {
    projectAssetFileIndex.delete(projectId);
    projectAssetFileIndexPending.delete(projectId);
  } else {
    projectAssetFileIndex.clear();
    projectAssetFileIndexPending.clear();
  }
  invalidateProjectAssetDisplayUrlCache(projectId);
}

function assetKeyFromFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

async function buildProjectAssetFileIndex(projectId: string): Promise<Map<string, string>> {
  const index = new Map<string, string>();

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return index;
    const assetsDir = joinPath(root, projectId, 'assets');
    try {
      const entries = await readDir(assetsDir);
      for (const e of entries) {
        if (!e.isFile) continue;
        const key = assetKeyFromFileName(e.name);
        if (!index.has(key)) index.set(key, e.name);
      }
    } catch {
      /* empty */
    }
    return index;
  }

  const dirHandle = localCacheManager.getDirectoryHandle();
  if (!dirHandle) return index;
  try {
    const pmRoot = await dirHandle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const projDir = await pmRoot.getDirectoryHandle(projectId, { create: false });
    const assetsDir = await projDir.getDirectoryHandle('assets', { create: false });
    for await (const e of assetsDir.values()) {
      if (e.kind !== 'file') continue;
      const key = assetKeyFromFileName(e.name);
      if (!index.has(key)) index.set(key, e.name);
    }
  } catch {
    /* empty */
  }
  return index;
}

async function getProjectAssetFileIndex(projectId: string): Promise<Map<string, string>> {
  const cached = projectAssetFileIndex.get(projectId);
  if (cached) return cached;
  const pending = projectAssetFileIndexPending.get(projectId);
  if (pending) return pending;
  const building = buildProjectAssetFileIndex(projectId).then((index) => {
    projectAssetFileIndex.set(projectId, index);
    projectAssetFileIndexPending.delete(projectId);
    return index;
  });
  projectAssetFileIndexPending.set(projectId, building);
  return building;
}

function rememberProjectAssetFile(projectId: string, assetKey: string, fileName: string): void {
  let index = projectAssetFileIndex.get(projectId);
  if (!index) {
    index = new Map();
    projectAssetFileIndex.set(projectId, index);
  }
  index.set(assetKey, fileName);
}

async function ensureProjectAssetsWriteTarget(
  projectId: string
): Promise<{ tauriAssetsDir?: string; browserAssetsDir?: FileSystemDirectoryHandle }> {
  if (activeAssetWriteSession?.projectId === projectId) {
    if (activeAssetWriteSession.tauriAssetsDir) {
      return { tauriAssetsDir: activeAssetWriteSession.tauriAssetsDir };
    }
    if (activeAssetWriteSession.browserAssetsDir) {
      return { browserAssetsDir: activeAssetWriteSession.browserAssetsDir };
    }
  }

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) throw new Error('资源缓存目录不可用');
    const assetsDir = joinPath(root, projectId, 'assets');
    await mkdir(assetsDir, { recursive: true });
    if (activeAssetWriteSession?.projectId === projectId) {
      activeAssetWriteSession.tauriAssetsDir = assetsDir;
    }
    return { tauriAssetsDir: assetsDir };
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) throw new Error('资源缓存目录不可用');
  const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: true });
  const projDir = await pmRoot.getDirectoryHandle(projectId, { create: true });
  const assetsDir = await projDir.getDirectoryHandle('assets', { create: true });
  if (activeAssetWriteSession?.projectId === projectId) {
    activeAssetWriteSession.browserAssetsDir = assetsDir;
  }
  return { browserAssetsDir: assetsDir };
}

async function browserFindAssetFile(
  assetsDir: FileSystemDirectoryHandle,
  assetKey: string
): Promise<FileSystemFileHandle | null> {
  try {
    for await (const e of assetsDir.values()) {
      if (e.kind !== 'file') continue;
      const name = e.name;
      if (name === assetKey || name.startsWith(`${assetKey}.`)) {
        return e as FileSystemFileHandle;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** 将 Blob 直接写入项目 assets 目录（避免 base64 往返，本地缓存保存快路径） */
export async function saveProjectAssetBlobToFilesystem(
  projectId: string,
  assetKey: string,
  blob: Blob,
  sourcePath?: string,
  _expectedHash?: string,
): Promise<void> {
  if (!localCacheManager.isAvailable()) {
    throw new Error('资源缓存目录不可用，无法保存项目素材文件');
  }
  const mime = blob.type || 'application/octet-stream';
  const ext = extFromMime(mime);
  const fileBase = `${assetKey}.${ext}`;
  const existingIndex = await getProjectAssetFileIndex(projectId);
  const existingFileName = existingIndex.get(assetKey);
  if (existingFileName && existingFileName !== fileBase) {
    // 同一语义 assetKey 的格式发生变化时先删旧文件，避免覆盖保存后同时残留 png/jpg/webp。
    if (usesPathBasedProjectFs()) {
      const root = await tauriProjectRoot();
      if (root) {
        try {
          await remove(joinPath(root, projectId, 'assets', existingFileName));
        } catch {
          /* stale file cleanup is best effort */
        }
      }
    } else {
      const handle = localCacheManager.getDirectoryHandle();
      if (handle) {
        try {
          const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
          const projDir = await pmRoot.getDirectoryHandle(projectId, { create: false });
          const assetsDir = await projDir.getDirectoryHandle('assets', { create: false });
          await assetsDir.removeEntry(existingFileName);
        } catch {
          /* stale file cleanup is best effort */
        }
      }
    }
    existingIndex.delete(assetKey);
  }
  if (
    activeAssetWriteSession?.projectId === projectId &&
    activeAssetWriteSession.writtenAssetKeys.has(assetKey)
  ) {
    return;
  }

  const writeTarget = await ensureProjectAssetsWriteTarget(projectId);
  if (writeTarget.tauriAssetsDir) {
    const destination = joinPath(writeTarget.tauriAssetsDir, fileBase);
    if (sourcePath) {
      try {
        const copied = await invoke<{ succeeded: number; failures: string[] }>('copy_local_files_batch', {
          items: [{ src: sourcePath, dest: destination }],
        });
        if (copied.succeeded === 1) {
          rememberProjectAssetFile(projectId, assetKey, fileBase);
          if (activeAssetWriteSession?.projectId === projectId) {
            activeAssetWriteSession.writtenAssetKeys.add(assetKey);
          }
          return;
        }
      } catch {
        /* Blob write fallback */
      }
    }
    await writeBlobToFileAtomic(destination, blob);
    rememberProjectAssetFile(projectId, assetKey, fileBase);
    if (activeAssetWriteSession?.projectId === projectId) {
      activeAssetWriteSession.writtenAssetKeys.add(assetKey);
    }
    return;
  }

  const assetsDir = writeTarget.browserAssetsDir;
  if (!assetsDir) throw new Error('资源缓存目录不可用');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const fh = await assetsDir.getFileHandle(fileBase, { create: true });
  const w = await fh.createWritable();
  await w.write(bytes);
  await w.close();
  rememberProjectAssetFile(projectId, assetKey, fileBase);
  if (activeAssetWriteSession?.projectId === projectId) {
    activeAssetWriteSession.writtenAssetKeys.add(assetKey);
  }
}

export async function saveProjectAssetToFilesystem(projectId: string, assetKey: string, dataUrl: string): Promise<void> {
  if (!localCacheManager.isAvailable()) {
    throw new Error('资源缓存目录不可用，无法保存项目素材文件');
  }
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) {
    throw new Error('无效的素材数据格式');
  }
  const blob = new Blob([parsed.bytes as Uint8Array<ArrayBuffer>], { type: parsed.mime });
  await saveProjectAssetBlobToFilesystem(projectId, assetKey, blob);
}

function mimeFromAssetFileName(name: string): string {
  const mimeFromName = name.match(/\.([^.]+)$/)?.[1];
  if (mimeFromName === 'jpg') return 'image/jpeg';
  if (mimeFromName === 'png') return 'image/png';
  if (mimeFromName === 'webp') return 'image/webp';
  if (mimeFromName === 'gif') return 'image/gif';
  if (mimeFromName === 'mp4') return 'video/mp4';
  if (mimeFromName === 'webm') return 'video/webm';
  if (mimeFromName === 'mp3') return 'audio/mpeg';
  return 'application/octet-stream';
}

/** 从项目 assets 目录直接读取 Blob（打开快路径，跳过 base64 编码） */
export async function getProjectAssetBlobFromFilesystem(
  projectId: string,
  assetKey: string
): Promise<Blob | null> {
  if (!localCacheManager.isAvailable()) return null;

  const index = await getProjectAssetFileIndex(projectId);
  const indexedName = index.get(assetKey);

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return null;
    const assetsDir = joinPath(root, projectId, 'assets');
    const fileName = indexedName ?? assetKey;
    const filePath = joinPath(assetsDir, fileName);
    try {
      const raw = await readFile(filePath);
      const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
      return new Blob([bytes], { type: mimeFromAssetFileName(fileName) });
    } catch {
      if (!indexedName) return null;
      try {
        const entries = await readDir(assetsDir);
        const match = entries.find(
          (e) => e.isFile && (e.name === assetKey || e.name.startsWith(`${assetKey}.`))
        );
        if (!match) return null;
        rememberProjectAssetFile(projectId, assetKey, match.name);
        const raw = await readFile(joinPath(assetsDir, match.name));
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
        return new Blob([bytes], { type: mimeFromAssetFileName(match.name) });
      } catch {
        return null;
      }
    }
  }

  const dirHandle = localCacheManager.getDirectoryHandle();
  if (!dirHandle) return null;
  try {
    const pmRoot = await dirHandle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const projDir = await pmRoot.getDirectoryHandle(projectId, { create: false });
    const assetsDir = await projDir.getDirectoryHandle('assets', { create: false });
    if (indexedName) {
      try {
        const fh = await assetsDir.getFileHandle(indexedName, { create: false });
        return await fh.getFile();
      } catch {
        index.delete(assetKey);
      }
    }
    const fh = await browserFindAssetFile(assetsDir, assetKey);
    if (!fh) return null;
    rememberProjectAssetFile(projectId, assetKey, fh.name);
    return await fh.getFile();
  } catch {
    return null;
  }
}

/**
 * 解析项目素材在磁盘上的绝对路径（仅路径缓存 / Tauri）。
 * 供 convertFileSrc 直读，避免整文件进 JS 堆。
 */
export async function getProjectAssetAbsolutePath(
  projectId: string,
  assetKey: string,
): Promise<string | null> {
  if (!usesPathBasedProjectFs() || !localCacheManager.isAvailable()) return null;
  const root = await tauriProjectRoot();
  if (!root) return null;
  const index = await getProjectAssetFileIndex(projectId);
  const indexedName = index.get(assetKey);
  const assetsDir = joinPath(root, projectId, 'assets');
  const fileName = indexedName ?? assetKey;
  const primary = joinPath(assetsDir, fileName);
  try {
    if (await exists(primary)) return primary;
  } catch {
    /* fall through to dir scan */
  }
  if (indexedName) return null;
  try {
    const entries = await readDir(assetsDir);
    const match = entries.find(
      (e) => e.isFile && (e.name === assetKey || e.name.startsWith(`${assetKey}.`)),
    );
    if (!match?.name) return null;
    rememberProjectAssetFile(projectId, assetKey, match.name);
    return joinPath(assetsDir, match.name);
  } catch {
    return null;
  }
}

/**
 * 读取项目素材为可展示 URL。
 * - 桌面路径缓存：convertFileSrc（asset.localhost），不进堆
 * - 否则：短生命周期 blob:（不再返回 data: base64）
 * JSON 等文本文件同样走 convertFileSrc / blob URL，由调用方按需 fetch/text，禁止整文件 base64。
 */
export async function getProjectAssetFromFilesystem(
  projectId: string,
  assetKey: string,
): Promise<string | null> {
  const cacheKey = projectAssetDisplayCacheKey(projectId, assetKey);
  const cached = projectAssetDisplayUrlCache.get(cacheKey);
  if (cached) return cached;

  if (usesPathBasedProjectFs()) {
    const abs = await getProjectAssetAbsolutePath(projectId, assetKey);
    if (abs) {
      try {
        await localCacheManager.registerAssetProtocolScope();
        const src = await localCacheManager.convertAbsolutePathToSrc(abs);
        if (src) {
          projectAssetDisplayUrlCache.set(cacheKey, src);
          return src;
        }
      } catch (e) {
        console.warn('[projectFileStore] convertFileSrc 失败，回退 blob:', assetKey, e);
      }
    }
  }

  const blob = await getProjectAssetBlobFromFilesystem(projectId, assetKey);
  if (!blob || blob.size === 0) return null;
  try {
    const url = URL.createObjectURL(blob);
    projectAssetDisplayUrlCache.set(cacheKey, url);
    return url;
  } catch {
    return null;
  }
}

/**
 * 按文本读取项目素材（JSON / 纯文本）。不经过 data URL。
 */
export async function getProjectAssetTextFromFilesystem(
  projectId: string,
  assetKey: string,
): Promise<string | null> {
  const blob = await getProjectAssetBlobFromFilesystem(projectId, assetKey);
  if (!blob || blob.size === 0) return null;
  try {
    return await blob.text();
  } catch {
    return null;
  }
}

export async function verifyProjectAssetOnFilesystem(
  projectId: string,
  assetKey: string,
  expectedHash: string
): Promise<boolean> {
  const blob = await getProjectAssetBlobFromFilesystem(projectId, assetKey);
  return !!blob && (await sha256Blob(blob)) === expectedHash;
}

/** 读取本地 projects-index.json 文本（OSS 上传用） */
export async function readProjectsIndexJson(): Promise<string | null> {
  if (!localCacheManager.isAvailable()) return null;
  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return null;
    return tauriReadText(joinPath(root, INDEX_FILENAME));
  }
  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return null;
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const fh = await pmRoot.getFileHandle(INDEX_FILENAME, { create: false });
    return await (await fh.getFile()).text();
  } catch {
    return null;
  }
}

export type ProjectFileForOss = {
  /** 相对项目根：meta.json / payload.json / autosave-patch.json / assets/xxx.png */
  relativePath: string;
  bytes: Uint8Array;
  mime: string;
};

function mimeFromRelativePath(rel: string): string {
  const lower = rel.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

/** 列举本地项目目录下全部相对路径（删云端时 List 失败则按此路径逐文件 DELETE） */
export async function listProjectRelativePathsOnDisk(projectId: string): Promise<string[]> {
  const rels: string[] = [];
  if (!localCacheManager.isAvailable()) return rels;

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return rels;
    const projDir = joinPath(root, projectId);
    for (const name of ['meta.json', 'payload.json', PROJECT_AUTOSAVE_PATCH_FILENAME]) {
      try {
        await readFile(joinPath(projDir, name));
        rels.push(name);
      } catch {
        /* skip */
      }
    }
    const assetsDir = joinPath(projDir, 'assets');
    try {
      const entries = await readDir(assetsDir);
      for (const e of entries) {
        if (e.isFile) rels.push(`assets/${e.name}`);
      }
    } catch {
      /* no assets */
    }
    return rels;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return rels;
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const projDir = await pmRoot.getDirectoryHandle(projectId, { create: false });
    for (const name of ['meta.json', 'payload.json', PROJECT_AUTOSAVE_PATCH_FILENAME] as const) {
      try {
        await projDir.getFileHandle(name, { create: false });
        rels.push(name);
      } catch {
        /* skip */
      }
    }
    try {
      const assetsDir = await projDir.getDirectoryHandle('assets', { create: false });
      for await (const [entryName, entry] of assetsDir.entries()) {
        if (entry.kind === 'file') rels.push(`assets/${entryName}`);
      }
    } catch {
      /* skip */
    }
  } catch {
    /* project missing */
  }
  return rels;
}

/** 收集单个项目在本地磁盘上的全部文件，用于 OSS 备份上传 */
export async function collectProjectFilesForOssUpload(projectId: string): Promise<ProjectFileForOss[]> {
  const out: ProjectFileForOss[] = [];
  if (!localCacheManager.isAvailable()) return out;

  const pushFile = async (absPath: string, relativePath: string) => {
    try {
      const raw = await readFile(absPath);
      const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer);
      out.push({ relativePath, bytes, mime: mimeFromRelativePath(relativePath) });
    } catch {
      /* skip missing */
    }
  };

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return out;
    const projDir = joinPath(root, projectId);
    await pushFile(joinPath(projDir, 'meta.json'), 'meta.json');
    await pushFile(joinPath(projDir, 'payload.json'), 'payload.json');
    await pushFile(
      joinPath(projDir, PROJECT_AUTOSAVE_PATCH_FILENAME),
      PROJECT_AUTOSAVE_PATCH_FILENAME,
    );
    const assetsDir = joinPath(projDir, 'assets');
    try {
      const entries = await readDir(assetsDir);
      for (const e of entries) {
        if (!e.isFile) continue;
        await pushFile(joinPath(assetsDir, e.name), `assets/${e.name}`);
      }
    } catch {
      /* no assets */
    }
    return out;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return out;
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const projDir = await pmRoot.getDirectoryHandle(projectId, { create: false });
    for (const name of ['meta.json', 'payload.json', PROJECT_AUTOSAVE_PATCH_FILENAME] as const) {
      try {
        const fh = await projDir.getFileHandle(name, { create: false });
        const buf = new Uint8Array(await (await fh.getFile()).arrayBuffer());
        out.push({ relativePath: name, bytes: buf, mime: mimeFromRelativePath(name) });
      } catch {
        /* ignore */
      }
    }
    try {
      const assetsDir = await projDir.getDirectoryHandle('assets', { create: false });
      for await (const [entryName, entry] of assetsDir.entries()) {
        if (entry.kind !== 'file') continue;
        const fh = await assetsDir.getFileHandle(entryName, { create: false });
        const buf = new Uint8Array(await (await fh.getFile()).arrayBuffer());
        out.push({ relativePath: `assets/${entryName}`, bytes: buf, mime: mimeFromRelativePath(entryName) });
      }
    } catch {
      /* ignore */
    }
  } catch {
    /* ignore */
  }
  return out;
}

/** 从 OSS 拉回后写入本地项目目录 */
export async function writeProjectRelativeFileFromBytes(
  projectId: string,
  relativePath: string,
  bytes: Uint8Array
): Promise<void> {
  if (!localCacheManager.isAvailable()) {
    throw new Error('资源缓存目录不可用');
  }
  const rel = relativePath.replace(/^\/+/, '');

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) throw new Error('资源缓存目录不可用');
    const full = joinPath(root, projectId, rel);
    const dir = full.replace(/[/\\][^/\\]+$/, '');
    await mkdir(dir, { recursive: true });
    await writeFile(full, bytes);
    return;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) throw new Error('资源缓存目录不可用');
  const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: true });
  const projDir = await pmRoot.getDirectoryHandle(projectId, { create: true });
  const parts = rel.split('/');
  let dir = projDir;
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create: true });
  }
  const fileName = parts[parts.length - 1];
  const fh = await dir.getFileHandle(fileName, { create: true });
  const w = await fh.createWritable();
  await w.write(bytes as Uint8Array<ArrayBuffer>);
  await w.close();
}

export async function deleteProjectAssetsFromFilesystem(projectId: string): Promise<void> {
  if (!localCacheManager.isAvailable()) return;

  if (usesPathBasedProjectFs()) {
    const root = await tauriProjectRoot();
    if (!root) return;
    const assetsDir = joinPath(root, projectId, 'assets');
    try {
      await remove(assetsDir, { recursive: true });
    } catch {
      /* ignore */
    }
    return;
  }

  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return;
  try {
    const pmRoot = await handle.getDirectoryHandle(PROJECT_MANAGEMENT_DIR_NAME, { create: false });
    const projDir = await pmRoot.getDirectoryHandle(projectId, { create: false });
    await projDir.removeEntry('assets', { recursive: true });
  } catch {
    /* ignore */
  }
}
