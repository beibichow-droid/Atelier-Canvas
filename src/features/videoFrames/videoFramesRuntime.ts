import { assetStore } from '../../utils/assetStore';
import { readLocalPreviewThumbnailAsUrl } from '../../utils/historyLocalAssetResolve';
import { blobToDataURL } from '../../hooks/useGeneration/helpers';
import { isGlobalOssUploadEnabled, uploadGlobalMaterialVideo, persistHistoryListThumbnailLocal } from '../../utils/globalOssMaterial';
import { localMediaUrl } from '../localEdit/localEditRuntime';
import { matteOriginalBlob } from '../imageMatte/imageMatteRuntime';
import { frameSampleSize, frameTimes, frameProblem, type FrameDraft, type FrameRecipe, type FrameVideo, type VideoFrame } from './videoFrames';

export type FramesOutput = { blob: Blob; thumbnail: Blob; width: number; height: number; stats: { index: number; hash: string; signature: number[]; bounds: VideoFrame['bounds']; width: number; height: number; rawThumbnail: Blob }[]; previews: { index: number; blob: Blob }[]; index: unknown };
const canvasBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('视频帧读取失败。')), 'image/png'));
async function openVideo(url: string, signal: AbortSignal) {
    const video = document.createElement('video'); video.muted = true; video.playsInline = true; video.preload = 'auto';
    if (/^https?:/.test(url)) video.crossOrigin = 'anonymous';
    const dispose = () => { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); };
    try {
        await new Promise<void>((resolve, reject) => {
            const finish = (error?: Error) => { clearTimeout(timer); signal.removeEventListener('abort', aborted); video.onloadeddata = video.onerror = null; error ? reject(error) : resolve(); };
            const aborted = () => finish(new DOMException('已停止读取视频。', 'AbortError')), timer = window.setTimeout(() => finish(new Error('视频读取超时，请重新选择文件。')), 30000);
            video.onloadeddata = () => finish(); video.onerror = () => finish(new Error('此视频无法解码，请使用当前系统支持的 MP4 或 WebM。')); signal.addEventListener('abort', aborted, { once: true });
            if (signal.aborted) { aborted(); return; } video.src = url;
        });
        if (!Number.isFinite(video.duration) || video.duration <= 0 || video.duration > 86400 || !video.videoWidth || video.videoWidth * video.videoHeight > 16777216) throw new Error('视频时长或尺寸无效，单帧最多支持 1677 万像素。');
        video.pause(); return { video, dispose };
    } catch (error) { dispose(); throw error; }
}
async function seekVideo(video: HTMLVideoElement, time: number, signal: AbortSignal) {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
        const done = (error?: Error) => { clearTimeout(timer); signal.removeEventListener('abort', aborted); video.onseeked = video.onerror = null; error ? reject(error) : resolve(); };
        const aborted = () => done(new DOMException('已停止抽帧。', 'AbortError')), timer = window.setTimeout(() => done(new Error('视频定位超时，请缩小时间范围后重试。')), 20000);
        video.onseeked = () => done(); video.onerror = () => done(new Error('视频帧解码失败。')); signal.addEventListener('abort', aborted, { once: true });
        if (Math.abs(video.currentTime - time) < .00001 && video.readyState >= 2 && !video.seeking) done(); else video.currentTime = time;
    });
    signal.throwIfAborted();
}
export async function importFrameVideo(file: File, signal: AbortSignal): Promise<FrameVideo> {
    if (!file.size || file.size > 512 * 1024 * 1024 || !(/^video\//.test(file.type) || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name))) throw new Error('请选择不超过 512 MB 的视频文件。');
    const url = URL.createObjectURL(file); let opened: Awaited<ReturnType<typeof openVideo>> | undefined;
    try {
        opened = await openVideo(url, signal); const { video } = opened, width = video.videoWidth, height = video.videoHeight, duration = video.duration, ratio = Math.min(1, 512 / Math.max(width, height));
        const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) });
        canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height); const poster = await canvasBlob(canvas); canvas.width = canvas.height = 1; signal.throwIfAborted();
        if (isGlobalOssUploadEnabled()) { const uploaded = await uploadGlobalMaterialVideo(file); signal.throwIfAborted(); return { url: uploaded.remoteUrl, thumbnailUrl: uploaded.posterUrl || await blobToDataURL(poster), width, height, duration, name: file.name }; }
        await assetStore.init(); const assetId = `video_frames_${crypto.randomUUID()}`;
        if (!await assetStore.saveBlobAsset(assetId, file, 'file://video-frames-source')) throw new Error('视频保存到画布缓存失败。');
        await persistHistoryListThumbnailLocal(assetId, new File([poster], `${assetId}.png`, { type: 'image/png' })); signal.throwIfAborted();
        return { url: '', assetId, thumbnailUrl: await blobToDataURL(poster), width, height, duration, name: file.name };
    } finally { opened?.dispose(); URL.revokeObjectURL(url); }
}
export async function captureVideoFrames(draft: FrameDraft, signal: AbortSignal, progress: (n: number) => void) {
    const problem = frameProblem(draft); if (problem) throw new Error(problem);
    const opened = await openVideo(await localMediaUrl(draft.source!), signal), video = opened.video, size = frameSampleSize(draft.source!, draft.options), times = frameTimes(video.duration, draft.options), sources: Blob[] = [];
    const canvas = Object.assign(document.createElement('canvas'), size), context = canvas.getContext('2d')!, o = draft.options; let bytes = 0;
    try {
        if (video.videoWidth !== draft.source!.width || video.videoHeight !== draft.source!.height) throw new Error('视频尺寸与保存的信息不符，请重新导入。');
        for (const [i, time] of times.entries()) {
            await seekVideo(video, time, signal); context.imageSmoothingEnabled = !o.nearest;
            context.drawImage(video, o.left, o.top, video.videoWidth - o.left - o.right, video.videoHeight - o.top - o.bottom, 0, 0, size.width, size.height);
            const blob = await canvasBlob(canvas); signal.throwIfAborted(); bytes += blob.size;
            if (bytes > 128 * 1024 * 1024) throw new Error('采样图像超过 128 MB，请减小采样长边或帧数。');
            sources.push(blob); progress((i + 1) / times.length * 45);
        }
        return { sources, times };
    } finally { opened.dispose(); canvas.width = canvas.height = 1; }
}
export function runFramesWorker<T = FramesOutput>(input: Record<string, unknown>, signal: AbortSignal, progress: (n: number) => void = () => {}): Promise<T> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(new URL('./videoFrames.worker.ts', import.meta.url), { type: 'module' });
        const stop = () => { worker.terminate(); signal.removeEventListener('abort', aborted); }, aborted = () => { stop(); reject(new DOMException('已停止序列帧处理。', 'AbortError')); };
        signal.addEventListener('abort', aborted, { once: true }); worker.onerror = () => { stop(); reject(new Error('序列帧处理失败，请重试。')); };
        worker.onmessage = event => { if (typeof event.data.progress === 'number') { progress(event.data.progress); return; } stop(); if (event.data.error) reject(new Error(event.data.error)); else resolve(event.data); }; worker.postMessage(input);
    });
}
export async function readVideoFrameSources(frames: VideoFrame[], signal: AbortSignal) {
    const sources: Blob[] = []; let bytes = 0;
    for (const frame of frames) { signal.throwIfAborted(); const blob = await matteOriginalBlob(frame.media); bytes += blob.size; if (bytes > 128 * 1024 * 1024) throw new Error('采样图像超过 128 MB，请减少帧数后重试。'); sources.push(blob); } return sources;
}
export async function storeVideoFramePreview(blob: Blob, id: string) {
    if (await persistHistoryListThumbnailLocal(id, blob)) {
        const preview = await readLocalPreviewThumbnailAsUrl(id); if (preview) return { preview, previewAssetId: id };
    }
    return { preview: await blobToDataURL(blob) };
}
export async function restoreVideoFramePreviews(recipe: FrameRecipe): Promise<FrameRecipe> {
    const frames: VideoFrame[] = [];
    for (const frame of recipe.frames) frames.push({ ...frame, preview: frame.previewAssetId ? await readLocalPreviewThumbnailAsUrl(frame.previewAssetId).catch(() => null) || frame.preview : frame.preview });
    return { ...recipe, frames };
}
