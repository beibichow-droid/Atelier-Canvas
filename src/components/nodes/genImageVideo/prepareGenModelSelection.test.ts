import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareGenModelSelection as prepare } from './prepareGenModelSelection';
import { prepareGptImageSizeChange } from './prepareGenSizeChange';
import { saveModelSettings } from '../../../utils/modelSettingsMemory';
import { createNode } from '../../../utils/nodeFactory';
import { FLOW_WEB_IMAGE_3, flowImageOptions } from '../../../config/flowWebModels';

afterEach(() => vi.unstubAllGlobals());
describe('model selection preparation', () => {
    it.each(['gpt-image-2.5-flare', 'gpt-image-2.6-sunburst'])('keeps the canvas ratio across %s auto sizing', model => {
        const storage = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value) });
        saveModelSettings(model, { gptImage2Resolution: 'auto', gptImage2AspectRatio: '16:9' });
        for (const banana of ['gemini-nano-banana-3', 'gemini-nano-banana-3-soon']) {
            for (const ratio of ['4:5', '1:1', 'Auto']) {
                const initial = { model: banana, ratio, resolution: '2K', referenceImages: ['local-asset://chair'] };
                const gpt = prepare('gen-image', initial, model);
                expect(gpt).toMatchObject({ ratio: 'auto', gptImage2Resolution: 'auto' });
                expect(prepare('gen-image', gpt, banana)).toMatchObject(initial);
            }
        }
    });
    it('respects later manual size changes and explicit Auto when leaving GPT', () => {
        const banana = 'gemini-nano-banana-3-soon';
        const gpt = prepare('gen-image', { model: banana, ratio: '4:5' }, 'gpt-image-2.6-flare');
        const node = { x: 0, y: 0, width: 250, height: 250, settings: gpt };
        const manual = prepareGptImageSizeChange(node, true, { ratio: '2560x1440', gptImage2Resolution: '2k' });
        expect(prepare('gen-image', manual.updates.settings, banana).ratio).toBe('16:9');
        const auto = prepareGptImageSizeChange(node, true, { ratio: 'auto', gptImage2Resolution: 'auto' });
        expect(prepare('gen-image', auto.updates.settings, banana).ratio).toBe('Auto');
    });
    it.each(['low', 'medium', 'high'] as const)('restores Flow Nano Banana 3 thinking %s on creation and selection', reasoningEffort => {
        const storage = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value) });
        const model = FLOW_WEB_IMAGE_3;
        saveModelSettings(model, { reasoningEffort });
        const node = createNode('flow', 'gen-image', 0, 0, 'test', { model });
        expect(flowImageOptions(model, node.settings)?.thinking).toBe(reasoningEffort);
        expect(prepare('gen-image', { model: 'other', reasoningEffort: 'high' }, model).reasoningEffort).toBe(reasoningEffort);
        const explicit = createNode('agent', 'gen-image', 0, 0, 'test', { model, reasoningEffort: 'low', _agentExplicitGenPrefs: true });
        expect(explicit.settings?.reasoningEffort).toBe('low');
        saveModelSettings('flow-web:image-pro', { reasoningEffort });
        expect(prepare('gen-image', {}, 'flow-web:image-pro')).not.toHaveProperty('reasoningEffort');
    });

    it('combines video normalization without mutating the original node settings', () => {
        const input = Object.freeze({ model: 'old', duration: '30s', resolution: 'invalid', veoFramesMode: true, custom: 1 });
        expect(prepare('gen-video', input, 'grok-1.5-video')).toMatchObject({ model: 'grok-1.5-video',
            duration: '10s', resolution: '720p', veoFramesMode: false, custom: 1 });
        expect(input.model).toBe('old');
    });
    it('limits batch count for an image model without batch support', () => {
        expect(prepare('gen-image', { batchCount: 8, batchSize: 8 }, 'unknown')).toMatchObject({ batchCount: 1, batchSize: 1 });
    });
    it('keeps batch count for a supported image model', () => {
        expect(prepare('gen-image', { batchCount: 3, batchSize: 3 }, 'gpt-image-2')).toMatchObject({ batchCount: 3, batchSize: 3 });
    });
    it('restores video memory before provider validation and keeps current ratio', () => {
        const storage = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
        saveModelSettings('grok-1.5-video', { videoDuration: 10, videoResolution: '720p', aspectRatio: '1:1', seedanceGenerateAudio: false });
        expect(prepare('gen-video', { ratio: '16:9', duration: '30s', seedanceGenerateAudio: true }, 'grok-1.5-video'))
            .toMatchObject({ ratio: '16:9', duration: '10s', resolution: '720p', seedanceGenerateAudio: false });
    });
});
