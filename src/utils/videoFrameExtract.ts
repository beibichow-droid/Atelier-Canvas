import { acceptCanvasLightShellDisplayUrl } from './canvasDisplayLoadPolicy';
import { patchInputImageAssetSettings } from './editImageHistoryLocalCache';
import { isRemoteHttpUrl } from './canvasStorageMode';
import { isTauriEnvironment } from './tauriProxy';
import { resolveVideoFrameSource } from './videoFrameSource';

export type ExtractFrameOptions = {
    preserveOriginal?: boolean;
    maxSide?: number;
    quality?: number;
};

/**
 * 本地缓存抽帧：画布 content 只绑磁盘 preview。
 * 原图留在 assetId 上，灯箱 / 下载 / 下游生成继续读原图。
 * 预览地址不是轻壳可挂的缩略图时返回 null，调用方再走原来的 content_ref。
 */
export function buildLocalCacheExtractedFrameDisplay(
    assetId: string,
    previewUrl: string,
    extraSettings: Record<string, unknown> = {},
    diskFileName?: string,
): { content: string; settings: Record<string, unknown> } | null {
    const id = String(assetId || '').trim();
    const preview = acceptCanvasLightShellDisplayUrl(previewUrl);
    if (!id || !preview) return null;
    const fileName = String(diskFileName || '').trim();
    return {
        content: preview,
        settings: patchInputImageAssetSettings(
            {
                mediaType: 'image',
                ...extraSettings,
                _canvasDisplayPreviewUrl: preview,
                ...(fileName ? { _localDiskFileName: fileName } : {}),
            },
            id,
            preview,
        ),
    };
}

/** 画布 blob: 视频在 seek 时可能被提前 revoke，复制为稳定的 object URL 供提取帧使用 */
export async function stabilizeBlobUrlForVideoExtraction(displayContent: string): Promise<{ url: string; revoke: (() => void) | null }> {
    if (!displayContent.startsWith('blob:')) {
        return { url: await resolveVideoFrameSource(displayContent), revoke: null };
    }
    try {
        const resp = await fetch(displayContent);
        if (resp.ok) {
            const blob = await resp.blob();
            const objectUrl = URL.createObjectURL(blob);
            return {
                url: objectUrl,
                revoke: () => {
                    try {
                        URL.revokeObjectURL(objectUrl);
                    } catch {
                        /* ignore */
                    }
                },
            };
        }
    } catch {
        /* 回退原始 URL */
    }
    return { url: displayContent, revoke: null };
}

/** 将视频在指定时间点抽帧为 JPEG dataURL */
export function extractFrameFromVideo(videoUrl: string, timeSeconds: number, opts?: ExtractFrameOptions): Promise<string> {
    if (isRemoteHttpUrl(videoUrl) && isTauriEnvironment()) {
        return resolveVideoFrameSource(videoUrl).then(source => extractFrameFromVideo(source, timeSeconds, opts));
    }
    const preserveOriginal = opts?.preserveOriginal ?? true;
    const maxSide = opts?.maxSide ?? 1080; // preserveOriginal=false 时才会生效
    const quality = opts?.quality ?? 0.95;

    const attempt = (useCrossOrigin: boolean) => new Promise<string>((resolve, reject) => {
        let settled = false;
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        if (useCrossOrigin && videoUrl.startsWith('http')) {
            video.crossOrigin = 'anonymous';
        }
        video.preload = 'auto';

        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            video.removeAttribute('src');
            video.load();
            video.remove();
            reject(new Error(`Extract frame timeout at ${timeSeconds}s`));
        }, 15000);

        const cleanup = () => {
            clearTimeout(timer);
            video.removeAttribute('src');
            try { video.load(); } catch { /* ignore */ }
            video.remove();
        };

        const doSeek = () => {
            const duration = Number.isFinite(video.duration) ? video.duration : 0;
            const hasDuration = duration > 0;
            const safeTime = hasDuration
                ? Math.max(0.001, Math.min(timeSeconds, duration - 0.001))
                : Math.max(0.001, timeSeconds);
            // 确保 currentTime 发生变动以触发 onseeked
            if (Math.abs(video.currentTime - safeTime) < 0.0005) {
                video.currentTime = Math.max(0, safeTime - 0.01);
            }
            video.currentTime = safeTime;
        };

        video.onloadedmetadata = doSeek;
        video.onloadeddata = () => {
            if (video.currentTime === 0 && timeSeconds > 0) doSeek();
        };

        video.onseeked = () => {
            if (settled) return;
            settled = true;
            try {
                const canvas = document.createElement('canvas');
                const srcW = video.videoWidth || 1;
                const srcH = video.videoHeight || 1;

                if (preserveOriginal) {
                    canvas.width = srcW;
                    canvas.height = srcH;
                } else {
                    const srcMax = Math.max(srcW, srcH);
                    const scale = Math.min(1, maxSide / srcMax);
                    canvas.width = Math.max(1, Math.round(srcW * scale));
                    canvas.height = Math.max(1, Math.round(srcH * scale));
                }
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    cleanup();
                    reject(new Error('Canvas context failed'));
                    return;
                }
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                canvas.width = 0;
                canvas.height = 0;
                cleanup();
                resolve(dataUrl);
            } catch (err) {
                cleanup();
                reject(err);
            }
        };

        video.onerror = () => {
            if (settled) return;
            settled = true;
            const errMsg = video.error?.message || 'Video element error';
            cleanup();
            reject(new Error(errMsg));
        };

        video.src = videoUrl;
    });

    return attempt(true).catch((err) => {
        // 如果跨域匿名请求失败，尝试不带 crossOrigin 重试
        if (videoUrl.startsWith('http')) {
            return attempt(false);
        }
        throw err;
    });
}

/** 抽帧为 JPEG Blob（避免 data URL 字符串长期占堆；用完可直接落盘） */
export function extractFrameBlobFromVideo(
    videoUrl: string,
    timeSeconds: number,
    opts?: ExtractFrameOptions,
): Promise<Blob> {
    if (isRemoteHttpUrl(videoUrl) && isTauriEnvironment()) {
        return resolveVideoFrameSource(videoUrl).then(source => extractFrameBlobFromVideo(source, timeSeconds, opts));
    }
    const preserveOriginal = opts?.preserveOriginal ?? true;
    const maxSide = opts?.maxSide ?? 1080;
    const quality = opts?.quality ?? 0.92;
    return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        let settled = false;
        let capturing = false;
        const cleanup = () => {
            clearTimeout(timer);
            video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null;
            video.removeAttribute('src');
            video.load();
            video.remove();
        };
        const fail = (error: unknown) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
        };
        const timer = setTimeout(() => fail(new Error('视频截帧超时，请重试')), 15000);
        video.muted = true;
        video.playsInline = true;
        video.crossOrigin = videoUrl.startsWith('http') ? 'anonymous' : null;
        video.preload = 'auto';
        video.onloadedmetadata = () => {
            const duration = Number.isFinite(video.duration) ? video.duration : 0;
            const hasDuration = duration > 0;
            const safeTime = hasDuration
                ? Math.max(0, Math.min(timeSeconds, duration - 0.001))
                : Math.max(0, timeSeconds);
            video.currentTime = safeTime;
        };
        const capture = () => {
            if (settled || capturing || video.seeking || video.readyState < 2) return;
            capturing = true;
            const canvas = document.createElement('canvas');
            try {
                const srcW = video.videoWidth;
                const srcH = video.videoHeight;
                if (!srcW || !srcH) throw new Error('视频画面尚未加载');
                if (preserveOriginal) {
                    canvas.width = srcW;
                    canvas.height = srcH;
                } else {
                    const srcMax = Math.max(srcW, srcH);
                    const scale = Math.min(1, maxSide / srcMax);
                    canvas.width = Math.max(1, Math.round(srcW * scale));
                    canvas.height = Math.max(1, Math.round(srcH * scale));
                }
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    throw new Error('Canvas context failed');
                }
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                canvas.toBlob(
                    (blob) => {
                        canvas.width = 0;
                        canvas.height = 0;
                        if (settled) return;
                        if (!blob || !blob.size) {
                            fail(new Error('抽帧 Blob 为空'));
                            return;
                        }
                        settled = true;
                        cleanup();
                        resolve(blob);
                    },
                    'image/jpeg',
                    quality,
                );
            } catch (error) {
                canvas.width = 0;
                canvas.height = 0;
                fail(error);
            }
        };
        video.onseeked = capture;
        // 0 秒首帧可能没有 seeked；loadeddata 也可交付已解码的首帧。
        video.onloadeddata = () => { if (timeSeconds <= 0) capture(); };
        video.onerror = () => {
            fail(new Error(video.error?.message || 'Video element error'));
        };
        video.src = videoUrl;
    });
}

/**
 * 抽帧结果 → 图片输入节点 content/settings。
 * 全局 OSS 开启时上传 images/ + thumbnails/（URL-only）；失败或未开启则落本地 asset。
 */
export async function persistExtractedFrameForInputImage(
    frame: Blob | string,
    label: string,
    opts?: { sourceNodeId?: string },
): Promise<{ content: string; settings: Record<string, unknown> }> {
    let blob: Blob;
    if (typeof frame === 'string') {
        const res = await fetch(frame);
        blob = await res.blob();
    } else {
        blob = frame;
    }
    if (!blob?.size) throw new Error('抽帧结果为空');

    const {
        isGlobalOssUploadEnabled,
        uploadGlobalMaterialImage,
        buildUrlOnlyNodePatch,
    } = await import('./globalOssMaterial');
    const { detectAnimatedImageBlob } = await import('./animatedImageDisplay');
    const mimeHint = (blob.type || 'image/jpeg').split(';')[0].trim() || 'image/jpeg';
    let extHint = 'jpg';
    if (mimeHint.includes('png')) extHint = 'png';
    else if (mimeHint.includes('webp')) extHint = 'webp';
    else if (mimeHint.includes('gif')) extHint = 'gif';
    const animated = await detectAnimatedImageBlob(blob, `frame.${extHint}`);
    const animatedSettings = animated ? { animatedImage: true } : {};
    if (isGlobalOssUploadEnabled()) {
        try {
            const file = new File(
                [blob],
                `video_frame_${label}_${Date.now()}.${extHint}`,
                { type: mimeHint },
            );
            const uploaded = await uploadGlobalMaterialImage(file);
            const patch = buildUrlOnlyNodePatch(uploaded, {
                mediaType: 'image',
                ...animatedSettings,
            });
            return {
                content: String(patch.content || uploaded.displayUrl),
                settings: {
                    mediaType: 'image',
                    ...animatedSettings,
                    ...((patch.settings || {}) as Record<string, unknown>),
                },
            };
        } catch (e) {
            console.warn('[videoFrameExtract] 帧图上传 OSS 失败，回退本地:', e);
        }
    }

    const sourceId = String(opts?.sourceNodeId || 'frame').replace(/[^\w.-]+/g, '_').slice(0, 48);
    const assetId = `video_frame_${sourceId}_${label}_${Date.now()}`;
    const { assetStore } = await import('./assetStore');
    await assetStore.init();
    await assetStore.saveBlobAsset(assetId, blob, `file://video-frame-${label}`);
    let savedToLocalDisk = false;
    try {
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
            '../hooks/useCacheDirectory'
        );
        const { isCanvasLocalCacheMode } = await import('./canvasStorageMode');
        if (isCanvasLocalCacheMode()) {
            await ensureCacheRootReadyForWrite();
            if (localCacheManager.isAvailable()) {
                savedToLocalDisk = await localCacheManager.saveAsset(
                    assetId,
                    blob,
                    blob.type || 'image/jpeg',
                    `file://video-frame-${label}`,
                );
            }
        }
    } catch {
        /* 落盘失败仍可用 IDB */
    }
    // 本地缓存：先落 preview 再创建节点。禁止把 images/ 原图收成 content_ref，
    // 否则轻壳拒掉超大 dataURL，抽帧节点一直显示「图片加载中」。
    if (!animated && savedToLocalDisk) {
        try {
            const { ensureLocalPreviewDisplayUrl } = await import('./historyLocalAssetResolve');
            const { PREVIEW_CALLBACK_MAX_DIM } = await import('./helpers');
            const { localCacheManager } = await import('../hooks/useCacheDirectory');
            const rawPreview = await ensureLocalPreviewDisplayUrl(assetId, {
                maxDim: PREVIEW_CALLBACK_MAX_DIM,
                allowVideoOriginal: false,
            });
            const meta = localCacheManager.getAssetManifestMeta(assetId);
            const diskFileName = String(meta?.fileName || '')
                .replace(/^.*[/\\]/, '')
                .trim();
            const display = buildLocalCacheExtractedFrameDisplay(
                assetId,
                rawPreview || '',
                animatedSettings,
                diskFileName || undefined,
            );
            if (display) return display;
        } catch (error) {
            console.warn('[videoFrameExtract] 本地预览生成失败，回退 content_ref:', error);
        }
    }
    const displayUrl = await assetStore.getAssetUrl(assetId);
    if (!displayUrl) throw new Error('保存帧图失败');
    const { contentStore } = await import('./contentStore');
    let stored = displayUrl;
    if (!animated) {
        try {
            stored = await contentStore.storeImageUrlAsRef(displayUrl);
        } catch {
            /* 回退 displayUrl */
        }
    }
    if (contentStore.isContentRef(stored) && displayUrl.startsWith('blob:')) {
        try {
            URL.revokeObjectURL(displayUrl);
        } catch {
            /* ignore */
        }
    }
    return {
        content: stored,
        settings: patchInputImageAssetSettings(
            { mediaType: 'image', ...animatedSettings },
            assetId,
            contentStore.isContentRef(stored) ? undefined : stored,
        ),
    };
}

