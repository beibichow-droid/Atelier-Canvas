/** 无认证仅限用户明确选择的本机服务，不能扩散到云端或局域网地址。 */
export function isLoopbackApiUrl(value: string): boolean {
    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
            ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase());
    } catch { return false; }
}

export function allowsLocalNoAuth(config: { localNoAuth?: boolean; url?: string } | undefined, baseUrl?: string): boolean {
    return config?.localNoAuth === true && isLoopbackApiUrl(baseUrl ?? config.url ?? '');
}

export function localChatOutputLimit(config: { isCustom?: boolean; localNoAuth?: boolean; chatCapabilities?: { maxOutputTokens?: number } } | undefined, baseUrl: string): number | undefined {
    if (!config?.isCustom || !isLoopbackApiUrl(baseUrl)) return undefined;
    return config.chatCapabilities?.maxOutputTokens || (config.localNoAuth ? 1024 : undefined);
}
