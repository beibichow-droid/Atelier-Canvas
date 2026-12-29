import { describe, expect, it } from 'vitest';
import {
    buildSeedAudioVtFalPayload,
    isSeedAudioVideoTranslationFalModel,
    pickSeedAudioVtFalExtras,
    resolveSeedAudioVtFalSampleRate,
} from '../seedAudioVideoTranslationFal';

describe('seedAudioVideoTranslationFal', () => {
    it('recognizes the canvas model id', () => {
        expect(isSeedAudioVideoTranslationFalModel('seed-audio-1.5-video-translation-fal')).toBe(true);
        expect(isSeedAudioVideoTranslationFalModel('seed-audio-1.0-fal')).toBe(false);
    });

    it('builds a payload with defaults and valid enums', () => {
        expect(buildSeedAudioVtFalPayload({ videoUrl: ' https://x/v.mp4 ', language: 'xx' })).toEqual({
            video_url: 'https://x/v.mp4',
            target_language: 'en',
            dialogue_enhancement: 'off',
            output_format: 'mp3',
            sample_rate: 44100,
        });
        expect(buildSeedAudioVtFalPayload({ videoUrl: 'u', language: 'ja', enhancement: 'high', format: 'wav', sampleRate: 24000 }))
            .toMatchObject({ target_language: 'ja', dialogue_enhancement: 'high', output_format: 'wav', sample_rate: 24000 });
    });

    it('forces 48000 Hz for ogg_opus', () => {
        expect(resolveSeedAudioVtFalSampleRate(16000, 'ogg_opus')).toBe(48000);
    });

    it('reads dubbed video and subtitles from raw or wrapped results', () => {
        const result = { video: { url: 'https://v' }, audio: { url: 'https://a' }, subtitles: { url: 'https://s' } };
        expect(pickSeedAudioVtFalExtras(result)).toEqual({ videoUrl: 'https://v', subtitlesUrl: 'https://s', sourceSubtitlesUrl: '' });
        expect(pickSeedAudioVtFalExtras({ response: result }).videoUrl).toBe('https://v');
        expect(pickSeedAudioVtFalExtras({ request_id: 'r' }).videoUrl).toBe('');
    });

    it('supports subtitle_url, glossaries (mutually exclusive), and enable_safety_checker', () => {
        const withGlossaries = buildSeedAudioVtFalPayload({
            videoUrl: 'https://x/v.mp4',
            language: 'es-ES',
            glossaries: [
                { source: 'OmniHuman', target: 'OmniHuman' },
                { source: ' ', target: 'ignored' },
            ],
            enableSafetyChecker: false,
        });
        expect(withGlossaries.glossaries).toEqual([{ source: 'OmniHuman', target: 'OmniHuman' }]);
        expect(withGlossaries.subtitle_url).toBeUndefined();
        expect(withGlossaries.enable_safety_checker).toBe(false);

        const withSubtitle = buildSeedAudioVtFalPayload({
            videoUrl: 'https://x/v.mp4',
            language: 'es-ES',
            subtitleUrl: ' https://x/sub.srt ',
            glossaries: [{ source: 'A', target: 'B' }],
        });
        expect(withSubtitle.subtitle_url).toBe('https://x/sub.srt');
        expect(withSubtitle.glossaries).toBeUndefined();
    });
});
