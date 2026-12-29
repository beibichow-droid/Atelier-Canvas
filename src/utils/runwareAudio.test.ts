import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    buildRunwareAudioTask,
    getRunwareAudioTextLimit,
    getRunwareAudioVoices,
    isRunwareAudioModel,
    resolveRunwareAudioVoice,
    runRunwareAudioTask,
} from './runwareAudio';

const SPEECH = ['minimax:speech@2.8', 'google:gemini@3.8-flash-tts', 'heygen:voice@1.0-turbo'];

describe('runwareAudio', () => {
    afterEach(() => vi.useRealTimers());

    it('recognises catalog audio models only', () => {
        expect(isRunwareAudioModel('runware:minimax-music-2-6')).toBe(true);
        expect(isRunwareAudioModel('runware:minimax-speech-2-8')).toBe(true);
        expect(isRunwareAudioModel('runware:klingai-video-3-0-standard')).toBe(false);
        expect(isRunwareAudioModel('speech-2.8-hd')).toBe(false);
    });

    it('falls back to a listed voice when the saved one is unknown', () => {
        const id = 'runware:minimax-speech-2-8';
        const voices = getRunwareAudioVoices(id);
        expect(voices.length).toBeGreaterThan(100);
        const voice = resolveRunwareAudioVoice(id, 'not-a-real-voice');
        expect(voices.some(v => v.id === voice)).toBe(true);
        expect(resolveRunwareAudioVoice(id, voices[3].id)).toBe(voices[3].id);
    });

    it.each(['runware:minimax-speech-2-8', 'runware:google-gemini-3-8-flash-tts', 'runware:heygen-voice-1-0-turbo'])(
        'builds a schema-valid speech task for %s', (id) => {
            const task = buildRunwareAudioTask({ modelName: id, text: '你好，欢迎使用画布。', voice: 'unknown' });
            expect(task.taskType).toBe('audioInference');
            expect(task.speech.text).toBe('你好，欢迎使用画布。');
            expect(task.speech.voice).toBeTruthy();
            expect(SPEECH).toContain(task.model);
        });

    it('skips the HeyGen voice when a clone audio is given', () => {
        const task = buildRunwareAudioTask({ modelName: 'runware:heygen-voice-1-0-turbo', text: 'hello', refAudios: ['https://x.test/a.mp3'] });
        expect(task.inputs.audio).toBe('https://x.test/a.mp3');
        expect(task.speech.voice).toBeUndefined();
    });

    it('sends Seed Audio as a prompt', () => {
        const task = buildRunwareAudioTask({ modelName: 'runware:bytedance-seed-audio-1-0', text: '雨声和远处的雷声' });
        expect(task.positivePrompt).toBe('雨声和远处的雷声');
        expect(task.speech).toBeUndefined();
    });

    it('maps music modes to settings', () => {
        const id = 'runware:minimax-music-2-6';
        expect(buildRunwareAudioTask({ modelName: id, text: '夏日城市流行' }).settings).toEqual({ lyricsOptimizer: true });
        expect(buildRunwareAudioTask({ modelName: id, text: '轻音乐', instrumental: true }).settings).toEqual({ instrumental: true });
        const withLyrics = buildRunwareAudioTask({ modelName: id, text: '', lyrics: '[verse]\n晚风吹过' });
        expect(withLyrics.settings).toEqual({ lyrics: '[verse]\n晚风吹过' });
        expect(withLyrics.positivePrompt).toBeUndefined();
        expect(getRunwareAudioTextLimit(id)).toBe(2000);
        expect(getRunwareAudioTextLimit(id, true)).toBe(3500);
    });

    it('rejects empty text and over-long input', () => {
        expect(() => buildRunwareAudioTask({ modelName: 'runware:minimax-speech-2-8', text: ' ' })).toThrow();
        expect(() => buildRunwareAudioTask({ modelName: 'runware:minimax-music-2-6', text: 'a'.repeat(2001) })).toThrow();
    });

    it('submits once and polls getResponse until audio arrives', async () => {
        vi.useFakeTimers();
        const bodies: unknown[] = [];
        const replies = [
            { data: [{ taskType: 'audioInference', taskUUID: 't1' }] },
            { data: [{ taskUUID: 't1', status: 'processing' }] },
            { data: [{ taskUUID: 't1', status: 'success', audioURL: 'https://cdn.test/out.mp3', cost: 0.02 }] },
        ];
        const send = vi.fn(async (_url: string, init: RequestInit) => {
            bodies.push(JSON.parse(String(init.body)));
            return new Response(JSON.stringify(replies.shift()), { status: 200 });
        });
        const promise = runRunwareAudioTask({ baseUrl: 'https://api.soonstudio.ai/runware/', apiKey: 'k', send,
            task: { taskType: 'audioInference', taskUUID: 't1' } });
        await vi.advanceTimersByTimeAsync(5000);
        await expect(promise).resolves.toEqual({ audioUrl: 'https://cdn.test/out.mp3', taskId: 't1', cost: 0.02 });
        expect(send.mock.calls[0][0]).toBe('https://api.soonstudio.ai/runware/v1');
        expect(bodies[1]).toEqual([{ taskType: 'getResponse', taskUUID: 't1' }]);
        expect(send).toHaveBeenCalledTimes(3);
    });

    it('surfaces gateway errors', async () => {
        const send = vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: 'bad key' }] }), { status: 401 }));
        await expect(runRunwareAudioTask({ baseUrl: 'https://x.test', apiKey: 'k', send, task: { taskUUID: 'a' } }))
            .rejects.toThrow(/401.*bad key/);
    });
});
