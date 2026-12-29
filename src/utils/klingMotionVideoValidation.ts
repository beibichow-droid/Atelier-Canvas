/** Shared by the node upload panel and the standalone motion tool. */
export async function validateKlingMotionVideo(file: File, options: { allowTrim?: boolean } = {}): Promise<number> {
    if (!/\.(mp4|mov)$/i.test(file.name)) throw new Error('仅支持 MP4 或 MOV 格式的视频文件');
    if (!options.allowTrim && file.size > 20 * 1024 * 1024) throw new Error('视频文件大小不能超过 20MB');
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        await new Promise<void>((resolve, reject) => {
            timer = setTimeout(() => reject(new Error('读取视频信息超时，请检查视频编码或重新选择文件')), 10000);
            video.onloadedmetadata = () => resolve();
            video.onerror = () => reject(new Error('无法读取视频信息'));
            video.preload = 'metadata'; video.src = url; video.load();
        });
        if (!Number.isFinite(video.duration)) throw new Error('无法读取视频时长');
        if (video.duration < 3) throw new Error('视频时长不能少于 3秒');
        if (video.duration > 10 && !options.allowTrim) throw new Error('视频时长不能超过 10秒');
        if (video.videoWidth < 720 || video.videoWidth > 2160 || video.videoHeight < 720 || video.videoHeight > 2160) {
            throw new Error(`视频尺寸不符合要求（当前: ${video.videoWidth}x${video.videoHeight}，要求: 720-2160px）`);
        }
        if (video.duration <= 10 && file.size > 20 * 1024 * 1024) throw new Error('视频文件大小不能超过 20MB');
        return video.duration;
    } finally {
        clearTimeout(timer); video.onloadedmetadata = null; video.onerror = null;
        video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url);
    }
}
