import { fetchWithTauriProxy } from './tauriProxy';

/**
 * DeepSeek 官方语音接口（独立工具接口，不经过模型）：
 * - ASR：POST /v1/tools/asr，multipart 上传 16-bit PCM WAV 或 Ogg Opus，≤120 秒、≤8 MiB，一次返回全文
 * - TTS：POST /v1/tools/tts，JSON，返回 WAV 或 24kHz 单声道 16-bit 裸 PCM
 * 鉴权都用 Authorization: Bearer。
 */
export type DeepSeekTtsVoice = 'stella' | 'tide';
export const DEEPSEEK_TTS_VOICES: Array<{ id: DeepSeekTtsVoice; label: string }> = [
    { id: 'stella', label: 'Stella（女声）' },
    { id: 'tide', label: 'Tide（男声）' },
];

export const DEEPSEEK_ASR_MAX_BYTES = 8 * 1024 * 1024;
export const DEEPSEEK_ASR_MAX_SECONDS = 120;
/** TTS 单次最多 10000 计费字符：中文每字算 2，其余算 1。 */
export const DEEPSEEK_TTS_MAX_BILLED_CHARS = 10_000;

export type DeepSeekSpeechContext = { baseUrl: string; apiKey: string };

export function resolveDeepSeekSpeechUrl(baseUrl: string, tool: 'asr' | 'tts'): string {
    const base = String(baseUrl || '').trim().replace(/\/+$/, '').replace(/\/(?:v1|anthropic)$/i, '');
    return `${base}/v1/tools/${tool}`;
}

export function countDeepSeekTtsBilledChars(text: string): number {
    let total = 0;
    for (const char of text) total += /[㐀-鿿豈-﫿]/.test(char) ? 2 : 1;
    return total;
}

const ASR_ERRORS: Record<number, string> = {
    400: '音频格式不支持',
    401: 'API Key 无效',
    402: '账户余额不足',
    408: '上传超时',
    413: '音频超过 8 MiB',
    429: '并发请求过多，请稍后再试',
    503: '语音服务繁忙，请稍后再试',
    504: '识别超时',
};

const TTS_ERRORS: Record<number, string> = {
    400: '没有可朗读的文字，或文字未通过内容审核',
    401: 'API Key 无效',
    402: '账户余额不足',
    429: '并发请求过多，请稍后再试',
    503: '语音服务繁忙，请稍后再试',
    504: '合成超时',
};

async function readError(response: Response, hints: Record<number, string>, apiKey: string): Promise<string> {
    const raw = await response.text().catch(() => '');
    let message = '';
    try { message = (JSON.parse(raw) as { error?: { message?: string } })?.error?.message || ''; } catch { message = raw.slice(0, 200); }
    return [hints[response.status], message].filter(Boolean).join('：').split(apiKey).join('[已隐藏密钥]');
}

/** 是否为 DeepSeek ASR 直接接受的格式（按内容判断，不看扩展名）。 */
export async function isDeepSeekAsrNativeAudio(blob: Blob): Promise<boolean> {
    const head = new Uint8Array(await blob.slice(0, 36).arrayBuffer());
    const ascii = (from: number, to: number) => String.fromCharCode(...head.slice(from, to));
    if (ascii(0, 4) === 'OggS') return true;
    // RIFF....WAVE + fmt 里 audioFormat=1（PCM）、bitsPerSample=16
    return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE' && head[20] === 1 && head[21] === 0 && head[34] === 16;
}

/** 单声道 16-bit PCM WAV 编码。 */
export function encodePcm16Wav(samples: Float32Array, sampleRate: number): Blob {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeAscii = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) {
        const value = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
    }
    return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * 把 webm / mp4 / mp3 等录音解码后重采样成 16kHz 单声道 WAV。
 * 16kHz 下 120 秒约 3.8 MiB，在 8 MiB 限制内。
 */
export async function toDeepSeekAsrAudio(blob: Blob): Promise<Blob> {
    if (await isDeepSeekAsrNativeAudio(blob) && blob.size <= DEEPSEEK_ASR_MAX_BYTES) return blob;
    const Ctx = typeof window !== 'undefined'
        ? window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!Ctx || typeof OfflineAudioContext === 'undefined') throw new Error('当前环境无法转换录音格式');
    const ctx = new Ctx();
    let decoded: AudioBuffer;
    try {
        decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    } catch {
        throw new Error('无法解码这段音频，请换成 WAV、Ogg、MP3 或 WebM');
    } finally {
        void ctx.close();
    }
    if (decoded.duration > DEEPSEEK_ASR_MAX_SECONDS) throw new Error(`音频时长 ${Math.ceil(decoded.duration)} 秒，DeepSeek 语音识别单次最多 ${DEEPSEEK_ASR_MAX_SECONDS} 秒`);
    const rate = 16000;
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    return encodePcm16Wav(rendered.getChannelData(0), rate);
}

export async function transcribeWithDeepSeek(
    audio: Blob,
    context: DeepSeekSpeechContext,
    signal?: AbortSignal,
): Promise<{ text: string; durationMs?: number }> {
    const file = await toDeepSeekAsrAudio(audio);
    if (file.size > DEEPSEEK_ASR_MAX_BYTES) throw new Error('音频超过 8 MiB，DeepSeek 语音识别无法处理');
    const form = new FormData();
    form.append('file', file, file.type === 'audio/wav' ? 'speech.wav' : 'speech.ogg');
    const response = await fetchWithTauriProxy(resolveDeepSeekSpeechUrl(context.baseUrl, 'asr'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${context.apiKey}` },
        body: form,
        signal,
    });
    if (!response.ok) throw new Error(`DeepSeek 语音识别失败 HTTP ${response.status}${await readError(response, ASR_ERRORS, context.apiKey).then(detail => detail ? `，${detail}` : '')}`);
    const raw = await response.text();
    let data: { text?: unknown; duration_ms?: unknown };
    try { data = JSON.parse(raw); } catch { throw new Error('DeepSeek 语音识别没有返回有效 JSON'); }
    if (typeof data?.text !== 'string') throw new Error('DeepSeek 语音识别没有返回文字');
    return { text: data.text.trim(), ...(typeof data.duration_ms === 'number' ? { durationMs: data.duration_ms } : {}) };
}

export async function synthesizeWithDeepSeek(
    text: string,
    context: DeepSeekSpeechContext,
    options: { voice?: DeepSeekTtsVoice; filterMarkdown?: boolean; signal?: AbortSignal } = {},
): Promise<Blob> {
    const input = String(text || '').trim();
    if (!input) throw new Error('没有可朗读的文字');
    const billed = countDeepSeekTtsBilledChars(input);
    if (billed > DEEPSEEK_TTS_MAX_BILLED_CHARS) throw new Error(`文字过长（约 ${billed} 计费字符），DeepSeek 语音合成单次最多 ${DEEPSEEK_TTS_MAX_BILLED_CHARS}，请分段`);
    const response = await fetchWithTauriProxy(resolveDeepSeekSpeechUrl(context.baseUrl, 'tts'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${context.apiKey}`, 'Content-Type': 'application/json', Accept: 'audio/wav' },
        body: JSON.stringify({ text: input, voice_id: options.voice || 'stella', format: 'wav', filter_markdown: options.filterMarkdown !== false }),
        signal: options.signal,
    });
    if (!response.ok) throw new Error(`DeepSeek 语音合成失败 HTTP ${response.status}${await readError(response, TTS_ERRORS, context.apiKey).then(detail => detail ? `，${detail}` : '')}`);
    const audio = await response.blob();
    // 合成中途失败时服务端会直接断流；只剩 WAV 头说明没有音频
    if (audio.size <= 44) throw new Error('DeepSeek 语音合成提前结束，没有返回音频');
    return audio.type === 'audio/wav' ? audio : new Blob([audio], { type: 'audio/wav' });
}
