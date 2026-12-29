import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useGeneration } from './useGeneration';
import { fetchWithTauriProxy } from '../../utils/tauriProxy';
import type { CanvasNode } from '../../types';

vi.mock('../../utils/tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));
vi.mock('../../utils/nodeApiKeyResolver', () => ({ resolveNodeApiKey: () => 'test' }));
vi.mock('../../app/generation/generationCanvasEffects', () => ({ setGenerationNodeVisual: vi.fn() }));

const request = vi.mocked(fetchWithTauriProxy);
const comfly = 'https://ai.comfly.org';
const old = { speechCloneVoiceId: 'original_voice', speechClonedVoiceId: 'original_voice' };

beforeEach(() => {
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected request')));
    request.mockReset().mockRejectedValue(new Error('voice_id not found'));
});
afterEach(() => vi.unstubAllGlobals());

async function dispatch(model: string, settings: Record<string, unknown>, url = comfly) {
    const node = { id: 'v', type: 'gen-speech', prompt: '台词', settings: { model, speechTaskMode: 'voice-clone', ...settings } } as CanvasNode;
    const updateNode = vi.fn();
    const setNodes = vi.fn();
    const setHistory = vi.fn();
    let generate!: ReturnType<typeof useGeneration>['generateSpeech'];
    function Host() {
        generate = useGeneration({
            apiConfigs: [{ id: model, modelName: model, provider: model, key: 'test', url, type: 'Speech' }],
            globalApiKey: 'test', connections: [], nodes: [node], nodesMap: new Map([[node.id, node]]),
            updateNode, setNodes, setHistory, generateId: () => 'test',
            getConnectedInputImages: () => [], getConnectedImageForInput: () => null,
        }).generateSpeech;
        return null;
    }
    renderToStaticMarkup(createElement(Host));
    await generate(node, { setNodes, updateNode, isCurrent: () => false, claimTarget: vi.fn(), guardSetter: setter => setter });
    return { updateNode, setHistory };
}

it.each(['speech-2.8-hd', 'minimax-voice-clone-fal', 'minimax-voice-design-fal'])('blocks new voice before any upload or history changes on %s', async model => {
    const { setHistory } = await dispatch(model, { speechCloneFileId: 42, speechCloneSourceAssetId: 'source' });
    expect(alert).toHaveBeenCalledWith(expect.stringContaining('Comfly'));
    expect(setHistory).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
});

it.each(['speech-2.8-hd', 'minimax-voice-clone-fal', 'minimax-voice-design-fal'])('sends only TTS with the saved ID on %s', async model => {
    const { updateNode } = await dispatch(model, { ...old, speechDesignedPrompt: '台词' });
    expect(request).toHaveBeenCalledTimes(1);
    const [endpoint, init] = request.mock.calls[0];
    expect(endpoint).toMatch(/\/(t2a_v2|speech-02-hd)$/);
    expect(String(init?.body)).toContain('original_voice');
    expect(updateNode).toHaveBeenCalledWith('v', expect.objectContaining({ errorMsg: expect.stringContaining('若音色已失效') }));
});

it('leaves preset TTS errors unchanged on Comfly', async () => {
    const { updateNode } = await dispatch('speech-2.8-hd', { speechTaskMode: 'tts', voiceId: 'male-qn-qingse' });
    expect(request.mock.calls[0]?.[0]).toBe(comfly + '/minimax/v1/t2a_v2');
    expect(updateNode).toHaveBeenCalledWith('v', expect.objectContaining({ errorMsg: 'voice_id not found' }));
});

it.each(['https://soonstudio.ai', 'https://ai.t8star.org'])('still sends direct clone via %s', async url => {
    await dispatch('speech-2.8-hd', { speechCloneFileId: 42, speechCloneVoiceId: 'new_voice_id' }, url);
    expect(request.mock.calls[0]?.[0]).toBe(url + '/minimax/v1/voice_clone');
});
