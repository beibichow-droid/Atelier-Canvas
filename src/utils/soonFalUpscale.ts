import { loadEndpointConnections, normalizeEndpointKey, sharedEndpointId } from '../config/endpointConnections';
import { isSoonFalChannelGroup, isValidStoredTokenKey, loadPlatformGroupTokens, normalizePlatformTokenKey } from './platformGroupTokens';
import { soonVideoApiOrigin } from './soonVideoApi';

/** 高清放大的发送渠道：default 走模型接口配置里的网关，soon 走 Soon 的 /fal 队列。 */
export type UpscaleFalChannel = 'default' | 'soon';

export const UPSCALE_FAL_CHANNEL_OPTIONS = [
    { id: 'default' as const, label: '默认（模型接口配置）' },
    { id: 'soon' as const, label: 'Soon · Fal' },
] as const;

export function normalizeUpscaleFalChannel(value: unknown): UpscaleFalChannel {
    return value === 'soon' ? 'soon' : 'default';
}

function soonGroupTokens() {
    let activeBase = '';
    try { activeBase = localStorage.getItem('qiaodoumayi_global_base_url') || ''; } catch { /* no storage */ }
    if (sharedEndpointId(activeBase) === 'soonstudio') return loadPlatformGroupTokens();
    const platform = loadEndpointConnections().soonstudio?.platform;
    return (platform?.groupTokens || []).filter(item => !platform?.deletedGroupKeyIds.includes(`platform-group-${item.group}`));
}

/** Soon Fal：优先 fal 分组密钥，其次其它 Fal 分组，最后回退 Soon 全局 Key。 */
export function resolveSoonFalUpscaleCredentials(): { apiKey: string; falPrefix: string; baseUrl: string } {
    const baseUrl = soonVideoApiOrigin();
    const tokens = soonGroupTokens().filter(item => isValidStoredTokenKey(item.key));
    const token = tokens.find(item => item.group.trim().toLowerCase() === 'fal')
        ?? tokens.find(item => item.group !== 'media' && isSoonFalChannelGroup(item.group));
    const apiKey = token
        ? normalizePlatformTokenKey(token.key)
        : normalizeEndpointKey(loadEndpointConnections().soonstudio?.globalApiKey || '');
    return { apiKey, falPrefix: `${baseUrl}/fal`, baseUrl };
}
