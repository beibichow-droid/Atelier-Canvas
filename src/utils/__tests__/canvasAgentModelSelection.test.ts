import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import { buildSafeCanvasAgentStateSnapshot, stateContainsSensitiveFields } from '../canvasAgentBridgeState';
import { canvasAgentModelChannel, resolveCanvasAgentModelSelection } from '../canvasAgentModelSelection';
import { GEN_MODEL_CHANNEL_TABS, CHAT_MODEL_CHANNEL_TABS } from '../genModelChannel';
import { assembleCanvasModelCatalog } from '../../app/canvasModels/canvasModelCatalog';
import { createCanvasAgentSnapshotReader } from '../../app/canvasAgent/canvasAgentSnapshotReader';

afterEach(() => vi.unstubAllGlobals());
const identity = <T>(items: T[]) => items;
const snapshotInput = (visibleApiConfigs = DEFAULT_API_CONFIGS) => ({ projectId: 'test', projectName: 'test',
    view: { x: 0, y: 0, zoom: 1 }, nodes: [], connections: [], selectedNodeId: null, selectedNodeIds: [], visibleApiConfigs });
const models = DEFAULT_API_CONFIGS.filter(c => ['gpt-image-2.6-flare', 'gpt-image-2.6-flare-official'].includes(c.id))
    .map(c => ({ ...c, url: c.id.endsWith('-official') ? c.url : 'https://api.soonstudio.ai' }));

it('keeps every enabled built-in channel in the MCP catalog even with platform tokens', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'qiaodoumayi_platform_group_tokens'
        ? JSON.stringify([{ group: 'default', key: 'sk-test-token-for-catalog-regression' }]) : null });
    const catalog = assembleCanvasModelCatalog(DEFAULT_API_CONFIGS, { filterModels: identity,
        filterModelListDisplay: identity, showHiddenModelsInGenNodes: false, isTauri: true, globalBaseUrl: 'https://api.soonstudio.ai' });
    expect(catalog.visibleApiConfigs.some(c => c.id === 'gpt-image-2.6-flare-official')).toBe(false);
    const state = buildSafeCanvasAgentStateSnapshot(snapshotInput(catalog.agentApiConfigs));
    expect(state.visibleModels.some(c => c.id === 'gpt-image-2.6-flare-official' && c.channel === 'openai')).toBe(true);
    const builtinChannels = [...GEN_MODEL_CHANNEL_TABS, ...CHAT_MODEL_CHANNEL_TABS].map(c => c.id).filter(id => id !== 'custom');
    for (const channel of builtinChannels) expect(state.visibleModels.some(c => c.channel === channel), channel).toBe(true);
    expect(state.visibleModels.some(c => c.type === 'Speech')).toBe(true);
    expect(state.visibleModels.some(c => c.type === 'Music')).toBe(true);
    expect(stateContainsSensitiveFields(JSON.stringify(state))).toBe(false);
    expect(JSON.stringify(state)).not.toContain('sk-test-token');
});

it('selects the same named OpenAI and Soon models by channel and rejects mismatches', () => {
    expect(models).toHaveLength(2);
    const state = buildSafeCanvasAgentStateSnapshot(snapshotInput(models));
    const resolve = (channel: string, model = 'gpt-image-2.6-flare') => resolveCanvasAgentModelSelection('create_node', { channel, model }, state);
    expect(resolve('OpenAI').model).toBe('gpt-image-2.6-flare-official');
    expect(resolve('Soon').model).toBe('gpt-image-2.6-flare');
    expect(resolve('soonstudio').model).toBe('gpt-image-2.6-flare');
    expect(() => resolve('Fal')).toThrow('model_channel_mismatch');
    expect(() => resolve('Soon', 'gpt-image-2.6-flare-official')).toThrow('model_channel_mismatch');
    const duplicates = { ...state, visibleModels: [...state.visibleModels, { ...state.visibleModels.find(c => c.channel === 'openai')!, id: 'duplicate' }] };
    expect(() => resolveCanvasAgentModelSelection('create_node', { channel: 'openai', model: 'gpt-image-2.6-flare' }, duplicates)).toThrow('多个同名模型');
});

it('checks nested batch actions, settings models and existing node models', () => {
    const state = buildSafeCanvasAgentStateSnapshot(snapshotInput(models));
    state.nodes.push({ id: 'n', type: 'gen-image', model: 'gpt-image-2.6-flare-official', x: 0, y: 0, width: 100, height: 100 });
    const settings = { model: 'gpt-image-2.6-flare' };
    const result = resolveCanvasAgentModelSelection('batch_actions', { actions: [
        { action: 'create_node', payload: { channel: 'openai', settings } },
        { action: 'run_generation', channel: 'openai', nodeId: 'n' },
    ] }, state);
    expect(result.actions).toMatchObject([
        { payload: { model: 'gpt-image-2.6-flare-official', settings: { model: 'gpt-image-2.6-flare-official' } } },
        { model: 'gpt-image-2.6-flare-official' },
    ]);
    expect(settings.model).toBe('gpt-image-2.6-flare');
    expect(() => resolveCanvasAgentModelSelection('run_generation', { channel: 'soon', nodeId: 'n' }, state)).toThrow('model_channel_mismatch');
});

it('refreshes channel metadata when the endpoint changes without exposing URLs or credentials', () => {
    const config = { ...models.find(c => c.id === 'gpt-image-2.6-flare')! };
    const input = snapshotInput([config]);
    const reader = createCanvasAgentSnapshotReader();
    expect(reader.read(input).visibleModels[0].endpointId).toBe('soonstudio');
    config.url = 'https://secret:password@api.t8star.cn/private?token=private-token';
    const next = reader.read(input);
    expect(next.visibleModels[0].endpointId).toBe('t8star');
    expect(JSON.stringify(next)).not.toMatch(/password|private-token|api\.t8star/);
    config.isCustom = true;
    expect(reader.read(input).visibleModels[0].channel).toBe('custom');
});

it('distinguishes a channel group from its Soon forwarding route', () => {
    vi.stubGlobal('localStorage', { getItem: (key: string) => key.endsWith('_send_platform') ? 'soon' : null });
    for (const channel of ['runware', 'openrouter']) {
        const config = DEFAULT_API_CONFIGS.find(c => c.id.startsWith(`${channel}:`))!;
        expect(canvasAgentModelChannel(config)).toMatchObject({ channel, endpointId: 'soonstudio' });
    }
});
