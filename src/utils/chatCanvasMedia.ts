import { isOssVideoFrameProcessUrl } from './globalOssMaterial';
import { VIDEO_UPLOAD_EXTS } from './uploadFileMetadata';

export function isCanvasInputVideo(mediaType: unknown, sourceUrl: unknown): boolean {
    if (mediaType === 'video') return true;
    if (mediaType === 'audio' || typeof sourceUrl !== 'string') return false;
    if (/^data:/i.test(sourceUrl)) return /^data:video\//i.test(sourceUrl);
    const path = sourceUrl.split(/[?#]/, 1)[0];
    const ext = path.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
    const videoFile = VIDEO_UPLOAD_EXTS.some((videoExt) => videoExt === ext);
    const forceVideo = mediaType !== 'image' && /[?&]force_video_display=true(?:[&#]|$)/i.test(sourceUrl);
    return (videoFile || forceVideo) && !isOssVideoFrameProcessUrl(sourceUrl);
}
