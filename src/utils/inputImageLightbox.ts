/**
 * 图片输入节点灯箱：解析 content_ref / 调色烘焙图，避免回落 OSS/本地原图
 */
import type { LightboxItem } from '../components/UI/Lightbox';
import type { CanvasNode } from '../types';
import {
  deriveInputImageOssOriginalUrl,
  getInputImageOssRemoteUrl,
  isGlobalOssUrlOnlyNode,
  isInputImageGlobalOssCanvasNode,
  isOssPublicHttpUrl,
  normalizeOssPublicHttpUrl,
  OSS_URL_ONLY_MODE_KEY,
  ensureAuthorityHistoryOssIndex,
  lookupHistoryOssRemoteByThumbnailStem,
  resolveGlobalOssThumbnailToOriginalUrl,
} from './globalOssMaterial';
import { getDisplaySafeImageUrlSync } from './blobSerialization';
import { contentStore } from './contentStore';
import { isTrustedSessionBlobUrl, registerDisplayUrlAssetId } from './helpers';
import {
  isLocalCacheOriginalBlobUrl,
  readLocalCacheManifestAssetAsUrl,
  resolveInputImageNodeLightboxUrl,
} from './historyLocalAssetResolve';
import { isCanvasLocalCacheMode, isTauriAssetProtocolUrl } from './canvasStorageMode';
import { makeLocalAssetLightboxUrl } from './compactGenVersions';

/** 会话级 Vite/WebView blob（blob:http://localhost:5173/...），不可持久、刷新即失效 */
export function isEphemeralSessionBlobUrl(url: string | undefined | null): boolean {
  const u = String(url || '').trim();
  if (!u.startsWith('blob:')) return false;
  // Chromium createObjectURL：blob:http(s)://origin/uuid — 不得作双击主路径
  return /^blob:https?:\/\//i.test(u);
}

/** 将 node.content（content_ref / data URL）解析为灯箱可用的 URL */
export async function resolveInputImageContentForLightbox(content: string): Promise<string> {
  if (!content) return '';
  if (contentStore.isContentRef(content)) {
    try {
      const raw = await contentStore.get(contentStore.extractId(content));
      if (!raw) return '';
      return raw.startsWith('data:image') && raw.length > 2 * 1024 * 1024
        ? getDisplaySafeImageUrlSync(raw)
        : raw;
    } catch {
      return '';
    }
  }
  if (content.startsWith('data:image')) {
    return content.length > 2 * 1024 * 1024 ? getDisplaySafeImageUrlSync(content) : content;
  }
  return content;
}

function pickLocalAssetId(node: CanvasNode, st: Record<string, unknown>): string {
  return (
    (typeof st._localCacheAssetId === 'string' && st._localCacheAssetId.trim()) ||
    (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) ||
    (typeof st._assetId === 'string' && st._assetId.trim()) ||
    ((node as { _contentAssetId?: string })._contentAssetId?.trim() || '')
  );
}

function pickColorAdjustLocalAssetId(st: Record<string, unknown>): string {
  return typeof st.colorAdjustLocalAssetId === 'string' ? st.colorAdjustLocalAssetId.trim() : '';
}

function pickRembgLocalAssetId(st: Record<string, unknown>): string {
  return typeof st.rembgLocalAssetId === 'string' ? st.rembgLocalAssetId.trim() : '';
}

function pickInputImageOssOriginalForLightbox(node: CanvasNode): string {
  return deriveInputImageOssOriginalUrl(node) || getInputImageOssRemoteUrl(node) || '';
}

/** 全局 OSS / 素材库 URL-only：画布 content 为缩略图，灯箱须优先 images/ 原图 */
function shouldPreferOssOriginalBeforeCanvasContent(
  node: CanvasNode,
  st: Record<string, unknown>,
): boolean {
  if (isGlobalOssUrlOnlyNode(node) || isInputImageGlobalOssCanvasNode(node)) return true;
  if (st[OSS_URL_ONLY_MODE_KEY]) return true;
  const ossRemote =
    typeof st._ossRemoteUrl === 'string' ? st._ossRemoteUrl.trim() : '';
  if (ossRemote && isOssPublicHttpUrl(ossRemote)) return true;
  const content = typeof node.content === 'string' ? node.content.trim() : '';
  if (content && isOssPublicHttpUrl(content)) return true;
  const matPath =
    typeof st._materialLibraryPath === 'string' ? st._materialLibraryPath.trim() : '';
  if (matPath && (st[OSS_URL_ONLY_MODE_KEY] || isGlobalOssUrlOnlyNode(node))) return true;
  return false;
}

function upgradeOssThumbUrlToOriginal(url: string): string {
  const resolved =
    resolveGlobalOssThumbnailToOriginalUrl(url) ||
    lookupHistoryOssRemoteByThumbnailStem(url);
  if (resolved) return normalizeOssPublicHttpUrl(resolved) || resolved;
  return url;
}

async function resolveMaterialLibraryOssOriginal(st: Record<string, unknown>): Promise<string> {
  const matPath =
    typeof st._materialLibraryPath === 'string' ? st._materialLibraryPath.trim() : '';
  if (!matPath) return '';
  try {
    const { getMaterialBackupOssOriginalUrl } = await import('./materialLibraryBackupOssIndex');
    const fromBackup = getMaterialBackupOssOriginalUrl(matPath);
    if (fromBackup && isOssPublicHttpUrl(fromBackup)) {
      return normalizeOssPublicHttpUrl(fromBackup) || fromBackup;
    }
    const { getMaterialLibraryRemoteOriginalUrl } = await import('./materialLibraryCanvasResolve');
    const asset = { id: matPath, path: matPath, name: matPath.replace(/^.*[/\\]/, '') || 'image.png', kind: 'image' as const };
    const remote = await getMaterialLibraryRemoteOriginalUrl(asset);
    if (remote && isOssPublicHttpUrl(remote)) {
      return normalizeOssPublicHttpUrl(remote) || remote;
    }
  } catch {
    /* 回退节点 settings / content */
  }
  return '';
}

export async function buildInputImageLightboxPayload(
  node: CanvasNode,
  options?: { displayHintUrl?: string },
): Promise<LightboxItem | null> {
  const st = (node.settings || {}) as Record<string, unknown>;
  const colorAdjustOriginal =
    typeof st.colorAdjustOriginal === 'string' ? st.colorAdjustOriginal.trim() : '';
  const hasColorAdjustBaked = Boolean(colorAdjustOriginal);
  const colorAdjustLocalAssetId = pickColorAdjustLocalAssetId(st);
  const globalOssCanvas = isInputImageGlobalOssCanvasNode(node);
  const localAssetId = pickLocalAssetId(node, st);

  let urlForLightbox = '';

  if (hasColorAdjustBaked && colorAdjustLocalAssetId) {
    try {
      const fromLocal = await readLocalCacheManifestAssetAsUrl(colorAdjustLocalAssetId);
      if (fromLocal) urlForLightbox = fromLocal;
    } catch {
      /* 回退 content_ref */
    }
  }

  const historySelectedOriginal =
    typeof st._historySelectedOriginalUrl === 'string' ? st._historySelectedOriginalUrl.trim() : '';
  if (!urlForLightbox && historySelectedOriginal) {
    urlForLightbox = normalizeOssPublicHttpUrl(historySelectedOriginal) || historySelectedOriginal;
  }

  if (!urlForLightbox && !hasColorAdjustBaked && shouldPreferOssOriginalBeforeCanvasContent(node, st)) {
    try {
      await ensureAuthorityHistoryOssIndex();
    } catch {
      /* 无全量索引仍尝试节点字段 */
    }
    const ossOriginal = pickInputImageOssOriginalForLightbox(node);
    if (ossOriginal) {
      urlForLightbox = normalizeOssPublicHttpUrl(ossOriginal) || ossOriginal;
    }
  }

  if (!urlForLightbox && !hasColorAdjustBaked) {
    const fromMaterialLib = await resolveMaterialLibraryOssOriginal(st);
    if (fromMaterialLib) urlForLightbox = fromMaterialLib;
  }

  // 本地缓存：「/assets + media-preview」——
  // 有 assetId 时双击主路径用 local-asset://（Lightbox 内转 convertFileSrc），禁止 Vite blob 作主 URL
  if (!urlForLightbox && localAssetId && !hasColorAdjustBaked && !globalOssCanvas && isCanvasLocalCacheMode()) {
    try {
      const { localCacheManager } = await import('../hooks/useCacheDirectory');
      await localCacheManager.ensureRestored();
      let diskSrc: string | null = null;
      if (localCacheManager.isAvailable() && localCacheManager.hasAsset(localAssetId)) {
        diskSrc = await localCacheManager.getConvertFileSrcForAsset(localAssetId);
      }
      if (!diskSrc) {
        const fromLocal =
          (await readLocalCacheManifestAssetAsUrl(localAssetId)) ||
          (await resolveInputImageNodeLightboxUrl(
            localAssetId,
            options?.displayHintUrl || '',
          ));
        if (fromLocal && (isTauriAssetProtocolUrl(fromLocal) || !isEphemeralSessionBlobUrl(fromLocal))) {
          diskSrc = fromLocal;
        }
      }
      // 主路径：local-asset://（可重开）；落盘未完成时 originalUrl 可暂用会话 blob 兜底
      const ephemeralFallback =
        [options?.displayHintUrl, typeof node.content === 'string' ? node.content : '']
          .map((u) => String(u || '').trim())
          .find((u) => isEphemeralSessionBlobUrl(u)) || '';
      if (ephemeralFallback) {
        registerDisplayUrlAssetId(ephemeralFallback, localAssetId);
      }

      const diskFileName =
        typeof st._localDiskFileName === 'string' ? st._localDiskFileName.trim() : '';
      const promptForLightbox = diskFileName || ((node.prompt || '') as string);
      const originalUrlForLocal =
        (diskSrc && isTauriAssetProtocolUrl(diskSrc) ? diskSrc : null) ||
        (diskSrc && !isEphemeralSessionBlobUrl(diskSrc) ? diskSrc : null) ||
        ephemeralFallback ||
        makeLocalAssetLightboxUrl(localAssetId);

      return {
        id: node.id,
        url: makeLocalAssetLightboxUrl(localAssetId),
        type: 'image',
        originalUrl: originalUrlForLocal,
        prompt: promptForLightbox,
        title: diskFileName || undefined,
        preferDisplayUrls: false,
        _assetId: localAssetId,
      };
    } catch {
      /* 回退下方通用链 */
    }
  }

  // 非本地缓存 / 无 assetId：仍可读盘（旧兼容）
  if (!urlForLightbox && localAssetId && !hasColorAdjustBaked && !globalOssCanvas) {
    try {
      const fromLocal =
        (await readLocalCacheManifestAssetAsUrl(localAssetId)) ||
        (await resolveInputImageNodeLightboxUrl(
          localAssetId,
          options?.displayHintUrl || '',
        ));
      if (fromLocal) {
        urlForLightbox = fromLocal;
        if (fromLocal.startsWith('blob:')) {
          registerDisplayUrlAssetId(fromLocal, localAssetId);
        }
      }
    } catch {
      /* 回退 content_ref / OSS */
    }
  }

  if (!urlForLightbox && node.content) {
    const rawContent = String(node.content);
    const skipDeadBlob =
      isEphemeralSessionBlobUrl(rawContent) && !isTrustedSessionBlobUrl(rawContent);
    // 本地缓存下有 assetId 时跳过 ephemeral blob content（已在上方走 local-asset）
    if (
      !skipDeadBlob &&
      !(
        isCanvasLocalCacheMode() &&
        localAssetId &&
        isEphemeralSessionBlobUrl(rawContent)
      )
    ) {
      urlForLightbox = await resolveInputImageContentForLightbox(rawContent);
    }
  }

  if (!urlForLightbox && options?.displayHintUrl) {
    const hint = options.displayHintUrl;
    const skipDeadHint =
      isEphemeralSessionBlobUrl(hint) && !isTrustedSessionBlobUrl(hint);
    if (
      !skipDeadHint &&
      !(isCanvasLocalCacheMode() && localAssetId && isEphemeralSessionBlobUrl(hint))
    ) {
      urlForLightbox = await resolveInputImageContentForLightbox(hint);
    }
  }

  const rembgLocalAssetId = pickRembgLocalAssetId(st);
  if (!urlForLightbox && rembgLocalAssetId) {
    try {
      const fromLocal = await readLocalCacheManifestAssetAsUrl(rembgLocalAssetId);
      if (fromLocal) urlForLightbox = fromLocal;
    } catch {
      /* 回退 content_ref */
    }
  }

  if (!urlForLightbox && !hasColorAdjustBaked) {
    const ossOriginal = pickInputImageOssOriginalForLightbox(node);
    if (ossOriginal) {
      urlForLightbox = normalizeOssPublicHttpUrl(ossOriginal) || ossOriginal;
    }
  }

  if (!urlForLightbox) return null;

  if (
    !hasColorAdjustBaked &&
    urlForLightbox &&
    isOssPublicHttpUrl(urlForLightbox) &&
    (/\/thumbnails\//i.test(urlForLightbox) || /-list\.(webp|jpe?g|png)(?:$|\?)/i.test(urlForLightbox))
  ) {
    try {
      const { hydrateGlobalOssUploadDedupFromSqlite } = await import('./globalOssUploadDedup');
      await hydrateGlobalOssUploadDedupFromSqlite();
    } catch {
      /* 继续走历史封面配对 */
    }
    try {
      await ensureAuthorityHistoryOssIndex();
    } catch {
      /* ignore */
    }
    urlForLightbox = upgradeOssThumbUrlToOriginal(urlForLightbox);
  }

  if (urlForLightbox.startsWith('data:image')) {
    urlForLightbox = getDisplaySafeImageUrlSync(urlForLightbox);
  }

  const ossOriginalForMeta =
    pickInputImageOssOriginalForLightbox(node) ||
    (await resolveMaterialLibraryOssOriginal(st)) ||
    '';
  const upgradedBareOriginal =
    !hasColorAdjustBaked &&
    urlForLightbox &&
    isOssPublicHttpUrl(urlForLightbox) &&
    !/\/thumbnails\//i.test(urlForLightbox) &&
    !/-list\.(webp|jpe?g|png)(?:$|\?)/i.test(urlForLightbox)
      ? urlForLightbox
      : '';
  const lightboxOssRemote = hasColorAdjustBaked
    ? undefined
    : historySelectedOriginal ||
      ossOriginalForMeta ||
      upgradedBareOriginal ||
      undefined;
  const originalUrlForPayload =
    !hasColorAdjustBaked && (ossOriginalForMeta || upgradedBareOriginal)
      ? normalizeOssPublicHttpUrl(ossOriginalForMeta || upgradedBareOriginal) ||
        ossOriginalForMeta ||
        upgradedBareOriginal
      : urlForLightbox;

  const bakedAssetId = hasColorAdjustBaked ? colorAdjustLocalAssetId || undefined : undefined;
  const usePreferDisplayUrls =
    (hasColorAdjustBaked && !bakedAssetId) ||
    Boolean(
      localAssetId &&
        urlForLightbox &&
        isLocalCacheOriginalBlobUrl(urlForLightbox, localAssetId),
    );

  const diskFileName =
    typeof st._localDiskFileName === 'string' ? st._localDiskFileName.trim() : '';
  const promptForLightbox = diskFileName || ((node.prompt || '') as string);

  return {
    id: node.id,
    url: urlForLightbox,
    type: 'image',
    originalUrl: originalUrlForPayload,
    prompt: promptForLightbox,
    title: diskFileName || undefined,
    preferDisplayUrls:
      usePreferDisplayUrls || Boolean(globalOssCanvas && lightboxOssRemote) ? true : undefined,
    _ossRemoteUrl: hasColorAdjustBaked ? undefined : lightboxOssRemote,
    _globalOssUrlOnly: hasColorAdjustBaked
      ? undefined
      : globalOssCanvas || isGlobalOssUrlOnlyNode(node) || undefined,
    _assetId: hasColorAdjustBaked
      ? bakedAssetId
      : globalOssCanvas
        ? undefined
        : localAssetId || undefined,
  };
}
