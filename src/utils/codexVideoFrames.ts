const MAX_FRAMES = 8;

export function codexVideoFrameTimes(duration: number): number[] {
    if (!Number.isFinite(duration) || duration <= 0) return [];
    const count = Math.min(MAX_FRAMES, Math.max(1, Math.ceil(duration / 2)));
    return Array.from({ length: count }, (_, index) => Math.min(duration - 0.001, duration * (index + 0.5) / count));
}

/** Codex accepts images, so send bounded visual samples from the original video. */
export async function extractCodexVideoFrames(blob: Blob, signal?: AbortSignal): Promise<Array<{ time: number; url: string }>> {
    signal?.throwIfAborted();
    const source = URL.createObjectURL(blob);
    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    const frames: Array<{ time: number; url: string }> = [];
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    return new Promise((resolve, reject) => {
        let done = false;
        let times: number[] = [];
        let index = 0;
        const cleanup = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            video.onloadedmetadata = video.onseeked = video.onerror = null;
            video.pause();
            video.removeAttribute('src');
            video.load();
            video.remove();
            canvas.width = canvas.height = 0;
            URL.revokeObjectURL(source);
        };
        const finish = (error?: Error) => {
            if (done) return;
            done = true;
            cleanup();
            if (error) reject(error);
            else resolve(frames);
        };
        const onAbort = () => finish(new DOMException('已停止', 'AbortError'));
        const timer = setTimeout(() => finish(new Error('视频抽帧超时，请缩短视频后重试')), 60000);
        signal?.addEventListener('abort', onAbort, { once: true });
        video.onerror = () => finish(new Error('无法解码视频，请换用 MP4 或 WebM'));
        video.onloadedmetadata = () => {
            times = codexVideoFrameTimes(video.duration);
            if (!times.length) { finish(new Error('无法读取视频时长')); return; }
            const scale = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
            canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
            video.currentTime = times[0];
        };
        video.onseeked = () => {
            try {
                const context = canvas.getContext('2d');
                if (!context) throw new Error('无法创建视频画面');
                context.drawImage(video, 0, 0, canvas.width, canvas.height);
                frames.push({ time: times[index], url: canvas.toDataURL('image/jpeg', 0.78) });
                index += 1;
                if (index === times.length) finish();
                else video.currentTime = times[index];
            } catch (error) {
                finish(error instanceof Error ? error : new Error('视频抽帧失败'));
            }
        };
        video.src = source;
    });
}
