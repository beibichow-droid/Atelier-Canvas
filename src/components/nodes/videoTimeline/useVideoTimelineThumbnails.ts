import { useEffect, useMemo, useState } from 'react';
import type { VideoTimelineSource, VideoTimelineThumbnail } from './types';
import { BoundedLruCache } from '../../../utils/boundedLruCache';

const THUMB_WIDTH = 96;
const THUMB_HEIGHT = 64;
const MAX_THUMBNAILS = 32;
const MAX_CONCURRENT = 3;
const LOAD_TIMEOUT_MS = 12000;
const SEEK_EPSILON = 0.02;
/** 每个视频源最多 32 张 dataURL 帧；以前视频个数不限，导入越多常驻越大。按最近使用保留 24 个源。 */
const thumbnailCache = new BoundedLruCache<VideoTimelineThumbnail[]>({ maxEntries: 24 });
const pendingThumbnailJobs = new Map<string, Promise<VideoTimelineThumbnail[]>>();
let runningJobs = 0;
const jobWaiters: Array<() => void> = [];

async function withThumbnailSlot<T>(task: () => Promise<T>): Promise<T> {
    if (runningJobs >= MAX_CONCURRENT) await new Promise<void>((resolve) => jobWaiters.push(resolve));
    runningJobs += 1;
    try {
        return await task();
    } finally {
        runningJobs -= 1;
        jobWaiters.shift()?.();
    }
}

function sourceKey(source: VideoTimelineSource): string {
    return `${source.id}|${source.previewUrl || source.url}|${source.duration}|${source.width}x${source.height}`;
}

function waitForIdle(): Promise<void> {
    return new Promise((resolve) => {
        const requestIdle = window.requestIdleCallback?.bind(window);
        if (typeof requestIdle === 'function') {
            requestIdle(() => resolve(), { timeout: 700 });
            return;
        }
        globalThis.setTimeout(resolve, 180);
    });
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
    return new Promise((resolve, reject) => {
        if (!Number.isFinite(video.duration) || video.duration <= 0) {
            reject(new Error('Failed to seek thumbnail source'));
            return;
        }
        const target = Math.max(0, Math.min(time, video.duration));
        if (Math.abs(video.currentTime - target) <= SEEK_EPSILON) {
            resolve();
            return;
        }
        let settled = false;
        const timeout = window.setTimeout(() => finish(new Error('seek timeout')), LOAD_TIMEOUT_MS);
        const finish = (error?: Error) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeout);
            video.onseeked = null;
            video.onerror = null;
            error ? reject(error) : resolve();
        };
        video.onseeked = () => finish();
        video.onerror = () => finish(new Error('seek failed'));
        video.currentTime = target;
    });
}

async function generateSourceThumbnails(
    source: VideoTimelineSource,
    cancelled: () => boolean,
): Promise<VideoTimelineThumbnail[]> {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const playbackUrl = source.previewUrl || source.url;
    if (/^https?:/i.test(playbackUrl)) video.crossOrigin = 'anonymous';

    await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('metadata timeout')), LOAD_TIMEOUT_MS);
        video.onloadedmetadata = () => {
            window.clearTimeout(timeout);
            resolve();
        };
        video.onerror = () => {
            window.clearTimeout(timeout);
            reject(new Error('metadata failed'));
        };
        video.src = playbackUrl;
        video.load();
    });

    // loadedmetadata does not guarantee that frame 0 has been decoded. Drawing
    // immediately here produced a black first tile on some Chromium builds.
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        await new Promise<void>((resolve, reject) => {
            const timeout = window.setTimeout(() => reject(new Error('first frame timeout')), 5000);
            video.onloadeddata = () => {
                window.clearTimeout(timeout);
                video.onloadeddata = null;
                video.onerror = null;
                resolve();
            };
            video.onerror = () => {
                window.clearTimeout(timeout);
                video.onloadeddata = null;
                video.onerror = null;
                reject(new Error('first frame failed'));
            };
        });
    }

    const canvas = document.createElement('canvas');
    canvas.width = THUMB_WIDTH;
    canvas.height = THUMB_HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) return [];

    const sampleCount = Math.min(MAX_THUMBNAILS, Math.max(4, Math.ceil(source.duration / 1.2)));
    const thumbnails: VideoTimelineThumbnail[] = [];
    for (let index = 0; index < sampleCount; index += 1) {
        if (cancelled()) break;
        const time = Math.min(
            Math.max(0, source.duration - 0.001),
            (index / Math.max(1, sampleCount - 1)) * source.duration,
        );
        await seek(video, time);
        const sourceAspect = (video.videoWidth || 1) / (video.videoHeight || 1);
        const targetAspect = THUMB_WIDTH / THUMB_HEIGHT;
        let sx = 0;
        let sy = 0;
        let sw = video.videoWidth;
        let sh = video.videoHeight;
        if (sourceAspect > targetAspect) {
            sw = sh * targetAspect;
            sx = (video.videoWidth - sw) / 2;
        } else {
            sh = sw / targetAspect;
            sy = (video.videoHeight - sh) / 2;
        }
        context.drawImage(video, sx, sy, sw, sh, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
        thumbnails.push({ time, url: canvas.toDataURL('image/jpeg', 0.68) });
        // Let pointer/viewport work run between frame decodes. Without this yield,
        // a long source can visibly stall the canvas while its filmstrip is built.
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    }
    video.removeAttribute('src');
    video.load();
    return thumbnails;
}

function getOrCreateThumbnailJob(source: VideoTimelineSource): Promise<VideoTimelineThumbnail[]> {
    const key = sourceKey(source);
    const cached = thumbnailCache.get(key);
    if (cached) return Promise.resolve(cached);
    const pending = pendingThumbnailJobs.get(key);
    if (pending) return pending;

    const job = withThumbnailSlot(async () => {
        await waitForIdle();
        try {
            return await generateSourceThumbnails(source, () => false);
        } catch (error) {
            if (!source.previewUrl || source.previewUrl === source.url) throw error;
            return generateSourceThumbnails({ ...source, previewUrl: undefined }, () => false);
        }
    })
        .then((result) => {
            if (result.length > 0) thumbnailCache.set(key, result);
            return result;
        })
        .finally(() => pendingThumbnailJobs.delete(key));
    pendingThumbnailJobs.set(key, job);
    return job;
}

export function useVideoTimelineThumbnails(sources: VideoTimelineSource[], enabled = true) {
    const signature = sources.map(sourceKey).join('\u0001');
    const initial = useMemo(() => {
        const result: Record<string, VideoTimelineThumbnail[]> = {};
        for (const source of sources) {
            const cached = thumbnailCache.get(sourceKey(source));
            if (cached) result[source.id] = cached;
        }
        return result;
    }, [signature]);
    const [thumbnails, setThumbnails] = useState<Record<string, VideoTimelineThumbnail[]>>(initial);
    const [generatingIds, setGeneratingIds] = useState<string[]>([]);

    useEffect(() => {
        let isCancelled = false;
        setThumbnails(initial);
        if (!enabled) {
            setGeneratingIds([]);
            return () => { isCancelled = true; };
        }
        const stills = sources.filter((source) => source.kind === 'image' && source.url);
        if (stills.length > 0) {
            setThumbnails((current) => {
                const next = { ...current };
                for (const source of stills) next[source.id] = [{ time: 0, url: source.posterUrl || source.url }];
                return next;
            });
        }
        const missing = sources.filter((source) => source.kind !== 'image' && !initial[source.id]?.length);
        setGeneratingIds(missing.map((source) => source.id));
        void (async () => {
            await Promise.all(missing.map(async (source) => {
                try {
                    const result = await getOrCreateThumbnailJob(source);
                    if (!isCancelled && result.length > 0) {
                        setThumbnails((current) => ({ ...current, [source.id]: result }));
                    }
                } catch (error) {
                    console.warn('[VideoTimeline] thumbnail generation skipped:', error);
                } finally {
                    if (!isCancelled) {
                        setGeneratingIds((current) => current.filter((id) => id !== source.id));
                    }
                }
            }));
        })();
        return () => { isCancelled = true; };
    }, [signature, initial, enabled]);

    return { thumbnails, generatingIds };
}
