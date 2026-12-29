// Frozen pre-refactor synchronous behavior oracle; test-only, never imported by production.
import type { CanvasNode, HistoryItem } from '../../../types';
import type { LightboxItem } from '../../../components/UI/Lightbox';
import { isHistoryBackupFolderOssUrl } from '../../../utils/historyOssBackup';
import {
 deriveInputImageOssOriginalUrl, applyCanvasOssRemoteHealToHistoryItem, healHistoryMjImagesFromStoredThumbs,
 findCanvasNodeOssOriginalForHistoryItem, isInputImageGlobalOssCanvasNode, isHistoryLightboxOssOnlyMode,
 isLikelyImageDisplayUrl, isLikelyVideoDisplayUrl, hasOssServerThumbProcess, isOssListCoverObjectUrl,
 isOssPublicHttpUrl, normalizeOssPublicHttpUrl, resolveGlobalOssThumbnailToOriginalUrl, resolveHistoryLightboxOssOriginalUrl, toHistoryOssBareOriginalUrl,
} from '../../../utils/globalOssMaterial';
export function legacyPrepare(lightboxItem: LightboxItem | null, lightboxOpen: boolean, nodes: CanvasNode[]) {
        if (!lightboxOpen || !lightboxItem) return lightboxItem;
        const hi = lightboxItem as HistoryItem;
        if (!hi._globalOssUrlOnly && !hi.ossUploaded && !isHistoryLightboxOssOnlyMode(hi)) {
            return lightboxItem;
        }
        const isVideoLightbox = hi.type === 'video';
        const acceptOssOriginal = (u: unknown): u is string => {
            if (typeof u !== 'string' || !u.trim()) return false;
            const bare = toHistoryOssBareOriginalUrl(u) || u;
            if (
                !isOssPublicHttpUrl(bare) ||
                isOssListCoverObjectUrl(bare) ||
                isHistoryBackupFolderOssUrl(bare)
            ) {
                return false;
            }
            // 列表封面缩放链（l_512）不得当原图
            if (hasOssServerThumbProcess(u) && hasOssServerThumbProcess(bare)) return false;
            // 视频灯箱禁止 /images/ 封面；图片仍接受 images/
            if (isVideoLightbox) {
                return (
                    (isLikelyVideoDisplayUrl(bare) || /\/videos\//i.test(bare)) &&
                    !isLikelyImageDisplayUrl(bare)
                );
            }
            return true;
        };
        // 紧凑节点双击已按「当前主图」解析出 images/videos 原文件：禁止再用节点残留 remote 覆盖，
        // 也禁止清掉 preferDisplayUrls（否则会冷读整图进 JS 堆，内存回收后 blob 失效裂图）
        const compactDirectOriginal =
            hi.preferDisplayUrls === true
                ? [hi._ossRemoteUrl, hi.originalUrl, hi.url]
                      .map((u) => (typeof u === 'string' ? toHistoryOssBareOriginalUrl(u) || u : ''))
                      .find(acceptOssOriginal)
                : '';
        if (compactDirectOriginal) {
            const normalized =
                toHistoryOssBareOriginalUrl(compactDirectOriginal) ||
                normalizeOssPublicHttpUrl(compactDirectOriginal) ||
                compactDirectOriginal;
            return {
                ...hi,
                url: normalized,
                originalUrl: normalized,
                _ossRemoteUrl: normalized,
                _globalOssUrlOnly: true,
                _assetId: undefined,
                preferDisplayUrls: true,
            };
        }
        const healed = applyCanvasOssRemoteHealToHistoryItem(
            healHistoryMjImagesFromStoredThumbs(hi),
            nodes,
        );
        // 历史项自身已有 images/videos 原文件时，禁止被画布节点「当前主图」标量 remote 覆盖成最新一张
        // 但 thumbnails/-list.webp 不算「已有原图」——继续用切图上传节点回填
        const ownOriginal =
            [
                hi._ossRemoteUrl,
                hi.originalUrl,
                resolveHistoryLightboxOssOriginalUrl(hi),
            ]
                .map((u) => (typeof u === 'string' ? toHistoryOssBareOriginalUrl(u) || u : ''))
                .find(acceptOssOriginal) || '';
        const healedOriginal = [
            resolveHistoryLightboxOssOriginalUrl(healed),
            findCanvasNodeOssOriginalForHistoryItem(healed, nodes),
        ]
            .map((u) => (typeof u === 'string' ? toHistoryOssBareOriginalUrl(u) || u : ''))
            .find(acceptOssOriginal);
        const ossOriginal =
            toHistoryOssBareOriginalUrl(ownOriginal || healedOriginal || '') ||
            ownOriginal ||
            healedOriginal ||
            '';
        if (!ossOriginal) return healed;
        const mjFromHeal =
            Array.isArray(healed.mjImages) &&
            healed.mjImages.length > 1 &&
            healed.mjImages.every((u) => acceptOssOriginal(u))
                ? healed.mjImages
                : undefined;
        return {
            ...healed,
            // 列表封面可仍是 thumbnails；灯箱主链用 images/
            url: ossOriginal,
            originalUrl: ossOriginal,
            _ossRemoteUrl: ossOriginal,
            ...(mjFromHeal ? { mjImages: mjFromHeal } : {}),
            _globalOssUrlOnly: true,
            _assetId: undefined,
            preferDisplayUrls: true,
        };

}
export function legacyEnrich(validatedLightboxItem: LightboxItem | null, nodes: CanvasNode[]) {
        if (!validatedLightboxItem) {
            return validatedLightboxItem;
        }

        const matchedInputImageEarly = nodes.find((n) => {
            if (n.type !== 'input-image') return false;
            if (validatedLightboxItem.id && n.id === validatedLightboxItem.id) return true;
            const itemUrl = String(validatedLightboxItem.url || '');
            return typeof n.content === 'string' && itemUrl && n.content === itemUrl;
        });
        const colorAdjustOriginalEarly =
            matchedInputImageEarly &&
            typeof (matchedInputImageEarly.settings as Record<string, unknown> | undefined)
                ?.colorAdjustOriginal === 'string'
                ? String(
                      (matchedInputImageEarly.settings as Record<string, unknown>).colorAdjustOriginal,
                  ).trim()
                : '';
        const colorAdjustLocalAssetIdEarly =
            matchedInputImageEarly &&
            typeof (matchedInputImageEarly.settings as Record<string, unknown> | undefined)
                ?.colorAdjustLocalAssetId === 'string'
                ? String(
                      (matchedInputImageEarly.settings as Record<string, unknown>).colorAdjustLocalAssetId,
                  ).trim()
                : '';
        if (colorAdjustOriginalEarly) {
            return {
                ...validatedLightboxItem,
                id: validatedLightboxItem.id || matchedInputImageEarly!.id,
                preferDisplayUrls: colorAdjustLocalAssetIdEarly ? undefined : true,
                _assetId: colorAdjustLocalAssetIdEarly || undefined,
                _globalOssUrlOnly: undefined,
                _ossRemoteUrl: undefined,
                originalUrl: validatedLightboxItem.url,
            };
        }

        const historyItem = validatedLightboxItem as HistoryItem;
        const wantsHistoryOssOriginal =
            isHistoryLightboxOssOnlyMode(historyItem) ||
            historyItem._globalOssUrlOnly ||
            historyItem.ossUploaded;
        if (wantsHistoryOssOriginal) {
            const isVideoLightbox = historyItem.type === 'video';
            const acceptOssOriginal = (u: unknown): u is string => {
                if (typeof u !== 'string' || !u.trim()) return false;
                const bare = toHistoryOssBareOriginalUrl(u) || u;
                if (
                    !isOssPublicHttpUrl(bare) ||
                    isOssListCoverObjectUrl(bare) ||
                    isHistoryBackupFolderOssUrl(bare)
                ) {
                    return false;
                }
                if (hasOssServerThumbProcess(u) && hasOssServerThumbProcess(bare)) return false;
                if (isVideoLightbox) {
                    return (
                        (isLikelyVideoDisplayUrl(bare) || /\/videos\//i.test(bare)) &&
                        !isLikelyImageDisplayUrl(bare)
                    );
                }
                return true;
            };
            // 紧凑节点双击主图：已带 preferDisplayUrls + images/videos，勿被画布残留 remote 改写
            const compactDirectOriginal =
                historyItem.preferDisplayUrls === true
                    ? [
                          historyItem._ossRemoteUrl,
                          historyItem.originalUrl,
                          historyItem.url,
                      ]
                          .map((u) => (typeof u === 'string' ? toHistoryOssBareOriginalUrl(u) || u : ''))
                          .find(acceptOssOriginal)
                    : '';
            if (compactDirectOriginal) {
                const normalized =
                    toHistoryOssBareOriginalUrl(compactDirectOriginal) ||
                    normalizeOssPublicHttpUrl(compactDirectOriginal) ||
                    compactDirectOriginal;
                return {
                    ...validatedLightboxItem,
                    url: normalized,
                    originalUrl: normalized,
                    _ossRemoteUrl: normalized,
                    _globalOssUrlOnly: true,
                    _assetId: undefined,
                    preferDisplayUrls: true,
                };
            }
            const healedItem = applyCanvasOssRemoteHealToHistoryItem(historyItem, nodes);
            // 历史/灯箱已带自身 images/videos 时勿用画布节点最新标量覆盖
            const ownOriginal =
                [
                    historyItem._ossRemoteUrl,
                    historyItem.originalUrl,
                    resolveHistoryLightboxOssOriginalUrl(historyItem),
                ]
                    .map((u) => (typeof u === 'string' ? toHistoryOssBareOriginalUrl(u) || u : ''))
                    .find(acceptOssOriginal) || '';
            const healedOriginal = [
                resolveHistoryLightboxOssOriginalUrl(healedItem),
                findCanvasNodeOssOriginalForHistoryItem(healedItem, nodes),
            ]
                .map((u) => (typeof u === 'string' ? toHistoryOssBareOriginalUrl(u) || u : ''))
                .find(acceptOssOriginal);
            const ossOriginal =
                toHistoryOssBareOriginalUrl(ownOriginal || healedOriginal || '') ||
                ownOriginal ||
                healedOriginal ||
                '';
            if (ossOriginal) {
                return {
                    ...validatedLightboxItem,
                    ...healedItem,
                    url: ossOriginal,
                    originalUrl: ossOriginal,
                    _ossRemoteUrl: ossOriginal,
                    _globalOssUrlOnly: true,
                    _assetId: undefined,
                    preferDisplayUrls: true,
                };
            }
        }

        if (validatedLightboxItem.type !== 'image') {
            return validatedLightboxItem;
        }

        const matchedNode = nodes.find((n) => {
            if (n.type !== 'input-image') return false;
            if (validatedLightboxItem.id && n.id === validatedLightboxItem.id) return true;
            const itemUrl = String(validatedLightboxItem.url || '');
            return typeof n.content === 'string' && itemUrl && n.content === itemUrl;
        });

        if (matchedNode && isInputImageGlobalOssCanvasNode(matchedNode)) {
            const st = (matchedNode.settings || {}) as Record<string, unknown>;
            const colorAdjustOriginal =
                typeof st.colorAdjustOriginal === 'string' ? st.colorAdjustOriginal.trim() : '';
            if (colorAdjustOriginal) {
                const colorAdjustLocalAssetId =
                    typeof st.colorAdjustLocalAssetId === 'string'
                        ? st.colorAdjustLocalAssetId.trim()
                        : '';
                return {
                    ...validatedLightboxItem,
                    id: validatedLightboxItem.id || matchedNode.id,
                    preferDisplayUrls: colorAdjustLocalAssetId ? undefined : true,
                    _assetId: colorAdjustLocalAssetId || undefined,
                    _globalOssUrlOnly: undefined,
                    _ossRemoteUrl: undefined,
                    originalUrl: validatedLightboxItem.url,
                };
            }

            const ossOriginal =
                deriveInputImageOssOriginalUrl(matchedNode) ||
                resolveGlobalOssThumbnailToOriginalUrl(validatedLightboxItem._ossRemoteUrl) ||
                resolveGlobalOssThumbnailToOriginalUrl(validatedLightboxItem.originalUrl) ||
                resolveGlobalOssThumbnailToOriginalUrl(validatedLightboxItem.url) ||
                validatedLightboxItem._ossRemoteUrl ||
                undefined;
            const currentUrl = String(validatedLightboxItem.url || '');
            const isDirectLocal =
                currentUrl.startsWith('blob:') || currentUrl.startsWith('data:');
            const safeUrl =
                isDirectLocal
                    ? currentUrl
                    : ossOriginal ||
                      (isOssPublicHttpUrl(currentUrl) && !/\/thumbnails\//i.test(currentUrl)
                          ? currentUrl
                          : ossOriginal);

            return {
                ...validatedLightboxItem,
                id: validatedLightboxItem.id || matchedNode.id,
                url: safeUrl,
                originalUrl: ossOriginal || validatedLightboxItem.originalUrl || safeUrl,
                prompt: ossOriginal || validatedLightboxItem.prompt,
                _ossRemoteUrl: ossOriginal || validatedLightboxItem._ossRemoteUrl,
                _globalOssUrlOnly: true,
                title: ossOriginal ? 'OSS 公网地址' : validatedLightboxItem.title,
                _assetId: undefined,
                preferDisplayUrls: true,
            };
        }

        if (validatedLightboxItem._assetId) {
            return validatedLightboxItem;
        }

        if (!matchedNode) return validatedLightboxItem;

        const st = (matchedNode.settings || {}) as Record<string, unknown>;
        const colorAdjustOriginal =
            typeof st.colorAdjustOriginal === 'string' ? st.colorAdjustOriginal.trim() : '';
        if (colorAdjustOriginal) {
            const colorAdjustLocalAssetId =
                typeof st.colorAdjustLocalAssetId === 'string' ? st.colorAdjustLocalAssetId.trim() : '';
            return {
                ...validatedLightboxItem,
                id: validatedLightboxItem.id || matchedNode.id,
                preferDisplayUrls: colorAdjustLocalAssetId ? undefined : true,
                _assetId: colorAdjustLocalAssetId || undefined,
                _globalOssUrlOnly: undefined,
                _ossRemoteUrl: undefined,
                originalUrl: validatedLightboxItem.url,
            };
        }

        const assetId =
            (typeof st._localCacheAssetId === 'string' && st._localCacheAssetId.trim()) ||
            (typeof st._contentAssetId === 'string' && st._contentAssetId.trim()) ||
            (typeof st._assetId === 'string' && st._assetId.trim()) ||
            ((matchedNode as { _contentAssetId?: string })._contentAssetId?.trim() || '');
        if (!assetId) return validatedLightboxItem;

        return {
            ...validatedLightboxItem,
            id: validatedLightboxItem.id || matchedNode.id,
            _assetId: assetId,
            originalUrl: validatedLightboxItem.originalUrl || String(validatedLightboxItem.url || ''),
            preferDisplayUrls: false,
        };

}
