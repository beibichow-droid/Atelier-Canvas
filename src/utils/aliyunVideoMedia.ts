import { resolveAgentImageUrlForApi, resolveAgentVideoUrlForOss } from './agentAliyunOssMedia';
import { getBlobFromUrl } from '../hooks/useGeneration/helpers';
import { uploadFileToGlobalMaterialMusicOss } from './mediaHostingOss';
import { cropAudioFile } from './audioUploader';
import { normalizeOssPublicHttpUrl, resolveGlobalOssThumbnailToOriginalUrl } from './globalOssMaterial';

export async function uploadAliyunVideoAudio(file: File, segment?: { startTime: number; endTime: number }): Promise<string> {
    const cropped = segment ? new File([await cropAudioFile(file, segment.startTime, segment.endTime)], 'wan-audio.wav', { type: 'audio/wav' }) : file;
    return uploadFileToGlobalMaterialMusicOss(cropped);
}

/** 百炼不提供中转站 /v1/files；图片可内联，音视频使用公网素材。 */
export async function resolveAliyunVideoMediaUrl(raw: string, mediaType: 'image' | 'video' | 'audio', assetId?: string): Promise<string> {
    if (mediaType === 'image' && /^https?:\/\//i.test(raw)) {
        return resolveGlobalOssThumbnailToOriginalUrl(raw) || normalizeOssPublicHttpUrl(raw) || raw;
    }
    if (/^(https?:\/\/|oss:\/\/)/i.test(raw)) return raw;
    if (mediaType === 'image') {
        return resolveAgentImageUrlForApi(raw, { useOss: false, purpose: 'gen', assetId });
    }
    if (mediaType === 'video') return resolveAgentVideoUrlForOss(raw, assetId);
    const blob = await getBlobFromUrl(raw);
    return uploadAliyunVideoAudio(new File([blob], `wan-audio.${blob.type.includes('wav') ? 'wav' : 'mp3'}`, { type: blob.type }));
}
