/**
 * Lightbox 项目验证 Hook
 * 简化 Lightbox 渲染逻辑，将验证逻辑封装到 hook 中
 */

import { useMemo } from 'react';
import type { LightboxItem } from '../components/UI';
import { isLocalAssetLightboxUrl, isSafeMediaElementSrc } from '../utils/compactGenVersions';
import {
    hasOssServerThumbProcess,
    isOssListCoverObjectUrl,
    isOssPublicHttpUrl,
    resolveHistoryLightboxOssOriginalUrl,
    type HistoryOssUrlSource,
} from '../utils/globalOssMaterial';

function isPlaceholderLightboxUrl(url: string): boolean {
    return isLocalAssetLightboxUrl(url) || url.startsWith('pending-oss://');
}

function pickLightboxUrlFallback(item: HistoryOssUrlSource): string {
    const fromResolver = resolveHistoryLightboxOssOriginalUrl(item);
    if (fromResolver?.trim() && isSafeMediaElementSrc(fromResolver.trim())) return fromResolver.trim();
    const globalOssOnly = Boolean(item._globalOssUrlOnly);
    for (const key of ['_ossRemoteUrl', 'originalUrl', 'url', 'thumbnailUrl', '_ossThumbnailUrl'] as const) {
        const raw = String(item[key] || '').trim();
        if (!raw || raw.startsWith('content_ref:') || raw.startsWith('local-asset://')) continue;
        if (!isSafeMediaElementSrc(raw)) continue;
        // 全局 OSS：只认公网原图 HTTPS（拒绝 data/blob 与 thumbnails/-list 封面，让 pending-oss://resolving 接管等待态）
        if (globalOssOnly) {
            if (
                (isOssPublicHttpUrl(raw) || /^https?:\/\//i.test(raw)) &&
                !isOssListCoverObjectUrl(raw) &&
                !hasOssServerThumbProcess(raw)
            ) {
                return raw;
            }
            continue;
        }
        if (isOssPublicHttpUrl(raw) || /^https?:\/\//i.test(raw)) return raw;
        if (raw.startsWith('data:') || raw.startsWith('blob:')) return raw;
    }
    return '';
}

/**
 * 验证并返回有效的 Lightbox 项目
 */
export function useLightboxValidation(lightboxItem: any, lightboxOpen: boolean): LightboxItem | null {
    return useMemo(() => {
        // 未打开或无项目
        if (!lightboxOpen || !lightboxItem) {
            return null;
        }
        
        // 验证类型
        if (!lightboxItem.type || !['image', 'video', 'audio'].includes(lightboxItem.type)) {
            console.warn('[Lightbox] Invalid or missing type:', lightboxItem.type);
            return null;
        }
        
        // 验证 URL（本地缓存可走 local-asset:// 占位 + _assetId；OSS 项可回落 _ossRemoteUrl）
        let resolvedUrl = String(lightboxItem.url || '').trim();
        if (!resolvedUrl && typeof lightboxItem._assetId === 'string' && lightboxItem._assetId.trim()) {
            resolvedUrl = `local-asset://${encodeURIComponent(lightboxItem._assetId.trim())}`;
        }
        if (!resolvedUrl) {
            resolvedUrl = pickLightboxUrlFallback(lightboxItem as HistoryOssUrlSource);
        }
        if (
            resolvedUrl &&
            !isPlaceholderLightboxUrl(resolvedUrl) &&
            !isSafeMediaElementSrc(resolvedUrl)
        ) {
            resolvedUrl = pickLightboxUrlFallback(lightboxItem as HistoryOssUrlSource);
        }
        if (lightboxItem.status === 'failed') {
            const safeUrl =
                resolvedUrl &&
                (isPlaceholderLightboxUrl(resolvedUrl) || isSafeMediaElementSrc(resolvedUrl))
                    ? resolvedUrl
                    : '';
            return {
                ...(lightboxItem as LightboxItem),
                url: safeUrl,
                originalUrl: String(lightboxItem.originalUrl || safeUrl).trim() || safeUrl,
                status: 'failed',
                errorMsg: String(lightboxItem.errorMsg || '').trim() || undefined,
            };
        }
        if (!resolvedUrl) {
            // 全局 OSS：URL 可能仍在异步从磁盘/画布回填，先占位让灯箱转圈而非「No URL」
            if (
                (lightboxItem._globalOssUrlOnly || lightboxItem.ossUploaded) &&
                lightboxItem.url !== 'pending-oss://failed'
            ) {
                return {
                    ...(lightboxItem as LightboxItem),
                    url: 'pending-oss://resolving',
                    originalUrl: '',
                    _globalOssUrlOnly: true,
                    _ossLightboxPending: true,
                } as LightboxItem;
            }
            console.warn('[Lightbox] No URL in lightboxItem:', lightboxItem);
            return null;
        }
        if (resolvedUrl === 'pending-oss://resolving') {
            return {
                ...(lightboxItem as LightboxItem),
                url: resolvedUrl,
                _ossLightboxPending: true,
            } as LightboxItem;
        }
        if (resolvedUrl === 'pending-oss://failed') {
            return {
                ...(lightboxItem as LightboxItem),
                url: resolvedUrl,
                _ossLightboxPending: false,
            } as LightboxItem;
        }
        const normalizedItem: LightboxItem = {
            ...(lightboxItem as LightboxItem),
            url: resolvedUrl,
            originalUrl: String(lightboxItem.originalUrl || resolvedUrl).trim() || resolvedUrl,
        };
        if (isLocalAssetLightboxUrl(normalizedItem.url) && !lightboxItem._assetId) {
            console.warn('[Lightbox] local-asset URL without _assetId:', lightboxItem);
            return null;
        }

        return normalizedItem;
    }, [lightboxItem, lightboxOpen]);
}
