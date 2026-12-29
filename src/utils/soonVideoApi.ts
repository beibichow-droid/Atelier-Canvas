import { loadEndpointConnections, normalizeEndpointKey, isOtherEndpointKey } from '../config/endpointConnections';
import { soonAccountApiOrigin } from './platformApi';
import { loadPlatformGroupTokens } from './platformGroupTokens';
import { getSavedApiKeyById, savedApiKeyIdFromPlatformGroup } from './savedApiKeys';

export function museVideoChannelGroup(settings: Record<string, unknown> = {}, apiKey?: string): string {
    const group = String(settings.platformGroup || '').trim();
    if (group === 'vip' || group === 'default') return group;
    const savedId = savedApiKeyIdFromPlatformGroup(group) || String(settings.savedApiKeyId || '');
    const key = apiKey || (savedId ? getSavedApiKeyById(savedId)?.key : '') || loadEndpointConnections().soonstudio?.globalApiKey;
    return soonVideoRequestHeaders('muse-video', key)['x-studio-channel-group'];
}

export function soonVideoApiOrigin(): string {
    return soonAccountApiOrigin(loadEndpointConnections().soonstudio?.baseUrl || '');
}

function explicitSoonPlatformGroup(platformGroup: unknown): string {
    const group = String(platformGroup || '').trim();
    if (!group || group === '__auto__' || group.startsWith('__')) return '';
    return group;
}

export function resolveSoonChannelGroup(platformGroup?: unknown, apiKey?: string): string {
    const explicit = explicitSoonPlatformGroup(platformGroup);
    if (explicit) return explicit;
    return soonVideoRequestHeaders('', apiKey)['x-studio-channel-group'];
}

export function soonVideoRequestHeaders(model: string, apiKey?: string, platformGroup?: unknown): Record<string, string> {
    const explicit = explicitSoonPlatformGroup(platformGroup);
    const key = normalizeEndpointKey(apiKey);
    const keyGroup = key
        ? loadPlatformGroupTokens().find(item => normalizeEndpointKey(item.key) === key)?.group
            || loadEndpointConnections().soonstudio?.platform?.groupTokens.find(item => normalizeEndpointKey(item.key) === key)?.group
        : undefined;
    return {
        'x-studio-channel-group': explicit || String(keyGroup || '').trim() || 'default',
        'x-studio-request-model': model,
    };
}

export function resolveSoonVideoApiKey(currentKey: string | undefined | null, missingKeyMessage: string): string {
    const current = normalizeEndpointKey(currentKey);
    if (current && !isOtherEndpointKey(current, soonVideoApiOrigin())) return current;
    const soonKey = normalizeEndpointKey(loadEndpointConnections().soonstudio?.globalApiKey || '');
    if (soonKey) return soonKey;
    throw new Error(missingKeyMessage);
}
