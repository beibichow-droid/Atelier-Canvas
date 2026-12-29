import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
import { fetchWithTauriProxy } from '../tauriProxy';
import {
    countDeepSeekTtsBilledChars,
    encodePcm16Wav,
    isDeepSeekAsrNativeAudio,
    resolveDeepSeekSpeechUrl,
    synthesizeWithDeepSeek,
    transcribeWithDeepSeek,
} from '../deepseekSpeech';
import { resolveSpeechOutputPath, resolveSpeechVoice } from '../deepseekHarnessSpeech';

const context = { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-test' };
const fetchMock = vi.mocked(fetchWithTauriProxy);
afterEach(() => fetchMock.mockReset());

describe('DeepSeek speech', () => {
    it('builds tool URLs from any official base form', () => {
        for (const base of ['https://api.deepseek.com', 'https://api.deepseek.com/v1', 'https://api.deepseek.com/anthropic/']) {
            expect(resolveDeepSeekSpeechUrl(base, 'asr')).toBe('https://api.deepseek.com/v1/tools/asr');
        }
        expect(resolveDeepSeekSpeechUrl('https://api.deepseek.com', 'tts')).toBe('https://api.deepseek.com/v1/tools/tts');
    });

    it('counts Chinese characters twice for TTS billing', () => {
        expect(countDeepSeekTtsBilledChars('你好 ab')).toBe(7);
    });

    it('encodes mono 16-bit WAV that ASR accepts as-is', async () => {
        const wav = encodePcm16Wav(new Float32Array([0, 0.5, -0.5, 1]), 16000);
        expect(wav.size).toBe(44 + 8);
        expect(await isDeepSeekAsrNativeAudio(wav)).toBe(true);
        expect(await isDeepSeekAsrNativeAudio(new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])]))).toBe(false);
        expect(await isDeepSeekAsrNativeAudio(new Blob(['OggS....']))).toBe(true);
    });

    it('uploads WAV to ASR with bearer auth and returns the transcript', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ request_id: 'r', text: ' 你好 ', duration_ms: 1200 })));
        const result = await transcribeWithDeepSeek(encodePcm16Wav(new Float32Array(160), 16000), context);
        expect(result).toEqual({ text: '你好', durationMs: 1200 });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://api.deepseek.com/v1/tools/asr');
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
        expect((init?.body as FormData).get('file')).toBeInstanceOf(Blob);
    });

    it('explains ASR errors without leaking the key', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { message: 'bad sk-test' } }), { status: 413 }));
        await expect(transcribeWithDeepSeek(encodePcm16Wav(new Float32Array(16), 16000), context)).rejects.toThrow(/8 MiB.*\[已隐藏密钥\]/);
    });

    it('requests WAV from TTS and rejects empty or oversized text', async () => {
        fetchMock.mockResolvedValue(new Response(new Uint8Array(100), { headers: { 'content-type': 'audio/wav' } }));
        const audio = await synthesizeWithDeepSeek('你好', context, { voice: 'tide' });
        expect(audio.type).toBe('audio/wav');
        expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ text: '你好', voice_id: 'tide', format: 'wav', filter_markdown: true });
        await expect(synthesizeWithDeepSeek('  ', context)).rejects.toThrow();
        await expect(synthesizeWithDeepSeek('字'.repeat(5001), context)).rejects.toThrow(/分段/);
    });

    it('treats a stream that ends after the WAV header as a failure', async () => {
        fetchMock.mockResolvedValue(new Response(new Uint8Array(44)));
        await expect(synthesizeWithDeepSeek('你好', context)).rejects.toThrow(/提前结束/);
    });
});

describe('DeepSeek harness speech tools', () => {
    it('defaults the output to a timestamped WAV and enforces .wav', () => {
        expect(resolveSpeechOutputPath('', new Date(2026, 10, 13, 9, 5, 7))).toBe('speech/tts-20261113-090507.wav');
        expect(resolveSpeechOutputPath('out/a.WAV')).toBe('out/a.WAV');
        expect(() => resolveSpeechOutputPath('out/a.mp3')).toThrow();
    });

    it('falls back to the default voice', () => {
        expect(resolveSpeechVoice('tide')).toBe('tide');
        expect(resolveSpeechVoice('other')).toBe('stella');
    });
});
