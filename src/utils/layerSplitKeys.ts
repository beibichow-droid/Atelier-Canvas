import { isOtherEndpointKey, loadEndpointConnections, normalizeEndpointKey, sharedEndpointId } from '../config/endpointConnections';
import { getModelEnableGroups, isValidStoredTokenKey, listSelectablePlatformGroups, loadPlatformGroupTokens, loadPricingCache, normalizePlatformTokenKey, PLATFORM_GROUP_MODEL_KEY, pricingCacheForActiveSite } from './platformGroupTokens';
import { listUserCustomSavedApiKeys, platformGroupForSavedApiKey } from './savedApiKeys';
import { layerSplitCredentialModelId, layerSplitFalPath, LAYER_SPLIT_FAL_PATH, LAYER_SPLIT_SOON_API_MODEL, resolveLayerSplitApiRoot, type LayerSplitChannel } from './layerSplit';
import { NANO_BANANA_3_FAL_MODEL_ID } from './nanoBanana3Fal';
import { apiConfigManager } from '../config';

export { PLATFORM_GROUP_MODEL_KEY as LAYER_SPLIT_DEFAULT_KEY };
const STORAGE_KEY = 'qiaodoumayi_layer_split_keys';

export type LayerSplitKeyOption = { value: string; label: string; apiKey: string; channelGroup?: string };

/** 与 Key 库共用数据，但只读取当前拆图端点的令牌。 */
export function listLayerSplitKeys(channel: LayerSplitChannel, baseUrl: string, fallbackKey = ''): LayerSplitKeyOption[] {
    const connections = loadEndpointConnections();
    const endpoint = sharedEndpointId(baseUrl);
    let activeBase = '';
    try { activeBase = localStorage.getItem('qiaodoumayi_global_base_url') || ''; } catch { /* no storage */ }
    const activeEndpoint = sharedEndpointId(activeBase);
    const snapshot = endpoint ? connections[endpoint]?.platform : undefined;
    const isActiveEndpoint = endpoint ? activeEndpoint === endpoint
        : Boolean(baseUrl) && resolveLayerSplitApiRoot(activeBase) === resolveLayerSplitApiRoot(baseUrl);
    const tokens = channel === 'runninghub' || channel === 'nb3-google' ? []
        : isActiveEndpoint
            ? loadPlatformGroupTokens()
            : (snapshot?.groupTokens || []).filter(item => !snapshot?.deletedGroupKeyIds.includes(`platform-group-${item.group}`));
    const modelId = layerSplitCredentialModelId(channel);
    const modelName = channel === 'soon' || channel === 'api55'
        ? LAYER_SPLIT_SOON_API_MODEL
        : channel === 'nb3' ? layerSplitFalPath(channel) : LAYER_SPLIT_FAL_PATH;
    const pricingConfigId = channel === 'nb3' ? NANO_BANANA_3_FAL_MODEL_ID : modelId;
    const pricing = pricingCacheForActiveSite(isActiveEndpoint ? loadPricingCache() : snapshot?.pricing || null, baseUrl);
    const groups = new Set(channel === 'soon' || channel === 'api55' ? getModelEnableGroups(modelName, pricing)
        : listSelectablePlatformGroups(tokens, pricing, modelName, pricingConfigId));
    const config = apiConfigManager.getConfigById(modelId);
    const modelKey = normalizeEndpointKey(isActiveEndpoint || channel === 'runninghub' || channel === 'nb3-google' || (endpoint && sharedEndpointId(config?.url || '') === endpoint)
        ? config?.key : endpoint ? connections[endpoint]?.modelKeys[modelId]?.key : undefined);
    const knownGatewayKeys = Object.values(connections).flatMap(connection => [
        connection.globalApiKey, ...Object.values(connection.modelKeys).map(item => item.key),
        ...(connection.knownKeys || []), ...(connection.platform?.groupTokens || []).map(item => item.key),
    ]).map(normalizeEndpointKey).filter(Boolean);
    const accepts = (key: string) => channel === 'runninghub' || channel === 'nb3-google'
        ? !knownGatewayKeys.includes(normalizeEndpointKey(key))
        : !isOtherEndpointKey(key, baseUrl, connections);
    const matchesModel = (key: string) => {
        const matchingTokens = tokens.filter(token => normalizeEndpointKey(token.key) === normalizeEndpointKey(key));
        return matchingTokens.length ? matchingTokens.some(token => groups.has(token.group))
            : Boolean(modelKey) && normalizeEndpointKey(key) === modelKey;
    };
    const normalizedFallback = normalizeEndpointKey(fallbackKey);
    const fallbackHasGroup = tokens.some(token => normalizeEndpointKey(token.key) === normalizedFallback);
    const defaultKey = normalizedFallback && accepts(normalizedFallback) && (!fallbackHasGroup || matchesModel(normalizedFallback))
        ? normalizedFallback : '';
    return [
        { value: PLATFORM_GROUP_MODEL_KEY, label: '自动匹配模型 Key', apiKey: defaultKey },
        ...tokens.filter(item => groups.has(item.group) && isValidStoredTokenKey(item.key) && accepts(item.key)).map(item => ({
            value: item.group, label: `分组 · ${item.group}`, apiKey: normalizePlatformTokenKey(item.key), channelGroup: item.group,
        })),
        ...listUserCustomSavedApiKeys().filter(item => accepts(item.key) && matchesModel(item.key)).map(item => ({
            value: platformGroupForSavedApiKey(item.id), label: item.label, apiKey: normalizeEndpointKey(item.key),
            channelGroup: tokens.find(token => groups.has(token.group) && normalizeEndpointKey(token.key) === normalizeEndpointKey(item.key))?.group,
        })),
    ];
}

export function layerSplitKeyScope(channel: LayerSplitChannel, baseUrl: string): string {
    return `${channel}:${baseUrl.replace(/\/+$/, '')}`;
}

export function readLayerSplitKeyChoices(): Record<string, string> {
    try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        return stored && typeof stored === 'object' && !Array.isArray(stored)
            ? Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {};
    } catch { return {}; }
}

export function writeLayerSplitKeyChoice(scope: string, value: string): void {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readLayerSplitKeyChoices(), [scope]: value })); }
    catch { /* ignore unavailable storage */ }
}
