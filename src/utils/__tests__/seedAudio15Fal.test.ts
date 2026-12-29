import { describe, expect, it } from 'vitest';
import { pickFalAudioUrl } from '../falComflyApi';
import {
    SEED_AUDIO_15_FAL_MODEL_ID,
    buildSeedAudio15FalPayload,
    getSeedAudio15FalApiPath,
    isSeedAudio15FalModel,
    normalizeSeedAudio15FalNodeSettings,
    pickSeedAudio15FalStems,
    resolveSeedAudio15FalSampleRate,
    seedAudio15FalInputError,
} from '../seedAudio15Fal';

describe('seedAudio15Fal', () => {
    it('identifies the canvas model id and resolves all 4 endpoint paths', () => {
        expect(isSeedAudio15FalModel(SEED_AUDIO_15_FAL_MODEL_ID)).toBe(true);
        expect(isSeedAudio15FalModel('seed-audio-1.0-fal')).toBe(false);
        expect(getSeedAudio15FalApiPath('text-to-audio')).toBe('bytedance/seed-audio-1.5/text-to-audio');
        expect(getSeedAudio15FalApiPath('video-dubbing')).toBe('bytedance/seed-audio-1.5/video-dubbing');
        expect(getSeedAudio15FalApiPath('stem-separation')).toBe('bytedance/seed-audio-1.5/stem-separation');
        expect(getSeedAudio15FalApiPath('video-translation')).toBe('bytedance/seed-audio-1.5/video-translation');
    });

    it('builds text-to-audio payload with up to 6 audio refs or 1 image ref (mutually exclusive)', () => {
        const sixPlus = ['https://a/1.mp3', 'https://a/2.mp3', 'https://a/3.mp3', 'https://a/4.mp3', 'https://a/5.mp3', 'https://a/6.mp3', 'https://a/7.mp3'];
        const audioPayload = buildSeedAudio15FalPayload({
            mode: 'text-to-audio',
            prompt: '用 @音频1 朗读',
            audioUrls: sixPlus,
            imageUrl: 'https://img/a.png',
            format: 'wav',
            sampleRate: 44100,
            speechRate: 50,
            loudnessRate: -50,
            pitchRate: 3,
            enableSafetyChecker: false,
        });
        expect(audioPayload).toEqual({
            prompt: '用 @Audio1 朗读',
            output_format: 'wav',
            sample_rate: 44100,
            speed: 1.5,
            volume: 0.5,
            pitch: 3,
            enable_safety_checker: false,
            audio_urls: sixPlus.slice(0, 6),
        });
        expect(audioPayload.image_url).toBeUndefined();

        const imagePayload = buildSeedAudio15FalPayload({
            mode: 'text-to-audio',
            prompt: '看图配乐',
            imageUrl: 'https://img/a.png',
        });
        expect(imagePayload).toMatchObject({
            prompt: '看图配乐',
            output_format: 'mp3',
            sample_rate: 44100,
            image_url: 'https://img/a.png',
            enable_safety_checker: true,
        });
    });

    it('builds video-dubbing payload with video_url, prompt, and optional audio_urls', () => {
        expect(buildSeedAudio15FalPayload({
            mode: 'video-dubbing',
            videoUrl: 'https://cdn/v.mp4',
            prompt: '用 @音频1 重配视频台词',
            audioUrls: ['https://cdn/voice.mp3'],
            format: 'ogg_opus',
            sampleRate: 24000,
        })).toEqual({
            video_url: 'https://cdn/v.mp4',
            prompt: '用 @Audio1 重配视频台词',
            audio_urls: ['https://cdn/voice.mp3'],
            output_format: 'ogg_opus',
            sample_rate: 48000,
            speed: 1,
            volume: 1,
            pitch: 0,
            enable_safety_checker: true,
        });
    });

    it('builds stem-separation payload and parses stems output', () => {
        const payload = buildSeedAudio15FalPayload({
            mode: 'stem-separation',
            audioUrls: ['https://cdn/mix.mp3', 'https://cdn/extra.mp3'],
            prompt: 'Separate vocals and music',
            format: 'mp3',
            sampleRate: 44100,
        });
        expect(payload).toEqual({
            audio_url: 'https://cdn/mix.mp3',
            prompt: 'Separate vocals and music',
            output_format: 'mp3',
            sample_rate: 44100,
            enable_safety_checker: true,
        });

        const rawResponse = {
            stems: [
                { audio: { url: 'https://v3b.fal.media/vocals.mp3' }, type: 'vocals', description: 'Lead female vocal' },
                { audio: { url: 'https://v3b.fal.media/bgm.mp3' }, type: 'music', description: 'Acoustic guitar' },
            ],
        };
        expect(pickSeedAudio15FalStems(rawResponse)).toEqual([
            { name: 'vocals', description: 'Lead female vocal', url: 'https://v3b.fal.media/vocals.mp3' },
            { name: 'music', description: 'Acoustic guitar', url: 'https://v3b.fal.media/bgm.mp3' },
        ]);
        expect(pickFalAudioUrl(rawResponse)).toBe('https://v3b.fal.media/vocals.mp3');
    });

    it('builds video-translation payload with subtitle_url / glossaries mutual exclusion', () => {
        expect(buildSeedAudio15FalPayload({
            mode: 'video-translation',
            videoUrl: 'https://cdn/v.mp4',
            language: 'ja',
            enhancement: 'medium',
            glossaries: [{ source: 'Seed', target: 'シード' }],
            enableSafetyChecker: false,
        })).toEqual({
            video_url: 'https://cdn/v.mp4',
            target_language: 'ja',
            dialogue_enhancement: 'medium',
            output_format: 'mp3',
            sample_rate: 44100,
            glossaries: [{ source: 'Seed', target: 'シード' }],
            enable_safety_checker: false,
        });
    });

    it('validates required inputs per mode and normalizes defaults', () => {
        expect(seedAudio15FalInputError({ mode: 'text-to-audio', prompt: '', audioCount: 0, videoCount: 0 })).not.toBe('');
        expect(seedAudio15FalInputError({ mode: 'video-dubbing', prompt: 'lines', audioCount: 0, videoCount: 0 })).not.toBe('');
        expect(seedAudio15FalInputError({ mode: 'video-dubbing', prompt: '', audioCount: 0, videoCount: 1 })).not.toBe('');
        expect(seedAudio15FalInputError({ mode: 'video-dubbing', prompt: 'lines', audioCount: 0, videoCount: 1 })).toBe('');
        expect(seedAudio15FalInputError({ mode: 'stem-separation', prompt: '', audioCount: 1, videoCount: 0 })).toBe('');
        expect(seedAudio15FalInputError({ mode: 'video-translation', prompt: '', audioCount: 0, videoCount: 1 })).toBe('');
        expect(resolveSeedAudio15FalSampleRate(16000, 'ogg_opus')).toBe(48000);

        const settings: Record<string, unknown> = {};
        normalizeSeedAudio15FalNodeSettings(settings);
        expect(settings.seedAudio15FalMode).toBe('text-to-audio');
        expect(settings.seedAudio15FalFormat).toBe('mp3');
        expect(settings.seedAudio15FalSampleRate).toBe(44100);
        expect(settings.seedAudioEnableSafetyChecker).toBe(true);
    });
});
