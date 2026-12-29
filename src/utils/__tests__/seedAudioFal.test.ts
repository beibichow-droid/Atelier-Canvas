import { describe, expect, it } from 'vitest';
import {
    SEED_AUDIO_FAL_MODEL_ID,
    buildSeedAudioFalPayload,
    expandSeedAudioFalPromptRefs,
    isSeedAudioFalModel,
    mapSeedAudioUiRateToFalSpeed,
    mapSeedAudioUiRateToFalVolume,
    normalizeSeedAudioFalNodeSettings,
} from '../seedAudioFal';

describe('seedAudioFal', () => {
    it('identifies the canvas model id', () => {
        expect(isSeedAudioFalModel(SEED_AUDIO_FAL_MODEL_ID)).toBe(true);
        expect(isSeedAudioFalModel('qwen-audio-3-tts-fal')).toBe(false);
    });

    it('maps canvas speech/loudness rates onto fal speed/volume', () => {
        expect(mapSeedAudioUiRateToFalSpeed(0)).toBe(1);
        expect(mapSeedAudioUiRateToFalSpeed(-50)).toBe(0.5);
        expect(mapSeedAudioUiRateToFalSpeed(100)).toBe(2);
        expect(mapSeedAudioUiRateToFalVolume(0)).toBe(1);
        expect(mapSeedAudioUiRateToFalVolume(-50)).toBe(0.5);
        expect(mapSeedAudioUiRateToFalVolume(50)).toBe(1.5);
    });

    it('converts canvas @音频N tags to fal @AudioN', () => {
        expect(expandSeedAudioFalPromptRefs('用 @音频1 的音色说这句话', 1)).toBe('用 @Audio1 的音色说这句话');
        expect(expandSeedAudioFalPromptRefs('混合 @1 和 @音频2', 2)).toBe('混合 @Audio1 和 @Audio2');
        expect(expandSeedAudioFalPromptRefs('@图片1 看图说话', 0)).toBe('看图说话');
    });

    it('normalizes leftover MiniMax settings onto Seed Audio defaults', () => {
        const settings: Record<string, unknown> = {
            speechTaskMode: 'voice-clone',
            voiceId: 'male-qn-qingse',
        };
        normalizeSeedAudioFalNodeSettings(settings);
        expect(settings.speechTaskMode).toBe('tts');
        expect(settings.seedAudioFormat).toBe('wav');
        expect(settings.seedAudioSampleRate).toBe(24000);
        expect(settings.seedAudioSpeechRate).toBe(0);
        expect(settings.seedAudioLoudnessRate).toBe(0);
        expect(settings.seedAudioPitchRate).toBe(0);
        expect(settings.seedAudioFalVoice).toBe('');
        expect(settings.seedAudioFalMultilingual).toBe(false);
        expect(settings.seedAudioEnableSafetyChecker).toBe(true);
    });

    it('builds fal payload and prefers audio over image', () => {
        expect(buildSeedAudioFalPayload({
            prompt: '用 @音频1 说你好',
            audioUrls: ['https://cdn.example/a.wav'],
            imageUrl: 'https://cdn.example/face.png',
            format: 'mp3',
            sampleRate: 16000,
            speechRate: 0,
            loudnessRate: 0,
            pitchRate: 2,
        })).toEqual({
            prompt: '用 @Audio1 说你好',
            output_format: 'mp3',
            sample_rate: 16000,
            speed: 1,
            volume: 1,
            pitch: 2,
            audio_urls: ['https://cdn.example/a.wav'],
        });

        expect(buildSeedAudioFalPayload({
            prompt: '@图片1 看图说话',
            imageUrl: 'https://cdn.example/face.png',
        })).toEqual({
            prompt: '看图说话',
            output_format: 'wav',
            sample_rate: 24000,
            speed: 1,
            volume: 1,
            pitch: 0,
            image_url: 'https://cdn.example/face.png',
        });
    });

    it('includes voice, multilingual, and enable_safety_checker when provided', () => {
        expect(buildSeedAudioFalPayload({
            prompt: 'Hello world',
            voice: 'vivi_mixed_en_zh_ja_es_id',
            multilingual: true,
            enableSafetyChecker: false,
        })).toEqual({
            prompt: 'Hello world',
            voice: 'vivi_mixed_en_zh_ja_es_id',
            output_format: 'wav',
            sample_rate: 24000,
            speed: 1,
            volume: 1,
            pitch: 0,
            multilingual: true,
            enable_safety_checker: false,
        });
    });
});
