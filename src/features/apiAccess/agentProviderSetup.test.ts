import { expect, it } from 'vitest';
import { agentSetupDraft, completeAgentSetup } from './agentProviderSetup';
import { parseModelAssistantProposal } from './modelConfigAssistant';

const draft = () => agentSetupDraft({ name: '', url: '', modelName: '', key: 'target-secret' });

it('creates a custom HTTP provider and an inheriting image model from the reviewed proposal', () => {
    const base = draft();
    const proposal = parseModelAssistantProposal(JSON.stringify({ summary: 'ok', config: { type: 'Image', provider: 'Flux Pro', modelName: 'flux-pro', url: 'https://api.example.com/v1',
        customProtocol: { version: 1, path: '/v1/images/generations', format: 'json', body: { model: '$model', prompt: '$prompt' }, referenceMode: 'url', auth: 'bearer', resultPaths: ['data.*.url'] } } }), base.model);
    const { provider, model } = completeAgentSetup(base, proposal);
    expect(provider).toMatchObject({ kind: 'custom', name: 'Flux Pro', url: 'https://api.example.com/v1', key: 'target-secret', modelsPath: '/models' });
    expect(model).toMatchObject({ type: 'Image', modelName: 'flux-pro', apiProviderId: provider.id, inheritProviderConnection: true, key: 'target-secret', url: 'https://api.example.com/v1' });
    expect(model.customProtocol?.path).toBe('/images/generations');
});

it('maps a chat proposal to the matching provider kind', () => {
    const base = draft();
    const proposal = parseModelAssistantProposal(JSON.stringify({ config: { type: 'Chat', provider: 'Claude', modelName: 'claude-x', url: 'https://api.anthropic.com', nativeChat: { protocol: 'anthropic' } } }), base.model);
    const { provider, model } = completeAgentSetup(base, proposal);
    expect(provider.kind).toBe('anthropic');
    expect(model).toMatchObject({ type: 'Chat', nativeChat: { protocol: 'anthropic' }, customProtocol: undefined });
});

it('refuses to finish while the proposal still lists missing protocol details', () => {
    const base = draft();
    const proposal = parseModelAssistantProposal(JSON.stringify({ missing: ['缺少结果字段'], config: null }), base.model);
    expect(() => completeAgentSetup(base, proposal)).toThrow();
});

import { withCanvasOptions } from './agentProviderSetup';

it('fills canvas options only for fields the request actually maps', () => {
    const base = draft().model;
    const video = withCanvasOptions({ ...base, type: 'Video', ratios: undefined, resolutions: undefined, durations: undefined, customProtocol: { ...base.customProtocol!, body: { prompt: '$prompt', resolution: '$resolution', duration: '$duration' } } });
    expect(video.ratios).toEqual(['16:9', '9:16']);
    expect(video.resolutions).toEqual(['720P', '1080P']);
    expect(video.durations).toEqual(['1', '2', '3', '4', '5']);
    const image = withCanvasOptions({ ...base, ratios: undefined, resolutions: undefined, customProtocol: { ...base.customProtocol!, body: { prompt: '$prompt' } } });
    expect(image.resolutions).toBeUndefined();
    expect(image.ratios).toContain('1:1');
});

it('keeps options the documentation already provided', () => {
    const base = draft().model;
    const kept = withCanvasOptions({ ...base, ratios: ['1:1'], resolutions: ['2K'], customProtocol: { ...base.customProtocol!, body: { prompt: '$prompt', resolution: '$resolution' } } });
    expect(kept.ratios).toEqual(['1:1']);
    expect(kept.resolutions).toEqual(['2K']);
});

it('reuses the matching built-in canvas controls and the documented enums', () => {
    const base = draft().model;
    const model = withCanvasOptions({ ...base, modelName: 'gpt-image-2.6-sunburst', ratios: undefined, resolutions: undefined, qualities: undefined,
        customProtocol: { ...base.customProtocol!, body: { model: '$model', prompt: '$prompt', aspectRatio: '$size', quality: '$quality', outputFormat: '$outputFormat' },
            valueOptions: { quality: ['auto', 'low', 'medium', 'high'], outputFormat: ['png', 'gif', 'svg'] } } });
    expect(model.canvasUiTemplateId).toBe('gpt-image-2.6-sunburst');
    expect(model.qualities).toEqual(['auto', 'low', 'medium', 'high']);
    expect(model.ratios?.length).toBeGreaterThan(0);
});

it('takes resolutions from the request enum before canvas defaults', () => {
    const base = draft().model;
    const model = withCanvasOptions({ ...base, modelName: 'my-image', resolutions: undefined,
        customProtocol: { ...base.customProtocol!, body: { prompt: '$prompt', image: { size: '$resolution' } }, valueOptions: { 'image.size': ['1K', '2K'] } } });
    expect(model.resolutions).toEqual(['1K', '2K']);
    expect(model.canvasUiTemplateId).toBe('');
});
