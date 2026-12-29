/**
 * 生成历史 OSS 备份与恢复：
 * 复用阿里云 OSS 凭证，独立配置生成历史云端目录（默认 Generation History）。
 * 并在 AI 回传生成完成时，走队列自动后台上传 OSS。
 */

import { join } from '@tauri-apps/api/path';
import { mkdir, readFile, writeFile, stat, remove } from '@tauri-apps/plugin-fs';
import {
  isGlobalOssUploadEnabled,
  loadMediaHostingOssConfig,
  type MediaHostingOssConfig,
} from './mediaHostingOss';
import {
  assertMediaHostingBackupReady,
  buildMediaHostingPublicUrl,
  mediaHostingDeleteObject,
  mediaHostingGetBytes,
  mediaHostingPutBytes,
} from './mediaHostingBackupStorage';
import { isOssPublicHttpUrl, normalizeOssPublicHttpUrl } from './globalOssMaterial';
import { isPosHostedHttpUrl, posObjectKeyFromPublicUrl } from './posS3';
import { isTauriEnvironment } from './tauriProxy';
import { bytesToBlob } from './tauriBinaryIpc';
import { shareLocalPreviewTask, type SharedLocalPreviewTask } from './sharedLocalPreviewTask';
import type { HistoryItem } from '../types';
import { sortHistoryItemsNewestFirst } from './historySort';
import {
  isSpeechAudioAssetId,
  isSpeechHistoryAudioItem,
  SPEECH_AUDIO_OSS_ROOT,
} from './speechAudioStorage';

export const HISTORY_OSS_BACKUP_STORAGE_KEY = 'qiaodoumayi_history_oss_backup';
export const HISTORY_OSS_BACKUP_CHANGED_EVENT = 'qiaodoumayi-history-oss-backup-changed';
export const HISTORY_OSS_RESTORED_EVENT = 'qiaodoumayi-history-restored';

/** 生成历史默认 OSS 云端子文件夹名 */
export const DEFAULT_HISTORY_OSS_FOLDER_NAME = 'Generation History';

export type HistoryOssBackupSettings = {
  /** 是否启用生成历史 OSS 备份 */
  enabled: boolean;
  /** OSS 上的文件夹名，默认 Generation History */
  folderName: string;
};

/** 备份/下载进度结构 */
export type HistoryOssProgress = {
  percent: number;
  message: string;
};

export type HistoryOssProgressCallback = (p: HistoryOssProgress) => void;

function getDefaultSettings(): HistoryOssBackupSettings {
  return {
    enabled: false,
    folderName: DEFAULT_HISTORY_OSS_FOLDER_NAME,
  };
}

export function loadHistoryOssBackupSettings(): HistoryOssBackupSettings {
  try {
    const raw = localStorage.getItem(HISTORY_OSS_BACKUP_STORAGE_KEY);
    if (!raw) return getDefaultSettings();
    const p = JSON.parse(raw) as Partial<HistoryOssBackupSettings>;
    return {
      enabled: Boolean(p.enabled),
      folderName: String(p.folderName ?? DEFAULT_HISTORY_OSS_FOLDER_NAME).trim() || DEFAULT_HISTORY_OSS_FOLDER_NAME,
    };
  } catch {
    return getDefaultSettings();
  }
}

export function saveHistoryOssBackupSettings(next: HistoryOssBackupSettings): void {
  const normalized: HistoryOssBackupSettings = {
    enabled: Boolean(next.enabled),
    folderName: String(next.folderName ?? DEFAULT_HISTORY_OSS_FOLDER_NAME).trim() || DEFAULT_HISTORY_OSS_FOLDER_NAME,
  };
  localStorage.setItem(HISTORY_OSS_BACKUP_STORAGE_KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent(HISTORY_OSS_BACKUP_CHANGED_EVENT));
}

// ----------------------------------------------------
// 辅助函数
// ----------------------------------------------------

export function formatHistoryOssInvokeError(e: unknown): string {
  if (typeof e === 'string' && e.trim()) return e;
  if (e && typeof e === 'object') {
    const msg = (e as { message?: string }).message;
    if (msg && String(msg).trim()) return String(msg);
  }
  return String(e ?? '').trim() || '操作云端失败';
}

export function assertHistoryOssCredentialsReady(): MediaHostingOssConfig {
  return assertMediaHostingBackupReady();
}

/** 计算任意 assetId 在 OSS 上的路径名 */
export function getHistoryOssObjectKey(folderName: string, assetId: string, itemType: string): string {
  if (isSpeechAudioAssetId(assetId)) {
    return `${SPEECH_AUDIO_OSS_ROOT}/${assetId}`.replace(/\/+/g, '/');
  }
  const root = (folderName || DEFAULT_HISTORY_OSS_FOLDER_NAME).trim().replace(/^\/+/, '').replace(/\/+$/, '');
  let subDir = 'images';
  if (assetId.startsWith('preview_') || assetId.startsWith('thumb_') || assetId.includes('_thumbnail')) {
    subDir = 'thumbnails';
  } else if (itemType === 'video') {
    subDir = 'videos';
  } else if (itemType === 'audio') {
    subDir = 'audio';
  }
  return `${root}/${subDir}/${assetId}`.replace(/\/+/g, '/');
}

/**
 * 是否为「生成历史备份目录」下的公网 URL（默认 `Generation History/...`）。
 * 全局 OSS URL-only 条目的实体在 `canvas-materials/`，此路径多为按 assetId 推演的假链（未上传必 404）。
 */
export function isHistoryBackupFolderOssUrl(
  url: string | null | undefined,
  folderName?: string
): boolean {
  const raw = String(url || '').trim();
  if (!raw) return false;
  const folder = (
    folderName ||
    loadHistoryOssBackupSettings().folderName ||
    DEFAULT_HISTORY_OSS_FOLDER_NAME
  )
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (!folder) return false;
  let path = raw;
  try {
    path = decodeURIComponent(new URL(raw).pathname);
  } catch {
    try {
      path = decodeURIComponent(raw);
    } catch {
      /* keep raw */
    }
  }
  const needle = `/${folder}/`;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return (
    normalizedPath.includes(needle) ||
    normalizedPath.startsWith(`${folder}/`) ||
    normalizedPath === `/${folder}` ||
    normalizedPath.endsWith(`/${folder}`)
  );
}

export function buildHistoryManifestObjectKey(folderName: string): string {
  const root = (folderName || DEFAULT_HISTORY_OSS_FOLDER_NAME).trim().replace(/^\/+/, '').replace(/\/+$/, '');
  return `${root}/history_manifest.json`.replace(/\/+/g, '/');
}

/** 已在全局 OSS 展示的历史项：专用备份目录无需再传物理文件 */
export function isHistoryItemAlreadyBackedByGlobalOss(item: HistoryItem): boolean {
  if (item._globalOssUrlOnly) return true;
  if (!item.ossUploaded) return false;
  for (const u of [
    item._ossRemoteUrl,
    item.originalUrl,
    item.url,
    item._ossThumbnailUrl,
    item.thumbnailUrl,
  ]) {
    if (u && isOssPublicHttpUrl(u)) return true;
  }
  return false;
}

/** 与 Tauri oss_put_object 同规则拼公网 HTTPS */
export function buildHistoryOssPublicUrl(
  cfg: MediaHostingOssConfig,
  objectKey: string,
  mime?: string,
): string {
  return buildMediaHostingPublicUrl(cfg, objectKey, mime);
}

/** 主资源 assetId（与 uploadSingleHistoryItemAssets 一致，含 Vidu 后缀规则） */
export function resolveHistoryMainAssetId(item: HistoryItem): string {
  const isViduVideo =
    item.type === 'video' &&
    item.url &&
    (item.url.includes('prod-ss-vidu') ||
      item.url.includes('prod-sa-vidu') ||
      (item.url.includes('amazonaws') && item.url.includes('vidu')));
  if (isViduVideo) {
    const tail = (item.url!.split('/').pop() || item.url!)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 36);
    return `${item.id}_vidu_${tail || Date.now()}`;
  }
  return item._assetId || item.id;
}

/** 按备份路径约定推导 OSS 公网 URL（元数据仍为 fal.media 时兜底） */
export function deriveHistoryItemOssUrls(
  item: HistoryItem,
  folderName?: string
): { remoteUrl: string | null; thumbnailUrl: string | null } {
  // 全局 OSS URL-only：文件在 canvas-materials/，不会实际上传到 Generation History/。
  // 按 assetId 推演必 404，禁止给灯箱 / 参考图当原图。
  if (item._globalOssUrlOnly) {
    return { remoteUrl: null, thumbnailUrl: null };
  }
  if (!item.ossUploaded) {
    return { remoteUrl: null, thumbnailUrl: null };
  }
  let cfg: MediaHostingOssConfig;
  try {
    cfg = loadMediaHostingOssConfig();
  } catch {
    return { remoteUrl: null, thumbnailUrl: null };
  }
  if (!cfg.bucket?.trim() || !cfg.endpoint?.trim()) {
    return { remoteUrl: null, thumbnailUrl: null };
  }

  const folder = (folderName || loadHistoryOssBackupSettings().folderName).trim();
  const mainAssetId = resolveHistoryMainAssetId(item);
  const remoteKey = getHistoryOssObjectKey(folder, mainAssetId, item.type);
  const remoteUrl = buildHistoryOssPublicUrl(cfg, remoteKey);
  if (isSpeechHistoryAudioItem(item)) {
    return { remoteUrl, thumbnailUrl: null };
  }

  let thumbnailUrl: string | null = null;
  if (item.type === 'video') {
    thumbnailUrl = buildHistoryOssPublicUrl(
      cfg,
      getHistoryOssObjectKey(folder, `preview_${mainAssetId}`, item.type)
    );
  }

  return { remoteUrl, thumbnailUrl };
}

/** 上传成功或冷启动时补全历史项 OSS 元数据字段 */
export function patchHistoryItemOssUrlFields(
  item: HistoryItem,
  folderName?: string
): Partial<HistoryItem> {
  // 全局 OSS 条目禁止写入 Generation History 推演链（与 deriveHistoryItemOssUrls 门闩一致）
  if (item._globalOssUrlOnly) {
    return {};
  }
  const derived = deriveHistoryItemOssUrls(item, folderName);
  const patch: Partial<HistoryItem> = {};

  if (derived.remoteUrl) {
    if (!isOssPublicHttpUrl(item._ossRemoteUrl)) {
      patch._ossRemoteUrl = derived.remoteUrl;
    }
    if (!isOssPublicHttpUrl(item.originalUrl)) {
      patch.originalUrl = derived.remoteUrl;
    }
  }
  if (item.type === 'video' && derived.thumbnailUrl) {
    if (!isOssPublicHttpUrl(item._ossThumbnailUrl)) {
      patch._ossThumbnailUrl = derived.thumbnailUrl;
    }
    if (!isOssPublicHttpUrl(item.thumbnailUrl)) {
      patch.thumbnailUrl = derived.thumbnailUrl;
    }
  }
  return patch;
}

function sortHistoryByTimeDesc(items: HistoryItem[]): HistoryItem[] {
  return sortHistoryItemsNewestFirst(items);
}

/** 合并上传 history_manifest.json（本地 + 云端旧清单，去墓碑） */
export async function uploadHistoryManifest(localHistory: HistoryItem[]): Promise<void> {
  const cfg = assertHistoryOssCredentialsReady();
  const settings = loadHistoryOssBackupSettings();
  const manifestKey = buildHistoryManifestObjectKey(settings.folderName);
  const { filterDeletedHistoryItems, mergeHistoryItemSnapshots } = await import('./historyPersistence');

  let cloudHistory: HistoryItem[] = [];
  try {
    const bytes = await mediaHostingGetBytes(manifestKey, cfg);
    cloudHistory = JSON.parse(new TextDecoder().decode(bytes)) as HistoryItem[];
    if (!Array.isArray(cloudHistory)) cloudHistory = [];
  } catch {
    cloudHistory = [];
  }

  const map = new Map<string, HistoryItem>();
  for (const h of cloudHistory) map.set(String(h.id), h);
  for (const h of localHistory) {
    const id = String(h.id);
    const cloudItem = map.get(id);
    map.set(id, cloudItem ? mergeHistoryItemSnapshots(h, cloudItem) : h);
  }

  const merged = filterDeletedHistoryItems(sortHistoryByTimeDesc([...map.values()]));
  const bytes = new TextEncoder().encode(JSON.stringify(merged, null, 2));
  await mediaHostingPutBytes(manifestKey, bytes, 'application/json', cfg);
}

/** 从云端 history_manifest.json 批量移除 ID（清空/批量删） */
export async function removeHistoryItemsFromOssManifest(ids: Iterable<string>): Promise<void> {
  const settings = loadHistoryOssBackupSettings();
  if (!settings.enabled) return;
  const idSet = new Set([...ids].map(String).filter(Boolean));
  if (idSet.size === 0) return;

  try {
    const cfg = assertHistoryOssCredentialsReady();
    const manifestKey = buildHistoryManifestObjectKey(settings.folderName);
    let cloudHistory: HistoryItem[] = [];
    try {
      const bytes = await mediaHostingGetBytes(manifestKey, cfg);
      cloudHistory = JSON.parse(new TextDecoder().decode(bytes)) as HistoryItem[];
      if (!Array.isArray(cloudHistory)) cloudHistory = [];
    } catch {
      return;
    }
    const filtered = cloudHistory.filter((h) => !idSet.has(String(h.id)));
    if (filtered.length === cloudHistory.length) return;
    const out = new TextEncoder().encode(JSON.stringify(filtered, null, 2));
    await mediaHostingPutBytes(manifestKey, out, 'application/json', cfg);
  } catch (err) {
    console.warn('[historyOssBackup] removeHistoryItemsFromOssManifest failed:', err);
  }
}

function ossHttpsUrlToObjectKey(url: string, cfg: MediaHostingOssConfig): string | null {
  try {
    const normalized = normalizeOssPublicHttpUrl(url) || url;
    // POS 是路径式 https://endpoint/bucket/key。整段 pathname 会把桶名当成对象键，删除打到不存在的路径。
    if (isPosHostedHttpUrl(normalized)) {
      const bucket = String(cfg.bucket || '').trim();
      return bucket ? posObjectKeyFromPublicUrl(normalized, bucket) : null;
    }
    const parsed = new URL(normalized);
    const path = parsed.pathname.replace(/^\//, '');
    return path ? decodeURIComponent(path) : null;
  } catch {
    return null;
  }
}

/** 删除历史项在全局素材 bucket 中的 OSS 对象（仍被本地画布引用时跳过，核对失败时保守中止） */
export async function deleteGlobalOssUrlsForHistoryItem(item: HistoryItem): Promise<void> {
  const cfg = loadMediaHostingOssConfig();
  if (!cfg.bucket?.trim() || !cfg.endpoint?.trim() || !cfg.accessKeyId?.trim() || !cfg.accessKeySecret?.trim()) {
    return;
  }
  const { collectHistoryItemUrls } = await import('./historyPersistence');
  const urls = collectHistoryItemUrls(item).filter((u) => isOssPublicHttpUrl(u));
  const keys = new Set<string>();
  for (const u of urls) {
    const key = ossHttpsUrlToObjectKey(u, cfg);
    if (key) keys.add(key);
  }
  if (keys.size === 0) return;

  let referencedKeys: Set<string>;
  try {
    const { collectReferencedOwnedOssKeysAcrossProjects } = await import('./projectCloudMediaCleanup');
    referencedKeys = await collectReferencedOwnedOssKeysAcrossProjects(keys, cfg);
  } catch (err) {
    console.warn('[historyOssBackup] 无法完整核对画布引用，已中止删除全局云端素材以防误删:', err);
    return;
  }

  for (const key of keys) {
    if (referencedKeys.has(key)) {
      console.info('[historyOssBackup] 跳过删除仍被画布引用的云端素材:', key);
      continue;
    }
    try {
      await mediaHostingDeleteObject(key, cfg);
    } catch (err) {
      console.warn('[historyOssBackup] deleteGlobalOssUrlsForHistoryItem failed:', key, err);
    }
  }
}

/** OSS 对象不存在（旧备份未上传 preview 封面等） */
export function isHistoryOssNotFoundError(e: unknown): boolean {
  const msg = formatHistoryOssInvokeError(e);
  return /404|NoSuchKey|not found|不存在/i.test(msg);
}

/** 本会话内已确认不存在的 OSS 键，避免打开历史列表时重复 404 请求与刷屏 */
const historyOssKnownMissingKeys = new Set<string>();
/** URL 级缺失缓存（不依赖 bucket 配置，防 host/bucket 不一致时写不进去） */
const historyOssKnownMissingPublicUrls = new Set<string>();
const historyOssClearedUploadedItemIds = new Set<string>();

/** 【H2】missing 缓存 TTL：一次瞬时 404（CDN 未生效/代理误报）不得永久毒化 URL，到期自动允许重试 */
const OSS_MISSING_URL_TTL_MS = 5 * 60 * 1000;
/** 【H2】missing 缓存容量上限：超限按插入顺序（Map/Set 迭代序）剔除最旧，防长会话无界膨胀 */
const MAX_MISSING_URL_ENTRIES = 2000;
/** url → markedAt 时间戳 */
const historyOssMissingUrlsAt = new Map<string, number>();
const historyOssMissingKeysAt = new Map<string, number>();

function isMissingEntryFresh(markedAt: number | undefined): boolean {
    return typeof markedAt === 'number' && Date.now() - markedAt < OSS_MISSING_URL_TTL_MS;
}

function touchMissingEntry(map: Map<string, number>, key: string, set: Set<string>): void {
    map.set(key, Date.now());
    set.add(key);
    // FIFO 上限：Map 迭代保持插入序，超限剔除最早一项
    while (map.size > MAX_MISSING_URL_ENTRIES) {
        const oldest = map.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        map.delete(oldest);
        set.delete(oldest);
    }
}

export function isHistoryOssObjectKnownMissing(objectKey: string): boolean {
    if (!historyOssKnownMissingKeys.has(objectKey)) return false;
    if (!isMissingEntryFresh(historyOssMissingKeysAt.get(objectKey))) {
        historyOssKnownMissingKeys.delete(objectKey);
        historyOssMissingKeysAt.delete(objectKey);
        return false;
    }
    return true;
}

function markHistoryOssObjectMissing(objectKey: string): void {
    if (!objectKey) return;
    touchMissingEntry(historyOssMissingKeysAt, objectKey, historyOssKnownMissingKeys);
}

export function normalizeHistoryOssPublicUrlForCache(url: string): string | null {
  const normalized = normalizeOssPublicHttpUrl(String(url || '').trim()) || String(url || '').trim();
  if (!normalized || !isOssPublicHttpUrl(normalized)) return null;
  return normalized;
}

/** 从任意 *.aliyuncs.com URL 的 pathname 解码 objectKey，不强制 bucket 前缀匹配 */
export function ossObjectKeyLooseFromPublicUrl(url: string): string | null {
  try {
    const normalized = normalizeHistoryOssPublicUrlForCache(url);
    if (!normalized) return null;
    const parsed = new URL(normalized);
    if (!/aliyuncs\.com/i.test(parsed.hostname)) return null;
    const path = parsed.pathname.replace(/^\//, '');
    return path ? decodeURIComponent(path) : null;
  } catch {
    return null;
  }
}

/** 严格 bucket 解析失败时 fallback 宽松 pathname 解析 */
export function historyOssObjectKeyFromPublicUrl(url: string): string | null {
  try {
    const cfg = loadMediaHostingOssConfig();
    if (cfg.bucket?.trim()) {
      const key = ossHttpsUrlToObjectKey(url, cfg);
      if (key) return key;
    }
  } catch {
    /* fallback */
  }
  return ossObjectKeyLooseFromPublicUrl(url);
}

export function isHistoryOssPublicUrlKnownMissing(url: string): boolean {
  const normalized = normalizeHistoryOssPublicUrlForCache(url);
  if (normalized && historyOssKnownMissingPublicUrls.has(normalized)) {
    if (isMissingEntryFresh(historyOssMissingUrlsAt.get(normalized))) return true;
    historyOssKnownMissingPublicUrls.delete(normalized);
    historyOssMissingUrlsAt.delete(normalized);
  }
  const key = historyOssObjectKeyFromPublicUrl(url);
  return !!key && isHistoryOssObjectKnownMissing(key);
}

export function markHistoryOssPublicUrlMissing(url: string): void {
  const normalized = normalizeHistoryOssPublicUrlForCache(url);
  if (normalized) {
    touchMissingEntry(historyOssMissingUrlsAt, normalized, historyOssKnownMissingPublicUrls);
  }
  const key = historyOssObjectKeyFromPublicUrl(url);
  if (key) markHistoryOssObjectMissing(key);
}

/** 云端无文件但本地仍标记 ossUploaded 时，清除误标并通知 UI */
async function clearStaleHistoryOssUploadedFlag(itemId: string): Promise<void> {
  if (historyOssClearedUploadedItemIds.has(itemId)) return;
  historyOssClearedUploadedItemIds.add(itemId);
  try {
    let list: HistoryItem[] | null = null;
    const raw = localStorage.getItem('qiaodoumayi_history');
    if (raw) list = JSON.parse(raw) as HistoryItem[];
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    if (!list) list = (await localCacheManager.loadHistory()) || [];
    const idx = list.findIndex((h) => String(h.id) === String(itemId));
    const row = list[idx] as HistoryItem & { ossUploaded?: boolean };
    if (idx < 0 || !row?.ossUploaded) return;
    const next = [...list];
    next[idx] = { ...next[idx], ossUploaded: false };
    const { persistHistoryToStorage } = await import('./historyPersistence');
    await persistHistoryToStorage(next);
    window.dispatchEvent(
      new CustomEvent(HISTORY_OSS_RESTORED_EVENT, {
        detail: { taskId: itemId, ossUploaded: false },
      }),
    );
  } catch {
    /* 静默 */
  }
}

export type FetchHistoryOssBlobOptions = {
  /** 为 true 时 404/NoSuchKey 不打印 warn（预览图可能尚未备份属正常） */
  silentNotFound?: boolean;
};

/**
 * 通过 Tauri 后端拉取 OSS 对象并转为 blob: URL（绕过浏览器对 OSS 直链的 CORS 限制）
 */
export async function fetchHistoryOssObjectAsBlobUrl(
  objectKey: string,
  mimeType: string,
  options?: FetchHistoryOssBlobOptions
): Promise<string | null> {
  if (isHistoryOssObjectKnownMissing(objectKey)) return null;
  try {
    const cfg = assertHistoryOssCredentialsReady();
    const bytes = await mediaHostingGetBytes(objectKey, cfg);
    if (!bytes.length) return null;
    const blob = bytesToBlob(bytes, mimeType || 'application/octet-stream');
    return URL.createObjectURL(blob);
  } catch (e) {
    if (isHistoryOssNotFoundError(e)) {
      markHistoryOssObjectMissing(objectKey);
    } else if (!options?.silentNotFound) {
      console.warn('[historyOssBackup] OSS 冷读转 blob 失败:', objectKey, e);
    }
    return null;
  }
}

/** 阿里云 OSS 公网直链：WebView 中会被 CORS 拦截，不可直接作 img/video src */
export function isAliyunOssHttpsUrlForHistory(url: string | undefined): boolean {
  return !!url && /^https?:\/\//i.test(url) && /aliyuncs\.com/i.test(url);
}

export type HistoryOssColdReadInput = Pick<HistoryItem, 'id' | 'type' | 'url' | '_assetId' | 'ossUploaded'>;

export type HistoryOssColdReadResult = {
  mainUrl?: string;
  posterUrl?: string;
  blobUrls: string[];
};

/**
 * 生成历史 / 批量素材：本地无资源时经 Tauri 拉 OSS → blob:（与 HistoryPanel 冷读一致）
 */
export async function coldReadHistoryItemFromOss(
  item: HistoryOssColdReadInput,
  opts?: {
    localMainUrl?: string | null;
    localPosterUrl?: string | null;
    /** 仅拉封面缩略图，不下载 videos/ 原片（列表展示用） */
    posterOnly?: boolean;
  },
): Promise<HistoryOssColdReadResult> {
  const blobUrls: string[] = [];
  const empty: HistoryOssColdReadResult = { blobUrls };

  if (!item.ossUploaded) return empty;
  if (!isTauriEnvironment()) return empty;

  const localMainUrl = opts?.localMainUrl;
  const localPosterUrl = opts?.localPosterUrl;
  const posterOnly = opts?.posterOnly === true;
  const needMain = posterOnly
    ? false
    : !localMainUrl || isAliyunOssHttpsUrlForHistory(localMainUrl);
  if (!needMain && localPosterUrl && !isAliyunOssHttpsUrlForHistory(localPosterUrl)) {
    return empty;
  }

  const trackBlobUrl = (url: string) => {
    blobUrls.push(url);
    return url;
  };

  const result: HistoryOssColdReadResult = { blobUrls };

  try {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    const { getViduVideoAssetId } = await import('./assetDownloader');
    await localCacheManager.ensureRestored();

    const isViduVideo =
      item.type === 'video' &&
      item.url &&
      (item.url.includes('prod-ss-vidu') ||
        item.url.includes('prod-sa-vidu') ||
        (item.url.includes('amazonaws') && item.url.includes('vidu')));
    const mainAssetId = isViduVideo
      ? getViduVideoAssetId(item.id, item.url!)
      : item._assetId || item.id;
    const settings = loadHistoryOssBackupSettings();

    const hasLocalMain = [item._assetId, mainAssetId, item.id]
      .filter(Boolean)
      .some((id) => localCacheManager.hasAsset(String(id)));
    const hasLocalPreview = localCacheManager.hasThumbnail(mainAssetId, 'preview');
    const isSpeechAudio = isSpeechHistoryAudioItem(item as HistoryItem);
    const needThumb =
      !isSpeechAudio &&
      (!localPosterUrl || isAliyunOssHttpsUrlForHistory(localPosterUrl));

    if (!needMain && !needThumb) return empty;

    const tryResolveVideoPoster = async (): Promise<string | undefined> => {
      if (item.type !== 'video') return undefined;
      if (hasLocalPreview) {
        const thumb = await localCacheManager.readThumbnail(mainAssetId, 'preview');
        if (thumb) return thumb;
      }
      const previewId = `preview_${mainAssetId}`;
      const mimeCandidates = ['image/webp', 'image/jpeg', 'image/png'] as const;
      for (const mime of mimeCandidates) {
        const thumbKey = getHistoryOssObjectKey(settings.folderName, previewId, item.type);
        const thumbBlob = await fetchHistoryOssObjectAsBlobUrl(thumbKey, mime, {
          silentNotFound: true,
        });
        if (thumbBlob) return trackBlobUrl(thumbBlob);
      }
      return undefined;
    };

    if (needThumb && item.type === 'video') {
      const poster = await tryResolveVideoPoster();
      if (poster) result.posterUrl = poster;
    }

    if (result.posterUrl && (posterOnly || !needMain)) {
      return result;
    }

    if (needMain) {
      if (hasLocalMain) {
        const { assetStore } = await import('./assetStore');
        for (const id of [item._assetId, mainAssetId, item.id].filter(Boolean) as string[]) {
          let u = await localCacheManager.readAssetAsUrl(id);
          if (!u) u = await assetStore.getAssetUrl(id);
          if (u && !isAliyunOssHttpsUrlForHistory(u)) {
            result.mainUrl = u;
            break;
          }
        }
      } else {
        const mainKey = getHistoryOssObjectKey(settings.folderName, mainAssetId, item.type);
        const mime =
          item.type === 'video'
            ? 'video/mp4'
            : item.type === 'audio'
              ? 'audio/mpeg'
              : 'image/png';
        const blobUrl = await fetchHistoryOssObjectAsBlobUrl(mainKey, mime, {
          silentNotFound: true,
        });
        if (blobUrl) {
          result.mainUrl = trackBlobUrl(blobUrl);
          if (item.type === 'video' && !result.posterUrl && !hasLocalPreview) {
            try {
              const { captureVideoPosterDataUrl } = await import('./image');
              const posterDataUrl = await captureVideoPosterDataUrl(blobUrl);
              if (posterDataUrl) result.posterUrl = posterDataUrl;
            } catch {
              /* 抽帧失败仍可用 video 首帧显示 */
            }
          }
        } else if (isHistoryOssObjectKnownMissing(mainKey)) {
          void clearStaleHistoryOssUploadedFlag(item.id);
        }
      }
    }

    if (needThumb && !result.posterUrl && hasLocalPreview) {
      const thumb = await localCacheManager.readThumbnail(mainAssetId, 'preview');
      if (thumb) result.posterUrl = thumb;
    } else if (needThumb && !result.posterUrl && item.type !== 'video') {
      const thumbKey = getHistoryOssObjectKey(
        settings.folderName,
        `preview_${mainAssetId}`,
        item.type,
      );
      const thumbBlob = await fetchHistoryOssObjectAsBlobUrl(thumbKey, 'image/jpeg', {
        silentNotFound: true,
      });
      if (thumbBlob) result.posterUrl = trackBlobUrl(thumbBlob);
    } else if (needThumb && !result.posterUrl && item.type === 'video') {
      const poster = await tryResolveVideoPoster();
      if (poster) result.posterUrl = poster;
    }
  } catch (e) {
    if (!isHistoryOssNotFoundError(e)) {
      console.warn('[historyOssBackup] OSS 冷读失败:', item.id, e);
    }
  }

  return result;
}

/** 是否已有本地磁盘 / assetStore 缓存（不含 OSS 冷读 blob） */
export async function checkHistoryItemLocallyCached(
  item: Pick<HistoryItem, 'id' | '_assetId'>,
  extra?: { mjAssetIds?: string[]; audioAssetId?: string; hasResolvedFromStore?: boolean },
): Promise<boolean> {
  if (extra?.hasResolvedFromStore) return true;
  try {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    if (!localCacheManager.isAvailable()) return false;
    const allIds = [item._assetId, item.id, ...(extra?.mjAssetIds || []), extra?.audioAssetId].filter(
      Boolean,
    ) as string[];
    return allIds.some((id) => localCacheManager.hasAsset(id));
  } catch {
    return !!extra?.hasResolvedFromStore;
  }
}

// ----------------------------------------------------
// 后台自动同步上传队列机制
// ----------------------------------------------------

const uploadQueue = new Set<string>(); // 待上传任务的 taskId
let isQueueProcessing = false;
let queueStatusCallback: ((pendingCount: number, activeTaskId?: string) => void) | null = null;

export function registerHistoryQueueCallback(cb: (pendingCount: number, activeTaskId?: string) => void): () => void {
  queueStatusCallback = cb;
  // 立即触发一次状态
  cb(uploadQueue.size, Array.from(uploadQueue)[0]);
  return () => {
    if (queueStatusCallback === cb) queueStatusCallback = null;
  };
}

/** 从本地资源缓存目录或 IndexedDB 读取历史资产（视频大文件可能仅落在 assetStore） */
async function readHistoryAssetForOss(
  assetId: string
): Promise<{ blob: Blob; mimeType: string } | null> {
  const { localCacheManager } = await import('../hooks/useCacheDirectory');
  await localCacheManager.ensureRestored();
  if (localCacheManager.hasAsset(assetId)) {
    const fromDisk = await localCacheManager.readAsset(assetId);
    if (fromDisk?.blob) return fromDisk;
  }
  const { assetStore } = await import('./assetStore');
  const record = await assetStore.getAssetRecord(assetId);
  if (record?.blob) {
    return { blob: record.blob, mimeType: record.mimeType || 'application/octet-stream' };
  }
  return null;
}

/** 历史资产是否已落盘（目录或 IndexedDB 任一即可） */
async function isHistoryAssetReady(assetId: string): Promise<boolean> {
  const { localCacheManager } = await import('../hooks/useCacheDirectory');
  await localCacheManager.ensureRestored();
  if (localCacheManager.hasAsset(assetId)) return true;
  const { assetStore } = await import('./assetStore');
  const record = await assetStore.getAssetRecord(assetId);
  return Boolean(record?.blob && record.blob.size > 0);
}

function defaultMimeForHistoryItem(itemType: string, isThumb: boolean): string {
  if (isThumb) return 'image/jpeg';
  if (itemType === 'video') return 'video/mp4';
  if (itemType === 'audio') return 'audio/mpeg';
  return 'image/png';
}

/**
 * 视频/音频生成完成后调度 OSS 上传：等待本地缓存就绪再入队，避免图片缩略图流程未覆盖的视频项
 * @param taskId 生成历史项 id
 * @param preferredAssetIds 优先等待的资产 id（如 Vidu 的 taskId_vidu_xxx）
 */
export function scheduleHistoryOssAutoUpload(taskId: string, preferredAssetIds?: string[]): void {
  const settings = loadHistoryOssBackupSettings();
  if (!settings.enabled || !isGlobalOssUploadEnabled()) return;

  const waitIds = [...new Set([...(preferredAssetIds || []).filter(Boolean), taskId])];

  void (async () => {
    const maxWaitMs = 15 * 60 * 1000;
    const pollMs = 2500;
    const started = Date.now();

    while (Date.now() - started < maxWaitMs) {
      const readyStates = await Promise.all(waitIds.map((id) => isHistoryAssetReady(id)));
      if (readyStates.some(Boolean)) {
        console.log('[historyOssBackup] 资源已就绪，开始云端备份:', taskId, waitIds);
        triggerHistoryOssAutoUpload(taskId);
        return;
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }

    console.warn('[historyOssBackup] 等待本地视频缓存超时，仍尝试云端备份:', taskId);
    triggerHistoryOssAutoUpload(taskId);
  })();
}

/** 触发单个任务的后台上传（AI 生成回传完成后调用） */
export function triggerHistoryOssAutoUpload(taskId: string): void {
  const settings = loadHistoryOssBackupSettings();
  if (!settings.enabled || !isGlobalOssUploadEnabled()) return;

  uploadQueue.add(taskId);
  console.log('[historyOssBackup] 后台自动上传队列新增任务:', taskId, '目前排队中数量:', uploadQueue.size);
  
  if (queueStatusCallback) {
    queueStatusCallback(uploadQueue.size, taskId);
  }

  // 触发后台处理
  void processHistoryOssUploadQueue();
}

/** 队列后台处理器 */
async function processHistoryOssUploadQueue(): Promise<void> {
  if (isQueueProcessing) return;
  isQueueProcessing = true;

  try {
    const cfg = assertHistoryOssCredentialsReady();
    const settings = loadHistoryOssBackupSettings();
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.ensureRestored();

    while (uploadQueue.size > 0) {
      const taskId = Array.from(uploadQueue)[0];
      if (!taskId) break;

      console.log('[historyOssBackup] 队列开始自动上传任务:', taskId);
      if (queueStatusCallback) {
        queueStatusCallback(uploadQueue.size, taskId);
      }

      try {
        // 首选极速无文件锁的 localStorage，次选 loadHistory
        let localHistory: HistoryItem[] | null = null;
        try {
          const raw = localStorage.getItem('qiaodoumayi_history');
          if (raw) {
            localHistory = JSON.parse(raw) as HistoryItem[];
            console.log('[historyOssBackup] 成功从 localStorage 读取历史元数据, 总数:', localHistory.length);
          }
        } catch (e) {
          console.warn('[historyOssBackup] 尝试从 localStorage 加载失败, 降级至 loadHistory:', e);
        }

        if (!localHistory) {
          console.log('[historyOssBackup] 正在从本地 history.json 加载历史元数据...');
          localHistory = await localCacheManager.loadHistory();
          console.log('[historyOssBackup] 成功从本地 history.json 加载历史元数据, 总数:', localHistory?.length);
        }

        if (localHistory) {
          const item = localHistory.find(h => String(h.id) === String(taskId));
          if (item) {
            console.log('[historyOssBackup] 找到匹配历史记录项:', item.id, '模型:', item.modelName, '类型:', item.type);
            let uploadedOk = false;
            try {
              await uploadSingleHistoryItemAssets(cfg, settings.folderName, item);
              uploadedOk = true;
            } catch (uploadErr) {
              console.warn('[historyOssBackup] 队列自动上传未写入任何资产（可能视频仍在下载）:', taskId, uploadErr);
            }
            if (uploadedOk) {
              console.log('[historyOssBackup] 队列自动上传成功:', taskId);
              // 打上 ossUploaded 标签并写回 OSS 公网 URL
              item.ossUploaded = true;
              Object.assign(item, patchHistoryItemOssUrlFields(item, settings.folderName));
              const { persistHistoryToStorage } = await import('./historyPersistence');
              await persistHistoryToStorage(localHistory);
              // 广播事件通知 UI 刷新显示云同步标签
              window.dispatchEvent(new CustomEvent(HISTORY_OSS_RESTORED_EVENT, { detail: { taskId: item.id } }));
            }
          } else {
            console.warn('[historyOssBackup] 队列任务在当前历史元数据中未找到，跳过:', taskId);
          }
        } else {
          console.warn('[historyOssBackup] 无法获取历史元数据，跳过本次自动同步');
        }
      } catch (err) {
        console.error('[historyOssBackup] 队列内部任务执行异常失败:', taskId, err);
      }

      // 无论成功还是失败，均从当前队列中移出，避免死循环阻塞
      uploadQueue.delete(taskId);
      if (queueStatusCallback) {
        queueStatusCallback(uploadQueue.size, Array.from(uploadQueue)[0]);
      }
      
      // 间隔 1 秒上传下一个，保障主画布交互极致流畅
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  } catch (err) {
    console.warn('[historyOssBackup] 队列启动失败(可能未配置 OSS 或不在桌面端):', err);
  } finally {
    isQueueProcessing = false;
    if (queueStatusCallback) {
      queueStatusCallback(0);
    }
  }
}

async function persistVideoPosterDataUrlAsPreview(assetId: string, dataUrl: string): Promise<boolean> {
  const posterBlob = await (await fetch(dataUrl)).blob();
  if (!posterBlob.size) return false;
  const { persistHistoryListThumbnailLocal, buildListPreviewFileFromBlob } = await import(
    './globalOssMaterial'
  );
  const saved = await persistHistoryListThumbnailLocal(assetId, posterBlob, { forceReplace: true });
  if (!saved) return false;
  const thumbFile = await buildListPreviewFileFromBlob(
    posterBlob,
    `preview-${assetId.replace(/[^\w.\-]+/g, '_').slice(0, 48)}`,
  );
  const { assetStore } = await import('./assetStore');
  await assetStore.saveBlobAsset(`${assetId}_thumbnail`, thumbFile, '');
  console.log('[historyOssBackup] 视频封面 WebP 已生成:', assetId);
  return true;
}

/** 已落盘视频：优先 Rust+ffmpeg 抽帧落盘（对齐 Infinite-Canvas media-preview），禁 JS 整段读 mp4 */
async function tryCaptureVideoPosterFromLocalDisk(
  assetId: string,
  signal?: AbortSignal,
): Promise<{ ok: boolean; width?: number; height?: number }> {
  const { localCacheManager } = await import('../hooks/useCacheDirectory');
  const meta = localCacheManager.getAssetManifestMeta(assetId);
  const rel = String(meta?.fileName || '').trim().replace(/\\/g, '/');
  if (!rel) return { ok: false };

  // 1) Infinite-Canvas 同款：ffmpeg 抽帧直写 thumbnails/，不进 JS 堆
  try {
    const { writeLocalAssetVideoPreviewViaRust } = await import('./historyLocalAssetResolve');
    const previewUrl = await writeLocalAssetVideoPreviewViaRust(assetId, rel, 512, signal);
    if (previewUrl) {
      let width: number | undefined;
      let height: number | undefined;
      try {
        const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const w = img.naturalWidth;
            const h = img.naturalHeight;
            resolve(w > 0 && h > 0 ? { w, h } : null);
          };
          img.onerror = () => resolve(null);
          img.src = previewUrl;
        });
        if (dims) {
          width = dims.w;
          height = dims.h;
        }
      } catch {
        /* ignore probe */
      }
      return { ok: true, width, height };
    }
  } catch (e) {
    signal?.throwIfAborted();
    console.warn('[historyOssBackup] ffmpeg/Rust 封面失败:', assetId, e);
  }

  // 2) 本地缓存模式：禁止 JS 整文件 readFileAsBlob（会把数 MB～十余 MB mp4 顶进堆）
  try {
    const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
    if (isCanvasLocalCacheMode()) {
      console.log(
        '[historyOssBackup] 本地缓存模式跳过 JS 整段 mp4 抽帧（请确认 C:\\ffmpeg\\ffmpeg.exe 可用）:',
        assetId,
      );
      return { ok: false };
    }
  } catch {
    /* fall through */
  }

  // 3) 非本地缓存（极少）：小文件才允许一次性 JS 抽帧
  const abs = await localCacheManager.getAssetSourcePath(assetId);
  if (!abs) return { ok: false };
  const size = Number(meta?.size) || 0;
  const { captureVideoPosterFromLocalAssetFile, MAX_LOCAL_VIDEO_POSTER_BYTES } = await import('./image');
  const jsMax = Math.min(MAX_LOCAL_VIDEO_POSTER_BYTES, 8 * 1024 * 1024);
  if (size > jsMax) {
    console.log('[historyOssBackup] 本地视频过大，跳过一次性 JS 抽帧:', assetId, size);
    return { ok: false };
  }

  const frame = await captureVideoPosterFromLocalAssetFile(abs, jsMax);
  if (!frame?.dataUrl) return { ok: false };
  console.log(
    '[historyOssBackup] 一次性 JS 抽帧生成封面（ffmpeg 不可用时的兜底）:',
    assetId,
    size || '(size unknown)',
    frame.width,
    'x',
    frame.height,
  );
  const ok = await persistVideoPosterDataUrlAsPreview(assetId, frame.dataUrl);
  if (ok) {
    console.log('[historyOssBackup] 视频封面抽帧完成:', `${frame.width}x${frame.height}`);
  }
  return ok ? { ok: true, width: frame.width, height: frame.height } : { ok: false };
}

const ensureVideoPreviewInflight = new Map<
  string,
  SharedLocalPreviewTask<{ width?: number; height?: number } | void>
>();

/** 为历史视频生成 preview_ 封面并写入本地缓存（生成完成或 OSS 备份前调用） */
export async function ensureHistoryVideoPreviewThumbnailForAssetId(
  assetId: string,
  opts?: { remotePlayUrl?: string | null; signal?: AbortSignal },
): Promise<{ width?: number; height?: number } | void> {
  const id = String(assetId || '').trim();
  if (!id) return;
  return shareLocalPreviewTask(ensureVideoPreviewInflight, id, async (signal): Promise<{ width?: number; height?: number } | void> => {
    const { localCacheManager } = await import('../hooks/useCacheDirectory');
    await localCacheManager.ensureRestored();
    signal.throwIfAborted();

    const { readLocalPreviewThumbnailAsUrl } = await import('./historyLocalAssetResolve');
    // ffmpeg jpg / WebP 任一盘上 preview 即视为已有封面，勿再进 JS 读 mp4
    if (localCacheManager.hasThumbnail(id, 'preview')) {
      const existing = await readLocalPreviewThumbnailAsUrl(id);
      if (existing) return;
    }

    // 优先本地落盘 ffmpeg 抽帧（Infinite-Canvas media-preview）
    try {
      const local = await tryCaptureVideoPosterFromLocalDisk(id, signal);
      if (local.ok) {
        return local.width && local.height ? { width: local.width, height: local.height } : undefined;
      }
    } catch (e) {
      signal.throwIfAborted();
      console.warn('[historyOssBackup] 本地读盘抽封面失败，继续尝试其它路径:', id, e);
    }

    // 本地缓存：ffmpeg 失败后不再走远程/浏览器 <video> / IDB 整 Blob（防堆涨）
    try {
      const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
      if (isCanvasLocalCacheMode()) {
        return;
      }
    } catch {
      /* continue legacy paths */
    }

    const { isBrowserCorsHostileVideoUrl } = await import('./image');
    const manifestRemote = String(
      (localCacheManager.getManifest()?.assets?.[id] as { remoteUrl?: string } | undefined)?.remoteUrl ||
        '',
    ).trim();
    const remoteHint = String(opts?.remotePlayUrl || '').trim() || manifestRemote;
    const remoteUrl =
      /^https?:\/\//i.test(remoteHint) &&
      !/^https?:\/\/asset\.(localhost|tauri\.localhost)\b/i.test(remoteHint)
        ? remoteHint
        : '';
    // 仅对「可能有 CORS」的远程尝试浏览器抽帧；阿里云/火山 TOS 等直接跳过
    if (remoteUrl && !isBrowserCorsHostileVideoUrl(remoteUrl)) {
      try {
        await ensureHistoryVideoPreviewThumbnailFromPlayableUrl(id, remoteUrl);
        if (localCacheManager.hasThumbnail(id, 'preview')) {
          const again = await readLocalPreviewThumbnailAsUrl(id);
          if (again) return;
        }
      } catch (e) {
        console.warn('[historyOssBackup] 远程 URL 抽封面失败，继续尝试本地:', id, e);
      }
    } else if (remoteUrl) {
      console.log(
        '[historyOssBackup] 跳过 CORS 敌对远程视频浏览器抽帧（改用本地落盘）:',
        id,
        remoteUrl.slice(0, 72),
      );
    }

    // asset.localhost：禁止整文件进堆；已在上方尝试读盘
    const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
    if (convertSrc) {
      await ensureHistoryVideoPreviewThumbnailFromPlayableUrl(id, convertSrc, {
        remotePlayUrl: remoteUrl && !isBrowserCorsHostileVideoUrl(remoteUrl) ? remoteUrl : undefined,
      });
      return;
    }

    const file = await readHistoryAssetForOss(id);
    if (!file?.blob) return;
    if (file.blob.size > 12 * 1024 * 1024) {
      console.log('[historyOssBackup] IDB 视频过大，跳过整 Blob 抽帧:', id, file.blob.size);
      return;
    }
    const isVideo =
      file.blob.type?.startsWith('video/') ||
      file.mimeType?.startsWith('video/') ||
      /vidu_|_video|\.mp4$/i.test(id);
    if (!isVideo) return;
    await ensureHistoryVideoPreviewThumbnail(id, file.blob);
  }, opts?.signal);
}

/** 用已可播放 URL（http(s) / blob:）抽封面；asset.localhost 禁止整文件 fetch，改用本地读盘或安全远程 */
async function ensureHistoryVideoPreviewThumbnailFromPlayableUrl(
  assetId: string,
  playableUrl: string,
  opts?: { remotePlayUrl?: string },
): Promise<void> {
  const { isLocalListPreviewWebp } = await import('./globalOssMaterial');
  const { localCacheManager } = await import('../hooks/useCacheDirectory');
  await localCacheManager.ensureRestored();
  if (
    localCacheManager.hasThumbnail(assetId, 'preview') &&
    (await isLocalListPreviewWebp(assetId))
  ) {
    return;
  }

  const { isBrowserCorsHostileVideoUrl, captureVideoPosterDataUrl } = await import('./image');

  const isAssetPlayable =
    /^https?:\/\/asset\.(localhost|tauri\.localhost)\b/i.test(playableUrl) ||
    playableUrl.startsWith('asset:');

  // asset.localhost：无法 toDataURL；优先读盘抽帧，禁止回退到无 CORS 远程 <video>
  if (isAssetPlayable) {
    try {
      if ((await tryCaptureVideoPosterFromLocalDisk(assetId)).ok) return;
    } catch (e) {
      console.warn('[historyOssBackup] asset.localhost 本地读盘抽帧失败:', assetId, e);
    }
    const remote =
      String(opts?.remotePlayUrl || '').trim() ||
      String(
        (localCacheManager.getManifest()?.assets?.[assetId] as { remoteUrl?: string } | undefined)
          ?.remoteUrl || '',
      ).trim();
    if (
      /^https?:\/\//i.test(remote) &&
      !/^https?:\/\/asset\.(localhost|tauri\.localhost)\b/i.test(remote) &&
      !isBrowserCorsHostileVideoUrl(remote)
    ) {
      try {
        await ensureHistoryVideoPreviewThumbnailFromPlayableUrl(assetId, remote);
        return;
      } catch (e) {
        console.warn('[historyOssBackup] asset.localhost 回退远程抽帧失败:', assetId, e);
      }
    }
    console.log(
      '[historyOssBackup] 跳过 asset.localhost 封面抽帧（无可用本地盘/安全远程，避免整文件进堆）:',
      assetId,
    );
    return;
  }

  if (isBrowserCorsHostileVideoUrl(playableUrl)) {
    try {
      if ((await tryCaptureVideoPosterFromLocalDisk(assetId)).ok) return;
    } catch {
      /* ignore */
    }
    throw new Error('CORS_HOSTILE_VIDEO_POSTER');
  }

  const dataUrl = await captureVideoPosterDataUrl(playableUrl);
  await persistVideoPosterDataUrlAsPreview(assetId, dataUrl);
}

/** 为历史视频生成 preview_ WebP 封面并写入本地缓存（供列表展示与 OSS 上传） */
async function ensureHistoryVideoPreviewThumbnail(assetId: string, videoBlob: Blob): Promise<void> {
  const playableBlob = videoBlob.type?.startsWith('video/')
    ? videoBlob
    : new Blob([videoBlob], { type: 'video/mp4' });
  const objectUrl = URL.createObjectURL(playableBlob);
  try {
    await ensureHistoryVideoPreviewThumbnailFromPlayableUrl(assetId, objectUrl);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** 上传单项的所有关联资源 */
async function uploadSingleHistoryItemAssets(
  cfg: MediaHostingOssConfig,
  folderName: string,
  item: HistoryItem
): Promise<void> {
  if (isHistoryItemAlreadyBackedByGlobalOss(item)) {
    console.log('[historyOssBackup] 跳过全局 OSS 项物理上传:', item.id);
    return;
  }
  const { localCacheManager } = await import('../hooks/useCacheDirectory');
  
  // 1. 收集可能的所有资源 assetId
  const mjAssetIds = (item as any)._mjAssetIds as string[] | undefined;
  const audioAssetId = (item as any)._audioAssetId as string[] | undefined;
  const isViduVideo = item.type === 'video' && item.url && (item.url.includes('prod-ss-vidu') || item.url.includes('prod-sa-vidu') || (item.url.includes('amazonaws') && item.url.includes('vidu')));
  
  // 核心主资源
  const mainAssetId = isViduVideo ? `${item.id}_vidu_${(item.url!.split('/').pop() || item.url!).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || Date.now()}` : item._assetId || item.id;
  
  console.log('[historyOssBackup] [uploadSingleHistoryItemAssets] 主资源 assetId:', mainAssetId);

  // 视频：备份前生成 preview_ 封面（优先 convertFileSrc，避免整段读入堆）
  if (item.type === 'video' && mainAssetId) {
    try {
      await ensureHistoryVideoPreviewThumbnailForAssetId(mainAssetId);
    } catch (e) {
      console.warn('[historyOssBackup] 视频封面生成失败，继续上传主文件:', e);
    }
  }

  const toUploadAssetIds = new Set<string>();
  if (mainAssetId) toUploadAssetIds.add(mainAssetId);
  if (audioAssetId) {
    if (Array.isArray(audioAssetId)) {
      audioAssetId.forEach(id => toUploadAssetIds.add(id));
    } else {
      toUploadAssetIds.add(audioAssetId);
    }
  }
  if (mjAssetIds && mjAssetIds.length > 0) {
    mjAssetIds.forEach(id => toUploadAssetIds.add(id));
  }

  // 还有每个主资源和多资源可能对应的 preview 缩略图（语音合成音频无封面，跳过）
  const baseAssetIdsForThumb = isSpeechHistoryAudioItem(item)
    ? []
    : [mainAssetId, ...(mjAssetIds || [])].filter(Boolean);
  const thumbAssetIds: string[] = [];
  for (const aid of baseAssetIdsForThumb) {
    // 检查是否存在 preview_ 缩略图
    const hasThumb = localCacheManager.hasAsset(`preview_${aid}`);
    console.log(`[historyOssBackup] [uploadSingleHistoryItemAssets] 检查 preview_${aid} 缩略图是否存在:`, hasThumb);
    if (hasThumb) {
      thumbAssetIds.push(`preview_${aid}`);
    }
  }

  // 合并需要上传的资产
  const allAssetsToUpload = [
    ...Array.from(toUploadAssetIds).map(id => ({ id, isThumb: false })),
    ...thumbAssetIds.map(id => ({ id, isThumb: true }))
  ];

  console.log('[historyOssBackup] 上传单项资产清单汇总:', item.id, '资产数量:', allAssetsToUpload.length, '详情:', JSON.stringify(allAssetsToUpload));

  let uploadedCount = 0;
  let mainUploaded = false;

  for (const asset of allAssetsToUpload) {
    try {
      console.log('[historyOssBackup] 正在读取资源（本地目录 / IndexedDB）:', asset.id);
      const fileData = await readHistoryAssetForOss(asset.id);
      if (!fileData) {
        console.log('[historyOssBackup] 本地与 IndexedDB 均无此资产, 跳过上传:', asset.id);
        continue;
      }

      console.log('[historyOssBackup] 成功读取资源, 大小:', fileData.blob.size, '类型:', fileData.mimeType);
      const arrayBuffer = await fileData.blob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const objectKey = getHistoryOssObjectKey(folderName, asset.id, item.type);
      const mime =
        fileData.mimeType && fileData.mimeType !== 'application/octet-stream'
          ? fileData.mimeType
          : defaultMimeForHistoryItem(item.type, asset.isThumb);

      console.log('[historyOssBackup] 正在推送资源到 OSS:', objectKey, '大小:', bytes.length, 'bytes');
      await mediaHostingPutBytes(objectKey, bytes, mime, cfg);
      uploadedCount++;
      if (!asset.isThumb && asset.id === mainAssetId) mainUploaded = true;
      console.log('[historyOssBackup] 资源推送 OSS 成功:', objectKey);
    } catch (e) {
      console.warn('[historyOssBackup] 处理并上传资产失败:', asset.id, e);
    }
  }

  if (uploadedCount === 0) {
    throw new Error(`未找到可上传的本地资产（taskId=${item.id}）`);
  }
  if (!mainUploaded) {
    throw new Error(`主资源未上传到 OSS（可能仍在下载本地缓存，taskId=${item.id}）`);
  }

  Object.assign(item, patchHistoryItemOssUrlFields(item, folderName));
}

// ----------------------------------------------------
// 主入口：手动备份和手动恢复
// ----------------------------------------------------

/** 备份全量本地生成历史到云端 */
export async function uploadHistoryToOss(onProgress?: HistoryOssProgressCallback): Promise<void> {
  const cfg = assertHistoryOssCredentialsReady();
  const settings = loadHistoryOssBackupSettings();
  
  const { localCacheManager } = await import('../hooks/useCacheDirectory');
  const { filterDeletedHistoryItems } = await import('./historyPersistence');
  await localCacheManager.ensureRestored();

  onProgress?.({ percent: 10, message: '正在加载本地历史元数据...' });
  const localHistory = filterDeletedHistoryItems((await localCacheManager.loadHistory()) || []);
  if (!localHistory || localHistory.length === 0) {
    onProgress?.({ percent: 100, message: '本地无生成历史记录，无需备份。' });
    return;
  }

  const totalItems = localHistory.length;
  console.log('[historyOssBackup] 启动全量历史备份，总项数:', totalItems);

  let skippedGlobalOss = 0;
  let uploadFailed = 0;
  let uploadedItems = 0;

  for (let i = 0; i < totalItems; i++) {
    const item = localHistory[i];
    const percent = 10 + Math.floor((i / totalItems) * 75);
    if (isHistoryItemAlreadyBackedByGlobalOss(item)) {
      skippedGlobalOss++;
      item.ossUploaded = true;
      Object.assign(item, patchHistoryItemOssUrlFields(item, settings.folderName));
      onProgress?.({
        percent,
        message: `复用全局 OSS (${i + 1}/${totalItems}): ${item.modelName || '未知模型'}`,
      });
      continue;
    }
    onProgress?.({
      percent,
      message: `正在上传历史资产 (${i + 1}/${totalItems}): ${item.modelName || '未知模型'}`,
    });

    try {
      await uploadSingleHistoryItemAssets(cfg, settings.folderName, item);
      item.ossUploaded = true;
      uploadedItems++;
    } catch (err) {
      uploadFailed++;
      console.warn('[historyOssBackup] 单项上传失败:', item.id, err);
    }
  }

  onProgress?.({ percent: 92, message: '正在上传云盘清单文件...' });
  await uploadHistoryManifest(localHistory);

  onProgress?.({
    percent: 100,
    message: `生成历史备份成功！上传 ${uploadedItems} 项，复用全局 OSS ${skippedGlobalOss} 项${uploadFailed > 0 ? `，失败 ${uploadFailed} 项` : ''}。`,
  });
}

/** 从云端拉回/恢复历史并对齐本地物理资产 */
export async function downloadHistoryFromOss(onProgress?: HistoryOssProgressCallback): Promise<void> {
  const cfg = assertHistoryOssCredentialsReady();
  const settings = loadHistoryOssBackupSettings();

  const { localCacheManager } = await import('../hooks/useCacheDirectory');
  const { filterDeletedHistoryItems, loadDeletedHistoryIds } = await import('./historyPersistence');
  const { recoverHistoryItemsFromGlobalMaterialOss } = await import('./globalOssMaterial');
  await localCacheManager.ensureRestored();

  onProgress?.({ percent: 15, message: '正在从云端读取历史记录清单...' });
  const manifestKey = buildHistoryManifestObjectKey(settings.folderName);
  
  let cloudHistory: HistoryItem[] = [];
  let manifestFound = true;
  try {
    const bytes = await mediaHostingGetBytes(manifestKey, cfg);
    const text = new TextDecoder().decode(bytes);
    cloudHistory = JSON.parse(text) as HistoryItem[];
    if (!Array.isArray(cloudHistory)) cloudHistory = [];
  } catch (err) {
    if (isHistoryOssNotFoundError(err)) {
      manifestFound = false;
      cloudHistory = await recoverHistoryItemsFromGlobalMaterialOss();
      if (cloudHistory.length === 0) {
        throw new Error(
          '未在云端找到 history_manifest.json，且 videos/ 目录无可用视频。请先在本地有完整历史的设备上执行「备份到云端」。'
        );
      }
    } else {
      throw new Error('读取云端历史清单失败：' + formatHistoryOssInvokeError(err));
    }
  }

  cloudHistory = filterDeletedHistoryItems(cloudHistory);
  if (cloudHistory.length === 0) {
    onProgress?.({ percent: 100, message: '云端备份没有有效的历史记录项。' });
    return;
  }

  const deletedIds = loadDeletedHistoryIds();
  const { mergeHistoryItemSnapshots } = await import('./historyPersistence');
  const localHistory = filterDeletedHistoryItems((await localCacheManager.loadHistory()) || []);
  const localMap = new Map<string, HistoryItem>();
  localHistory.forEach((h) => localMap.set(String(h.id), h));

  const mergedMap = new Map<string, HistoryItem>();
  for (const h of localHistory) mergedMap.set(String(h.id), h);

  const addedItems: HistoryItem[] = [];
  for (const cloudItem of cloudHistory) {
    const idStr = String(cloudItem.id);
    if (deletedIds.has(idStr)) continue;
    const localItem = localMap.get(idStr);
    if (localItem) {
      mergedMap.set(idStr, mergeHistoryItemSnapshots(localItem, cloudItem));
    } else {
      mergedMap.set(idStr, cloudItem);
      addedItems.push(cloudItem);
    }
  }

  const mergedHistory = sortHistoryByTimeDesc([...mergedMap.values()]);

  const totalCloudItems = cloudHistory.length;
  console.log(
    '[historyOssBackup] 开始拉取资产，总项数:',
    totalCloudItems,
    '新增条目:',
    addedItems.length,
    'manifestFound:',
    manifestFound
  );

  let downloadedAssetsCount = 0;

  for (let i = 0; i < totalCloudItems; i++) {
    const item = cloudHistory[i];
    if (isHistoryItemAlreadyBackedByGlobalOss(item)) continue;

    const percent = 15 + Math.floor((i / totalCloudItems) * 75);
    onProgress?.({
      percent,
      message: `正在对齐本地缓存 (${i + 1}/${totalCloudItems}): 下载缺失的资产`,
    });

    const mjAssetIds = (item as any)._mjAssetIds as string[] | undefined;
    const audioAssetId = (item as any)._audioAssetId as string | undefined;
    const isViduVideo = item.type === 'video' && item.url && (item.url.includes('prod-ss-vidu') || item.url.includes('prod-sa-vidu') || (item.url.includes('amazonaws') && item.url.includes('vidu')));
    const mainAssetId = isViduVideo ? `${item.id}_vidu_${(item.url!.split('/').pop() || item.url!).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || Date.now()}` : item._assetId || item.id;

    const assetsToDownload = new Set<string>();
    if (mainAssetId) assetsToDownload.add(mainAssetId);
    if (audioAssetId) assetsToDownload.add(audioAssetId);
    if (mjAssetIds && mjAssetIds.length > 0) {
      mjAssetIds.forEach(id => assetsToDownload.add(id));
    }

    for (const assetId of assetsToDownload) {
      const hasLocal = await localCacheManager.hasAsset(assetId);
      if (hasLocal) continue;

      try {
        const objectKey = getHistoryOssObjectKey(settings.folderName, assetId, item.type);
        console.log('[historyOssBackup] 从 OSS 拉取缺失资产:', objectKey);
        const bytes = await mediaHostingGetBytes(objectKey, cfg);
        
        const mime = item.type === 'video' ? 'video/mp4' : item.type === 'audio' ? 'audio/mpeg' : 'image/png';
        const blob = bytesToBlob(bytes, mime);
        await localCacheManager.saveAsset(assetId, blob, mime);
        downloadedAssetsCount++;
      } catch (err) {
        console.log('[historyOssBackup] 下载资产失败(可能备份时此项资产尚未生成), 跳过:', assetId, err);
      }
    }

    const baseAssetIdsForThumb = [mainAssetId, ...(mjAssetIds || [])].filter(Boolean);
    for (const aid of baseAssetIdsForThumb) {
      const thumbId = `preview_${aid}`;
      const hasLocalThumb = await localCacheManager.hasAsset(thumbId);
      if (hasLocalThumb) continue;

      try {
        const objectKey = getHistoryOssObjectKey(settings.folderName, thumbId, item.type);
        const bytes = await mediaHostingGetBytes(objectKey, cfg);
        const blob = bytesToBlob(bytes, 'image/jpeg');
        await localCacheManager.saveAsset(thumbId, blob, 'image/jpeg');
      } catch {
        /* ignore */
      }
    }
  }

  onProgress?.({ percent: 95, message: '正在同步历史记录元数据...' });
  const finalHistory = filterDeletedHistoryItems(mergedHistory);
  const { persistHistoryToStorage } = await import('./historyPersistence');
  await persistHistoryToStorage(finalHistory);

  window.dispatchEvent(new CustomEvent(HISTORY_OSS_RESTORED_EVENT));

  onProgress?.({
    percent: 100,
    message: manifestFound
      ? `生成历史恢复并同步成功！新增记录 ${addedItems.length} 条，下载缺失资产 ${downloadedAssetsCount} 个。`
      : `已从 videos/ 目录恢复 ${addedItems.length} 条视频（无 manifest，任务卡元数据可能不全）。`,
  });
}

/** 当在本地删除历史记录项时，同步删除 OSS 云端的关联文件，并更新云端清单，杜绝幽灵残留 */
export async function deleteHistoryItemFromOss(item: HistoryItem): Promise<void> {
  await deleteGlobalOssUrlsForHistoryItem(item);

  const settings = loadHistoryOssBackupSettings();
  if (!settings.enabled) return;

  try {
    const cfg = assertHistoryOssCredentialsReady();
    console.log('[historyOssBackup] 开始静默清理云端历史关联资源:', item.id);

    // 1. 收集可能的所有资源 assetId
    const mjAssetIds = (item as any)._mjAssetIds as string[] | undefined;
    const audioAssetId = (item as any)._audioAssetId as string | undefined;
    const isViduVideo = item.type === 'video' && item.url && (item.url.includes('prod-ss-vidu') || item.url.includes('prod-sa-vidu') || (item.url.includes('amazonaws') && item.url.includes('vidu')));
    const mainAssetId = isViduVideo ? `${item.id}_vidu_${(item.url!.split('/').pop() || item.url!).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 36) || Date.now()}` : item._assetId || item.id;

    const toDeleteAssetIds = new Set<string>();
    if (mainAssetId) toDeleteAssetIds.add(mainAssetId);
    if (audioAssetId) {
      if (Array.isArray(audioAssetId)) {
        audioAssetId.forEach(id => toDeleteAssetIds.add(id));
      } else {
        toDeleteAssetIds.add(audioAssetId);
      }
    }
    if (mjAssetIds && mjAssetIds.length > 0) {
      mjAssetIds.forEach(id => toDeleteAssetIds.add(id));
    }

    // 清理主图和子图所关联的 preview 缩略图
    const baseAssetIdsForThumb = [mainAssetId, ...(mjAssetIds || [])].filter(Boolean);
    const thumbAssetIds = baseAssetIdsForThumb.map(aid => `preview_${aid}`);

    const allKeysToDelete: string[] = [
      ...Array.from(toDeleteAssetIds).map(aid => getHistoryOssObjectKey(settings.folderName, aid, item.type)),
      ...thumbAssetIds.map(aid => getHistoryOssObjectKey(settings.folderName, aid, item.type))
    ];

    console.log('[historyOssBackup] 待从 OSS 删除的文件列表:', allKeysToDelete);

    for (const key of allKeysToDelete) {
      try {
        await mediaHostingDeleteObject(key, cfg);
        console.log('[historyOssBackup] 从 OSS 删除文件成功:', key);
      } catch (err) {
        console.log('[historyOssBackup] 从 OSS 删除文件失败或不存在(可能备份未成功), 跳过:', key, err);
      }
    }

    // 2. 更新云端 history_manifest.json 索引清单
    console.log('[historyOssBackup] 正在同步删除云端清单里的记录...');
    const manifestKey = buildHistoryManifestObjectKey(settings.folderName);
    
    let cloudHistory: HistoryItem[] = [];
    try {
      const bytes = await mediaHostingGetBytes(manifestKey, cfg);
      const text = new TextDecoder().decode(bytes);
      cloudHistory = JSON.parse(text) as HistoryItem[];
    } catch {
      // 若无云端清单或获取失败，则不用重写
    }

    if (cloudHistory.length > 0) {
      const filteredCloudHistory = cloudHistory.filter(h => String(h.id) !== String(item.id));
      const manifestContent = JSON.stringify(filteredCloudHistory, null, 2);
      const bytes = new TextEncoder().encode(manifestContent);
      await mediaHostingPutBytes(manifestKey, bytes, 'application/json', cfg);
      console.log('[historyOssBackup] 云端清单同步删除完成，剩余项数:', filteredCloudHistory.length);
    }
  } catch (err) {
    console.warn('[historyOssBackup] 尝试清理云端数据失败(可能未配置凭证):', err);
  }
}
