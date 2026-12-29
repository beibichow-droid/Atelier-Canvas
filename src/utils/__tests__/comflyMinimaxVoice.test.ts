import { expect, it, vi } from 'vitest';
import { fetchWithTauriProxy } from '../tauriProxy';
import { listAudioModelsForCanvas } from '../audioNodeScene';
import { cloneMinimaxVoice, reusableMinimaxVoiceId, uploadMinimaxVoiceFile } from '../minimaxSpeech';
import { planMinimaxSpeechFalRequest, planMinimaxSpeechFalTtsRequest } from '../../hooks/useGeneration/minimaxSpeechFalRequestAdapter';

vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));

const clone = 'minimax-voice-clone-fal';
const design = 'minimax-voice-design-fal';
const speech = 'minimax-speech-2.6-hd-fal';
const baseUrl = 'https://ai.comfly.org';

it('only removes Comfly creation models, keeping speech and independent channels', () => {
    const configs = [clone, design, speech, 'speech-2.8-hd', 'speech-2.6-hd'].map(id => ({
        id, type: 'Speech' as const, provider: id, modelName: id, key: '',
        url: id === 'speech-2.6-hd' ? 'https://api.soonstudio.ai' : baseUrl,
    }));
    const models = listAudioModelsForCanvas(configs).filter(m => m.scene === 'speech');
    expect(models.map(m => m.id)).toEqual([speech, 'speech-2.8-hd', 'speech-2.6-hd']);
    expect(models.map(m => m.cloneSupported)).toEqual([false, false, true]);
});

it.each(['https://ai.comfly.org', 'https://AI.COMFLY.CHAT/fal/'])('blocks both Fal creation paths on %s, preserving TTS', url => {
    for (const currentModel of [clone, design]) {
        expect(planMinimaxSpeechFalRequest({ currentModel, baseUrl: url })).toBeNull();
        expect(planMinimaxSpeechFalTtsRequest({ currentModel, baseUrl: url })?.modelPath).toContain('/speech-');
    }
    for (const mode of ['voice-clone', 'voice-design'] as const) {
        expect(planMinimaxSpeechFalRequest({ currentModel: speech, mode, baseUrl: url })).toBeNull();
    }
    expect(planMinimaxSpeechFalRequest({ currentModel: speech, baseUrl: url })?.modelPath).toContain('/speech-');
});

it.each(['https://soonstudio.ai', 'https://ai.t8star.org', 'https://ai.comfly.org.example.org'])('preserves creation on %s', url => {
    for (const id of [clone, design]) {
        const config = { id, type: 'Speech' as const, provider: id, modelName: id, key: '', url };
        expect(listAudioModelsForCanvas([config]).some(m => m.id === id)).toBe(true);
        expect(planMinimaxSpeechFalRequest({ currentModel: id, baseUrl: url })?.modelPath).toContain('/voice-');
    }
});

it('refuses Comfly upload and direct creation even with a cached file ID, before any network request', async () => {
    const auth = { baseUrl, apiKey: 'test' };
    await expect(uploadMinimaxVoiceFile({ ...auth, file: new Blob(), filename: 'test.wav', purpose: 'voice_clone' })).rejects.toThrow(/Comfly/);
    await expect(cloneMinimaxVoice({ ...auth, modelId: 'speech-2.8-hd', voiceId: 'test_voice', sourceFileId: 42 })).rejects.toThrow(/Comfly/);
    expect(fetchWithTauriProxy).not.toHaveBeenCalled();
});

it('reuses only a matching historical voice, including legacy nodes without revision metadata', () => {
    const saved = { speechClonedVoiceId: 'old', speechCloneVoiceId: 'old' };
    expect(reusableMinimaxVoiceId(saved, 'voice-clone', '新台词')).toBe('old');
    expect(reusableMinimaxVoiceId({ ...saved, speechCloneVoiceId: 'new' }, 'voice-clone', '台词')).toBe('');
    const source = { ...saved, speechCloneSourceRevision: 2, speechClonedSourceRevision: 2 };
    expect(reusableMinimaxVoiceId(source, 'voice-clone', '台词')).toBe('old');
    expect(reusableMinimaxVoiceId({ ...source, speechCloneSourceRevision: 3 }, 'voice-clone', '台词')).toBe('');
    const designed = { ...saved, speechDesignedPrompt: '温柔' };
    expect(reusableMinimaxVoiceId(designed, 'voice-design', '温柔')).toBe('old');
    expect(reusableMinimaxVoiceId(designed, 'voice-design', '深沉')).toBe('');
    expect(reusableMinimaxVoiceId(saved, 'tts', '台词')).toBe('');
});
