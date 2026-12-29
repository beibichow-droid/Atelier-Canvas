import { isCanvasOssDisplayMode } from './canvasStorageMode';
import { MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT } from './mediaHostingOss';
import { getCanvasPanning, getCanvasZooming, subscribeCanvasPanActivity, subscribeCanvasZoomActivity } from './canvasDragState';

// 只管理主动登记的生成装饰播放器，用户视频不进入此集合。
const players = new Map<HTMLVideoElement, boolean>();
const externalFreezes = new WeakSet<HTMLVideoElement>();
let stopActivity: (() => void) | undefined;
let resumeTimer: ReturnType<typeof setTimeout> | undefined;

function clearResumeTimer() {
    if (resumeTimer !== undefined) clearTimeout(resumeTimer);
    resumeTimer = undefined;
}

function shouldPauseDecorationVideo(video: HTMLVideoElement, wasPaused: boolean): boolean {
    if ((getCanvasPanning() || getCanvasZooming()) && video.closest('#canvas-bg')) return true;
    const external = externalFreezes.has(video);
    if (!external) return false;
    if (isCanvasOssDisplayMode() && video.closest('#canvas-bg')) return true;
    return wasPaused;
}

function syncPlayers() {
    clearResumeTimer();
    for (const [video, wasPaused] of players) {
        const paused = shouldPauseDecorationVideo(video, wasPaused);
        players.set(video, paused);
        if (paused) {
            if (!video.paused) video.pause();
        } else if (wasPaused) {
            void video.play().catch(() => {});
        }
    }
}

function onActivity() {
    clearResumeTimer();
    resumeTimer = setTimeout(syncPlayers, 0);
}

/** 全局冻结器拥有的暂停必须独立保留，松手不能提前解除分组执行等冻结。 */
export function setGenerationDecorationExternalFreeze(video: HTMLVideoElement, frozen: boolean): void {
    if (!players.has(video)) return;
    if (frozen) {
        externalFreezes.add(video);
        if (!isCanvasOssDisplayMode() || !video.closest('#canvas-bg')) return;
        players.set(video, true);
        if (!video.paused) video.pause();
    } else if (externalFreezes.delete(video)) {
        onActivity();
    }
}

/** 手势只暂停生成装饰视频，保留当前帧；不接管用户视频。 */
export function registerGenerationDecorationVideo(video: HTMLVideoElement): () => void {
    players.set(video, false);
    const guardPlay = () => {
        if (players.get(video)) video.pause();
    };
    video.addEventListener('play', guardPlay);
    if (!stopActivity) {
        const stopPan = subscribeCanvasPanActivity(syncPlayers);
        const stopZoom = subscribeCanvasZoomActivity(syncPlayers);
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, syncPlayers);
        stopActivity = () => {
            stopPan();
            stopZoom();
            window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, syncPlayers);
        };
    }
    syncPlayers();
    return () => {
        video.removeEventListener('play', guardPlay);
        players.delete(video);
        externalFreezes.delete(video);
        if (players.size === 0) {
            stopActivity?.();
            stopActivity = undefined;
            clearResumeTimer();
        }
    };
}
