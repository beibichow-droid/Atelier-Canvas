import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { persistSunoAudioToLocal, resolveSunoMusicPlaybackUrl, storeGeminiMusicResult } from './audioResultStorage';
import { downloadUrlToLocal } from '../../utils/helpers';
import { isGlobalOssUploadEnabled, uploadRemoteAudioResultToGlobalOss } from '../../utils/globalOssMaterial';

const localAudio = vi.hoisted(() => ({ saveBlobAsset: vi.fn(), getConvertFileSrcForAsset: vi.fn() }));
vi.mock('../../utils/assetStore', () => ({ assetStore: localAudio }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: localAudio }));
vi.mock('../../utils/helpers', () => ({ downloadUrlToLocal: vi.fn() }));
vi.mock('../../utils/globalOssMaterial', () => ({ isGlobalOssUploadEnabled: vi.fn(),
    uploadRemoteAudioResultToGlobalOss: vi.fn(), OSS_REMOTE_URL_SETTING_KEY: '_ossRemoteUrl', OSS_URL_ONLY_MODE_KEY: '_ossUrlOnly' }));
beforeEach(() => {
    vi.resetAllMocks(); vi.useFakeTimers();
    vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(true);
    vi.mocked(downloadUrlToLocal).mockResolvedValue();
});
afterEach(() => { vi.useRealTimers(); });
describe('音频资源存储服务', () => {
    it('keeps a newly published Gemini MP3 in cloud history with its playable object URL', async () => {
        const remoteUrl = 'https://oss.invalid/Music/sample.mp3';
        vi.mocked(uploadRemoteAudioResultToGlobalOss).mockResolvedValue({ remoteUrl, displayUrl: remoteUrl });
        const result = await storeGeminiMusicResult(new Blob(['sample'], { type: 'audio/mpeg' }), 'track');
        expect(result).toEqual({ audioUrl: remoteUrl, _ossRemoteUrl: remoteUrl, _globalOssUrlOnly: true, _audioAssetId: undefined });
        expect(localAudio.saveBlobAsset).not.toHaveBeenCalled();
    });
    it.each([false, true])('retains the original Gemini MP3 in local history when cloud storage is off or fails (cloud=%s)', async enabled => {
        vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(enabled);
        vi.mocked(uploadRemoteAudioResultToGlobalOss).mockRejectedValue(new Error('offline'));
        localAudio.saveBlobAsset.mockResolvedValue(true);
        const blob = new Blob(['sample'], { type: 'audio/mpeg' });
        const result = await storeGeminiMusicResult(blob, 'track');
        expect(localAudio.saveBlobAsset).toHaveBeenCalledWith('music_track', blob, 'local-asset://music_track', 'local');
        expect(result).toEqual({ audioUrl: 'local-asset://music_track', _globalOssUrlOnly: false, _ossRemoteUrl: undefined, _audioAssetId: 'music_track' });
        expect(uploadRemoteAudioResultToGlobalOss).toHaveBeenCalledTimes(enabled ? 1 : 0);
    });
    it('上传成功返回原 OSS 标志，并清除超时定时器', async () => {
        vi.mocked(uploadRemoteAudioResultToGlobalOss).mockResolvedValue({ remoteUrl: 'https://oss.invalid/a.mp3', displayUrl: 'https://oss.invalid/a.mp3' });
        const result = await resolveSunoMusicPlaybackUrl(' https://audio.invalid/a.mp3 ', 'clip');
        expect(result).toMatchObject({ playbackUrl: 'https://oss.invalid/a.mp3', usedOss: true,
            ossSettings: { _ossRemoteUrl: 'https://oss.invalid/a.mp3', _ossUrlOnly: true, _globalOssUrlOnly: true } });
        expect(uploadRemoteAudioResultToGlobalOss).toHaveBeenCalledWith('https://audio.invalid/a.mp3', 'clip');
        expect(vi.getTimerCount()).toBe(0);
    });
    it('上传拒绝后回退直链，不留下定时器', async () => {
        vi.mocked(uploadRemoteAudioResultToGlobalOss).mockRejectedValue(new Error('拒绝上传'));
        expect(await resolveSunoMusicPlaybackUrl('https://audio.invalid/a.mp3', 'clip')).toEqual({
            playbackUrl: 'https://audio.invalid/a.mp3', usedOss: false, ossSettings: {} });
        expect(vi.getTimerCount()).toBe(0);
    });
    it('五分钟超时只回退地址，迟到上传不改变已返回结果', async () => {
        let resolve!: (pair: Awaited<ReturnType<typeof uploadRemoteAudioResultToGlobalOss>>) => void;
        vi.mocked(uploadRemoteAudioResultToGlobalOss).mockReturnValue(new Promise(done => { resolve = done; }));
        const pending = resolveSunoMusicPlaybackUrl('https://audio.invalid/a.mp3', 'clip');
        await vi.waitFor(() => expect(uploadRemoteAudioResultToGlobalOss).toHaveBeenCalledTimes(1));
        await vi.advanceTimersByTimeAsync(300000);
        const result = await pending; resolve({ remoteUrl: 'https://oss.invalid/late.mp3', displayUrl: 'https://oss.invalid/late.mp3' });
        expect(result.usedOss).toBe(false); expect(result.playbackUrl).toBe('https://audio.invalid/a.mp3');
        expect(vi.getTimerCount()).toBe(0);
    });
    it('空地址和关闭 OSS 都不上传', async () => {
        expect((await resolveSunoMusicPlaybackUrl('', 'clip')).playbackUrl).toBe('');
        vi.mocked(isGlobalOssUploadEnabled).mockReturnValue(false);
        expect((await resolveSunoMusicPlaybackUrl('https://audio.invalid/a.mp3', 'clip')).usedOss).toBe(false);
        expect(uploadRemoteAudioResultToGlobalOss).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
    });
    it('普通音频只下载一次，缓存失败不会向生成层抛错', async () => {
        vi.mocked(downloadUrlToLocal).mockRejectedValue(new Error('磁盘不可写'));
        await expect(persistSunoAudioToLocal('https://audio.invalid/a.mp3', 'clip', '歌曲.mp3')).resolves.toBeUndefined();
        expect(downloadUrlToLocal).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
    });
    it('流式音频沿用十二秒后二次落盘，不改变下载参数', async () => {
        const url = 'https://audiopipe.suno.ai/stream/clip';
        const pending = persistSunoAudioToLocal(url, 'clip', '歌曲.mp3');
        await vi.advanceTimersByTimeAsync(11999); expect(downloadUrlToLocal).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1); await pending;
        expect(downloadUrlToLocal).toHaveBeenCalledTimes(2);
        expect(downloadUrlToLocal).toHaveBeenLastCalledWith(url, 'clip', '歌曲.mp3'); expect(vi.getTimerCount()).toBe(0);
    });
});
