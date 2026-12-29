import { describe, expect, it } from 'vitest';
import {
    buildSeedAudioSoonPayload,
    extractSeedAudioSoonTaskId,
    isSeedAudioSoonFailure,
    isSeedAudioSoonModel,
    isSeedAudioSoonSuccess,
    pickSeedAudioSoonResult,
    readSeedAudioSoonStatus,
    seedAudioSoonInputError,
} from '../seedAudioSoon';

describe('seedAudioSoon', () => {
    it('recognizes the canvas model id', () => {
        expect(isSeedAudioSoonModel('seed-audio-1.5-soon')).toBe(true);
        expect(isSeedAudioSoonModel('seed-audio-1.5-fal')).toBe(false);
    });

    it('builds the documented audio-generation body', () => {
        expect(buildSeedAudioSoonPayload({ mode: 'audio-generation', prompt: ' rain ' })).toEqual({
            model: 'doubao-seed-audio-1.5',
            mode: 'audio-generation',
            prompt: 'rain',
            format: 'wav',
            output_format: 'wav',
            sample_rate: '44100',
            speech_rate: 0,
            loudness_rate: 0,
            pitch_rate: 0,
        });
    });

    it('prefers reference audio over image and sends one url as a string', () => {
        const one = buildSeedAudioSoonPayload({ mode: 'audio-generation', prompt: 'p', audioUrls: ['https://a'], imageUrl: 'https://i' });
        expect(one.audio).toBe('https://a');
        expect(one.image).toBeUndefined();
        const many = buildSeedAudioSoonPayload({ mode: 'audio-generation', prompt: 'p', audioUrls: ['https://a', 'https://b'] });
        expect(many.audio).toEqual(['https://a', 'https://b']);
    });

    it('sends video plus language only for video-dubbing', () => {
        const dub = buildSeedAudioSoonPayload({ mode: 'video-dubbing', videoUrl: 'https://v', language: 'ja', enhancement: 'high' });
        expect(dub).toMatchObject({ mode: 'video-dubbing', video: 'https://v', target_language: 'ja', dialogue_enhancement: 'high' });
        const over = buildSeedAudioSoonPayload({ mode: 'video-voice-over', videoUrl: 'https://v', language: 'ja' });
        expect(over.video).toBe('https://v');
        expect(over.target_language).toBeUndefined();
        const sep = buildSeedAudioSoonPayload({ mode: 'audio-separation', prompt: 'x', audioUrls: ['https://a', 'https://b'] });
        expect(sep.audio).toBe('https://a');
        expect(sep.prompt).toBeUndefined();
    });

    it('forces 48000 Hz for ogg_opus', () => {
        expect(buildSeedAudioSoonPayload({ mode: 'audio-generation', format: 'ogg_opus', sampleRate: 8000 }).sample_rate).toBe('48000');
    });

    it('reports missing inputs per mode', () => {
        expect(seedAudioSoonInputError({ mode: 'audio-generation', prompt: '', audioCount: 0, videoCount: 0 })).not.toBe('');
        expect(seedAudioSoonInputError({ mode: 'audio-separation', prompt: '', audioCount: 1, videoCount: 0 })).toBe('');
        expect(seedAudioSoonInputError({ mode: 'video-dubbing', prompt: '', audioCount: 0, videoCount: 0 })).not.toBe('');
    });

    it('reads task id, status and results from wrapped responses', () => {
        expect(extractSeedAudioSoonTaskId({ task_id: 't1' })).toBe('t1');
        expect(extractSeedAudioSoonTaskId({ data: { task_id: 't2' } })).toBe('t2');
        const done = { data: { status: 'succeeded', result: { audio_url: 'https://a', video: { url: 'https://v' } } } };
        expect(isSeedAudioSoonSuccess(readSeedAudioSoonStatus(done))).toBe(true);
        expect(pickSeedAudioSoonResult(done)).toMatchObject({ audioUrl: 'https://a', videoUrl: 'https://v' });
        expect(isSeedAudioSoonFailure(readSeedAudioSoonStatus({ status: 'FAILED' }))).toBe(true);
        const stems = pickSeedAudioSoonResult({ data: { vocals: 'https://voc', accompaniment: 'https://acc' } });
        expect(stems.stems.map((s) => s.name)).toEqual(['vocals', 'accompaniment']);
        expect(stems.audioUrl).toBe('https://voc');
    });
});
