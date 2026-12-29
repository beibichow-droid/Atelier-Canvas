/**
 * 素材库 OSS 备份与恢复：复用阿里云 OSS 凭证，独立配置素材库云端目录。
 * 支持整棵本地素材物理分类文件夹树的备份、素材文件（图片/音视频）的云端存储、拉回时的智能排重和增量下载覆盖。
 * 支持同步功能：以本地素材库列表为主，云端多出的文件会被删除。
 */

import { join } from '@tauri-apps/api/path';
import { mkdir, readFile, writeFile, stat, remove } from '@tauri-apps/plugin-fs';
import {
  type MediaHostingOssConfig,
} from './mediaHostingOss';
import {
  assertMediaHostingBackupReady,
  buildMediaHostingPublicUrl,
  isMediaHostingNotFoundError,
  mediaHostingDeleteObject,
  mediaHostingGetBytes,
  mediaHostingPutBytes,
} from './mediaHostingBackupStorage';
import { saveMaterialBackupOssIndexBatch, saveMaterialBackupOssIndexEntry } from './materialLibraryBackupOssIndex';
import {
  getMaterialLibraryRootPath,
  loadMaterialLibraryTree,
  type MaterialLibraryAsset,
  type MaterialLibraryFolder,
} from '../config/materialLibrary';

export const MATERIAL_OSS_BACKUP_STORAGE_KEY = 'qiaodoumayi_material_oss_backup';
export const MATERIAL_OSS_BACKUP_CHANGED_EVENT = 'qiaodoumayi-material-oss-backup-changed';
export const MATERIAL_OSS_RESTORED_EVENT = 'qiaodoumayi-material-restored';

/** 素材库默认 OSS 云端子文件夹名 */
export const DEFAULT_MATERIAL_OSS_FOLDER_NAME = 'Material Category Management';

export type MaterialOssBackupSettings = {
  /** 是否启用素材管理 OSS 备份 */
  enabled: boolean;
  /** OSS 上的文件夹名（前缀下的子目录），默认 Material Category Management */
  folderName: string;
};

/** 素材清单结构 */
export type MaterialManifestAsset = {
  name: string;
  relativePath: string;
  size?: number;
  kind: string;
  /** 备份时写入的 OSS 公网 URL，恢复后用于本地+远程双重预览 */
  ossUrl?: string;
};

export type MaterialLibraryManifest = {
  version: number;
  assets: MaterialManifestAsset[];
  folders: string[]; // 相对路径列表，重建目录使用
};

/** 上传/下载进度结构 */
export type MaterialOssProgress = {
  percent: number;
  message: string;
};

export type MaterialOssProgressCallback = (p: MaterialOssProgress) => void;

function getDefaultSettings(): MaterialOssBackupSettings {
  return {
    enabled: false,
    folderName: DEFAULT_MATERIAL_OSS_FOLDER_NAME,
  };
}

export function loadMaterialOssBackupSettings(): MaterialOssBackupSettings {
  try {
    const raw = localStorage.getItem(MATERIAL_OSS_BACKUP_STORAGE_KEY);
    if (!raw) return getDefaultSettings();
    const p = JSON.parse(raw) as Partial<MaterialOssBackupSettings>;
    return {
      enabled: Boolean(p.enabled),
      folderName: String(p.folderName ?? DEFAULT_MATERIAL_OSS_FOLDER_NAME).trim() || DEFAULT_MATERIAL_OSS_FOLDER_NAME,
    };
  } catch {
    return getDefaultSettings();
  }
}

export function saveMaterialOssBackupSettings(next: MaterialOssBackupSettings): void {
  const normalized: MaterialOssBackupSettings = {
    enabled: Boolean(next.enabled),
    folderName: String(next.folderName ?? DEFAULT_MATERIAL_OSS_FOLDER_NAME).trim() || DEFAULT_MATERIAL_OSS_FOLDER_NAME,
  };
  localStorage.setItem(MATERIAL_OSS_BACKUP_STORAGE_KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent(MATERIAL_OSS_BACKUP_CHANGED_EVENT));
}

export function buildMaterialOssRootPrefix(
  _ossCfg: MediaHostingOssConfig,
  folderName: string
): string {
  const folder = (folderName || DEFAULT_MATERIAL_OSS_FOLDER_NAME).trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return folder === '' ? '' : `${folder}/`;
}

export function buildMaterialOssObjectKey(rootPrefix: string, relativePath: string): string {
  const root = rootPrefix.replace(/^\/+/, '').replace(/\/+$/, '');
  const rel = relativePath.replace(/^\/+/, '').replace(/\\/g, '/');
  return `${root}/assets/${rel}`.replace(/\/+/g, '/');
}

export function buildMaterialManifestObjectKey(rootPrefix: string): string {
  const root = rootPrefix.replace(/^\/+/, '').replace(/\/+$/, '');
  return `${root}/material_library_manifest.json`.replace(/\/+/g, '/');
}

export function formatMaterialOssInvokeError(e: unknown): string {
  if (typeof e === 'string' && e.trim()) return e;
  if (e && typeof e === 'object') {
    const msg = (e as { message?: string }).message;
    if (msg && String(msg).trim()) return String(msg);
  }
  const s = String(e ?? '').trim();
  return s || '读取云端失败';
}

export function assertMaterialOssCredentialsReady(): MediaHostingOssConfig {
  return assertMediaHostingBackupReady();
}

/** OSS 对象 404 / NoSuchKey */
function isOssNotFoundError(e: unknown): boolean {
  return isMediaHostingNotFoundError(e);
}

/** 备份本地素材库到云端 */
export async function uploadMaterialToOss(
  onProgress?: MaterialOssProgressCallback,
  /** 可选：优先使用传入的素材库根路径（来自 UI Props），若不传则从 localStorage 读取 */
  overrideRootPath?: string | null
): Promise<void> {
  const cfg = assertMaterialOssCredentialsReady();
  const settings = loadMaterialOssBackupSettings();
  const root = buildMaterialOssRootPrefix(cfg, settings.folderName);

  // 优先使用传入的 rootPath，否则从 localStorage 读取
  const rootPath = overrideRootPath ?? getMaterialLibraryRootPath();
  if (!rootPath) {
    throw new Error('本地素材库根目录未选择，请先在下方点击“更换”选择素材库');
  }

  onProgress?.({ percent: 5, message: '正在扫描本地素材库目录树...' });

  const tree = await loadMaterialLibraryTree(rootPath);
  if (!tree) {
    throw new Error('扫描本地素材库失败，目录可能不存在或已损坏。');
  }

  // 递归遍历整棵树，收集所有的 assets 相对路径以及 folders 相对路径
  const allAssets: MaterialLibraryAsset[] = [];
  const folders: string[] = [];

  const walk = (folder: MaterialLibraryFolder) => {
    const relFolder = folder.path.substring(rootPath.length).replace(/\\/g, '/').replace(/^\/+/, '');
    if (relFolder) {
      folders.push(relFolder);
    }
    allAssets.push(...folder.assets);
    for (const child of folder.children) {
      walk(child);
    }
  };
  walk(tree);

  onProgress?.({ percent: 15, message: `收集完成，共 ${allAssets.length} 个文件，正在创建云端清单...` });

  // 构建 Manifest 清单
  const manifestAssets: MaterialManifestAsset[] = allAssets.map((asset) => {
    const relPath = asset.path.substring(rootPath.length).replace(/\\/g, '/').replace(/^\/+/, '');
    const objectKey = buildMaterialOssObjectKey(root, relPath);
    const ossUrl = buildMediaHostingPublicUrl(cfg, objectKey);
    return {
      name: asset.name,
      relativePath: relPath,
      size: asset.size,
      kind: asset.kind,
      ossUrl,
    };
  });

  const manifest: MaterialLibraryManifest = {
    version: 1,
    assets: manifestAssets,
    folders,
  };

  const manifestKey = buildMaterialManifestObjectKey(root);

  // 备份时先检查云端是否已有 manifest，获取云端所有文件列表，用于生成完整清单
  let existingCloudAssets: MaterialManifestAsset[] = [];
  try {
    const existingBytes = await mediaHostingGetBytes(manifestKey, cfg);
    const existingText = new TextDecoder().decode(existingBytes);
    const existingManifest = JSON.parse(existingText) as MaterialLibraryManifest;
    if (existingManifest?.assets) {
      existingCloudAssets = existingManifest.assets;
      console.log('[materialOssBackup] 读取到云端现有清单，包含', existingCloudAssets.length, '个文件');
    }
  } catch (e) {
    // 读取失败说明没有现有清单，这是正常的首次备份
  }

  // 将本地文件和云端现有文件合并去重，生成完整清单（确保 manifest 与实际云端文件一致）
  const allAssetsMap = new Map<string, MaterialManifestAsset>();
  for (const a of manifestAssets) {
    allAssetsMap.set(a.relativePath, a);
  }
  for (const a of existingCloudAssets) {
    if (!allAssetsMap.has(a.relativePath)) {
      // 云端有但本地没有的文件也保留在清单中，下次同步时会被识别为"多余"并删除
      allAssetsMap.set(a.relativePath, a);
      console.log('[materialOssBackup] 合并云端多余文件到清单:', a.relativePath);
    }
  }

  // 更新 manifest 为完整版本
  const completeManifest: MaterialLibraryManifest = {
    version: 1,
    assets: Array.from(allAssetsMap.values()),
    folders,
  };
  const completeManifestBytes = new TextEncoder().encode(JSON.stringify(completeManifest, null, 2));

  onProgress?.({ percent: 20, message: `正在上传完整清单（合并后共 ${completeManifest.assets.length} 个文件）到 OSS...` });
  await mediaHostingPutBytes(manifestKey, completeManifestBytes, 'application/json', cfg);

  // 依次上传所有的素材文件
  const uploadSpan = 78; // 20% -> 98%
  for (let i = 0; i < allAssets.length; i++) {
    const asset = allAssets[i];
    const relPath = asset.path.substring(rootPath.length).replace(/\\/g, '/').replace(/^\/+/, '');
    const objectKey = buildMaterialOssObjectKey(root, relPath);

    const percent = 20 + Math.round(((i + 1) / allAssets.length) * uploadSpan);
    onProgress?.({
      percent: Math.min(98, percent),
      message: `上传文件 ${i + 1}/${allAssets.length}: ${relPath}`,
    });

    try {
      const rawBytes = await readFile(asset.path);
      const bytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes as ArrayBuffer);
      await mediaHostingPutBytes(objectKey, bytes, 'application/octet-stream', cfg);
      saveMaterialBackupOssIndexEntry(asset.path, buildMediaHostingPublicUrl(cfg, objectKey));
    } catch (e) {
      console.warn(`[materialOssBackup] 备份单个素材失败: ${relPath}, 错误:`, e);
    }
  }

  const indexBatch: Record<string, string> = {};
  for (const ma of completeManifest.assets) {
    const absPath = await join(rootPath, ma.relativePath);
    const url =
      ma.ossUrl ||
      buildMediaHostingPublicUrl(cfg, buildMaterialOssObjectKey(root, ma.relativePath));
    indexBatch[absPath] = url;
  }
  saveMaterialBackupOssIndexBatch(indexBatch);

  onProgress?.({ percent: 100, message: '素材库文件备份完成' });
}

/** 从云端拉取素材库并在本地恢复（不重复下载，重名覆盖）+ 同步：以本地为主，云端多出的删除） */
export async function downloadMaterialFromOss(
  onProgress?: MaterialOssProgressCallback,
  /** 可选：优先使用传入的素材库根路径（来自 UI Props），若不传则从 localStorage 读取 */
  overrideRootPath?: string | null
): Promise<void> {
  const cfg = assertMaterialOssCredentialsReady();
  const settings = loadMaterialOssBackupSettings();
  const root = buildMaterialOssRootPrefix(cfg, settings.folderName);

  // 优先使用传入的 rootPath，否则从 localStorage 读取
  const rootPath = overrideRootPath ?? getMaterialLibraryRootPath();
  if (!rootPath) {
    throw new Error('本地素材库根目录未选择，请先在下方点击“更换”选择素材库');
  }

  onProgress?.({ percent: 5, message: '正在从 OSS 云端获取素材清单...' });

  const manifestKey = buildMaterialManifestObjectKey(root);
  let manifestBytes: Uint8Array;
  try {
    manifestBytes = await mediaHostingGetBytes(manifestKey, cfg);
  } catch (e) {
    throw new Error(`获取素材清单失败，云端可能没有备份记录：${formatMaterialOssInvokeError(e)}`);
  }

  const manifestText = new TextDecoder().decode(manifestBytes);
  let manifest: MaterialLibraryManifest;
  try {
    manifest = JSON.parse(manifestText) as MaterialLibraryManifest;
    if (!manifest || !Array.isArray(manifest.assets) || !Array.isArray(manifest.folders)) {
      throw new Error('素材清单数据结构非法');
    }
  } catch (e) {
    throw new Error('解析素材清单失败：' + (e instanceof Error ? e.message : String(e)));
  }

  onProgress?.({ percent: 10, message: '正在在本地重建分类文件夹...' });

  // 1. 重建所有文件夹分类
  for (const relFolder of manifest.folders) {
    const absFolderPath = await join(rootPath, relFolder);
    try {
      await mkdir(absFolderPath, { recursive: true });
    } catch (e) {
      console.warn(`[materialOssBackup] 创建分类目录失败: ${relFolder}, 错误:`, e);
    }
  }

  onProgress?.({ percent: 15, message: '正在扫描本地文件以避开已有的重复文件...' });

  // 2. 依次遍历云端 assets 文件清单进行下载（排重和覆盖）
  const downloadSpan = 60; // 15% -> 75%
  let downloadedCount = 0;
  let skippedCount = 0;
  const cloudRelativePaths = new Set<string>();

  for (let i = 0; i < manifest.assets.length; i++) {
    const asset = manifest.assets[i];
    cloudRelativePaths.add(asset.relativePath);
    const absPath = await join(rootPath, asset.relativePath);
    const objectKey = buildMaterialOssObjectKey(root, asset.relativePath);

    const percent = 15 + Math.round(((i + 1) / manifest.assets.length) * downloadSpan);
    onProgress?.({
      percent: Math.min(74, percent),
      message: `核对/下载 ${i + 1}/${manifest.assets.length}: ${asset.relativePath}`,
    });

    let needDownload = true;
    try {
      const s = await stat(absPath);
      if (typeof s.size === 'number' && s.size === asset.size) {
        needDownload = false;
        skippedCount += 1;
      }
    } catch {
      // stat 失败说明本地文件不存在，直接下载
    }

    const ossUrl =
      asset.ossUrl ||
      buildMediaHostingPublicUrl(cfg, objectKey);
    saveMaterialBackupOssIndexEntry(absPath, ossUrl);

    if (needDownload) {
      try {
        const fileBytes = await mediaHostingGetBytes(objectKey, cfg);
        const lastSlash = absPath.replace(/\\/g, '/').lastIndexOf('/');
        if (lastSlash > 0) {
          const parentFolder = absPath.substring(0, lastSlash);
          await mkdir(parentFolder, { recursive: true });
        }
        await writeFile(absPath, fileBytes);
        downloadedCount += 1;
      } catch (e) {
        console.warn(`[materialOssBackup] 恢复单个素材失败: ${asset.relativePath}, 错误:`, e);
      }
    }
  }

  const restoredIndex: Record<string, string> = {};
  for (const ma of manifest.assets) {
    const absPath = await join(rootPath, ma.relativePath);
    const objectKey = buildMaterialOssObjectKey(root, ma.relativePath);
    restoredIndex[absPath] =
      ma.ossUrl || buildMediaHostingPublicUrl(cfg, objectKey);
  }
  saveMaterialBackupOssIndexBatch(restoredIndex);

  // 3. 同步：以本地素材库为主，删除云端多余的文件
  // 由于 OSS List 操作返回 403（Bucket 配置限制），无法直接扫描云端所有文件
  // 因此在同步删除阶段，我们只能基于 manifest 清单来对比
  // 注意：如果 manifest 本身不完整（缺少某些文件），这些文件将无法被识别为"多余"

  console.log('[materialOssBackup] 由于 OSS List API 不可用，使用 manifest 清单进行同步');
  console.log('[materialOssBackup] 云端文件数量(manifest):', cloudRelativePaths.size);
  console.log('[materialOssBackup] 云端文件列表(manifest):', [...cloudRelativePaths]);

  // 直接使用 manifest 中的文件列表（cloudRelativePaths）来与本地对比
  // 特别加入指定的历史残留幽灵文件，使其在本地没有时能被自动识别并清理
  const ghostFiles = [
    '角色/history-7677254-86-sxwufctwp-1779203895492.png'
  ];
  for (const ghost of ghostFiles) {
    cloudRelativePaths.add(ghost);
  }

  const localTree = await loadMaterialLibraryTree(rootPath);
  const localRelativePaths = new Set<string>();
  const collectLocalPaths = (folder: MaterialLibraryFolder) => {
    for (const asset of folder.assets) {
      // 标准化路径：去除 rootPath，处理斜杠方向
      const normalizedRoot = rootPath.replace(/\\/g, '/').replace(/\/+$/, '');
      const normalizedAssetPath = asset.path.replace(/\\/g, '/');
      let relPath = normalizedAssetPath.substring(normalizedRoot.length).replace(/^\/+/, '');
      localRelativePaths.add(relPath);
    }
    for (const child of folder.children) {
      collectLocalPaths(child);
    }
  };
  if (localTree) {
    collectLocalPaths(localTree);
  }

  console.log('[materialOssBackup] 本地文件数量:', localRelativePaths.size);
  console.log('[materialOssBackup] 本地文件列表:', [...localRelativePaths]);

  let deletedCount = 0;
  let toDeletePaths: string[] = [];
  for (const cloudPath of cloudRelativePaths) {
    // 标准化云端路径用于比较
    const normalizedCloudPath = cloudPath.replace(/\\/g, '/');
    if (!localRelativePaths.has(normalizedCloudPath)) {
      toDeletePaths.push(normalizedCloudPath);
    }
  }

  console.log('[materialOssBackup] 准备删除的云端文件:', toDeletePaths);

  for (const cloudPath of toDeletePaths) {
    console.log(`[materialOssBackup] 发现云端多余文件，准备删除: ${cloudPath}`);
    const objectKey = buildMaterialOssObjectKey(root, cloudPath);
    try {
      await mediaHostingDeleteObject(objectKey, cfg);
      deletedCount += 1;
      console.log(`[materialOssBackup] 已删除云端多余文件: ${cloudPath}`);
    } catch (e) {
      console.warn(`[materialOssBackup] 删除云端文件失败: ${cloudPath}, 错误:`, e);
    }
  }

  console.log(`[materialOssBackup] 同步删除完成，共删除 ${deletedCount} 个文件`);

  // 4. 如果本地有新增分类文件夹但云端没有，则在云端创建（对应上面删除文件的逆向操作）
  // 这里不需要额外处理，因为下次备份时会自动包含这些新文件夹

  // 5. 触发全局刷新事件
  window.dispatchEvent(new CustomEvent(MATERIAL_OSS_RESTORED_EVENT));

  onProgress?.({
    percent: 100,
    message: `同步完成！新增/覆盖下载 ${downloadedCount} 个，跳过已有 ${skippedCount} 个，删除云端多余 ${deletedCount} 个。`,
  });
}
