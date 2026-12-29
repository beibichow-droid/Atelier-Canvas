import type { HistoryItem } from '../types';

/** 语音合成历史：本地资源缓存子目录 */
export const SPEECH_AUDIO_CACHE_SUBDIR = 'Music';

/** 语音合成历史：OSS 根目录（与 Generation History 并列） */
export const SPEECH_AUDIO_OSS_ROOT = 'Music';

export function isSpeechAudioAssetId(assetId: string): boolean {
    return String(assetId || '').startsWith('speech_');
}

export function isSpeechHistoryAudioItem(
    item: Pick<HistoryItem, 'type' | 'modelName' | '_assetId'> & { _audioAssetId?: unknown },
): boolean {
    if (item.type !== 'audio') return false;
    const audioId = String(
        (item as { _audioAssetId?: string })._audioAssetId || item._assetId || '',
    );
    if (isSpeechAudioAssetId(audioId)) return true;
    const model = String(item.modelName || '').toLowerCase();
    // seed-audio-1.0：无 speech_ 资产 ID 时也要按语音历史处理
    return model.includes('speech') || model.includes('seed-audio') || model.includes('seed audio') || model.includes('qwen-audio') || model.includes('qwen audio') || model.includes('gemini-3.1-flash-tts') || model.includes('gemini-3.8-flash') || model.includes('gemini tts');
}

export function speechHistoryTaskIdFromAssetId(assetId: string): string | null {
    if (!isSpeechAudioAssetId(assetId)) return null;
    return assetId.slice('speech_'.length) || null;
}
