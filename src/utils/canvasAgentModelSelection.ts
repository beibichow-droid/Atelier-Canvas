import type { ApiConfig } from '../config/api.types';
import { sharedEndpointId } from '../config/endpointConnections';
import { IMAGE_NODE_CHANNEL_TABS, CHAT_MODEL_CHANNEL_TABS, resolveGenModelChannel, resolveChatModelChannel, resolveAudioModelChannel } from './genModelChannel';
import { getRunwareSendPlatform } from './runwareSoon';
import { getOpenRouterSendPlatform } from './openRouterSoon';
import type { SafeCanvasAgentState } from './canvasAgentBridgeState';

/** Use the same channel classification as the canvas menus; never expose connection URLs or keys. */
export function canvasAgentModelChannel(config: ApiConfig) {
    const channel = config.type === 'Chat' ? resolveChatModelChannel(config)
        : config.type === 'Music' || config.type === 'Speech' ? resolveAudioModelChannel(config)
        : resolveGenModelChannel(config);
    const channelLabel = [...IMAGE_NODE_CHANNEL_TABS, ...CHAT_MODEL_CHANNEL_TABS].find(tab => tab.id === channel)!.label;
    const endpointId = channel === 'runware' ? (getRunwareSendPlatform() === 'soon' ? 'soonstudio' : undefined)
        : channel === 'openrouter' ? (getOpenRouterSendPlatform() === 'soon' ? 'soonstudio' : undefined)
        : sharedEndpointId(config.url);
    return { channel, channelLabel, ...(endpointId ? { endpointId } : {}) };
}

/** A requested channel is a constraint: never fall back to a different channel's same-named model. */
export function resolveCanvasAgentModelSelection(action: string, payload: Record<string, unknown>, state: SafeCanvasAgentState): Record<string, unknown> {
    if (action === 'batch_actions' && Array.isArray(payload.actions)) {
        return { ...payload, actions: payload.actions.map(step => {
            if (!step || typeof step !== 'object') return step;
            return step.payload
                ? { ...step, payload: resolveCanvasAgentModelSelection(step.action, step.payload, state) }
                : { ...step, ...resolveCanvasAgentModelSelection(step.action, step, state) };
        }) };
    }
    if (payload.channel == null) return payload;
    const channel = String(payload.channel).trim().toLowerCase();
    const settings = payload.settings && typeof payload.settings === 'object' ? payload.settings as Record<string, unknown> : {};
    const node = state.nodes.find(item => item.id === String(payload.nodeId || payload.id || ''));
    const requested = String(payload.model || settings.model || node?.model || '').trim();
    if (!channel || !requested) throw new Error('model_channel_required: 指定渠道时须同时指定模型 ID，或已有节点的模型');
    const pool = state.visibleModels.filter(model => [model.channel, model.channelLabel, model.endpointId,
        model.endpointId === 'soonstudio' ? 'soon' : undefined].some(value => value?.toLowerCase() === channel));
    const exact = pool.find(model => model.id === requested);
    const matches = exact ? [exact] : pool.filter(model => model.modelName === requested);
    if (matches.length !== 1) throw new Error(`model_channel_mismatch: 渠道 ${payload.channel} 中${matches.length ? '有多个同名模型' : '找不到模型'} ${requested}；请从 state.visibleModels 选择该渠道的唯一 id，禁止换渠道代替`);
    return { ...payload, model: matches[0].id, ...(payload.settings ? { settings: { ...settings, model: matches[0].id } } : {}) };
}
