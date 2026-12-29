import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { stabilizeBlobUrlForVideoExtraction } from '../../utils/videoFrameExtract';
import { calcInputImageNodeDisplaySize } from '../../utils/imageOptimizer';
import {
    describeLocalInferenceFailure,
    loadOriginCleanVideoObjectUrl,
} from '../../utils/originCleanImage';
import { beginDepthJob, endDepthJob, estimateDepthPixels, isDepthSessionReady } from './depthWorkerClient';
import { fitDepthScale, type DepthPresetKey, DEPTH_PRESETS } from './depthPresets';
import { loadDepthModelBytes, pickDepthBackend } from './loadDepthModel';

export type DepthConvertProgress = { percent: number; text: string };

export async function resolveDepthVideoSource(
    node: CanvasNode | undefined,
    liveUrl: string,
): Promise<{ url: string; revoke: (() => void) | null }> {
    if (node) {
        const sett = (node.settings || {}) as Record<string, unknown>;
        const assetId =
            (typeof sett._localCacheAssetId === 'string' && sett._localCacheAssetId.trim()) ||
            (typeof sett._contentAssetId === 'string' && sett._contentAssetId.trim()) ||
            (typeof sett._assetId === 'string' && sett._assetId.trim()) ||
            '';
        if (assetId) {
            try {
                const { isCanvasLocalCacheMode } = await import('../../utils/canvasStorageMode');
                if (isCanvasLocalCacheMode()) {
                    const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                    await localCacheManager.ensureRestored();
                    const convertSrc = await localCacheManager.getConvertFileSrcForAsset(assetId);
                    if (convertSrc) return { url: convertSrc, revoke: null };
                }
            } catch {
                /* 本地没有再走公网 */
            }
        }
        const { getGenNodeOssVideoPlaybackUrl, getGenNodeOssOriginalUrl } = await import('../../utils/globalOssMaterial');
        const ossPlay = getGenNodeOssVideoPlaybackUrl(node);
        if (typeof ossPlay === 'string' && ossPlay.trim() && !/\/thumbnails\//i.test(ossPlay)) {
            return { url: ossPlay.trim(), revoke: null };
        }
        const oss = getGenNodeOssOriginalUrl(node);
        if (typeof oss === 'string' && oss.trim() && !/\/thumbnails\//i.test(oss)) {
            return { url: oss.trim(), revoke: null };
        }
        const ossRemote = String(sett._ossRemoteUrl || '').trim();
        if (ossRemote && /^https?:\/\//i.test(ossRemote) && !/\/thumbnails\//i.test(ossRemote)) {
            return { url: ossRemote, revoke: null };
        }
    }
    const live = String(liveUrl || '').trim();
    if (!live) throw new Error('无法解析视频地址');
    return stabilizeBlobUrlForVideoExtraction(live);
}

async function resolveOriginCleanDepthVideoSource(
    node: CanvasNode | undefined,
    liveUrl: string,
): Promise<{ url: string; revoke: (() => void) | null }> {
    const resolved = await resolveDepthVideoSource(node, liveUrl);
    try {
        const clean = await loadOriginCleanVideoObjectUrl(resolved.url);
        if (!clean.revoke) return resolved;
        return {
            url: clean.url,
            revoke: () => {
                clean.revoke?.();
                resolved.revoke?.();
            },
        };
    } catch (error) {
        resolved.revoke?.();
        throw new Error(describeLocalInferenceFailure(error, '源视频读取失败，请检查网络后重试'));
    }
}

export type ConvertDepthVideoOptions = {
    videoUrl: string;
    sourceNode?: CanvasNode;
    preset: DepthPresetKey;
    invert: boolean;
    smooth: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: DepthConvertProgress) => void;
    onPreviewFrame?: (canvas: OffscreenCanvas | HTMLCanvasElement) => void;
    onBackend?: (backend: string) => void;
};

function assertAlive(signal?: AbortSignal) {
    if (signal?.aborted) {
        const err = new Error('已取消深度转换');
        (err as Error & { cancelled?: boolean }).cancelled = true;
        throw err;
    }
}

function pickRecorderMime(): { mime: string; ext: 'mp4' | 'webm' } {
    const mp4 = ['video/mp4;codecs=avc1.42E01E', 'video/mp4'];
    const webm = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    for (const mime of mp4) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
            return { mime, ext: 'mp4' };
        }
    }
    for (const mime of webm) {
        if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
            return { mime, ext: 'webm' };
        }
    }
    return { mime: '', ext: 'webm' };
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const safe = Number.isFinite(video.duration)
            ? Math.max(0, Math.min(time, Math.max(0, video.duration - 0.001)))
            : Math.max(0, time);
        const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
            resolve();
        };
        const onError = () => {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
            reject(new Error(video.error?.message || '视频解码失败'));
        };
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('error', onError);
        if (Math.abs(video.currentTime - safe) < 0.0008) {
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onError);
            resolve();
            return;
        }
        video.currentTime = safe;
    });
}

async function loadVideo(url: string): Promise<HTMLVideoElement> {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
            if (!video.videoWidth) {
                reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法生成深度图'));
            }
        }, 800);
        video.onloadedmetadata = () => {
            window.clearTimeout(timer);
            if (!video.videoWidth) {
                reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法生成深度图'));
                return;
            }
            resolve();
        };
        video.onerror = () => {
            window.clearTimeout(timer);
            reject(new Error('当前浏览器无法解码该视频画面（可能是 HEVC 编码），无法生成深度图'));
        };
        video.src = url;
    });
    return video;
}

export async function convertDepthVideo(opts: ConvertDepthVideoOptions): Promise<{
    blob: Blob;
    width: number;
    height: number;
    frameCount: number;
    backend: string;
    fileName: string;
}> {
    const preset = DEPTH_PRESETS.find((item) => item.key === opts.preset) || DEPTH_PRESETS[0];
    const { url, revoke } = await resolveOriginCleanDepthVideoSource(opts.sourceNode, opts.videoUrl);
    let video: HTMLVideoElement | null = null;
    try {
        opts.onProgress?.({ percent: 1, text: '正在准备深度模型...' });
        const backend = await pickDepthBackend();
        opts.onBackend?.(backend);
        const model = isDepthSessionReady()
            ? undefined
            : { bytes: (await loadDepthModelBytes(backend, opts.onProgress, opts.signal)).slice(), backend };
        assertAlive(opts.signal);
        opts.onProgress?.({ percent: 17, text: isDepthSessionReady() ? '复用已加载的深度模型' : '正在初始化推理引擎...' });
        const begin = await beginDepthJob({ invert: opts.invert, smooth: opts.smooth }, undefined, model);
        opts.onBackend?.(begin.backend);
        assertAlive(opts.signal);

        opts.onProgress?.({ percent: 18, text: '正在读取源视频...' });
        video = await loadVideo(url);
        const srcW = video.videoWidth;
        const srcH = video.videoHeight;
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const size = fitDepthScale(srcW, srcH, preset);
        const fps = 24;
        const totalFrames = Math.max(1, Math.round((duration || 1 / fps) * fps));
        const { mime, ext } = pickRecorderMime();

        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = srcW;
        srcCanvas.height = srcH;
        const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
        const outCanvas = document.createElement('canvas');
        outCanvas.width = size.width;
        outCanvas.height = size.height;
        const outCtx = outCanvas.getContext('2d');
        if (!srcCtx || !outCtx) throw new Error('无法创建画布');
        outCtx.imageSmoothingEnabled = true;
        outCtx.imageSmoothingQuality = 'high';

        const stream = outCanvas.captureStream(0);
        const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
        const chunks: BlobPart[] = [];
        const recorder = typeof MediaRecorder !== 'undefined' && mime
            ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 })
            : null;
        if (!recorder) throw new Error('当前浏览器无法编码深度视频');
        recorder.ondataavailable = (e) => {
            if (e.data?.size) chunks.push(e.data);
        };
        const stopped = new Promise<void>((resolve, reject) => {
            recorder.onstop = () => resolve();
            recorder.onerror = () => reject(new Error('深度视频编码失败'));
        });
        recorder.start();

        let depthCanvas: HTMLCanvasElement | null = null;
        let depthCtx: CanvasRenderingContext2D | null = null;
        let index = 0;
        for (let i = 0; i < totalFrames; i++) {
            assertAlive(opts.signal);
            await seekVideo(video, i / fps);
            srcCtx.drawImage(video, 0, 0, srcW, srcH);
            let frame: ImageData;
            try {
                frame = srcCtx.getImageData(0, 0, srcW, srcH);
            } catch (error) {
                throw new Error(describeLocalInferenceFailure(error, '源视频无法交给本地模型处理，请重试'));
            }
            const depth = await estimateDepthPixels(frame);
            if (!depthCtx || !depthCanvas || depthCanvas.width !== depth.width || depthCanvas.height !== depth.height) {
                depthCanvas = document.createElement('canvas');
                depthCanvas.width = depth.width;
                depthCanvas.height = depth.height;
                depthCtx = depthCanvas.getContext('2d');
            }
            if (!depthCtx) throw new Error('无法创建深度画布');
            depthCtx.putImageData(new ImageData(depth.rgba, depth.width, depth.height), 0, 0);
            outCtx.drawImage(depthCanvas, 0, 0, size.width, size.height);
            if (typeof track?.requestFrame === 'function') {
                track.requestFrame();
            } else {
                await new Promise((resolve) => window.setTimeout(resolve, Math.round(1000 / fps)));
            }
            opts.onPreviewFrame?.(outCanvas);
            index++;
            const r = Math.min(index / totalFrames, 1);
            opts.onProgress?.({
                percent: Math.round(22 + r * 66),
                text: `深度推理 ${index}/${totalFrames} 帧`,
            });
        }
        if (index === 0) throw new Error('视频解码失败，未获取到任何帧');

        opts.onProgress?.({ percent: 90, text: '正在生成视频文件...' });
        recorder.stop();
        stream.getTracks().forEach((item) => item.stop());
        await stopped;
        const blob = new Blob(chunks, { type: recorder.mimeType || mime || 'video/webm' });
        if (!blob.size) throw new Error('深度转换结果无效，请重试');
        opts.onProgress?.({ percent: 100, text: '完成' });
        return {
            blob,
            width: size.width,
            height: size.height,
            frameCount: index,
            backend: begin.backend,
            fileName: `depth_video.${ext}`,
        };
    } finally {
        video?.removeAttribute('src');
        video?.load();
        video?.remove();
        revoke?.();
        endDepthJob().catch(() => {});
    }
}

export async function persistDepthVideoForInputImage(
    blob: Blob,
    opts: {
        sourceNodeId: string;
        width: number;
        height: number;
        fileName: string;
        source?: string;
        assetPrefix?: string;
        extraSettings?: Record<string, unknown>;
    },
): Promise<{ content: string; settings: Record<string, unknown>; videoPosterUrl?: string }> {
    const source = opts.source || 'video_depth';
    const assetPrefix = opts.assetPrefix || 'video_depth';
    const file = new File([blob], opts.fileName, { type: blob.type || 'video/mp4' });
    const { isGlobalOssUploadEnabled, uploadGlobalMaterialVideo, buildUrlOnlyNodePatch } =
        await import('../../utils/globalOssMaterial');
    const { createInstantVideoPosterPreview } = await import('../../utils/instantCanvasPreview');

    if (isGlobalOssUploadEnabled()) {
        try {
            const uploaded = await uploadGlobalMaterialVideo(file);
            const poster = await createInstantVideoPosterPreview(file, `${assetPrefix}_${opts.sourceNodeId}`);
            const patch = buildUrlOnlyNodePatch(uploaded, {
                mediaType: 'video',
                source,
                videoFileName: opts.fileName,
                imageSize: `${opts.width}×${opts.height}`,
                ...(poster?.url ? { videoPosterUrl: poster.url } : {}),
                ...(opts.extraSettings || {}),
            });
            return {
                content: String(patch.content || uploaded.displayUrl),
                settings: (patch.settings || {}) as Record<string, unknown>,
                videoPosterUrl: poster?.url || uploaded.posterUrl,
            };
        } catch (e) {
            console.warn(`[${source}] OSS 上传失败，回退本地:`, e);
        }
    }

    const sourceId = String(opts.sourceNodeId || assetPrefix).replace(/[^\w.-]+/g, '_').slice(0, 48);
    const assetId = `${assetPrefix}_${sourceId}_${Date.now()}`;
    const { assetStore } = await import('../../utils/assetStore');
    await assetStore.init();
    await assetStore.saveBlobAsset(assetId, blob, `file://${assetPrefix}/${opts.fileName}`, 'local');
    try {
        const { localCacheManager, ensureCacheRootReadyForWrite } = await import('../../hooks/useCacheDirectory');
        const { isCanvasLocalCacheMode } = await import('../../utils/canvasStorageMode');
        if (isCanvasLocalCacheMode()) {
            await ensureCacheRootReadyForWrite();
            if (localCacheManager.isAvailable()) {
                await localCacheManager.saveAsset(
                    assetId,
                    blob,
                    blob.type || 'video/mp4',
                    `file://${assetPrefix}/${opts.fileName}`,
                );
            }
        }
    } catch {
        /* IDB 仍可用 */
    }
    const displayUrl = await assetStore.getAssetUrl(assetId);
    if (!displayUrl) {
        throw new Error(
            source === 'video_aspect_crop' || source === 'video_crop'
                ? '保存裁剪视频失败'
                : source === 'video_lut'
                  ? '保存调色视频失败'
                  : source === 'video_compress'
                    ? '保存压缩视频失败'
                    : '保存深度视频失败',
        );
    }
    const poster = await createInstantVideoPosterPreview(file, assetId);
    const { mergeInputImageLocalCacheAssetSettings } = await import('../../utils/editImageHistoryLocalCache');
    return {
        content: displayUrl,
        videoPosterUrl: poster?.url,
        settings: {
            ...mergeInputImageLocalCacheAssetSettings({ mediaType: 'video' }, assetId),
            mediaType: 'video',
            source,
            videoFileName: opts.fileName,
            imageSize: `${opts.width}×${opts.height}`,
            ...(poster?.url ? { videoPosterUrl: poster.url } : {}),
            ...(opts.extraSettings || {}),
        },
    };
}

export async function placeDepthVideoNode(opts: {
    sourceNode: CanvasNode;
    persisted: { content: string; settings: Record<string, unknown>; videoPosterUrl?: string };
    width: number;
    height: number;
    nodes?: CanvasNode[];
    generateId: () => string;
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    nodeName?: string;
}): Promise<string> {
    const nodeW = opts.sourceNode.width ?? 300;
    const nodeH = opts.sourceNode.height ?? 200;
    const display = calcInputImageNodeDisplaySize(opts.width, opts.height);
    const id = opts.generateId();
    const created = createNode(
        id,
        'input-image',
        (opts.sourceNode.x ?? 0) + nodeW + 24,
        opts.sourceNode.y ?? 0,
        opts.nodeName || '深度视频',
        opts.persisted.settings,
        opts.nodes || [],
    );
    opts.setNodes((prev) => [
        ...prev,
        {
            ...created,
            content: opts.persisted.content,
            width: display.width || nodeW,
            height: display.height || nodeH,
            videoPosterUrl: opts.persisted.videoPosterUrl,
            settings: {
                ...created.settings,
                ...opts.persisted.settings,
                mediaType: 'video',
            },
        },
    ]);
    opts.setSelectedNodeId?.(id);
    return id;
}
