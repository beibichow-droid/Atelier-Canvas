import { describe, expect, it } from 'vitest';
import { GROK_VOICE_FAL_MODEL_ID } from '../../config/api.constants';
import { QWEN_AUDIO_3_TTS_FAL_MODEL_ID } from '../qwenAudio3TtsFal';
import { HEYGEN_VOICE_FAL_MODEL_ID, HEYGEN_VOICE_TURBO_FAL_MODEL_ID } from '../heygenVoiceFal';
import { GEMINI_31_FLASH_TTS_FAL_MODEL_ID } from '../gemini31FlashTtsFal';
import { GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID, GEMINI_38_FLASH_TTS_FAL_MODEL_ID } from '../gemini38FlashTtsFal';
import { SEED_AUDIO_FAL_MODEL_ID } from '../seedAudioFal';
import { ELEVENLABS_MUSIC_V2_FAL_MODEL_ID, ELEVENLABS_MUSIC_V25_FAL_MODEL_ID } from '../elevenlabsMusicFal';
import { MINIMAX_MUSIC_25_FAL_MODEL_ID, MINIMAX_MUSIC_FAL_MODEL_ID } from '../minimaxMusicFal';
import { MINIMAX_SPEECH_26_HD_FAL_MODEL_ID, MINIMAX_VOICE_CLONE_FAL_MODEL_ID } from '../minimaxSpeechFal';
import type { ApiConfig } from '../../config/api.types';
import {
    AUDIO_NODE_TYPES,
    buildAudioModelSelectPatch,
    buildAudioSceneSwitchPatch,
    buildMusicLyricModeSettingsPatch,
    formatMusicLengthLabel,
    getAudioNodeTypeForScene,
    getAudioScene,
    getAudioSceneForModel,
    getMusicLyricMode,
    isAudioCanvasNodeType,
    listAudioModelsForCanvas,
    readMusicLengthSec,
    resolveAudioModelOption,
} from '../audioNodeScene';

const configs: ApiConfig[] = [
    { id: 'speech-2.6-hd', provider: 'Minimax', modelName: 'speech-2.6-hd', type: 'Speech', key: '', url: '' },
    { id: SEED_AUDIO_FAL_MODEL_ID, provider: 'Seed Audio 1.0 - Fal', modelName: 'bytedance/seed-audio-1.0', type: 'Speech', key: '', url: '' },
    { id: GROK_VOICE_FAL_MODEL_ID, provider: 'Grok Voice - Fal', modelName: 'xai/grok-voice', type: 'Speech', key: '', url: '' },
    { id: QWEN_AUDIO_3_TTS_FAL_MODEL_ID, provider: 'Qwen Audio 3.0 TTS Flash - Fal', modelName: 'alibaba/qwen-audio-3-tts', type: 'Speech', key: '', url: '' },
    { id: HEYGEN_VOICE_FAL_MODEL_ID, provider: 'HeyGen Voice - Fal', modelName: 'heygen/heygen-voice', type: 'Speech', key: '', url: '' },
    { id: HEYGEN_VOICE_TURBO_FAL_MODEL_ID, provider: 'HeyGen Voice Turbo - Fal', modelName: 'heygen/heygen-voice/turbo', type: 'Speech', key: '', url: '' },
    { id: GEMINI_31_FLASH_TTS_FAL_MODEL_ID, provider: 'Gemini 3.1 Flash TTS - Fal', modelName: 'fal-ai/gemini-3.1-flash-tts', type: 'Speech', key: '', url: '' },
    { id: GEMINI_38_FLASH_TTS_FAL_MODEL_ID, provider: 'Gemini 3.8 Flash TTS - Fal', modelName: 'google/gemini-3.8-flash-tts', type: 'Speech', key: '', url: '' },
    { id: GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID, provider: 'Gemini 3.8 Flash Lite TTS - Fal', modelName: 'google/gemini-3.8-flash-lite-tts', type: 'Speech', key: '', url: '' },
    { id: MINIMAX_SPEECH_26_HD_FAL_MODEL_ID, provider: 'MiniMax Speech 2.6 HD - Fal', modelName: 'fal-ai/minimax/speech-2.6-hd', type: 'Speech', key: '', url: '' },
    { id: MINIMAX_VOICE_CLONE_FAL_MODEL_ID, provider: 'MiniMax Voice Clone - Fal', modelName: 'fal-ai/minimax/voice-clone', type: 'Speech', key: '', url: '' },
    { id: ELEVENLABS_MUSIC_V25_FAL_MODEL_ID, provider: 'Elevenlabs Music v2.5 - Fal', modelName: 'elevenlabs/music/v2.5', type: 'Music', key: '', url: '' },
    { id: ELEVENLABS_MUSIC_V2_FAL_MODEL_ID, provider: 'Elevenlabs Music v2 - Fal', modelName: 'elevenlabs/music/v2', type: 'Music', key: '', url: '' },
    { id: MINIMAX_MUSIC_25_FAL_MODEL_ID, provider: 'MiniMax Music 2.5 - Fal', modelName: 'fal-ai/minimax-music/v2.5', type: 'Music', key: '', url: '' },
    { id: MINIMAX_MUSIC_FAL_MODEL_ID, provider: 'MiniMax Music 2.6 - Fal', modelName: 'fal-ai/minimax-music/v2.6', type: 'Music', key: '', url: '' },
];

describe('audioNodeScene', () => {
    it('treats music and speech as one audio family', () => {
        expect(isAudioCanvasNodeType('gen-music')).toBe(true);
        expect(isAudioCanvasNodeType('gen-speech')).toBe(true);
        expect(AUDIO_NODE_TYPES.has('gen-image')).toBe(false);
        expect(getAudioNodeTypeForScene('music')).toBe('gen-music');
        expect(getAudioNodeTypeForScene('speech')).toBe('gen-speech');
        expect(getAudioNodeTypeForScene('sfx')).toBe('gen-speech');
    });

    it('derives scene from type and model', () => {
        expect(getAudioScene({ type: 'gen-music' })).toBe('music');
        expect(getAudioScene({ type: 'gen-speech', settings: { model: 'speech-2.6-hd' } })).toBe('speech');
        expect(getAudioScene({ type: 'gen-speech', settings: { model: SEED_AUDIO_FAL_MODEL_ID } })).toBe('sfx');
        expect(getAudioSceneForModel('suno-v5')).toBe('music');
        expect(getAudioSceneForModel(ELEVENLABS_MUSIC_V25_FAL_MODEL_ID)).toBe('music');
        expect(getAudioSceneForModel(ELEVENLABS_MUSIC_V2_FAL_MODEL_ID)).toBe('music');
        expect(getAudioSceneForModel(MINIMAX_MUSIC_25_FAL_MODEL_ID)).toBe('music');
        expect(getAudioSceneForModel(MINIMAX_MUSIC_FAL_MODEL_ID)).toBe('music');
        expect(getAudioSceneForModel(SEED_AUDIO_FAL_MODEL_ID)).toBe('sfx');
    });

    it('lists music, speech and sfx models for the unified dropdown', () => {
        const models = listAudioModelsForCanvas(configs);
        expect(models.some((m) => m.scene === 'music' && m.id === 'suno-v6')).toBe(true);
        expect(models.some((m) => m.scene === 'music' && m.id === 'suno-v6-wild')).toBe(true);
        expect(models.some((m) => m.scene === 'music' && m.id === 'suno-v6-mini')).toBe(true);
        expect(models.some((m) => m.scene === 'music' && m.id === ELEVENLABS_MUSIC_V25_FAL_MODEL_ID)).toBe(true);
        expect(models.some((m) => m.scene === 'music' && m.id === ELEVENLABS_MUSIC_V2_FAL_MODEL_ID)).toBe(true);
        expect(models.some((m) => m.scene === 'music' && m.id === MINIMAX_MUSIC_25_FAL_MODEL_ID)).toBe(true);
        expect(models.some((m) => m.scene === 'music' && m.id === MINIMAX_MUSIC_FAL_MODEL_ID)).toBe(true);
        expect(models.some((m) => m.id === 'suno-v4' || m.id === 'suno-v5')).toBe(false);
        expect(models.some((m) => m.scene === 'speech' && m.id === 'speech-2.6-hd')).toBe(true);
        expect(models.some((m) => m.scene === 'speech' && m.id === GROK_VOICE_FAL_MODEL_ID)).toBe(true);
        expect(models.some((m) => m.scene === 'speech' && m.id === QWEN_AUDIO_3_TTS_FAL_MODEL_ID)).toBe(true);
        expect(models.some((m) => m.scene === 'speech' && m.id === HEYGEN_VOICE_FAL_MODEL_ID && m.shortLabel === 'HeyGen Voice')).toBe(true);
        expect(models.some((m) => m.scene === 'speech' && m.id === HEYGEN_VOICE_TURBO_FAL_MODEL_ID && m.shortLabel === 'HeyGen Turbo')).toBe(true);
        expect(models.some((m) => m.scene === 'speech' && m.id === GEMINI_31_FLASH_TTS_FAL_MODEL_ID)).toBe(true);
        expect(models.some((m) => m.scene === 'speech' && m.id === MINIMAX_SPEECH_26_HD_FAL_MODEL_ID)).toBe(true);
        expect(models.some((m) => m.scene === 'speech' && m.id === MINIMAX_VOICE_CLONE_FAL_MODEL_ID && m.cloneSupported)).toBe(true);
        expect(models.some((m) => m.scene === 'sfx' && m.id === SEED_AUDIO_FAL_MODEL_ID)).toBe(true);
    });

    it('selecting elevenlabs music fal stays on the music scene and drops custom lyrics', () => {
        const patch = buildAudioModelSelectPatch(
            { type: 'gen-music', settings: { model: 'suno-v6', mode: 'custom', isInstrumental: false } },
            ELEVENLABS_MUSIC_V2_FAL_MODEL_ID,
            configs,
        );
        expect(patch.settings?.audioScene).toBe('music');
        expect(patch.settings?.model).toBe(ELEVENLABS_MUSIC_V2_FAL_MODEL_ID);
        expect(patch.settings?.mode).toBe('inspiration');
        expect(patch.settings?.isInstrumental).toBe(false);
    });

    it('selecting minimax music fal stays on the music scene and keeps custom lyrics', () => {
        for (const modelId of [MINIMAX_MUSIC_25_FAL_MODEL_ID, MINIMAX_MUSIC_FAL_MODEL_ID]) {
            const patch = buildAudioModelSelectPatch(
                { type: 'gen-music', settings: { model: 'suno-v6', mode: 'custom', isInstrumental: false } },
                modelId,
                configs,
            );
            expect(patch.settings?.audioScene).toBe('music');
            expect(patch.settings?.model).toBe(modelId);
            expect(patch.settings?.mode).toBe('custom');
            expect(patch.settings?.isInstrumental).toBe(false);
        }
    });

    it('selecting grok-voice-fal stays on the speech scene and resets MiniMax voice', () => {
        const patch = buildAudioModelSelectPatch(
            { type: 'gen-speech', settings: { model: 'speech-2.6-hd', voiceId: 'male-qn-qingse' } },
            GROK_VOICE_FAL_MODEL_ID,
            configs,
        );
        expect(patch.settings?.audioScene).toBe('speech');
        expect(patch.settings?.model).toBe(GROK_VOICE_FAL_MODEL_ID);
        expect(patch.settings?.voiceId).toBe('');
        expect(patch.settings?.speechTaskMode).toBe('tts');
    });

    it('selecting heygen voice fal stays on the speech scene and sets Jonah', () => {
        for (const modelId of [HEYGEN_VOICE_FAL_MODEL_ID, HEYGEN_VOICE_TURBO_FAL_MODEL_ID]) {
            const patch = buildAudioModelSelectPatch(
                { type: 'gen-speech', settings: { model: 'speech-2.6-hd', voiceId: 'male-qn-qingse' } },
                modelId,
                configs,
            );
            expect(patch.settings?.audioScene).toBe('speech');
            expect(patch.settings?.model).toBe(modelId);
            expect(patch.settings?.voiceId).toBe('Jonah');
            expect(patch.settings?.heygenVoiceLanguage).toBe('auto');
            expect(patch.settings?.heygenExpressiveness).toBe(1);
            expect(patch.settings?.speechTaskMode).toBe('tts');
        }
    });

    it('selecting qwen-audio-3-tts-fal stays on the speech scene and sets Cherry', () => {
        const patch = buildAudioModelSelectPatch(
            { type: 'gen-speech', settings: { model: 'speech-2.6-hd', voiceId: 'male-qn-qingse' } },
            QWEN_AUDIO_3_TTS_FAL_MODEL_ID,
            configs,
        );
        expect(patch.settings?.audioScene).toBe('speech');
        expect(patch.settings?.model).toBe(QWEN_AUDIO_3_TTS_FAL_MODEL_ID);
        expect(patch.settings?.voiceId).toBe('Cherry');
        expect(patch.settings?.qwenTtsLanguage).toBe('Auto');
        expect(patch.settings?.speechTaskMode).toBe('tts');
    });

    it('selecting minimax-speech-2.6-hd-fal stays on the speech scene and keeps MiniMax voice controls', () => {
        const patch = buildAudioModelSelectPatch(
            { type: 'gen-speech', settings: { model: 'speech-2.6-hd', voiceId: 'male-qn-qingse' } },
            MINIMAX_SPEECH_26_HD_FAL_MODEL_ID,
            configs,
        );
        expect(patch.settings?.audioScene).toBe('speech');
        expect(patch.settings?.model).toBe(MINIMAX_SPEECH_26_HD_FAL_MODEL_ID);
        expect(patch.settings?.voiceId).toBe('male-qn-qingse');
        expect(patch.settings?.speechTaskMode).toBe('tts');
        expect(patch.settings?.speechSpeed).toBe(1);
    });

    it('selecting minimax-voice-clone-fal stays on the speech scene and locks clone mode', () => {
        const patch = buildAudioModelSelectPatch(
            { type: 'gen-speech', settings: { model: 'speech-2.6-hd', speechTaskMode: 'tts' } },
            MINIMAX_VOICE_CLONE_FAL_MODEL_ID,
            configs,
        );
        expect(patch.settings?.audioScene).toBe('speech');
        expect(patch.settings?.model).toBe(MINIMAX_VOICE_CLONE_FAL_MODEL_ID);
        expect(patch.settings?.speechTaskMode).toBe('voice-clone');
    });

    it('selecting gemini-3.1-flash-tts-fal stays on the speech scene and sets Kore', () => {
        const patch = buildAudioModelSelectPatch(
            { type: 'gen-speech', settings: { model: 'speech-2.6-hd', voiceId: 'male-qn-qingse' } },
            GEMINI_31_FLASH_TTS_FAL_MODEL_ID,
            configs,
        );
        expect(patch.settings?.audioScene).toBe('speech');
        expect(patch.settings?.model).toBe(GEMINI_31_FLASH_TTS_FAL_MODEL_ID);
        expect(patch.settings?.voiceId).toBe('Kore');
        expect(patch.settings?.geminiTtsLanguage).toBe('Auto');
        expect(patch.settings?.geminiTtsOutputFormat).toBe('mp3');
        expect(patch.settings?.speechTaskMode).toBe('tts');
    });

    it('selecting gemini-3.8-flash-tts-fal stays on the speech scene and sets Kore', () => {
        const patch = buildAudioModelSelectPatch(
            { type: 'gen-speech', settings: { model: 'speech-2.6-hd', voiceId: 'male-qn-qingse' } },
            GEMINI_38_FLASH_TTS_FAL_MODEL_ID,
            configs,
        );
        expect(patch.settings?.audioScene).toBe('speech');
        expect(patch.settings?.model).toBe(GEMINI_38_FLASH_TTS_FAL_MODEL_ID);
        expect(patch.settings?.voiceId).toBe('Kore');
        expect(patch.settings?.geminiTtsStyleInstructions).toBe('');
        expect(patch.settings?.geminiTtsSpeakers).toEqual([]);
        expect(patch.settings?.speechTaskMode).toBe('tts');
        const models = listAudioModelsForCanvas(configs);
        expect(models.find((m) => m.id === GEMINI_38_FLASH_LITE_TTS_FAL_MODEL_ID)?.shortLabel).toBe('Gemini 3.8 Lite');
    });

    it('lists MiniMax Speech 2.8 models on the existing speech scene', () => {
        const models = listAudioModelsForCanvas([
            ...configs,
            { id: 'speech-2.8-hd', provider: 'Minimax', modelName: 'speech-2.8-hd', type: 'Speech', key: '', url: '' },
            { id: 'speech-2.8-turbo', provider: 'Minimax', modelName: 'speech-2.8-turbo', type: 'Speech', key: '', url: '' },
        ]);
        const hd = models.find((m) => m.id === 'speech-2.8-hd');
        const turbo = models.find((m) => m.id === 'speech-2.8-turbo');
        expect(hd?.scene).toBe('speech');
        expect(hd?.label).toBe('MiniMax Speech 2.8 HD');
        expect(hd?.shortLabel).toBe('2.8 HD');
        expect(hd?.cloneSupported).toBe(true);
        expect(turbo?.label).toBe('MiniMax Speech 2.8 Turbo');
        expect(turbo?.cloneSupported).toBe(true);
        expect(models.some((m) => m.id === 'speech-2.6-hd')).toBe(true);
    });

    it('switches music node to speech without dropping the generated clip', () => {
        const patch = buildAudioSceneSwitchPatch(
            {
                type: 'gen-music',
                settings: {
                    model: 'suno-v5',
                    audioUrl: 'blob:song',
                    musicComposerOpen: true,
                    title: 'Demo',
                },
            },
            'speech',
            configs,
        );
        expect(patch.type).toBe('gen-speech');
        expect(patch.settings?.audioScene).toBe('speech');
        expect(patch.settings?.model).toBe('speech-2.6-hd');
        expect(patch.settings?.audioUrl).toBe('blob:song');
        expect(patch.settings?.speechComposerOpen).toBe(true);
        expect(patch.settings?.musicComposerOpen).toBe(false);
        expect(patch.settings?.audioLastMusicModel).toBe('suno-v5');
    });

    it('selecting fal seed-audio lands on the sfx scene with the same settings', () => {
        const patch = buildAudioModelSelectPatch(
            { type: 'gen-speech', settings: { model: 'speech-2.6-hd' } },
            SEED_AUDIO_FAL_MODEL_ID,
            configs,
        );
        expect(patch.type).toBeUndefined();
        expect(patch.settings?.audioScene).toBe('sfx');
        expect(patch.settings?.model).toBe(SEED_AUDIO_FAL_MODEL_ID);
        expect(patch.settings?.seedAudioFormat).toBe('wav');
        expect(patch.settings?.seedAudioSampleRate).toBe(24000);
        expect(patch.settings?.speechTaskMode).toBe('tts');
    });

    it('maps qiaodomayi lyric modes onto existing Suno mode + instrumental flags', () => {
        expect(getMusicLyricMode({ mode: 'inspiration' })).toBe('auto');
        expect(getMusicLyricMode({ mode: 'custom' })).toBe('custom');
        expect(getMusicLyricMode({ mode: 'custom', isInstrumental: true })).toBe('instrumental');
        expect(buildMusicLyricModeSettingsPatch('auto')).toEqual({
            mode: 'inspiration',
            isInstrumental: false,
        });
        expect(buildMusicLyricModeSettingsPatch('custom')).toEqual({
            mode: 'custom',
            isInstrumental: false,
            musicCustomInputKind: 'lyrics',
        });
        expect(buildMusicLyricModeSettingsPatch('instrumental')).toEqual({
            mode: 'custom',
            isInstrumental: true,
        });
    });

    it('keeps generation length separate from playback duration', () => {
        expect(readMusicLengthSec({ duration: 47.2 })).toBeUndefined();
        expect(readMusicLengthSec({ musicLengthSec: 60 })).toBe(60);
        expect(readMusicLengthSec({ musicLengthSec: 999 })).toBe(300);
        expect(formatMusicLengthLabel(undefined)).toBe('自动');
        expect(formatMusicLengthLabel(30)).toBe('30s');
    });
});
