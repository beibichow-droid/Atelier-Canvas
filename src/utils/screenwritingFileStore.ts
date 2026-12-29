/**
 * 剧本创作 - 本地文件存储（资源缓存目录下的 Screenwriting 子文件夹）
 * 每个剧本独立目录：Screenwriting/{scriptId}/project.json
 * 索引：Screenwriting/scripts-index.json
 */

import { localCacheManager } from '../hooks/useCacheDirectory';
import { readDir, readFile, writeTextFile, mkdir, remove } from '@tauri-apps/plugin-fs';
import type { ScreenwritingFileV1 } from '../hooks/scriptWriterCacheSync';

export const SCREENWRITING_DIR_NAME = 'Screenwriting';
export const SCRIPTS_INDEX_FILENAME = 'scripts-index.json';
export const SCRIPT_PROJECT_FILE = 'project.json';

export interface ScreenwritingScriptMeta {
  id: string;
  name: string;
  episodeCount: number;
  updatedAt: number;
}

export interface ScreenwritingIndexFile {
  version: 1;
  currentProjectId: string;
  customStyles: unknown[];
  scripts: ScreenwritingScriptMeta[];
}

function joinPath(base: string, ...parts: string[]): string {
  const normalized = base.replace(/\\/g, '/').replace(/\/+$/, '');
  return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

function usesPathBasedFs(): boolean {
  return !!localCacheManager.getDirectoryPathTauri();
}

async function tauriScreenwritingRoot(): Promise<string | null> {
  const base = localCacheManager.getDirectoryPathTauri();
  if (!base) return null;
  return joinPath(base, SCREENWRITING_DIR_NAME);
}

async function tauriReadText(path: string): Promise<string | null> {
  try {
    const raw = await readFile(path);
    return typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
  } catch {
    return null;
  }
}

export function isScreenwritingFilesystemAvailable(): boolean {
  return localCacheManager.isAvailable();
}

export function scriptMetaFromProject(project: {
  id: string;
  name: string;
  episodes?: unknown[];
  updatedAt: number;
}): ScreenwritingScriptMeta {
  return {
    id: project.id,
    name: project.name,
    episodeCount: Array.isArray(project.episodes) ? project.episodes.length : 0,
    updatedAt: project.updatedAt,
  };
}

export function buildScreenwritingIndex(
  projects: Array<{ id: string; name: string; episodes?: unknown[]; updatedAt: number }>,
  currentProjectId: string,
  customStyles: unknown[]
): ScreenwritingIndexFile {
  const scripts = projects
    .map(scriptMetaFromProject)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  let cid = currentProjectId;
  if (!cid || !scripts.some((s) => s.id === cid)) cid = scripts[0]?.id || '';
  return { version: 1, currentProjectId: cid, customStyles, scripts };
}

async function writeIndexTauri(index: ScreenwritingIndexFile): Promise<void> {
  const root = await tauriScreenwritingRoot();
  if (!root) return;
  await mkdir(root, { recursive: true });
  await writeTextFile(joinPath(root, SCRIPTS_INDEX_FILENAME), JSON.stringify(index, null, 2));
}

async function writeIndexBrowser(index: ScreenwritingIndexFile): Promise<void> {
  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return;
  const swRoot = await handle.getDirectoryHandle(SCREENWRITING_DIR_NAME, { create: true });
  const fh = await swRoot.getFileHandle(SCRIPTS_INDEX_FILENAME, { create: true });
  const w = await fh.createWritable();
  await w.write(JSON.stringify(index, null, 2));
  await w.close();
}

async function writeScriptProjectTauri(scriptId: string, payload: string): Promise<void> {
  const root = await tauriScreenwritingRoot();
  if (!root) return;
  const dir = joinPath(root, scriptId);
  await mkdir(dir, { recursive: true });
  await writeTextFile(joinPath(dir, SCRIPT_PROJECT_FILE), payload);
}

async function writeScriptProjectBrowser(scriptId: string, payload: string): Promise<void> {
  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return;
  const swRoot = await handle.getDirectoryHandle(SCREENWRITING_DIR_NAME, { create: true });
  const scriptDir = await swRoot.getDirectoryHandle(scriptId, { create: true });
  const fh = await scriptDir.getFileHandle(SCRIPT_PROJECT_FILE, { create: true });
  const w = await fh.createWritable();
  await w.write(payload);
  await w.close();
}

/** 将全部剧本写入 Screenwriting/（索引 + 各 project.json） */
export async function saveAllScriptsToFilesystem(
  projects: unknown[],
  currentProjectId: string,
  customStyles: unknown[]
): Promise<void> {
  if (!localCacheManager.isAvailable()) return;
  const list = Array.isArray(projects) ? projects : [];
  const index = buildScreenwritingIndex(
    list as Array<{ id: string; name: string; episodes?: unknown[]; updatedAt: number }>,
    currentProjectId,
    customStyles
  );

  if (usesPathBasedFs()) {
    await writeIndexTauri(index);
    for (const p of list) {
      const proj = p as { id?: string };
      if (!proj?.id) continue;
      await writeScriptProjectTauri(proj.id, JSON.stringify(p, null, 2));
    }
    return;
  }

  await writeIndexBrowser(index);
  for (const p of list) {
    const proj = p as { id?: string };
    if (!proj?.id) continue;
    await writeScriptProjectBrowser(proj.id, JSON.stringify(p, null, 2));
  }
}

export async function loadScreenwritingIndexFromFilesystem(): Promise<ScreenwritingIndexFile | null> {
  if (!localCacheManager.isAvailable()) return null;
  try {
    if (usesPathBasedFs()) {
      const root = await tauriScreenwritingRoot();
      if (!root) return null;
      const text = await tauriReadText(joinPath(root, SCRIPTS_INDEX_FILENAME));
      if (!text) return null;
      const parsed = JSON.parse(text) as ScreenwritingIndexFile;
      return parsed?.version === 1 && Array.isArray(parsed.scripts) ? parsed : null;
    }
    const handle = localCacheManager.getDirectoryHandle();
    if (!handle) return null;
    const swRoot = await handle.getDirectoryHandle(SCREENWRITING_DIR_NAME, { create: false });
    const fh = await swRoot.getFileHandle(SCRIPTS_INDEX_FILENAME, { create: false });
    const text = await fh.getFile().then((f) => f.text());
    const parsed = JSON.parse(text) as ScreenwritingIndexFile;
    return parsed?.version === 1 && Array.isArray(parsed.scripts) ? parsed : null;
  } catch {
    return null;
  }
}

export async function loadScriptProjectFromFilesystem(scriptId: string): Promise<unknown | null> {
  if (!localCacheManager.isAvailable()) return null;
  try {
    if (usesPathBasedFs()) {
      const root = await tauriScreenwritingRoot();
      if (!root) return null;
      const text = await tauriReadText(joinPath(root, scriptId, SCRIPT_PROJECT_FILE));
      return text ? JSON.parse(text) : null;
    }
    const handle = localCacheManager.getDirectoryHandle();
    if (!handle) return null;
    const swRoot = await handle.getDirectoryHandle(SCREENWRITING_DIR_NAME, { create: false });
    const scriptDir = await swRoot.getDirectoryHandle(scriptId, { create: false });
    const fh = await scriptDir.getFileHandle(SCRIPT_PROJECT_FILE, { create: false });
    const text = await fh.getFile().then((f) => f.text());
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function loadAllScriptsFromFilesystem(): Promise<ScreenwritingFileV1 | null> {
  const index = await loadScreenwritingIndexFromFilesystem();
  if (!index) return null;
  const projects: unknown[] = [];
  for (const meta of index.scripts) {
    const proj = await loadScriptProjectFromFilesystem(meta.id);
    if (proj) projects.push(proj);
  }
  if (projects.length === 0) return null;
  return {
    version: 1,
    currentProjectId: index.currentProjectId,
    customStyles: index.customStyles ?? [],
    projects,
  };
}

export async function hasScriptOnLocalDisk(scriptId: string): Promise<boolean> {
  const proj = await loadScriptProjectFromFilesystem(scriptId);
  return proj != null;
}

export async function deleteScriptFromFilesystem(scriptId: string): Promise<void> {
  if (!localCacheManager.isAvailable()) return;
  if (usesPathBasedFs()) {
    const root = await tauriScreenwritingRoot();
    if (!root) return;
    try {
      await remove(joinPath(root, scriptId), { recursive: true });
    } catch {
      /* ignore */
    }
    return;
  }
  const handle = localCacheManager.getDirectoryHandle();
  if (!handle) return;
  try {
    const swRoot = await handle.getDirectoryHandle(SCREENWRITING_DIR_NAME, { create: false });
    await swRoot.removeEntry(scriptId, { recursive: true });
  } catch {
    /* ignore */
  }
}

export async function listScriptRelativePathsOnDisk(scriptId: string): Promise<string[]> {
  const rel = SCRIPT_PROJECT_FILE;
  if (usesPathBasedFs()) {
    const root = await tauriScreenwritingRoot();
    if (!root) return [rel];
    try {
      const dir = joinPath(root, scriptId);
      const entries = await readDir(dir);
      const paths: string[] = [];
      for (const e of entries) {
        if (!e.isFile) continue;
        paths.push(e.name);
      }
      return paths.length ? paths : [rel];
    } catch {
      return [rel];
    }
  }
  return [rel];
}
