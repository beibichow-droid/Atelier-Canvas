/**
 * 项目管理：本地缓存素材在保存/打开时的解析与恢复
 * - 保存前：从本地缓存目录 / assetStore 读取原图，写入 payload（避免 content_ref 或失效 blob 丢失）
 * - 打开后：从项目素材 / 本地缓存 / assetStore 恢复仍为空或失效的节点媒体
 */

import type { CanvasNode, GeneratedImageResult } from '../types';
import { contentStore } from './contentStore';
import { assetStore } from './assetStore';
import { isMediaUnavailablePlaceholderUrl } from './urlConverter';
import {
  isGlobalOssUploadEnabled,
  isLikelyImageDisplayUrl,
  isOssPublicHttpUrl,
  OSS_REMOTE_URL_SETTING_KEY,
  OSS_THUMBNAIL_URL_SETTING_KEY,
} from './globalOssMaterial';
import {
  LOCAL_CACHE_ASSET_SETTING_KEY,
  readLocalOriginalAssetBlob,
} from './historyLocalAssetResolve';
import { projectScopedAssetId, parseProjectScopedAssetId, PROJECT_ASSET_REF, buildSemanticProjectAssetKey, inferAssetRoleFromFieldPath, isProjectAssetRef } from './projectAssetManifest';
import { saveProjectAssetBlob, getProjectAsset, getProjectAssetBlob } from './projectStore';
import {
  invalidateProjectAssetFileIndex,
  usesPathBasedProjectFs,
} from './projectFileStore';
import { getOrCreateHashTask, sha256Blob } from './projectAssetHash';
import { localCacheManager } from '../hooks/useCacheDirectory';
import {
  clearDisplayUrlBlobMappings,
  isTrustedSessionBlobUrl,
  registerDisplayUrlAssetId,
} from './helpers';
import { clearLocalObjectUrls } from './localObjectUrlRegistry';
import { dispatchMediaBlobUrlsInvalidated } from './mediaBlobInvalidation';
import { isCanvasLocalCacheMode, isTauriAssetProtocolUrl } from './canvasStorageMode';

export type ProjectPayloadLike = {
  nodes?: CanvasNode[];
};

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** 全局 OSS 下可写入项目的远程 HTTPS；非 OSS 模式仅认 OSS 公网 URL */
export function isPersistableRemoteMediaUrl(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;
  const v = value.trim();
  if (isMediaUnavailablePlaceholderUrl(v)) return false;
  if (isGlobalOssUploadEnabled()) return /^https?:\/\//i.test(v);
  return isOssPublicHttpUrl(v);
}

/** 保存/打开时判断媒体字段是否需要从本地缓存重新解析 */
export function mediaUrlNeedsResolve(value: unknown): boolean {
  if (isPersistableRemoteMediaUrl(value)) return false;
  if (typeof value !== 'string' || !value.trim()) return true;
  if (isMediaUnavailablePlaceholderUrl(value)) return true;
  if (contentStore.isContentRef(value)) return true;
  if (value.startsWith('blob:')) return true;
  return false;
}

const MEDIA_CARRYING_NODE_TYPES = new Set<string>([
  'input-image',
  'gen-image',
  'gen-video',
  'preview',
  'video-input',
  'video-analyze',
  'shot-breakdown',
  'generate-character-image',
  'generate-scene-image',
  'generate-character-video',
  'generate-scene-video',
  'motion-control',
  'jimeng-super-resolution',
  'topaz-upscale',
  'image-wash',
  'image-upscale',
  'fal-rembg',
  'virtual-try-on',
  'video-relight',
]);

/** 节点是否携带需要持久化的媒体字段（文本/Agent 壳等空 content 节点返回 false） */
export function nodeCarriesSaveableMedia(node: CanvasNode): boolean {
  if (MEDIA_CARRYING_NODE_TYPES.has(node.type)) return true;
  const s = (node.settings || {}) as Record<string, unknown>;
  if (Array.isArray(node.previewMjImages) && node.previewMjImages.length > 0) return true;
  if (Array.isArray(s.generatedImages) && (s.generatedImages as unknown[]).length > 0) return true;
  if (Array.isArray(s.generationVersions) && (s.generationVersions as unknown[]).length > 0) return true;
  if (typeof node.content === 'string' && node.content.trim()) return true;
  if (typeof node.selectedPreviewImage === 'string' && node.selectedPreviewImage.trim()) return true;
  return false;
}

/** 节点主媒体是否已具备可写入项目的 OSS / 远程 HTTPS 字段 */
export function nodeHasOssPersistableMedia(node: CanvasNode): boolean {
  if (!isGlobalOssUploadEnabled()) return false;
  const s = (node.settings || {}) as Record<string, unknown>;
  if (isPersistableRemoteMediaUrl(s[OSS_REMOTE_URL_SETTING_KEY])) return true;
  if (isPersistableRemoteMediaUrl(node.content)) return true;
  const gi = s.generatedImages as Array<{ fullUrl?: string; url?: string; thumbUrl?: string }> | undefined;
  if (Array.isArray(gi)) {
    for (const img of gi) {
      if (
        isPersistableRemoteMediaUrl(img?.fullUrl) ||
        isPersistableRemoteMediaUrl(img?.url) ||
        isPersistableRemoteMediaUrl(img?.thumbUrl)
      ) {
        return true;
      }
    }
  }
  if (isPersistableRemoteMediaUrl(s[OSS_THUMBNAIL_URL_SETTING_KEY])) return true;
  return false;
}

/** 节点是否已有可持久化媒体，无需再从本地缓存读盘 */
export function nodeNeedsLocalCacheResolve(node: CanvasNode): boolean {
  if (node.type === 'image-wash' && node.settings?.washOriginalAssetId &&
    (mediaUrlNeedsResolve(node.settings?.washOriginalUrl) || isTauriAssetProtocolUrl(String(node.settings?.washOriginalUrl || '')))) return true;
  if (node.type === 'image-upscale' && node.settings?.upscaleOriginalAssetId &&
    (mediaUrlNeedsResolve(node.settings?.upscaleOriginalUrl) || isTauriAssetProtocolUrl(String(node.settings?.upscaleOriginalUrl || '')))) return true;
  if (isGlobalOssUploadEnabled() && nodeHasOssPersistableMedia(node)) return false;
  // 全局 OSS：无媒体字段的节点（空 content 的文本/Agent 等）不参与「本地补齐」
  if (isGlobalOssUploadEnabled() && !nodeCarriesSaveableMedia(node)) return false;

  if (isProjectAssetRef(node.content)) return false;

  const content = typeof node.content === 'string' ? node.content : '';
  if (mediaUrlNeedsResolve(content) || contentStore.isContentRef(content)) return true;

  const s = (node.settings || {}) as Record<string, unknown>;
  const gi = s.generatedImages as Array<{ fullUrl?: string; url?: string; thumbUrl?: string }> | undefined;
  if (Array.isArray(gi)) {
    for (const img of gi) {
      if (mediaUrlNeedsResolve(img?.fullUrl) || mediaUrlNeedsResolve(img?.url) || mediaUrlNeedsResolve(img?.thumbUrl)) {
        return true;
      }
    }
  }

  if (mediaUrlNeedsResolve(node.selectedPreviewImage)) return true;
  if (Array.isArray(node.previewMjImages) && node.previewMjImages.some((u) => mediaUrlNeedsResolve(u))) {
    return true;
  }

  if (node.type === 'input-image') {
    const mediaType = s.mediaType as string | undefined;
    if (mediaType !== 'video' && mediaType !== 'audio') {
      const hasAssetId =
        s[LOCAL_CACHE_ASSET_SETTING_KEY] ||
        s._localCacheAssetId ||
        s._assetId ||
        s._contentAssetId ||
        (node as { _contentAssetId?: string })._contentAssetId;
      if (!hasAssetId && (content.startsWith('blob:') || content.startsWith('data:'))) return true;
    }
  }

  const gvs = s.generationVersions as Array<{
    generatedImages?: Array<{ thumbUrl?: string; fullUrl?: string }>;
    ossThumbnailUrl?: string;
  }> | undefined;
  if (Array.isArray(gvs)) {
    for (const ver of gvs) {
      if (mediaUrlNeedsResolve(ver?.ossThumbnailUrl)) return true;
      const inner = ver?.generatedImages;
      if (!Array.isArray(inner)) continue;
      for (const img of inner) {
        if (mediaUrlNeedsResolve(img?.thumbUrl) || mediaUrlNeedsResolve(img?.fullUrl)) return true;
      }
    }
  }

  return false;
}

/** 保存前统计仍需从本地缓存补齐的节点数 */
export function countNodesNeedingLocalCacheResolve(nodes: CanvasNode[]): number {
  return nodes.filter((n) => nodeNeedsLocalCacheResolve(n)).length;
}

/** 保存会话内 assetId → dataURL 缓存，避免同一原图重复读盘 + base64 */
const saveSessionDataUrlCache = new Map<string, string>();

type OpenSessionMediaUrl = {
  url: string;
  /** 仅本模块直接 createObjectURL 的 URL 由本模块负责释放；统一 registry 返回的是 borrowed URL */
  owned: boolean;
};

/** 打开会话内 assetId → 展示 URL 缓存 */
const openSessionBlobUrlCache = new Map<string, OpenSessionMediaUrl>();
let openResolveInitDone = false;

export function clearProjectSaveMediaResolveCache(): void {
  saveSessionDataUrlCache.clear();
  invalidateProjectAssetFileIndex();
}

export function clearProjectOpenMediaResolveCache(): void {
  for (const entry of openSessionBlobUrlCache.values()) {
    if (!entry.owned || !entry.url.startsWith('blob:')) continue;
    try {
      URL.revokeObjectURL(entry.url);
    } catch {
      /* ignore */
    }
  }
  openSessionBlobUrlCache.clear();
  openResolveInitDone = false;
}

export function clearProjectMediaResolveCaches(): void {
    clearProjectSaveMediaResolveCache();
  clearProjectOpenMediaResolveCache();
}

/**
 * 打开/整画布替换项目前：清空跨工程残留的 blob 索引与展示映射。
 * 保存路径勿调用——会打断当前画布仍有效的 local-asset 句柄。
 */
export function clearProjectOpenBlobDisplayCaches(options?: { notifyUi?: boolean }): void {
  clearProjectOpenMediaResolveCache();
  clearDisplayUrlBlobMappings();
  try {
    localCacheManager.clearBlobUrlCache();
  } catch {
    /* ignore */
  }
  try {
    assetStore.clearBlobUrlCache();
  } catch {
    /* ignore */
  }
  // Phase1：项目切换强制释放 borrowed blob:；磁盘素材走 convertFileSrc 不依赖 registry
  try {
    clearLocalObjectUrls({ force: true });
  } catch {
    /* ignore */
  }
  if (options?.notifyUi !== false) {
    dispatchMediaBlobUrlsInvalidated();
  }
}

export function getProjectMediaResolveCacheStats(): {
  saveDataUrls: number;
  openUrls: number;
  ownedOpenUrls: number;
} {
  let ownedOpenUrls = 0;
  openSessionBlobUrlCache.forEach((entry) => {
    if (entry.owned) ownedOpenUrls += 1;
  });
  return {
    saveDataUrls: saveSessionDataUrlCache.size,
    openUrls: openSessionBlobUrlCache.size,
    ownedOpenUrls,
  };
}

async function ensureOpenResolveReady(): Promise<void> {
  if (openResolveInitDone) return;
  try {
    await assetStore.init();
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.ensureRestored();
  } catch {
    /* ignore */
  }
  openResolveInitDone = true;
}

/** 当前会话内仍有效的 blob: URL 优先转 data URL（内存，比 Tauri 读盘快一个数量级） */
async function tryBlobUrlToDataUrl(url: string): Promise<string | null> {
  if (!url.startsWith('blob:')) return null;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    if (blob.size <= 0) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

function isVideoGenNode(node: CanvasNode): boolean {
  return node.type === 'gen-video';
}

function collectVersionAssetIds(
  ver: Record<string, unknown>,
  fallbackIds: string[]
): string[] {
  const inner = ver.generatedImages as Array<{ id?: string; assetId?: string }> | undefined;
  const gi0 = inner?.[0];
  const own = [
    gi0?.assetId,
    typeof ver.assetId === 'string' ? ver.assetId : undefined,
    gi0?.id,
  ].filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  // 版本自己有 assetId 时禁止回退节点级最新 id，否则旧槽会解析成最新一张
  if (own.length > 0) return [...new Set(own)];
  return [...new Set(fallbackIds.filter((x) => typeof x === 'string' && x.trim().length > 0))];
}

async function previewDisplayUrlToDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:image')) return url;
  if (url.startsWith('blob:')) return tryBlobUrlToDataUrl(url);
  return null;
}

/** 视频列表封面：读本地 preview WebP / thumbnailStore，落成可写入项目的 data URL */
async function resolveVideoPreviewThumbDataUrl(assetIds: string[]): Promise<string | null> {
  const { readLocalPreviewThumbnailAsUrl } = await import('./historyLocalAssetResolve');
  const { thumbnailStore } = await import('./thumbnailStore');
  const seen = new Set<string>();
  for (const raw of assetIds) {
    const id = String(raw || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const fromLocal = await previewDisplayUrlToDataUrl(await readLocalPreviewThumbnailAsUrl(id));
    if (fromLocal) return fromLocal;
    try {
      const fromThumbStore = await previewDisplayUrlToDataUrl(await thumbnailStore.getPreview(id));
      if (fromThumbStore) return fromThumbStore;
    } catch {
      /* ignore */
    }
    const thumbAsset = await resolveAssetIdToDataUrl(`${id}_thumbnail`);
    if (thumbAsset?.startsWith('data:image')) return thumbAsset;
  }
  return null;
}

async function resolveThumbUrlForProjectSave(
  thumb: unknown,
  assetIds: string[],
  fullUrl: string,
  isVideo: boolean,
  blobHint?: string
): Promise<string | undefined> {
  const thumbStr = typeof thumb === 'string' ? thumb : '';
  if (
    thumbStr &&
    !mediaUrlNeedsResolve(thumbStr) &&
    (!isVideo || isLikelyImageDisplayUrl(thumbStr))
  ) {
    return thumbStr;
  }
  if (isVideo) {
    const preview = await resolveVideoPreviewThumbDataUrl(assetIds);
    if (preview) return preview;
    if (thumbStr.startsWith('blob:')) {
      const live = await tryBlobUrlToDataUrl(thumbStr);
      if (live?.startsWith('data:image')) return live;
    }
    return undefined;
  }
  if (fullUrl && !mediaUrlNeedsResolve(fullUrl) && isLikelyImageDisplayUrl(fullUrl)) {
    return fullUrl;
  }
  if (thumbStr.startsWith('blob:')) {
    const live = await tryBlobUrlToDataUrl(thumbStr);
    if (live) return live;
  }
  return (await resolveFieldFromAssetIds(thumbStr, assetIds, false, blobHint)) || undefined;
}

async function resolveThumbUrlForProjectOpen(
  thumb: string,
  assetId: string | undefined,
  isVideo: boolean
): Promise<string> {
  if (thumb && !mediaUrlNeedsResolve(thumb) && (!isVideo || isLikelyImageDisplayUrl(thumb))) {
    return thumb;
  }
  if (!assetId) return thumb;
  const { readLocalPreviewThumbnailAsUrl } = await import('./historyLocalAssetResolve');
  const preview = await readLocalPreviewThumbnailAsUrl(assetId);
  if (preview) return preview;
  const thumbAsset = await tryResolveAssetUrlForProjectOpen(`${assetId}_thumbnail`);
  if (thumbAsset && isLikelyImageDisplayUrl(thumbAsset)) return thumbAsset;
  return thumb;
}

/** 从本地缓存 / assetStore 读取素材并转为 data URL（项目管理保存用） */
export async function resolveAssetIdToDataUrl(assetId: string): Promise<string | null> {
  const id = String(assetId || '').trim();
  if (!id) return null;

  const cached = saveSessionDataUrlCache.get(id);
  if (cached) return cached;

  try {
    const blob = await readLocalOriginalAssetBlob(id);
    if (blob && blob.size > 0) {
      const data = await blobToDataUrl(blob);
      saveSessionDataUrlCache.set(id, data);
      return data;
    }
  } catch {
    /* ignore */
  }

  try {
    await assetStore.init();
    const fromStore = await assetStore.getAssetBlob(id);
    if (fromStore && fromStore.size > 0) {
      const data = await blobToDataUrl(fromStore);
      saveSessionDataUrlCache.set(id, data);
      return data;
    }
  } catch {
    /* ignore */
  }

  return null;
}

/**
 * 保存前给 input-image 强制落地一份原图到「本地资源缓存目录 + IDB」，并把 assetId 写回节点。
 *
 * 解决场景：旧项目里 input-image 节点只有 `settings._blobUrl`（指向上次会话的 blob:tauri://…），
 * 没有任何 `assetId`。隔几天再打开时 blob URL 已死，本地缓存里也没文件，最终只能靠
 * `node.content` 的 dataURL 兜底；如果 dataURL 转换那一步出过错，原图就永久丢了。
 *
 * 这里在「保存」这一步把 blob 落到 `{cacheRoot}/local/`（受用户控制的资源缓存目录），
 * 并写入 `_localCacheAssetId / _assetId`。从此该节点的恢复链路就是：
 *   assetId → localCacheManager → blob → 新 blob URL，跨多少天都能复活。
 *
 * 仅在「需要本地资源缓存」的项目（即非全局 OSS 模式）才有意义，OSS 模式由远程 URL 兜底。
 *
 * @returns 本次新分配的 assetId（如果创建了），否则返回 undefined
 */
async function ensureInputImageBlobPersistedToLocalCache(
  node: CanvasNode
): Promise<string | undefined> {
  if (node.type !== 'input-image') return undefined;
  if (isGlobalOssUploadEnabled()) return undefined;
  const settings = (node.settings || {}) as Record<string, unknown>;
  const mediaType = typeof settings.mediaType === 'string' ? settings.mediaType : '';
  if (mediaType === 'video' || mediaType === 'audio') return undefined;

  // 已有任一 assetId 字段就不再重复落地，避免无谓的 fetch / 写盘
  const existingAssetId =
    (typeof settings[LOCAL_CACHE_ASSET_SETTING_KEY] === 'string' &&
      (settings[LOCAL_CACHE_ASSET_SETTING_KEY] as string).trim()) ||
    (typeof settings._localCacheAssetId === 'string' &&
      (settings._localCacheAssetId as string).trim()) ||
    (typeof settings._assetId === 'string' && (settings._assetId as string).trim()) ||
    (typeof settings._contentAssetId === 'string' &&
      (settings._contentAssetId as string).trim()) ||
    (typeof (node as { _contentAssetId?: string })._contentAssetId === 'string' &&
      ((node as { _contentAssetId?: string })._contentAssetId as string).trim()) ||
    '';
  if (existingAssetId) return undefined;

  // 设法拿到原图 blob：优先 settings._blobUrl，其次 node.content 自身（dataURL / blob:）
  const tryFetchAsBlob = async (url: string): Promise<Blob | null> => {
    if (!url) return null;
    try {
      const r = await fetch(url);
      if (!r.ok) return null;
      const b = await r.blob();
      return b.size > 0 ? b : null;
    } catch {
      return null;
    }
  };

  const blobUrl = typeof settings._blobUrl === 'string' ? settings._blobUrl.trim() : '';
  let blob: Blob | null = null;
  if (blobUrl) blob = await tryFetchAsBlob(blobUrl);

  if (!blob) {
    const content = typeof node.content === 'string' ? node.content.trim() : '';
    if (content && (content.startsWith('data:') || content.startsWith('blob:'))) {
      blob = await tryFetchAsBlob(content);
    } else if (content && contentStore.isContentRef(content)) {
      // content_ref:<id> → 解析出 dataURL 再取 blob
      try {
        await contentStore.init();
        const inner = await contentStore.get(contentStore.extractId(content));
        if (typeof inner === 'string' && inner) {
          blob = await tryFetchAsBlob(inner);
        }
      } catch {
        /* ignore */
      }
    }
  }

  if (!blob) return undefined;

  // 用 `local_` 前缀触发 assetStore.saveBlobAsset 的「桌面拖入」分支：
  // 同步写入 `{cacheRoot}/local/`，Tauri 下 disk-only 跳过 IDB（避免双份磁盘），
  // 浏览器下双写 IDB+磁盘。永远不会丢。
  const newAssetId = `local_${node.id}_${Date.now().toString(36)}`;
  try {
    const saved = await assetStore.saveBlobAsset(
      newAssetId,
      blob,
      `local://input-image/${node.id}`,
      'local'
    );
    if (!saved) return undefined;
  } catch (e) {
    console.warn('[projectLocalAssetResolve] persist input-image blob failed:', node.id, e);
    return undefined;
  }

  settings._localCacheAssetId = newAssetId;
  settings._assetId = newAssetId;
  settings._contentAssetId = newAssetId;
  node.settings = settings;
  return newAssetId;
}

function collectNodeAssetIds(node: CanvasNode): string[] {
  const s = (node.settings || {}) as Record<string, unknown>;
  const mjIds = s._mjAssetIds as string[] | undefined;
  const ids = [
    (node as { _contentAssetId?: string })._contentAssetId,
    s[LOCAL_CACHE_ASSET_SETTING_KEY] as string | undefined,
    s._localCacheAssetId as string | undefined,
    s._contentAssetId as string | undefined,
    s._assetId as string | undefined,
    node.type === 'gen-image' || node.type === 'gen-video' || node.type === 'input-image'
      ? node.id
      : undefined,
    ...(Array.isArray(mjIds) ? mjIds : []),
  ].filter((x): x is string => typeof x === 'string' && x.length > 0);

  const gi = s.generatedImages as Array<{ id?: string }> | undefined;
  if (Array.isArray(gi)) {
    for (const g of gi) {
      if (g?.id) ids.push(g.id);
    }
  }

  return [...new Set(ids)];
}

async function resolveFieldFromAssetIds(
  current: unknown,
  assetIds: string[],
  force = false,
  blobHint?: string
): Promise<string | undefined> {
  if (!force && !mediaUrlNeedsResolve(current)) {
    return typeof current === 'string' ? current : undefined;
  }

  const blobCandidates = [
    blobHint,
    typeof current === 'string' && current.startsWith('blob:') ? current : undefined,
  ].filter((x): x is string => !!x);
  for (const blobUrl of blobCandidates) {
    const fromBlob = await tryBlobUrlToDataUrl(blobUrl);
    if (fromBlob) return fromBlob;
  }

  for (const id of assetIds) {
    const data = await resolveAssetIdToDataUrl(id);
    if (data) return data;
  }
  return typeof current === 'string' && current && !mediaUrlNeedsResolve(current) ? current : undefined;
}

async function processNodeForLocalCacheSave(node: CanvasNode): Promise<void> {
  if (!nodeNeedsLocalCacheResolve(node)) return;
  if (node.type === 'image-wash' && node.settings?.washOriginalAssetId &&
    (mediaUrlNeedsResolve(node.settings?.washOriginalUrl) || isTauriAssetProtocolUrl(String(node.settings?.washOriginalUrl || '')))) {
    const original = await resolveFieldFromAssetIds(node.settings?.washOriginalUrl,
      [String(node.settings?.washOriginalAssetId || '')].filter(Boolean), true);
    if (!original || mediaUrlNeedsResolve(original)) throw new Error('质感增强对比原图不可用，请恢复素材后再保存');
    node.settings = { ...node.settings, washOriginalUrl: original };
  }
  if (node.type === 'image-upscale' && node.settings?.upscaleOriginalAssetId &&
    (mediaUrlNeedsResolve(node.settings?.upscaleOriginalUrl) || isTauriAssetProtocolUrl(String(node.settings?.upscaleOriginalUrl || '')))) {
    const original = await resolveFieldFromAssetIds(node.settings?.upscaleOriginalUrl,
      [String(node.settings?.upscaleOriginalAssetId || '')].filter(Boolean), true);
    if (!original || mediaUrlNeedsResolve(original)) throw new Error('图像放大对比原图不可用，请恢复素材后再保存');
    node.settings = { ...node.settings, upscaleOriginalUrl: original };
  }
  if (isGlobalOssUploadEnabled() && nodeHasOssPersistableMedia(node)) return;

  const newlyPersistedAssetId = await ensureInputImageBlobPersistedToLocalCache(node);
  const settings = { ...(node.settings || {}) } as Record<string, unknown>;
  const assetIds = collectNodeAssetIds(node);
  const blobHint = typeof settings._blobUrl === 'string' ? settings._blobUrl : undefined;

  if (node.type === 'input-image') {
    const mediaType = settings.mediaType as string | undefined;
    if (mediaType !== 'video' && mediaType !== 'audio') {
      const ids = assetIds.length > 0 ? assetIds : [node.id];
      const contentNeedsResolve =
        mediaUrlNeedsResolve(node.content) || contentStore.isContentRef(String(node.content || ''));
      if (contentNeedsResolve) {
        const fromBlob =
          (typeof node.content === 'string' && node.content.startsWith('blob:')
            ? await tryBlobUrlToDataUrl(node.content)
            : null) ||
          (blobHint?.startsWith('blob:') ? await tryBlobUrlToDataUrl(blobHint) : null);
        if (fromBlob) node.content = fromBlob;
      }
      const nextInputContent = await resolveFieldFromAssetIds(node.content, ids, true, blobHint);
      if (nextInputContent && nextInputContent !== node.content) node.content = nextInputContent;
    }
  }

  if (typeof settings._blobUrl === 'string' && settings._blobUrl.startsWith('blob:')) {
    settings._blobUrl = '';
    node.settings = settings;
  }
  if (newlyPersistedAssetId && !assetIds.includes(newlyPersistedAssetId)) assetIds.push(newlyPersistedAssetId);
  if (assetIds.length === 0) return;

  const forceContent =
    node.type === 'input-image' &&
    (mediaUrlNeedsResolve(node.content) || contentStore.isContentRef(String(node.content || '')));

  if (node.type !== 'input-image') {
    const contentStr = typeof node.content === 'string' ? node.content : '';
    if (mediaUrlNeedsResolve(contentStr)) {
      const fromLiveBlob = contentStr.startsWith('blob:') ? await tryBlobUrlToDataUrl(contentStr) : null;
      if (fromLiveBlob) node.content = fromLiveBlob;
      else {
        const nextContent = await resolveFieldFromAssetIds(node.content, assetIds, forceContent, blobHint);
        if (nextContent && nextContent !== node.content) node.content = nextContent;
      }
    }
  }

  const gi = settings.generatedImages as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(gi) && gi.length > 0) {
    let changed = false;
    const nextGi = await Promise.all(
      gi.map(async (img, i) => {
        const imgIds = [
          typeof img.id === 'string' ? img.id : undefined,
          assetIds[i],
          ...assetIds,
        ].filter((x): x is string => typeof x === 'string' && x.length > 0);
        const uniqueIds = [...new Set(imgIds)];
        const out = { ...img };
        for (const key of ['fullUrl', 'url'] as const) {
          const v = out[key];
          if (mediaUrlNeedsResolve(v)) {
            const liveBlob = typeof v === 'string' && v.startsWith('blob:') ? await tryBlobUrlToDataUrl(v) : null;
            const data = liveBlob || (await resolveFieldFromAssetIds(v, uniqueIds, false, blobHint));
            if (data) { out[key] = data; changed = true; }
          }
        }
        const resolvedFull =
          (typeof out.fullUrl === 'string' && out.fullUrl) || (typeof out.url === 'string' && out.url) || '';
        const thumbData = await resolveThumbUrlForProjectSave(
          out.thumbUrl,
          uniqueIds,
          resolvedFull,
          isVideoGenNode(node),
          blobHint
        );
        if (thumbData && thumbData !== out.thumbUrl) {
          out.thumbUrl = thumbData;
          changed = true;
        } else if (
          isVideoGenNode(node) &&
          !thumbData &&
          mediaUrlNeedsResolve(out.thumbUrl) &&
          resolvedFull &&
          !mediaUrlNeedsResolve(resolvedFull) &&
          isLikelyImageDisplayUrl(resolvedFull)
        ) {
          out.thumbUrl = resolvedFull;
          changed = true;
        }
        return out;
      })
    );
    if (changed) node.settings = { ...settings, generatedImages: nextGi as unknown as GeneratedImageResult[] };
  }

  const isVideo = isVideoGenNode(node);
  if (isVideo) {
    const ossThumb = settings[OSS_THUMBNAIL_URL_SETTING_KEY];
    if (mediaUrlNeedsResolve(ossThumb)) {
      const preview = await resolveVideoPreviewThumbDataUrl(assetIds);
      if (preview) {
        settings[OSS_THUMBNAIL_URL_SETTING_KEY] = preview;
        node.settings = settings;
      }
    }
  }

  const gvs = settings.generationVersions as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(gvs) && gvs.length > 0) {
    let gvChanged = false;
    const nextGvs = await Promise.all(
      gvs.map(async (ver) => {
        if (!ver || typeof ver !== 'object') return ver;
        const outVer = { ...ver };
        const verIds = collectVersionAssetIds(outVer, assetIds);
        const innerGi = (outVer.generatedImages as Array<Record<string, unknown>> | undefined) || [];
        let innerChanged = false;
        const innerNext = await Promise.all(
          innerGi.map(async (img) => {
            if (!img || typeof img !== 'object') return img;
            const outImg = { ...img };
            const imgIds = [
              typeof outImg.assetId === 'string' ? outImg.assetId : undefined,
              typeof outImg.id === 'string' ? outImg.id : undefined,
              ...verIds,
            ].filter((x): x is string => typeof x === 'string' && x.length > 0);
            const uniqueImgIds = [...new Set(imgIds)];
            const resolvedFull =
              (typeof outImg.fullUrl === 'string' && outImg.fullUrl) ||
              (typeof outImg.url === 'string' && outImg.url) ||
              '';
            for (const key of ['fullUrl', 'url'] as const) {
              const v = outImg[key];
              if (mediaUrlNeedsResolve(v)) {
                const liveBlob = typeof v === 'string' && v.startsWith('blob:') ? await tryBlobUrlToDataUrl(v) : null;
                const data = liveBlob || (await resolveFieldFromAssetIds(v, uniqueImgIds, false, blobHint));
                if (data) {
                  outImg[key] = data;
                  innerChanged = true;
                }
              }
            }
            const fullAfter =
              (typeof outImg.fullUrl === 'string' && outImg.fullUrl) ||
              (typeof outImg.url === 'string' && outImg.url) ||
              resolvedFull;
            const thumbData = await resolveThumbUrlForProjectSave(
              outImg.thumbUrl,
              uniqueImgIds,
              fullAfter,
              isVideo || outVer.mediaType === 'gen-video',
              blobHint
            );
            if (thumbData && thumbData !== outImg.thumbUrl) {
              outImg.thumbUrl = thumbData;
              innerChanged = true;
            }
            return outImg;
          })
        );
        if (innerChanged) {
          outVer.generatedImages = innerNext;
          gvChanged = true;
        }
        const ossThumb = outVer.ossThumbnailUrl;
        if (mediaUrlNeedsResolve(ossThumb)) {
          const preview = await resolveVideoPreviewThumbDataUrl(verIds);
          if (preview) {
            outVer.ossThumbnailUrl = preview;
            gvChanged = true;
          }
        }
        return outVer;
      })
    );
    if (gvChanged) node.settings = { ...(node.settings || {}), generationVersions: nextGvs };
  }

  if (typeof node.selectedPreviewImage === 'string' && mediaUrlNeedsResolve(node.selectedPreviewImage)) {
    const contentStr = typeof node.content === 'string' ? node.content : '';
    if (contentStr && !mediaUrlNeedsResolve(contentStr)) node.selectedPreviewImage = contentStr;
    else {
      const selId =
        (node as { _selectedImageAssetId?: string })._selectedImageAssetId ||
        (settings._selectedImageAssetId as string | undefined);
      const ids = [selId, ...assetIds].filter((x): x is string => typeof x === 'string' && x.length > 0);
      const data = await resolveFieldFromAssetIds(node.selectedPreviewImage, [...new Set(ids)], false, blobHint);
      if (data) node.selectedPreviewImage = data;
    }
  }
}

/**
 * 保存前：将节点中的 content_ref / 失效 blob / 空内容替换为本地缓存原图的 data URL
 */
export async function resolveLocalCacheMediaBeforeProjectSave(
  payload: ProjectPayloadLike,
  onProgress?: (message: string) => void
): Promise<void> {
  saveSessionDataUrlCache.clear();

  const nodes = payload.nodes || [];
  if (nodes.length === 0) return;

  const needLocal = countNodesNeedingLocalCacheResolve(nodes);
  const ossReady = nodes.length - needLocal;
  if (needLocal === 0) {
    onProgress?.(
      isGlobalOssUploadEnabled()
        ? `已使用 OSS 远程链接，跳过本地缓存读取（${nodes.length} 个节点）`
        : `素材已就绪，跳过本地缓存读取（${nodes.length} 个节点）`
    );
    return;
  }
  if (isGlobalOssUploadEnabled() && ossReady > 0) {
    onProgress?.(`正在处理 ${needLocal} 个未上 OSS 的节点（其余 ${ossReady} 个已使用远程链接）…`);
  } else if (isGlobalOssUploadEnabled()) {
    onProgress?.(`正在整理 ${needLocal} 个节点的远程素材链接…`);
  } else {
    onProgress?.(`正在处理 ${needLocal} 个节点的素材（优先内存 blob）...`);
  }

  const CONCURRENCY = 6;
  for (let i = 0; i < nodes.length; i += CONCURRENCY) {
    const batch = nodes.slice(i, i + CONCURRENCY);
    await Promise.all(batch.map((node) => processNodeForLocalCacheSave(node)));
    if (i + CONCURRENCY < nodes.length) await new Promise<void>((r) => setTimeout(r, 0));
  }
}

/** 打开时：从 assetStore / 本地缓存目录读取 blob URL */
export async function tryResolveAssetUrlForProjectOpen(
  assetId: string | undefined | null
): Promise<string | null> {
  if (!assetId || typeof assetId !== 'string') return null;

  const cached = openSessionBlobUrlCache.get(assetId);
  if (cached) return cached.url;

  await ensureOpenResolveReady();

  const pm = parseProjectScopedAssetId(assetId);
  if (pm) {
    try {
      // 优先 convertFileSrc，避免打开项目时整文件读进 JS 堆
      const displayUrl = await getProjectAsset(pm.projectId, pm.assetKey);
      if (displayUrl) {
        registerDisplayUrlAssetId(displayUrl, assetId);
        openSessionBlobUrlCache.set(assetId, {
          url: displayUrl,
          owned: displayUrl.startsWith('blob:'),
        });
        return displayUrl;
      }
    } catch {
      /* ignore */
    }
    try {
      const blob = await getProjectAssetBlob(pm.projectId, pm.assetKey);
      if (blob && blob.size > 0) {
        const url = URL.createObjectURL(blob);
        registerDisplayUrlAssetId(url, assetId);
        openSessionBlobUrlCache.set(assetId, { url, owned: true });
        return url;
      }
    } catch {
      /* ignore */
    }
  }

  try {
    const fromIdb = await assetStore.getAssetUrl(assetId);
    if (fromIdb) {
      if (fromIdb.startsWith('blob:')) registerDisplayUrlAssetId(fromIdb, assetId);
      openSessionBlobUrlCache.set(assetId, { url: fromIdb, owned: false });
      return fromIdb;
    }
  } catch {
    /* ignore */
  }

  try {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    if (localCacheManager.isAvailable()) {
      const url = await localCacheManager.readAssetAsUrl(assetId);
      if (url) {
        if (url.startsWith('blob:')) registerDisplayUrlAssetId(url, assetId);
        openSessionBlobUrlCache.set(assetId, { url, owned: false });
        return url;
      }
    }
  } catch {
    /* ignore */
  }

  return null;
}

function nodeMediaAlreadyDisplayable(node: CanvasNode): boolean {
  if (node.type === 'image-wash' && node.settings?.washOriginalAssetId && mediaUrlNeedsResolve(node.settings?.washOriginalUrl)) return false;
  if (node.type === 'image-upscale' && node.settings?.upscaleOriginalAssetId && mediaUrlNeedsResolve(node.settings?.upscaleOriginalUrl)) return false;
  const content = typeof node.content === 'string' ? node.content : '';
  if (!content || isMediaUnavailablePlaceholderUrl(content) || contentStore.isContentRef(content)) {
    return false;
  }
  if (content.startsWith('blob:') && !isTrustedSessionBlobUrl(content)) {
    return false;
  }
  if (content.startsWith('data:') || content.startsWith('blob:') || isPersistableRemoteMediaUrl(content)) {
    const s = (node.settings || {}) as Record<string, unknown>;
    const gi = s.generatedImages as Array<{ fullUrl?: string; url?: string; thumbUrl?: string }> | undefined;
    if (Array.isArray(gi)) {
      for (const img of gi) {
        if (mediaUrlNeedsResolve(img?.fullUrl) || mediaUrlNeedsResolve(img?.url)) return false;
      }
    }
    if (mediaUrlNeedsResolve(node.selectedPreviewImage)) return false;
    return true;
  }
  return false;
}

async function reviveSingleNodeMediaAfterOpen(node: CanvasNode, projectId: string): Promise<CanvasNode> {
  const omitMedia = (node.settings as Record<string, unknown> | undefined)?._projectOmitMedia === true;
  if (omitMedia) {
    return node;
  }

  if (nodeMediaAlreadyDisplayable(node)) {
    const s = (node.settings || {}) as Record<string, unknown>;
    if (typeof s._blobUrl === 'string' && s._blobUrl.startsWith('blob:') && typeof node.content === 'string' && node.content.startsWith('blob:')) {
      return { ...node, settings: { ...s, _blobUrl: node.content } };
    }
    return node;
  }

  const n: CanvasNode = { ...node, settings: { ...(node.settings || {}) } };
  const s = n.settings as Record<string, unknown>;
  if (n.type === 'image-wash' && s.washOriginalAssetId && mediaUrlNeedsResolve(s.washOriginalUrl)) {
    s.washOriginalUrl = await tryResolveAssetUrlForProjectOpen(String(s.washOriginalAssetId)) || '';
  }
  if (n.type === 'image-upscale' && s.upscaleOriginalAssetId && mediaUrlNeedsResolve(s.upscaleOriginalUrl)) {
    s.upscaleOriginalUrl = await tryResolveAssetUrlForProjectOpen(String(s.upscaleOriginalAssetId)) || '';
  }

  // 跨会话打开旧项目时，settings._blobUrl 是上次进程残留的 blob:tauri://… 已失效。
  // 这里先把字段标记为可清；如果后续还原 content 成功，就指向新 blob URL；否则清空，
  // 避免 resolveInputImageUrlForDownstream 把死链当作首选发给 API（"Blob URL 已失效或无法访问"）。
  const staleBlobUrl =
    typeof s._blobUrl === 'string' && s._blobUrl.startsWith('blob:') ? s._blobUrl : '';

  const content = typeof n.content === 'string' ? n.content : '';
  const contentNeedsRevive =
    !content ||
    content.startsWith('blob:') ||
    contentStore.isContentRef(content) ||
    isMediaUnavailablePlaceholderUrl(content);

  if (contentNeedsRevive) {
    const ids = [
      (n as { _contentAssetId?: string })._contentAssetId,
      s[LOCAL_CACHE_ASSET_SETTING_KEY] as string | undefined,
      s._localCacheAssetId as string | undefined,
      s._contentAssetId as string | undefined,
      s._projectFullAssetKey
        ? projectScopedAssetId(String(s._projectId || projectId), String(s._projectFullAssetKey))
        : undefined,
      s._assetId as string | undefined,
      n.type === 'gen-image' || n.type === 'gen-video' || n.type === 'input-image' ? n.id : undefined,
    ].filter((x): x is string => typeof x === 'string' && x.length > 0);

    for (const id of [...new Set(ids)]) {
      const u = await tryResolveAssetUrlForProjectOpen(id);
      if (u) {
        n.content = u;
        // 输入图片节点：让 resolveInputImageUrlForDownstream 拿到的 _blobUrl
        // 与新 content 同寿命；避免下游 API 命中上一进程的死链 blob:tauri://…
        if (n.type === 'input-image' && u.startsWith('blob:')) {
          s._blobUrl = u;
        }
        break;
      }
    }
  }

  // 没能从任何 assetId 还原出新 blob 时，清掉上次会话残留的 _blobUrl，否则
  // resolveInputImageUrlForDownstream 仍会优先返回这个失效 URL。
  if (staleBlobUrl && s._blobUrl === staleBlobUrl) {
    if (typeof n.content === 'string' && n.content.startsWith('blob:')) {
      s._blobUrl = n.content;
    } else {
      s._blobUrl = '';
    }
  }

  const gi = s.generatedImages as Array<{ id?: string; assetId?: string; thumbUrl?: string; fullUrl?: string; url?: string }> | undefined;
  const isVideo = isVideoGenNode(n);
  if (gi?.length) {
    let changed = false;
    const next = await Promise.all(
      gi.map(async (it, i) => {
        const full = it.fullUrl || it.url || '';
        const thumb = it.thumbUrl || '';
        const projectKeys = s._projectAssetKeys as string[] | undefined;
        const mjAssetIds = s._mjAssetIds as string[] | undefined;
        const id =
          it.assetId ||
          it.id ||
          mjAssetIds?.[i] ||
          (projectKeys?.[i] ? projectScopedAssetId(projectId, projectKeys[i]!) : undefined);
        const needsFull = mediaUrlNeedsResolve(full);
        const needsThumb = mediaUrlNeedsResolve(thumb) || (isVideo && !thumb);
        let nextFull = full;
        let nextThumb = thumb;
        let itemChanged = false;
        if (id && needsFull) {
          const u = await tryResolveAssetUrlForProjectOpen(id);
          if (u) {
            nextFull = u;
            itemChanged = true;
          }
        }
        if (needsThumb) {
          const revivedThumb = await resolveThumbUrlForProjectOpen(thumb, id, isVideo);
          if (revivedThumb && revivedThumb !== thumb) {
            nextThumb = revivedThumb;
            itemChanged = true;
          }
        }
        if (!itemChanged) return it;
        changed = true;
        return {
          ...it,
          fullUrl: needsFull ? nextFull : full,
          url: needsFull ? nextFull : it.url,
          thumbUrl: needsThumb ? nextThumb : thumb,
        };
      })
    );
    if (changed) n.settings = { ...s, generatedImages: next as unknown as GeneratedImageResult[] };
  }

  const gvs = s.generationVersions as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(gvs) && gvs.length > 0) {
    let gvChanged = false;
    const nextGvs = await Promise.all(
      gvs.map(async (ver) => {
        if (!ver || typeof ver !== 'object') return ver;
        const outVer = { ...ver };
        const verIsVideo = isVideo || outVer.mediaType === 'gen-video';
        const verIds = collectVersionAssetIds(outVer, collectNodeAssetIds(n));
        const innerGi = (outVer.generatedImages as Array<Record<string, unknown>> | undefined) || [];
        let innerChanged = false;
        const innerNext = await Promise.all(
          innerGi.map(async (img) => {
            if (!img || typeof img !== 'object') return img;
            const outImg = { ...img };
            const assetId =
              (typeof outImg.assetId === 'string' && outImg.assetId) ||
              (typeof outImg.id === 'string' && outImg.id) ||
              verIds[0];
            const full = (outImg.fullUrl as string | undefined) || (outImg.url as string | undefined) || '';
            const thumb = (outImg.thumbUrl as string | undefined) || '';
            const needsFull = mediaUrlNeedsResolve(full);
            const needsThumb = mediaUrlNeedsResolve(thumb);
            if (assetId && needsFull) {
              const u = await tryResolveAssetUrlForProjectOpen(assetId);
              if (u) {
                outImg.fullUrl = u;
                if (typeof outImg.url === 'string' && mediaUrlNeedsResolve(outImg.url)) outImg.url = u;
                innerChanged = true;
              }
            }
            if (needsThumb || (verIsVideo && !thumb)) {
              const revivedThumb = await resolveThumbUrlForProjectOpen(thumb, assetId, verIsVideo);
              if (revivedThumb && revivedThumb !== thumb) {
                outImg.thumbUrl = revivedThumb;
                innerChanged = true;
              }
            }
            return outImg;
          })
        );
        if (innerChanged) {
          outVer.generatedImages = innerNext;
          gvChanged = true;
        }
        if (mediaUrlNeedsResolve(outVer.ossThumbnailUrl)) {
          const preview = await resolveThumbUrlForProjectOpen('', verIds[0], verIsVideo);
          if (preview) {
            outVer.ossThumbnailUrl = preview;
            gvChanged = true;
          }
        }
        if (
          verIsVideo &&
          typeof outVer.content === 'string' &&
          mediaUrlNeedsResolve(outVer.content) &&
          isLikelyImageDisplayUrl(outVer.content)
        ) {
          const playback =
            (innerNext[0] as { fullUrl?: string } | undefined)?.fullUrl ||
            (await tryResolveAssetUrlForProjectOpen(verIds[0]));
          if (playback && !isLikelyImageDisplayUrl(playback)) {
            outVer.content = playback;
            gvChanged = true;
          }
        }
        return outVer;
      })
    );
    if (gvChanged) n.settings = { ...s, generationVersions: nextGvs };
  }

  if (Array.isArray(n.previewMjImages)) {
    const mjIds = (n as { _previewMjAssetIds?: string[] })._previewMjAssetIds;
    let mjChanged = false;
    const nextMj = await Promise.all(
      n.previewMjImages.map(async (u, i) => {
        if (!mediaUrlNeedsResolve(u)) return u;
        const id = mjIds?.[i] || `${n.id}_mj_${i}`;
        const resolved = await tryResolveAssetUrlForProjectOpen(id);
        if (resolved) {
          mjChanged = true;
          return resolved;
        }
        return u;
      })
    );
    if (mjChanged) n.previewMjImages = nextMj;
  }

  return n;
}

/** 打开项目时是否仍需从 IDB / 本地缓存恢复节点媒体（纯 OSS HTTPS 项目可跳过） */
export function projectNodesNeedMediaReviveAfterOpen(nodes: CanvasNode[]): boolean {
  for (const n of nodes) {
    if ((n.settings as Record<string, unknown> | undefined)?._projectOmitMedia === true) continue;
    if (!nodeMediaAlreadyDisplayable(n)) return true;
  }
  return false;
}

function syncInputImageStaleBlobUrlOnOpen(node: CanvasNode): CanvasNode {
  if (node.type !== 'input-image') return node;
  const s = (node.settings || {}) as Record<string, unknown>;
  if (
    typeof s._blobUrl === 'string' &&
    s._blobUrl.startsWith('blob:') &&
    typeof node.content === 'string' &&
    node.content.startsWith('blob:')
  ) {
    return { ...node, settings: { ...s, _blobUrl: node.content } };
  }
  return node;
}

/** 打开项目后：恢复仍为空 / content_ref / 失效 blob 的节点媒体 */
export async function reviveProjectNodesMediaAfterOpen(
  nodes: CanvasNode[],
  projectId: string,
  options?: { preserveOpenCache?: boolean }
): Promise<CanvasNode[]> {
  if (!options?.preserveOpenCache) clearProjectOpenMediaResolveCache();

  // 【OSS URL 项目快速路径】节点 content 已是可展示的 HTTPS，无需 init assetStore / 本地缓存
  if (!projectNodesNeedMediaReviveAfterOpen(nodes)) {
    return nodes.map(syncInputImageStaleBlobUrlOnOpen);
  }

  await ensureOpenResolveReady();
  // 【优化】限流并发：每次最多 8 个节点同时恢复，避免瞬间 100+ IPC 打爆 Tauri IPC 队列
  // 全部并发会导致打开完成后主线程仍在消化残余异步任务，造成拖动第一帧卡顿
  const CONCURRENCY = 8;
  const results: CanvasNode[] = new Array(nodes.length);
  for (let i = 0; i < nodes.length; i += CONCURRENCY) {
    const batch = nodes.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(
      batch.map((n) => reviveSingleNodeMediaAfterOpen(n, projectId))
    );
    for (let j = 0; j < batchResults.length; j++) {
      results[i + j] = batchResults[j]!;
    }
    // 每批后让出主线程，避免 IPC 积压
    if (i + CONCURRENCY < nodes.length) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  return results;
}

type DirectExtractTarget = {
  parent: Record<string, unknown> | unknown[];
  key: string | number;
  nodeId: string;
  fieldPath: string;
  assetIds: string[];
  blobHint?: string;
  current: unknown;
};

type ReusableProjectAsset = {
  assetKey: string;
  sourceSignature: string;
};

/**
 * 当前应用会话内的项目素材复用索引。只保存轻量字符串，不持有 Blob/dataURL。
 * 覆盖保存同一项目时，稳定 assetId 对应的素材可直接复用已有 project asset。
 */
const reusableProjectAssets = new Map<string, ReusableProjectAsset>();
const sourceSignatureHashCache = new Map<string, string>();

function directTargetCacheKey(projectId: string, target: DirectExtractTarget): string {
  return `${projectId}\u0000${target.nodeId}\u0000${target.fieldPath}`;
}

function directTargetSourceSignature(target: DirectExtractTarget): string {
  const ids = [...new Set(target.assetIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (ids.length > 0) return `asset:${ids.join('|')}`;
  const current = typeof target.current === 'string' ? target.current : '';
  if (current.startsWith('content_ref:')) return `content:${current.slice('content_ref:'.length)}`;
  // blob URL 只在当前页面会话有效；同一 URL 未变化时可安全复用本次会话已写素材。
  if (current.startsWith('blob:')) return `blob:${current}`;
  return '';
}

export function clearProjectIncrementalSaveCache(projectId?: string): void {
  if (!projectId) {
    reusableProjectAssets.clear();
    sourceSignatureHashCache.clear();
    return;
  }
  const prefix = `${projectId}\u0000`;
  for (const key of reusableProjectAssets.keys()) {
    if (key.startsWith(prefix)) reusableProjectAssets.delete(key);
  }
}

function isDisplayOnlyThumbnailField(fieldPath: string): boolean {
  return /(^|\.)thumbUrl$/.test(fieldPath) ||
    /(^|\.)ossThumbnailUrl$/.test(fieldPath) ||
    /(^|\.)previewMjImages\[\d+\]$/.test(fieldPath);
}

function collectDirectExtractTargets(node: CanvasNode, out: DirectExtractTarget[]): void {
  const nodeId = node.id;
  const settings = (node.settings || {}) as Record<string, unknown>;
  const assetIds = collectNodeAssetIds(node);
  const blobHint = typeof settings._blobUrl === 'string' ? settings._blobUrl : undefined;
  const isInputImage = node.type === 'input-image';
  const inputMediaType = settings.mediaType as string | undefined;
  const extractInputContent = isInputImage && inputMediaType !== 'video' && inputMediaType !== 'audio';

  const maybePush = (
    current: unknown,
    parent: Record<string, unknown> | unknown[],
    key: string | number,
    fieldPath: string
  ) => {
    if (isProjectAssetRef(current)) return;
    // 项目 assets 只保存原图/主媒体；thumbUrl、ossThumbnailUrl、previewMjImages
    // 都能由对应原图 assetKey 在打开时恢复，禁止把同一图片的 JPG/PNG/WebP 预览重复落盘。
    if (isDisplayOnlyThumbnailField(fieldPath)) return;
    if (isPersistableRemoteMediaUrl(current)) return;
    const str = typeof current === 'string' ? current : '';
    const needs =
      !str ||
      isMediaUnavailablePlaceholderUrl(str) ||
      contentStore.isContentRef(str) ||
      str.startsWith('blob:') ||
      str.startsWith('data:') ||
      (extractInputContent && fieldPath === 'content');
    if (!needs) return;
    out.push({ parent, key, nodeId, fieldPath, assetIds, blobHint, current });
  };

  maybePush(node.content, node as unknown as Record<string, unknown>, 'content', 'content');
  if (node.type === 'image-wash' && settings.washOriginalAssetId && !isProjectAssetRef(settings.washOriginalUrl)) {
    out.push({ parent: settings, key: 'washOriginalUrl', nodeId, fieldPath: 'settings.washOriginalUrl',
      assetIds: [String(settings.washOriginalAssetId)], current: settings.washOriginalUrl });
  }
  if (node.type === 'image-upscale' && settings.upscaleOriginalAssetId && !isProjectAssetRef(settings.upscaleOriginalUrl)) {
    out.push({ parent: settings, key: 'upscaleOriginalUrl', nodeId, fieldPath: 'settings.upscaleOriginalUrl',
      assetIds: [String(settings.upscaleOriginalAssetId)], current: settings.upscaleOriginalUrl });
  }

  const gi = settings.generatedImages as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(gi)) {
    gi.forEach((img, i) => {
      if (img && typeof img === 'object') {
        maybePush(img.fullUrl, img, 'fullUrl', `settings.generatedImages[${i}].fullUrl`);
        maybePush(img.url, img, 'url', `settings.generatedImages[${i}].url`);
        const full = typeof img.fullUrl === 'string' ? img.fullUrl : typeof img.url === 'string' ? img.url : '';
        const thumb = typeof img.thumbUrl === 'string' ? img.thumbUrl : '';
        if (thumb && thumb !== full) {
          maybePush(img.thumbUrl, img, 'thumbUrl', `settings.generatedImages[${i}].thumbUrl`);
        } else if (node.type === 'gen-video' && mediaUrlNeedsResolve(thumb)) {
          maybePush(img.thumbUrl, img, 'thumbUrl', `settings.generatedImages[${i}].thumbUrl`);
        }
      }
    });
  }

  const gvs = settings.generationVersions as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(gvs)) {
    gvs.forEach((ver, vi) => {
      if (!ver || typeof ver !== 'object') return;
      maybePush(
        ver.ossThumbnailUrl,
        ver,
        'ossThumbnailUrl',
        `settings.generationVersions[${vi}].ossThumbnailUrl`
      );
      const inner = ver.generatedImages as Array<Record<string, unknown>> | undefined;
      if (!Array.isArray(inner)) return;
      inner.forEach((img, ii) => {
        if (!img || typeof img !== 'object') return;
        maybePush(img.fullUrl, img, 'fullUrl', `settings.generationVersions[${vi}].generatedImages[${ii}].fullUrl`);
        maybePush(img.url, img, 'url', `settings.generationVersions[${vi}].generatedImages[${ii}].url`);
        const full =
          typeof img.fullUrl === 'string' ? img.fullUrl : typeof img.url === 'string' ? img.url : '';
        const thumb = typeof img.thumbUrl === 'string' ? img.thumbUrl : '';
        if ((thumb && thumb !== full) || ver.mediaType === 'gen-video' || node.type === 'gen-video') {
          maybePush(
            img.thumbUrl,
            img,
            'thumbUrl',
            `settings.generationVersions[${vi}].generatedImages[${ii}].thumbUrl`
          );
        }
      });
    });
  }

  if (typeof settings[OSS_THUMBNAIL_URL_SETTING_KEY] === 'string') {
    maybePush(
      settings[OSS_THUMBNAIL_URL_SETTING_KEY],
      settings,
      OSS_THUMBNAIL_URL_SETTING_KEY,
      `settings.${OSS_THUMBNAIL_URL_SETTING_KEY}`
    );
  }

  if (typeof node.selectedPreviewImage === 'string') {
    const contentStr = typeof node.content === 'string' ? node.content : '';
    if (!contentStr || node.selectedPreviewImage !== contentStr) {
      maybePush(
        node.selectedPreviewImage,
        node as unknown as Record<string, unknown>,
        'selectedPreviewImage',
        'selectedPreviewImage'
      );
    }
  }

  if (Array.isArray(node.previewMjImages)) {
    node.previewMjImages.forEach((u, i) => {
      maybePush(u, node.previewMjImages!, i, `previewMjImages[${i}]`);
    });
  }
}

async function resolveTargetToBlob(target: DirectExtractTarget): Promise<Blob | null> {
  const current = target.current;
  if (typeof current === 'string') {
    if (current.startsWith('blob:')) {
      try {
        const resp = await fetch(current);
        if (resp.ok) {
          const b = await resp.blob();
          if (b.size > 0) return b;
        }
      } catch {
        /* fall through */
      }
    }
    if (current.startsWith('data:')) {
      try {
        const resp = await fetch(current);
        if (resp.ok) {
          const b = await resp.blob();
          if (b.size > 0) return b;
        }
      } catch {
        /* ignore */
      }
    }
    if (contentStore.isContentRef(current)) {
      try {
        await contentStore.init();
        const inner = await contentStore.get(contentStore.extractId(current));
        if (typeof inner === 'string' && inner.startsWith('data:')) {
          const resp = await fetch(inner);
          if (resp.ok) {
            const b = await resp.blob();
            if (b.size > 0) return b;
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  const blobCandidates = [
    target.blobHint,
    typeof current === 'string' && current.startsWith('blob:') ? current : undefined,
  ].filter((x): x is string => !!x);
  for (const blobUrl of blobCandidates) {
    try {
      const resp = await fetch(blobUrl);
      if (resp.ok) {
        const b = await resp.blob();
        if (b.size > 0) return b;
      }
    } catch {
      /* ignore */
    }
  }

  for (const id of target.assetIds) {
    try {
      const blob = await readLocalOriginalAssetBlob(id);
      if (blob && blob.size > 0) return blob;
    } catch {
      /* ignore */
    }
    try {
      await assetStore.init();
      const fromStore = await assetStore.getAssetBlob(id);
      if (fromStore && fromStore.size > 0) return fromStore;
    } catch {
      /* ignore */
    }
  }

  return null;
}

function assignProjectAssetRef(
  parent: Record<string, unknown> | unknown[],
  key: string | number,
  assetKey: string
): void {
  if (Array.isArray(parent) && typeof key === 'number') {
    parent[key] = { [PROJECT_ASSET_REF]: true, key: assetKey };
    return;
  }
  (parent as Record<string, unknown>)[String(key)] = { [PROJECT_ASSET_REF]: true, key: assetKey };
}

/**
 * 保存快路径：本地缓存 / 内存 blob 直接写入 project assets，跳过 base64 往返。
 * 应在 resolveLocalCacheMediaBeforeProjectSave 之前调用。
 */
export async function directExtractLocalCacheMediaToProjectAssets(
  payload: ProjectPayloadLike,
  projectId: string,
  onProgress?: (message: string, completed?: number, total?: number) => void
): Promise<number> {
  if (isGlobalOssUploadEnabled()) return 0;

  const nodes = payload.nodes || [];
  if (nodes.length === 0) return 0;

  const targets: DirectExtractTarget[] = [];
  for (const node of nodes) {
    if (isGlobalOssUploadEnabled() && nodeHasOssPersistableMedia(node)) continue;
    collectDirectExtractTargets(node, targets);
  }
  if (targets.length === 0) return 0;

  onProgress?.(`正在直写 ${targets.length} 个素材到项目目录（跳过 base64）...`, 0, targets.length);

  const usedKeys = new Set<string>();
  const blobHashToKeyTask = new Map<string, Promise<string>>();
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  let extracted = 0;
  let reused = 0;
  const CONCURRENCY = usesPathBasedProjectFs() ? 10 : 6;

  for (let i = 0; i < targets.length; i += CONCURRENCY) {
      const batch = targets.slice(i, i + CONCURRENCY);
      await Promise.all(
        batch.map(async (t) => {
          const cacheKey = directTargetCacheKey(projectId, t);
          const sourceSignature = directTargetSourceSignature(t);
          const reusable = sourceSignature ? reusableProjectAssets.get(cacheKey) : undefined;
          if (reusable && reusable.sourceSignature === sourceSignature) {
            assignProjectAssetRef(t.parent, t.key, reusable.assetKey);
            reused++;
            extracted++;
            return;
          }

          const blob = await resolveTargetToBlob(t);
          if (!blob || blob.size <= 0) return;

          const signatureHashKey = sourceSignature ? `${sourceSignature}\u0000${blob.size}\u0000${blob.type}` : '';
          let hash = signatureHashKey ? sourceSignatureHashCache.get(signatureHashKey) : undefined;
          if (!hash) {
            hash = await sha256Blob(blob);
            if (signatureHashKey) sourceSignatureHashCache.set(signatureHashKey, hash);
          }
          const assetKey = await getOrCreateHashTask(blobHashToKeyTask, hash, async () => {
            const { role, index } = inferAssetRoleFromFieldPath(t.fieldPath);
            const nextKey = buildSemanticProjectAssetKey(t.nodeId, role, index, usedKeys);
            let sourcePath: string | undefined;
            for (const id of t.assetIds) {
              const candidate = await localCacheManager.getAssetSourcePath(id);
              if (candidate) { sourcePath = candidate; break; }
            }
            await saveProjectAssetBlob(projectId, nextKey, blob, sourcePath, hash);
            return nextKey;
          });

          assignProjectAssetRef(t.parent, t.key, assetKey);
          if (sourceSignature) {
            reusableProjectAssets.set(cacheKey, { assetKey, sourceSignature });
          }
          extracted++;

          if (t.fieldPath === 'content' || t.fieldPath.endsWith('.fullUrl')) {
            const node = nodeById.get(t.nodeId);
            if (node) {
              const settings = { ...(node.settings || {}) } as Record<string, unknown>;
              settings._projectId = projectId;
              settings._projectFullAssetKey = assetKey;
              settings._contentAssetId = projectScopedAssetId(projectId, assetKey);
              if (typeof settings._blobUrl === 'string' && settings._blobUrl.startsWith('blob:')) {
                settings._blobUrl = '';
              }
              node.settings = settings;
            }
          }
        })
      );
      const done = Math.min(i + CONCURRENCY, targets.length);
      const reuseSuffix = reused > 0 ? `，复用 ${reused} 个` : '';
      onProgress?.(`正在直写素材 ${done}/${targets.length}${reuseSuffix}...`, done, targets.length);
      if (i + CONCURRENCY < targets.length) {
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }

  return extracted;
}
