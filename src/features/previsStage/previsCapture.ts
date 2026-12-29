import { fixWebmDuration } from '@fix-webm-duration/fix';

/** 把截图缩成小 JPEG，用于时间线缩略图和节点封面。 */
export async function downscaleDataUrl(dataUrl: string, maxWidth: number, quality = 0.72): Promise<string> {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const scale = Math.min(1, maxWidth / Math.max(1, image.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return dataUrl;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
}

/** 逐帧图片按帧率录成视频；浏览器不支持 MediaRecorder 时返回 null。 */
export async function encodeFramesToVideo(frames: string[], fps: number, signal?: AbortSignal): Promise<{ blob: Blob; extension: 'webm' | 'mp4' } | null> {
    if (!frames.length || typeof MediaRecorder === 'undefined') return null;
    const first = new Image();
    first.src = frames[0];
    await first.decode();
    const canvas = document.createElement('canvas');
    // 编码器要求偶数尺寸。
    canvas.width = first.naturalWidth - (first.naturalWidth % 2);
    canvas.height = first.naturalHeight - (first.naturalHeight % 2);
    const context = canvas.getContext('2d');
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
    if (!context || !mime) return null;
    const recorder = new MediaRecorder(canvas.captureStream(fps), { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    const stopped = new Promise<void>(resolve => { recorder.onstop = () => resolve(); });
    const startedAt = performance.now();
    recorder.start(200);
    for (const [index, url] of frames.entries()) {
        if (signal?.aborted) break;
        const image = new Image();
        image.src = url;
        await image.decode();
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        // 按绝对时间排帧，避免图片解码和定时器误差逐帧累积到视频时长。
        const remaining = startedAt + (index + 1) * 1000 / fps - performance.now();
        await new Promise(resolve => window.setTimeout(resolve, Math.max(0, remaining)));
    }
    const durationMs = performance.now() - startedAt;
    recorder.stop();
    await stopped;
    signal?.throwIfAborted();
    const blob = new Blob(chunks, { type: mime });
    if (mime.includes('mp4')) return { blob, extension: 'mp4' };
    // MediaRecorder 的 WebM 缺少总时长；写入实际录制时长，让播放器可显示时长和拖动进度。
    return { blob: await fixWebmDuration(blob, durationMs, { logger: false }), extension: 'webm' };
}

export const nextPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

/** 多张镜头抽查图拼成一张联系表，便于在对话里一次查看。 */
export async function composeContactSheet(urls: string[], columns = 3, cellWidth = 320): Promise<string | null> {
    if (!urls.length) return null;
    const images = await Promise.all(urls.map(async url => { const image = new Image(); image.src = url; await image.decode(); return image; }));
    const aspect = images[0].naturalWidth / Math.max(1, images[0].naturalHeight);
    const cellHeight = Math.round(cellWidth / aspect);
    const cols = Math.min(columns, images.length);
    const rows = Math.ceil(images.length / cols);
    const gap = 4;
    const canvas = document.createElement('canvas');
    canvas.width = cols * cellWidth + (cols - 1) * gap;
    canvas.height = rows * cellHeight + (rows - 1) * gap;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = '#111';
    context.fillRect(0, 0, canvas.width, canvas.height);
    images.forEach((image, i) => context.drawImage(image, (i % cols) * (cellWidth + gap), Math.floor(i / cols) * (cellHeight + gap), cellWidth, cellHeight));
    return canvas.toDataURL('image/jpeg', 0.8);
}
