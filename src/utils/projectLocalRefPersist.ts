/**
 * 本地缓存模式：项目管理「引用式」持久化（autosave）
 * 
 * 保存：只写工作流结构 + assetId → 本地缓存路径；不拷贝素材进 project assets、不转 base64。
 * 打开：按 assetId 从资源缓存目录 / assetStore 恢复（沿用 reviveProjectNodesMediaAfterOpen）。
 * 
 * 旧版「内嵌/assets 旁路」项目（含 __projectAsset / dataURL）仍走原打开链路。
 */

import type { CanvasNode } from '../types';
import { localCacheManager } from '../hooks/useCacheDirectory';
import { assetStore } from './assetStore';
import { contentStore } from './contentStore';
import { isMediaUnavailablePlaceholderUrl } from './urlConverter';
import {
  isGlobalOssUploadEnabled,
  isOssPublicHttpUrl,
} from './globalOssMaterial';
import { LOCAL_CACHE_ASSET_SETTING_KEY } from './historyLocalAssetResolve';
import { patchInputImageAssetSettings } from './editImageHistoryLocalCache';
import { isProjectAssetRef } from './projectAssetManifest';
import {
  isTauriAssetProtocolUrl,
  isTauriAssetUrlUnderCurrentCacheRoot,
} from './canvasStorageMode';

/** 与 projectLocalAssetResolve 一致：可写入项目的远程 HTTPS */
function isPersistableRemoteMediaUrl(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;
  const v = value.trim();
  if (isMediaUnavailablePlaceholderUrl(v)) return false;
  if (isGlobalOssUploadEnabled()) return /^https?:\/\//i.test(v);
  return isOssPublicHttpUrl(v);
}

/** 节点 settings：稳定预览提示（原图 assetId，打开时用 convertFileSrc / thumbnails，不写 blob） */
export const LOCAL_PREVIEW_ASSET_SETTING_KEY = '_localPreviewAssetId' as const;

export const PROJECT_PERSIST_FORMAT_LOCAL_REFS = 'local-refs' as const;

export type ProjectPersistFormat = typeof PROJECT_PERSIST_FORMAT_LOCAL_REFS | 'embedded';

export interface LocalRefProjectFields {
  persistFormat?: ProjectPersistFormat;
  /** 与 autosave 对齐：assetId → 资源缓存目录内绝对路径 */
  assetIdToLocalPath?: Record<string, string>;
  /** 保存时的资源缓存根目录（仅诊断/迁移提示） */
  cacheDir?: string;
}

function joinPath(base: string, ...parts: string[]): string {
  const normalized = base.replace(/\\/g, '/').replace(/\/+$/, '');
  return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

function generateLocalRefAssetId(): string {
  return `project_ref_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function isEphemeralMediaUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  if (isMediaUnavailablePlaceholderUrl(value)) return true;
  if (contentStore.isContentRef(value)) return true;
  if (value.startsWith('blob:')) return true;
  if (isTauriAssetProtocolUrl(value)) return true;
  if (value.startsWith('data:image/') || value.startsWith('data:video/') || value.startsWith('data:audio/')) {
    return true;
  }
  return false;
}

/** 是否为引用式本地项目 payload（打开走轻量路径） */
export function isLocalRefProjectPayload(payload: LocalRefProjectFields | null | undefined): boolean {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.persistFormat === PROJECT_PERSIST_FORMAT_LOCAL_REFS) return true;
  return !!(payload.assetIdToLocalPath && Object.keys(payload.assetIdToLocalPath).length > 0);
}

/** 从节点收集本地缓存 assetId（保存索引 / 打开预取） */
export function collectLocalCacheAssetIdsFromNode(node: CanvasNode): string[] {
  const s = (node.settings || {}) as Record<string, unknown>;
  if (s._projectOmitMedia === true) return [];

  const ids: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === 'string' && v.trim()) ids.push(v.trim());
  };

  add((node as { _contentAssetId?: string })._contentAssetId);
  add(s[LOCAL_CACHE_ASSET_SETTING_KEY]);
  add(s._localCacheAssetId);
  add(s._contentAssetId);
  add(s._assetId);
  add((node as { _selectedImageAssetId?: string })._selectedImageAssetId);
  add(s._selectedImageAssetId);
  if (node.type === 'image-wash') add(s.washOriginalAssetId);
  if (node.type === 'image-upscale') add(s.upscaleOriginalAssetId);

  if (node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'input-image') {
    add(node.id);
  }

  const mjIds = (s._mjAssetIds || (node as { _previewMjAssetIds?: unknown })._previewMjAssetIds) as
    | unknown
    | undefined;
  if (Array.isArray(mjIds)) mjIds.forEach(add);

  const previewMjIds = (node as { _previewMjAssetIds?: unknown })._previewMjAssetIds;
  if (Array.isArray(previewMjIds)) previewMjIds.forEach(add);

  const gi = s.generatedImages as Array<{ id?: string }> | undefined;
  if (Array.isArray(gi)) {
    for (const g of gi) add(g?.id);
  }

  const gvs = s.generationVersions as Array<{ id?: string; images?: Array<{ id?: string }> }> | undefined;
  if (Array.isArray(gvs)) {
    for (const ver of gvs) {
      add(ver?.id);
      if (Array.isArray(ver?.images)) {
        for (const img of ver.images) add(img?.id);
      }
    }
  }

  return [...new Set(ids)];
}

export function collectLocalCacheAssetIdsFromNodes(nodes: CanvasNode[]): Set<string> {
  const out = new Set<string>();
  for (const node of nodes) {
    for (const id of collectLocalCacheAssetIdsFromNode(node)) out.add(id);
  }
  return out;
}

async function blobFromUrlOrData(url: string): Promise<Blob | null> {
  try {
    if (url.startsWith('data:')) {
      const res = await fetch(url);
      const blob = await res.blob();
      return blob.size > 0 ? blob : null;
    }
    if (url.startsWith('blob:') || /^https?:\/\//i.test(url)) {
      const res = await fetch(url);
      if (!res.ok) return null;
      const blob = await res.blob();
      return blob.size > 0 ? blob : null;
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function persistBlobToLocalCache(blob: Blob, hintUrl?: string): Promise<string | null> {
  const assetId = generateLocalRefAssetId();
  const mimeType =
    blob.type ||
    (hintUrl?.startsWith('data:') ? hintUrl.match(/^data:([^;]+)/)?.[1] || 'image/png' : 'image/png');
  try {
    await assetStore.saveBlobAsset(assetId, blob, hintUrl || 'file://project-local-ref', 'local');
    // assetStore.saveBlobAsset 的磁盘监听器可能已完成落盘，避免重复算哈希与二次写盘
    if (localCacheManager.hasAsset(assetId)) {
      return assetId;
    }
    const saved = await localCacheManager.saveAsset(
      assetId,
      blob,
      mimeType,
      hintUrl || 'file://project-local-ref',
      'local'
    );
    return saved ? assetId : null;
  } catch (e) {
    console.warn('[projectLocalRefPersist] 写入本地缓存失败:', e);
    return null;
  }
}

/**
 * 将无 assetId 的临时媒体（blob/data/content_ref）落入资源缓存，并补齐节点上的 assetId 字段。
 * 已有 assetId 的节点不读盘、不写盘。
 */
async function ensureNodeOrphanMediaInLocalCache(node: CanvasNode): Promise<void> {
  const settings0 = (node.settings || {}) as Record<string, unknown>;
  if (settings0._projectOmitMedia === true) return;

  const existing = collectLocalCacheAssetIdsFromNode(node);
  const content = typeof node.content === 'string' ? node.content : '';
  const settings = { ...((node.settings || {}) as Record<string, unknown>) };

  const assignAssetIds = (assetId: string) => {
    (node as { _contentAssetId?: string })._contentAssetId = assetId;
    if (node.type === 'input-image') {
      node.settings = patchInputImageAssetSettings(settings, assetId, content);
    } else {
      settings[LOCAL_CACHE_ASSET_SETTING_KEY] = assetId;
      settings._localCacheAssetId = assetId;
      settings._contentAssetId = assetId;
      settings._assetId = assetId;
      node.settings = settings;
    }
  };

  if (existing.length > 0) {
    // 仅清理会话残留 _blobUrl，避免下次打开带着死链
    if (typeof settings._blobUrl === 'string' && settings._blobUrl.startsWith('blob:')) {
      settings._blobUrl = '';
      node.settings = settings;
    }
    return;
  }

  let blob: Blob | null = null;
  if (contentStore.isContentRef(content)) {
    const data = await contentStore.get(content.replace(/^content_ref:/, ''));
    if (data) blob = await blobFromUrlOrData(data);
  } else if (isEphemeralMediaUrl(content)) {
    blob = await blobFromUrlOrData(content);
  } else if (typeof settings._blobUrl === 'string' && settings._blobUrl.startsWith('blob:')) {
    blob = await blobFromUrlOrData(settings._blobUrl);
  }

  if (!blob) return;
  const assetId = await persistBlobToLocalCache(blob, content || undefined);
  if (!assetId) return;
  assignAssetIds(assetId);
  if (typeof settings._blobUrl === 'string') {
    const s2 = { ...((node.settings || {}) as Record<string, unknown>), _blobUrl: '' };
    node.settings = s2;
  }
}

/**
 * 剥离会话态媒体字节/临时 URL，保留 assetId 与可持久化远程 HTTPS。
 * 同时写入 `_localPreviewAssetId`，供打开时按 assetId 取稳态缩略图（不内嵌 blob）。
 */
export function stripEphemeralMediaKeepAssetRefs(node: CanvasNode): void {
  const ids = collectLocalCacheAssetIdsFromNode(node);
  const hintId = ids[0] || '';
  if (hintId) {
    const settings = { ...((node.settings || {}) as Record<string, unknown>) };
    settings[LOCAL_PREVIEW_ASSET_SETTING_KEY] = hintId;
    node.settings = settings;
  }

  const clearIfEphemeral = (parent: Record<string, unknown> | unknown[], key: string | number) => {
    const v = parent[key as keyof typeof parent];
    if (isProjectAssetRef(v)) return;
    if (isEphemeralMediaUrl(v)) {
      (parent as Record<string, unknown>)[key as string] = '';
      return;
    }
    // 非 OSS 可持久化的 http(s) 一般也不该进引用式 payload（本地模式以 assetId 为准）
    if (typeof v === 'string' && /^https?:\/\//i.test(v) && !isPersistableRemoteMediaUrl(v)) {
      (parent as Record<string, unknown>)[key as string] = '';
    }
  };

  const walk = (obj: unknown, depth: number) => {
    if (depth > 18 || obj == null) return;
    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        const item = obj[i];
        if (typeof item === 'string') clearIfEphemeral(obj, i);
        else if (item && typeof item === 'object') walk(item, depth + 1);
      }
      return;
    }
    if (typeof obj !== 'object' || isProjectAssetRef(obj)) return;
    const rec = obj as Record<string, unknown>;
    for (const key of Object.keys(rec)) {
      // 保留 assetId / 路径类元数据 / 稳定预览提示
      if (
        key === '_assetId' ||
        key === '_contentAssetId' ||
        key === '_localCacheAssetId' ||
        key === LOCAL_CACHE_ASSET_SETTING_KEY ||
        key === LOCAL_PREVIEW_ASSET_SETTING_KEY ||
        key === '_mjAssetIds' ||
        key === '_previewMjAssetIds' ||
        key === '_selectedImageAssetId' ||
        key === '_projectFullAssetKey' ||
        key === '_projectId' ||
        key === 'id'
      ) {
        continue;
      }
      const v = rec[key];
      if (typeof v === 'string') clearIfEphemeral(rec, key);
      else if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };

  walk(node, 0);
}

function buildAssetIdToLocalPath(assetIds: Set<string>, cacheDir: string): Record<string, string> {
  const manifest = localCacheManager.getManifest();
  const map: Record<string, string> = {};
  if (!manifest) return map;
  for (const id of assetIds) {
    const entry = manifest.assets[id];
    if (entry?.fileName) {
      map[id] = joinPath(cacheDir, entry.fileName);
    }
  }
  return map;
}

export interface PrepareLocalRefSaveResult {
  assetCount: number;
  orphanPersisted: number;
}

/**
 * 本地缓存快速保存准备：补齐孤儿媒体 → flush → 剥离临时 URL → 写入路径索引。
 * 调用方应已完成 payload 深拷贝；本函数原地修改 payload。
 */
export async function prepareLocalCacheReferencePayload(
  payload: {
    nodes?: CanvasNode[];
  } & LocalRefProjectFields,
  onProgress?: (message: string) => void,
  options?: { forceFlushCache?: boolean }
): Promise<PrepareLocalRefSaveResult> {
  const forceFlushCache = options?.forceFlushCache !== false;
  const nodes = payload.nodes || [];
  let orphanPersisted = 0;

  onProgress?.('正在核对本地缓存引用...');
  for (let i = 0; i < nodes.length; i++) {
    const before = collectLocalCacheAssetIdsFromNode(nodes[i]!).length;
    await ensureNodeOrphanMediaInLocalCache(nodes[i]!);
    const after = collectLocalCacheAssetIdsFromNode(nodes[i]!).length;
    if (after > before) orphanPersisted += 1;
    if (i > 0 && i % 32 === 0) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  // 确保节点引用的 assetId 都已落在资源缓存（历史遗留仅在 assetStore 的项）
  const assetIds = collectLocalCacheAssetIdsFromNodes(nodes);
  await localCacheManager.ensureManifestLoaded();
  let manifest = localCacheManager.getManifest();
  let ensured = 0;
  if (manifest) {
    for (const id of assetIds) {
      if (manifest.assets[id]) continue;
      try {
        const record = await assetStore.getAssetRecord(id);
        if (record?.blob) {
          await localCacheManager.saveAsset(
            id,
            record.blob,
            record.mimeType || record.blob.type,
            record.remoteUrl,
            record.cacheSubdir
          );
          ensured += 1;
        }
      } catch {
        /* 非致命：打开时仍可能从其他路径恢复 */
      }
    }
    if (ensured > 0) {
      onProgress?.(`已补写 ${ensured} 个素材到资源缓存...`);
    }
  }

  // 全量保存/退出必须强制落盘；高频增量 autosave-patch 遵守交互让位，仅在新补写资产时异步落盘，
  // 避免拖拽后 600ms 自动保存把后台排队的 4K 图强行拉进热路径。
  if (forceFlushCache) {
    await localCacheManager.flushPendingAssets({ force: true });
    await localCacheManager.flushManifest({ force: true });
  } else if (orphanPersisted > 0 || ensured > 0) {
    await localCacheManager.flushPendingAssets();
    await localCacheManager.flushManifest();
  }
  manifest = localCacheManager.getManifest();

  const cacheDir = localCacheManager.getDirectoryPathTauri() || '';
  onProgress?.('正在生成轻量项目数据...');
  for (const node of nodes) {
    stripEphemeralMediaKeepAssetRefs(node);
  }

  payload.persistFormat = PROJECT_PERSIST_FORMAT_LOCAL_REFS;
  payload.cacheDir = cacheDir || undefined;
  payload.assetIdToLocalPath = cacheDir ? buildAssetIdToLocalPath(assetIds, cacheDir) : {};

  return { assetCount: assetIds.size, orphanPersisted };
}

/**
 * 打开引用式项目：不再把整包素材 Blob 预读进 assetStore。
 * 展示链走 localCacheManager.convertFileSrc / ensureLocalPreviewDisplayUrl（按需）。
 * 仅 ensureManifestLoaded，返回 0。
 */
export async function hydrateLocalRefAssetsBeforeOpen(
  payload: LocalRefProjectFields & { nodes?: CanvasNode[] },
  _onProgress?: (message: string) => void
): Promise<number> {
  try {
    await localCacheManager.ensureManifestLoaded();
    await remapLocalRefAssetsToCurrentCache(payload);
  } catch {
    /* ignore */
  }
  return 0;
}

/**
 * 项目 JSON 里的 cacheDir / assetIdToLocalPath 可能指向换目录前的旧缓存。
 * 打开时把仍存在的文件迁入当前缓存根，避免 convertFileSrc 500 / 裂图。
 */
export async function remapLocalRefAssetsToCurrentCache(
  payload: LocalRefProjectFields | null | undefined
): Promise<number> {
  const map = payload?.assetIdToLocalPath;
  if (!map || typeof map !== 'object') return 0;
  const items = Object.entries(map)
    .map(([assetId, absolutePath]) => ({
      assetId: String(assetId || '').trim(),
      absolutePath: String(absolutePath || '').trim(),
    }))
    .filter((x) => x.assetId && x.absolutePath);
  if (items.length === 0) return 0;
  try {
    await localCacheManager.ensureManifestLoaded();
    const currentDir = String(localCacheManager.getDirectoryPathTauri() || '')
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase();
    const savedDir = String(payload?.cacheDir || '')
      .replace(/\\/g, '/')
      .replace(/\/+$/, '')
      .toLowerCase();
    const sameRoot = Boolean(currentDir && savedDir && currentDir === savedDir);
    const manifest = localCacheManager.getManifest();
    const pending = sameRoot
      ? items.filter((x) => !manifest?.assets[x.assetId])
      : items;
    if (pending.length === 0) return 0;
    const adopted = await localCacheManager.adoptAbsoluteFilesIntoCache(
      pending,
      payload?.cacheDir
    );
    if (adopted > 0) {
      console.log(`[projectLocalRefPersist] 已将 ${adopted} 个旧缓存路径迁入当前资源目录`);
    }
    return adopted;
  } catch (e) {
    console.warn('[projectLocalRefPersist] remapLocalRefAssetsToCurrentCache failed:', e);
    return 0;
  }
}

/**
 * 挂壳后立刻用磁盘缩略图 / convertFileSrc 填 `_canvasDisplayPreviewUrl`（不读原图 Blob）。
 */
export async function applyStableLocalPreviewHints(
  nodes: CanvasNode[],
  concurrency = 8
): Promise<CanvasNode[]> {
  await localCacheManager.ensureManifestLoaded().catch(() => {});
  const { readLocalPreviewThumbnailAsUrl } = await import('./historyLocalAssetResolve');
  const out = nodes.slice();
  for (let i = 0; i < out.length; i += concurrency) {
    const batch = out.slice(i, i + concurrency);
    const nextBatch = await Promise.all(
      batch.map(async (node) => {
        const s = { ...((node.settings || {}) as Record<string, unknown>) };
        const existing =
          typeof s._canvasDisplayPreviewUrl === 'string' ? s._canvasDisplayPreviewUrl.trim() : '';
        const existingReusable =
          Boolean(existing) &&
          !existing.startsWith('blob:') &&
          !existing.startsWith('data:') &&
          !contentStore.isContentRef(existing) &&
          !(isTauriAssetProtocolUrl(existing) && !isTauriAssetUrlUnderCurrentCacheRoot(existing));
        if (existingReusable) {
          return node;
        }
        const hint =
          (typeof s[LOCAL_PREVIEW_ASSET_SETTING_KEY] === 'string' &&
            (s[LOCAL_PREVIEW_ASSET_SETTING_KEY] as string).trim()) ||
          collectLocalCacheAssetIdsFromNode(node)[0] ||
          '';
        if (!hint) return node;
        try {
          const preview =
            (await readLocalPreviewThumbnailAsUrl(hint)) ||
            (await localCacheManager.getConvertFileSrcForAsset(hint));
          if (!preview) return node;
          return {
            ...node,
            settings: {
              ...s,
              [LOCAL_PREVIEW_ASSET_SETTING_KEY]: hint,
              _canvasDisplayPreviewUrl: preview,
            },
          };
        } catch {
          return node;
        }
      })
    );
    for (let j = 0; j < nextBatch.length; j++) {
      out[i + j] = nextBatch[j]!;
    }
  }
  return out;
}
