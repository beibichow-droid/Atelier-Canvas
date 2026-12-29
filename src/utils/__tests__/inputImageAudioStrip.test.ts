import { describe, expect, it } from 'vitest';
import {
    buildGenMusicAudioStripSuccessUpdate,
    buildGenSpeechAudioStripSuccessUpdate,
    getSunoSongAudioUrl,
    getSunoSongPersistAudioUrl,
    isSunoStreamingAudioUrl,
    pickReliableAudioDurationSeconds,
} from '../inputImageAudioStrip';

describe('audio strip success updates', () => {
    it('forces speech node out of generating even when the snapshot still says generating', () => {
        const update = buildGenSpeechAudioStripSuccessUpdate(
            {
                width: 444,
                settings: {
                    isGenerating: true,
                    progress: 40,
                    voiceId: 'male-qn-qingse',
                },
            },
            {
                isGenerating: false,
                content: 'https://cdn.example/speech.mp3',
                settings: {
                    isGenerating: true,
                    progress: 40,
                    voiceId: 'male-qn-qingse',
                    audioUrl: 'https://cdn.example/speech.mp3',
                },
            },
        );

        expect(update.isGenerating).toBe(false);
        expect(update.settings.isGenerating).toBe(false);
        expect(update.settings.progress).toBe(100);
        expect(update.settings.error).toBeNull();
        expect(update.settings.speechAudioStrip).toBe(true);
        expect(update.settings.audioUrl).toBe('https://cdn.example/speech.mp3');
        expect(update.settings.voiceId).toBe('male-qn-qingse');
        expect(update.previewType).toBe('audio');
    });

    it('forces music node out of generating on OSS follow-up patches', () => {
        const update = buildGenMusicAudioStripSuccessUpdate(
            { settings: { isGenerating: true } },
            {
                isGenerating: false,
                content: 'https://cdn.example/song.mp3',
                settings: {
                    isGenerating: true,
                    audioUrl: 'https://cdn.example/song.mp3',
                },
            },
        );

        expect(update.isGenerating).toBe(false);
        expect(update.settings.isGenerating).toBe(false);
        expect(update.settings.musicAudioStrip).toBe(true);
    });
});

describe('suno audio persist url and duration', () => {
    it('prefers CDN mp3 over audiopipe for persist and playback', () => {
        const song = {
            audio_url: 'https://audiopipe.suno.ai/clip-1',
            source_audio_url: 'https://cdn1.suno.ai/clip-1.mp3',
        };
        expect(isSunoStreamingAudioUrl(song.audio_url)).toBe(true);
        expect(getSunoSongPersistAudioUrl(song)).toBe(song.source_audio_url);
        expect(getSunoSongAudioUrl(song)).toBe(song.source_audio_url);
    });

    it('uses decoded duration for complete files even when Xing header is longer', () => {
        expect(
            pickReliableAudioDurationSeconds({
                decoded: 85,
                metadata: 173,
                sizeEstimate: 170,
                url: 'https://cdn1.suno.ai/clip-1.mp3',
            }),
        ).toBe(85);
    });

    it('keeps longer stream metadata when a streaming snapshot decodes short', () => {
        expect(
            pickReliableAudioDurationSeconds({
                decoded: 85,
                metadata: 173,
                url: 'https://audiopipe.suno.ai/clip-1',
            }),
        ).toBe(173);
    });
});
