import { extractFrameFromVideo, stabilizeBlobUrlForVideoExtraction } from '../../utils/videoFrameExtract';

const PREVIEW_OPTS = { preserveOriginal: true, quality: 0.92 } as const;

/** 从视频抽 1 帧给 LUT 左右对比，保持完整画幅不裁切 */
export async function extractLutPreviewFrames(videoUrl: string): Promise<string[]> {
    const live = String(videoUrl || '').trim();
    if (!live) return [];
    const { url, revoke } = await stabilizeBlobUrlForVideoExtraction(live);
    try {
        const duration = await readDuration(url);
        const time = duration > 0.2 ? duration * 0.5 : 0;
        const frame = await extractFrameFromVideo(url, time, PREVIEW_OPTS);
        return frame ? [frame] : [];
    } finally {
        revoke?.();
    }
}

function readDuration(url: string): Promise<number> {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'metadata';
        const done = (value: number) => {
            video.removeAttribute('src');
            try { video.load(); } catch { /* ignore */ }
            video.remove();
            resolve(value);
        };
        const timer = window.setTimeout(() => done(0), 8000);
        video.onloadedmetadata = () => {
            window.clearTimeout(timer);
            done(Number.isFinite(video.duration) ? video.duration : 0);
        };
        video.onerror = () => {
            window.clearTimeout(timer);
            done(0);
        };
        video.src = url;
    });
}
