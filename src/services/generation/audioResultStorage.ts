import { downloadUrlToLocal } from '../../utils/helpers';
import { isSunoStreamingAudioUrl } from '../../utils/inputImageAudioStrip';

/** Gemini 网页交付的是下载的 MP3，本地与云端共用同一条历史记录。 */
export async function storeGeminiMusicResult(blob: Blob, historyId: string) {
    const assetId = 'music_' + historyId;
    const source = URL.createObjectURL(blob);
    try {
        const { playbackUrl, usedOss } = await resolveSunoMusicPlaybackUrl(source, assetId);
        if (usedOss) return { audioUrl: playbackUrl, _globalOssUrlOnly: true, _ossRemoteUrl: playbackUrl, _audioAssetId: undefined };
    } finally {
        URL.revokeObjectURL(source);
    }
    const { assetStore } = await import('../../utils/assetStore');
    const { localCacheManager } = await import('../../hooks/useCacheDirectory');
    const ref = 'local-asset://' + assetId;
    if (!await assetStore.saveBlobAsset(assetId, blob, ref, 'local')) throw new Error('Gemini 音频未能保存到本地。');
    const audioUrl = await localCacheManager.getConvertFileSrcForAsset(assetId) || ref;
    return { audioUrl, _globalOssUrlOnly: false, _ossRemoteUrl: undefined, _audioAssetId: assetId };
}

export const SUNO_STREAM_REDOWNLOAD_MS = 12_000;

export function persistSunoAudioToLocal(url: string, assetId: string, filename: string): Promise<void> {
    const run = () =>
        downloadUrlToLocal(url, assetId, filename).catch((err) => {
            console.error(`[Music] 下载音频失败:`, err);
        });
    return (async () => {
        await run();
        if (!isSunoStreamingAudioUrl(url)) return;
        await new Promise((resolve) => setTimeout(resolve, SUNO_STREAM_REDOWNLOAD_MS));
        await run();
    })();
}

/** 音乐 / 语音合成完成：全局 OSS 开启时上传音频（https / blob / data）并返回 OSS 播放地址 */
export async function resolveSunoMusicPlaybackUrl(
    sourceUrl: string,
    fileBaseName: string,
): Promise<{ playbackUrl: string; ossSettings: Record<string, unknown>; usedOss: boolean }> {
    const trimmed = String(sourceUrl || '').trim();
    if (!trimmed) {
        return { playbackUrl: '', ossSettings: {}, usedOss: false };
    }
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
        const {
            isGlobalOssUploadEnabled,
            uploadRemoteAudioResultToGlobalOss,
            OSS_REMOTE_URL_SETTING_KEY,
            OSS_URL_ONLY_MODE_KEY,
        } = await import('../../utils/globalOssMaterial');
        if (!isGlobalOssUploadEnabled()) {
            return { playbackUrl: trimmed, ossSettings: {}, usedOss: false };
        }
        console.log('[Audio] 开始上传全局 OSS (Music/)…', trimmed.slice(0, 80));
        const uploadPromise = uploadRemoteAudioResultToGlobalOss(trimmed, fileBaseName);
        const timeoutPromise = new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error('OSS upload timeout')), 300000);
        });
        const pair = await Promise.race([uploadPromise, timeoutPromise]);
        return {
            playbackUrl: pair.remoteUrl,
            usedOss: true,
            ossSettings: {
                [OSS_REMOTE_URL_SETTING_KEY]: pair.remoteUrl,
                [OSS_URL_ONLY_MODE_KEY]: true,
                _globalOssUrlOnly: true,
            },
        };
    } catch (e) {
        console.warn('[Audio] 全局 OSS 上传失败，回退原始 URL:', e);
        return { playbackUrl: trimmed, ossSettings: {}, usedOss: false };
    } finally {
        if (timeout !== undefined) clearTimeout(timeout);
    }
}

