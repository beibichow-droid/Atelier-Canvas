import { apiConfigManager } from '../../config';
import { supportsDeepSeekOfficialWebSearch } from '../../utils/deepseekAnthropicChat';
import { synthesizeWithDeepSeek, transcribeWithDeepSeek, type DeepSeekSpeechContext, type DeepSeekTtsVoice } from '../../utils/deepseekSpeech';
import { resolveStudioHomeApiKey } from './studioHomeChat';

/** 当前模型是官渠 DeepSeek 且已填 Key 时，返回语音接口用的地址和 Key；否则 null。 */
export function resolveStudioDeepSeekSpeech(modelId: string | undefined | null): DeepSeekSpeechContext | null {
    if (!modelId) return null;
    const config = apiConfigManager.getConfigById(modelId);
    if (!config || config.nativeChat) return null;
    const baseUrl = (apiConfigManager.getResolvedModelBaseUrl(config.id) || config.url || apiConfigManager.getGlobalBaseUrl()).replace(/\/+$/, '');
    if (!supportsDeepSeekOfficialWebSearch(config.id, baseUrl, config.modelName)) return null;
    const apiKey = resolveStudioHomeApiKey(config, true);
    return apiKey ? { baseUrl, apiKey } : null;
}

export function createStudioDeepSeekTranscriber(modelId: string | undefined | null): ((file: File, signal?: AbortSignal) => Promise<string>) | undefined {
    if (!resolveStudioDeepSeekSpeech(modelId)) return undefined;
    return async (file, signal) => {
        // 录音结束时再取一次，避免使用过期的 Key
        const context = resolveStudioDeepSeekSpeech(modelId);
        if (!context) throw new Error('当前模型不是官渠 DeepSeek，无法使用 DeepSeek 语音识别');
        return (await transcribeWithDeepSeek(file, context, signal)).text;
    };
}

let playing: { audio: HTMLAudioElement; url: string; id: string; abort: AbortController } | null = null;
const listeners = new Set<() => void>();
let loadingId: string | null = null;

function notify() { for (const listener of listeners) listener(); }

export function subscribeStudioSpeechPlayback(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function studioSpeechPlaybackState(id: string): 'idle' | 'loading' | 'playing' {
    if (loadingId === id) return 'loading';
    return playing?.id === id ? 'playing' : 'idle';
}

export function stopStudioSpeechPlayback(): void {
    if (playing) {
        playing.abort.abort();
        playing.audio.pause();
        URL.revokeObjectURL(playing.url);
        playing = null;
    }
    loadingId = null;
    notify();
}

/** 朗读一段文字；同一时间只播放一条，再次点击同一条即停止。 */
export async function toggleStudioSpeechPlayback(id: string, text: string, context: DeepSeekSpeechContext, voice: DeepSeekTtsVoice = 'stella'): Promise<void> {
    const same = playing?.id === id || loadingId === id;
    stopStudioSpeechPlayback();
    if (same) return;
    const abort = new AbortController();
    loadingId = id;
    notify();
    try {
        const blob = await synthesizeWithDeepSeek(text, context, { voice, signal: abort.signal });
        if (loadingId !== id) return;
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        playing = { audio, url, id, abort };
        loadingId = null;
        audio.onended = () => { if (playing?.audio === audio) stopStudioSpeechPlayback(); };
        notify();
        await audio.play();
    } catch (error) {
        if (loadingId === id || playing?.id === id) stopStudioSpeechPlayback();
        if (!abort.signal.aborted) throw error;
    }
}
