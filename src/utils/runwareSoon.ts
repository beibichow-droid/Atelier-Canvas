import { loadEndpointConnections, normalizeEndpointKey } from '../config/endpointConnections';

export const RUNWARE_BASE_URL = 'https://api.runware.ai';
export const RUNWARE_SEND_PLATFORM_STORAGE_KEY = 'qiaodoumayi_runware_send_platform';
const CHANGED_EVENT = 'qiaodoumayi_runware_send_platform_changed';
export type RunwareSendPlatform = 'official' | 'soon';
export const RUNWARE_SEND_PLATFORM_OPTIONS = [
    { value: 'official', label: 'Runware 官库' }, { value: 'soon', label: 'Soon' },
] as const;

export const isRunwareModel = (id?: string | null): boolean => String(id || '').startsWith('runware:');
export function getRunwareSendPlatform(): RunwareSendPlatform {
    try { return localStorage.getItem(RUNWARE_SEND_PLATFORM_STORAGE_KEY) === 'soon' ? 'soon' : 'official'; }
    catch { return 'official'; }
}
export function setRunwareSendPlatform(value: string): void {
    localStorage.setItem(RUNWARE_SEND_PLATFORM_STORAGE_KEY, value === 'soon' ? 'soon' : 'official');
    window.dispatchEvent(new Event(CHANGED_EVENT));
}
export function subscribeRunwareSendPlatform(listener: () => void): () => void {
    window.addEventListener(CHANGED_EVENT, listener);
    window.addEventListener('storage', listener);
    return () => { window.removeEventListener(CHANGED_EVENT, listener); window.removeEventListener('storage', listener); };
}
export function resolveRunwareBaseUrl(stored?: string): string {
    if (getRunwareSendPlatform() !== 'soon') return stored || RUNWARE_BASE_URL;
    const base = loadEndpointConnections().soonstudio?.baseUrl;
    try {
        const url = new URL(base || 'https://api.soonstudio.ai');
        const host = ['api.soonstudio.ai', 'api-hk.soonstudio.ai', 'api-us.soonstudio.ai'].includes(url.hostname)
            ? url.origin : 'https://api.soonstudio.ai';
        return `${host}/runware`;
    } catch { return 'https://api.soonstudio.ai/runware'; }
}
export function loadSoonRunwareKeySource() {
    const platform = loadEndpointConnections().soonstudio?.platform;
    return { tokens: (platform?.groupTokens || []).filter(item => /^runware(?:[./-]|$)/i.test(item.group)
        && !platform?.deletedGroupKeyIds.includes(`platform-group-${item.group}`)), pricing: null };
}
export function resolveSoonRunwareApiKey(group?: string | null): string {
    if (group && loadEndpointConnections().soonstudio?.platform?.deletedGroupKeyIds.includes(`platform-group-${group}`)) return '';
    const tokens = loadSoonRunwareKeySource().tokens;
    const token = group && !group.startsWith('__') ? tokens.find(item => item.group === group) : tokens.find(item => item.group === 'runware') || tokens[0];
    return normalizeEndpointKey(token?.key || loadEndpointConnections().soonstudio?.globalApiKey || '');
}
export function isRunwareApiUrl(raw: string): boolean {
    try { const url = new URL(raw); return url.hostname === 'api.runware.ai' || (/(^|\.)soonstudio\.ai$/i.test(url.hostname) && url.pathname.startsWith('/runware/')); }
    catch { return false; }
}
