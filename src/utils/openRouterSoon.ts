/** OpenRouter 渠道的第三方发送平台。Soon 走 SoonStudio 目录 ID `openrouter/{slug}`，不切换 Fal 全局网关。 */

import { isOpenRouterModel } from '../config/openRouterModels';
import { loadEndpointConnections, normalizeEndpointKey } from '../config/endpointConnections';

export const OPENROUTER_SEND_PLATFORM_STORAGE_KEY = 'qiaodoumayi_openrouter_send_platform';
export const OPENROUTER_SEND_PLATFORM_CHANGED_EVENT = 'qiaodoumayi_openrouter_send_platform_changed';
export const SOONSTUDIO_OPENROUTER_BASE_URL = 'https://soonstudio.ai';
export const OPENROUTER_OFFICIAL_BASE_URL = 'https://openrouter.ai/api';
/** Soon OpenRouter 文档：POST {api}/openrouter/v1/chat/completions */
export const SOONSTUDIO_OPENROUTER_API_ORIGIN = 'https://api.soonstudio.ai';
export const SOONSTUDIO_OPENROUTER_CHANNEL = 'openrouter';

/** Soon 上走 OpenRouter 队列的分组令牌，不包含 default / origin 等聊天分组。 */
export function isSoonOpenRouterChannelGroup(group: string): boolean {
    const name = group.trim().toLowerCase();
    return name === SOONSTUDIO_OPENROUTER_CHANNEL
        || name.startsWith('openrouter.')
        || name.startsWith('openrouter-')
        || name.startsWith('openrouter/');
}

export function soonOpenRouterChannelTokenGroups(groups: string[]): string[] {
    const present = new Set(groups);
    const ordered = present.has(SOONSTUDIO_OPENROUTER_CHANNEL) ? [SOONSTUDIO_OPENROUTER_CHANNEL] : [];
    for (const group of groups) {
        if (isSoonOpenRouterChannelGroup(group) && !ordered.includes(group)) ordered.push(group);
    }
    return ordered;
}
const SOONSTUDIO_OPENROUTER_API_HOSTS = new Set(['api.soonstudio.ai', 'api-hk.soonstudio.ai', 'api-us.soonstudio.ai']);
const SAVED_KEY_GROUP_PREFIXES = ['__saved_key__:', 'saved:'] as const;

export type OpenRouterSendPlatform = 'official' | 'soon';

const listeners = new Set<() => void>();

export const OPENROUTER_SEND_PLATFORM_OPTIONS: ReadonlyArray<{ value: OpenRouterSendPlatform; label: string }> = [
    { value: 'official', label: 'OpenRouter 官库' },
    { value: 'soon', label: 'Soon' },
];

export function isOpenRouterSendPlatform(value: unknown): value is OpenRouterSendPlatform {
    return value === 'official' || value === 'soon';
}

export function parseOpenRouterSendPlatform(raw: unknown): OpenRouterSendPlatform {
    return isOpenRouterSendPlatform(raw) ? raw : 'official';
}

export function getOpenRouterSendPlatform(): OpenRouterSendPlatform {
    try {
        return parseOpenRouterSendPlatform(localStorage.getItem(OPENROUTER_SEND_PLATFORM_STORAGE_KEY));
    } catch {
        return 'official';
    }
}

export function setOpenRouterSendPlatform(platform: OpenRouterSendPlatform): void {
    const next = parseOpenRouterSendPlatform(platform);
    try {
        localStorage.setItem(OPENROUTER_SEND_PLATFORM_STORAGE_KEY, next);
    } catch {
        /* ignore quota / private mode */
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(OPENROUTER_SEND_PLATFORM_CHANGED_EVENT));
    }
    listeners.forEach((listener) => listener());
}

export function subscribeOpenRouterSendPlatform(listener: () => void): () => void {
    listeners.add(listener);
    if (typeof window !== 'undefined') {
        window.addEventListener(OPENROUTER_SEND_PLATFORM_CHANGED_EVENT, listener);
        window.addEventListener('storage', listener);
    }
    return () => {
        listeners.delete(listener);
        if (typeof window !== 'undefined') {
            window.removeEventListener(OPENROUTER_SEND_PLATFORM_CHANGED_EVENT, listener);
            window.removeEventListener('storage', listener);
        }
    };
}

export function isSoonStudioOpenRouterSend(): boolean {
    return getOpenRouterSendPlatform() === 'soon';
}

export function soonStudioOpenRouterOrigin(): string {
    const stored = loadEndpointConnections().soonstudio?.baseUrl;
    if (stored) {
        try {
            return new URL(/^https?:\/\//i.test(stored) ? stored : `https://${stored}`).origin;
        } catch {
            /* fall through */
        }
    }
    return SOONSTUDIO_OPENROUTER_BASE_URL;
}

export function resolveOpenRouterRequestBaseUrl(storedUrl?: string): string {
    if (isSoonStudioOpenRouterSend()) return soonStudioOpenRouterOrigin();
    const fallback = String(storedUrl || '').trim();
    return fallback || OPENROUTER_OFFICIAL_BASE_URL;
}

/** 文档推荐 api / api-hk / api-us，路径固定 /openrouter/v1。 */
export function soonStudioOpenRouterApiOrigin(): string {
    const stored = loadEndpointConnections().soonstudio?.baseUrl;
    if (stored) {
        try {
            const host = new URL(/^https?:\/\//i.test(stored) ? stored : `https://${stored}`).hostname.toLowerCase();
            if (SOONSTUDIO_OPENROUTER_API_HOSTS.has(host)) return `https://${host}`;
        } catch {
            /* fall through */
        }
    }
    return SOONSTUDIO_OPENROUTER_API_ORIGIN;
}

export function resolveOpenRouterSoonChatCompletionsUrl(): string {
    return `${soonStudioOpenRouterApiOrigin()}/openrouter/v1/chat/completions`;
}

export function resolveOpenRouterSoonImagesUrl(): string {
    return `${soonStudioOpenRouterApiOrigin()}/openrouter/v1/images`;
}

export function resolveOpenRouterSoonVideosUrl(): string {
    return `${soonStudioOpenRouterApiOrigin()}/openrouter/v1/videos`;
}

/** 官库和 Soon 的 OpenRouter 对话都走实时 SSE。Soon 改到文档里的 Chat Completions。 */
export function prepareOpenRouterChatFetch(
    url: string,
    modelId: string | null | undefined,
    modelName: string | null | undefined,
    init: RequestInit,
): { url: string; init: RequestInit; liveStream: boolean } {
    if (!isOpenRouterModel(modelId)) return { url, init, liveStream: false };
    const headers = new Headers(init.headers);
    headers.set('Accept', 'text/event-stream, application/json');
    if (isSoonStudioOpenRouterSend()) {
        // Soon 模型页只认 x-studio-channel-group: openrouter，旧的 X-Group 分组头不再发送。
        headers.delete('X-Group');
        for (const [key, value] of Object.entries(openRouterSoonChatHeaders(modelName || ''))) headers.set(key, value);
        return { url: resolveOpenRouterSoonChatCompletionsUrl(), init: { ...init, headers }, liveStream: true };
    }
    return { url, init: { ...init, headers }, liveStream: true };
}

export function openRouterSoonChatHeaders(modelName: string): Record<string, string> {
    return {
        'x-studio-channel-group': SOONSTUDIO_OPENROUTER_CHANNEL,
        'x-studio-request-model': resolveOpenRouterRequestModelName(modelName),
    };
}

/**
 * Soon 模型页（openrouter/*）：chat / images / videos 的 model 都填真实 provider/model ID，
 * 例如 `openai/gpt-image-2`、`google/veo-3.1`，不带 `openrouter/` 目录前缀。
 */
export function resolveOpenRouterRequestModelName(slug: string): string {
    const raw = String(slug || '').trim().replace(/^openrouter:/, '');
    if (!raw || !isSoonStudioOpenRouterSend()) return raw;
    return raw.replace(/^openrouter\//, '');
}

export function resolveOpenRouterSoonApiKey(): string {
    return normalizeEndpointKey(loadEndpointConnections().soonstudio?.globalApiKey || '');
}

export function shouldShowOpenRouterSoonKeyPicker(modelId?: string | null): boolean {
    return isSoonStudioOpenRouterSend() && isOpenRouterModel(modelId);
}

export function loadSoonStudioOpenRouterKeySource(): {
    tokens: Array<{ group: string; key: string; name: string; updatedAt: number; tokenId?: number }>;
    pricing: unknown;
} {
    const soon = loadEndpointConnections().soonstudio?.platform;
    return {
        tokens: Array.isArray(soon?.groupTokens) ? soon.groupTokens : [],
        pricing: soon?.pricing ?? null,
    };
}

export function resolveOpenRouterSoonRequestGroup(platformGroup?: string | null): string | undefined {
    if (!isSoonStudioOpenRouterSend()) return undefined;
    const selected = String(platformGroup || '').trim();
    if (
        !selected
        || selected === '__auto__'
        || selected === '__model_key__'
        || SAVED_KEY_GROUP_PREFIXES.some((prefix) => selected.startsWith(prefix))
    ) {
        const channel = soonOpenRouterChannelTokenGroups(
            loadSoonStudioOpenRouterKeySource().tokens.map((item) => item.group),
        )[0];
        return channel || 'origin';
    }
    return selected;
}

export function openRouterSoonGroupHeaders(platformGroup?: string | null): Record<string, string> {
    const group = resolveOpenRouterSoonRequestGroup(platformGroup);
    return group ? { 'X-Group': group } : {};
}

export function withOpenRouterSoonGroupUrl(url: string, platformGroup?: string | null): string {
    const group = resolveOpenRouterSoonRequestGroup(platformGroup);
    if (!group) return url;
    return `${url}${url.includes('?') ? '&' : '?'}group=${encodeURIComponent(group)}`;
}

/** Soon 底栏分组：显式分组用该组令牌，否则回退 Soon 全局 Key。 */
export function resolveSoonStudioGroupApiKey(platformGroup?: string | null): string {
    const selected = String(platformGroup || '').trim();
    const tokens = loadSoonStudioOpenRouterKeySource().tokens;
    const group = selected && selected !== '__auto__' && selected !== '__model_key__'
        ? selected
        : !selected || selected === '__auto__'
            ? soonOpenRouterChannelTokenGroups(tokens.map((item) => item.group))[0]
            : '';
    const token = group ? tokens.find((item) => item.group === group) : undefined;
    if (token?.key) return normalizeEndpointKey(token.key);
    return resolveOpenRouterSoonApiKey();
}
