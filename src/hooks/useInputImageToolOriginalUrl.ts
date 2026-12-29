import { useEffect, useState } from 'react';
import type { CanvasNode } from '../types';
import type { GenerationDocumentSession } from '../app/generation/generationDocumentSession';
import { useGenerationDocumentToken } from '../app/generation/useGenerationDocumentToken';
import {
  getInputImageOssRemoteUrl,
  resolveInputImageNodeContentForCrop,
  isOssPublicHttpUrl,
} from '../utils/globalOssMaterial';
import { resolveInputImageContentForLightbox } from '../utils/inputImageLightbox';
import { isCanvasLocalCacheMode } from '../utils/canvasStorageMode';

export interface UseInputImageToolOriginalUrlOptions {
  originalContent?: string;
  displayContent?: string;
  canvasSourceImageUrl?: string;
  safeImageSrc?: string;
  localCacheOriginalUrl?: string;
  lutColorOriginalSetting?: string;
  colorAdjustOriginalSetting?: string;
  hasLutColorBaked?: boolean;
  mediaBlobEpoch?: number;
  documentSession?: GenerationDocumentSession;
}

/** 图片输入节点工具面板共用的原图 URL 解析（调色 / LUT / 360 全景等） */
export function useInputImageToolOriginalUrl(
  node: CanvasNode,
  enabled: boolean,
  isImage: boolean,
  options: UseInputImageToolOriginalUrlOptions,
): { url: string; loading: boolean } {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const documentToken = useGenerationDocumentToken(options.documentSession);

  useEffect(() => {
    if (!enabled || !isImage) {
      setUrl('');
      setLoading(false);
      return;
    }

    const ossRemoteOriginal = (() => {
      const remote = getInputImageOssRemoteUrl(node);
      if (typeof remote !== 'string' || !remote.trim()) return '';
      const u = remote.trim();
      if (isOssPublicHttpUrl(u) && /\/thumbnails\//i.test(u)) return '';
      return u;
    })();

    const localCacheMode = isCanvasLocalCacheMode();
    const immediateOriginal =
      options.lutColorOriginalSetting ||
      options.colorAdjustOriginalSetting ||
      (localCacheMode ? undefined : options.originalContent) ||
      ossRemoteOriginal ||
      (localCacheMode ? options.localCacheOriginalUrl : options.canvasSourceImageUrl) ||
      (!localCacheMode ? options.canvasSourceImageUrl : undefined) ||
      (!localCacheMode ? options.originalContent : undefined) ||
      options.localCacheOriginalUrl ||
      (!localCacheMode ? options.displayContent : undefined) ||
      (!localCacheMode ? options.safeImageSrc : undefined) ||
      (!localCacheMode && typeof node.content === 'string' ? node.content : '') ||
      '';

    setUrl(immediateOriginal);
    setLoading(localCacheMode ? true : !immediateOriginal);

    let cancelled = false;
    const lease = options.documentSession?.lease();
    const valid = () => !cancelled && (!lease || lease.isCurrent());

    void (async () => {
      try {
        let resolvedUrl = '';

        if (options.lutColorOriginalSetting?.trim()) {
          resolvedUrl = options.lutColorOriginalSetting.trim();
        } else if (options.colorAdjustOriginalSetting?.trim()) {
          resolvedUrl = options.colorAdjustOriginalSetting.trim();
        }

        if (!resolvedUrl?.trim()) {
          const fromCrop = await resolveInputImageNodeContentForCrop(node);
          if (fromCrop?.trim()) resolvedUrl = fromCrop;
        }

        if (!resolvedUrl?.trim() && options.originalContent?.trim()) {
          resolvedUrl = options.originalContent.trim();
        }

        if (!resolvedUrl?.trim() && !options.hasLutColorBaked && node.content) {
          const fromContent = await resolveInputImageContentForLightbox(String(node.content));
          if (
            fromContent?.trim() &&
            !(isOssPublicHttpUrl(fromContent) && /\/thumbnails\//i.test(fromContent))
          ) {
            resolvedUrl = fromContent;
          }
        }

        if (!resolvedUrl?.trim() && ossRemoteOriginal) {
          resolvedUrl = ossRemoteOriginal;
        }

        if (!resolvedUrl?.trim()) {
          resolvedUrl = immediateOriginal;
        }

        if (!valid()) return;
        if (resolvedUrl?.startsWith('blob:')) {
          const { getInputImagePrimaryAssetId } = await import('../utils/globalOssMaterial');
          const assetId = getInputImagePrimaryAssetId(node);
          if (assetId) {
            const { ensureResolvableBlobUrl } = await import('../utils/helpers');
            const live = await ensureResolvableBlobUrl(resolvedUrl, [assetId]);
            if (live) resolvedUrl = live;
          }
        }

        if (!valid() || !resolvedUrl?.trim()) return;

        // Settings/cache/resolver URLs are borrowed; this hook creates no owned blob URL.
        setUrl(resolvedUrl);
      } catch (e) {
        if (valid()) console.warn('[useInputImageToolOriginalUrl] 原图解析失败:', e);
        if (valid() && immediateOriginal) {
          setUrl(immediateOriginal);
        }
      } finally {
        if (valid()) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    isImage,
    node.id,
    node.content,
    node.settings,
    options.originalContent,
    options.displayContent,
    options.canvasSourceImageUrl,
    options.safeImageSrc,
    options.localCacheOriginalUrl,
    options.lutColorOriginalSetting,
    options.colorAdjustOriginalSetting,
    options.hasLutColorBaked,
    options.mediaBlobEpoch,
    options.documentSession,
    documentToken,
  ]);

  return { url, loading };
}
