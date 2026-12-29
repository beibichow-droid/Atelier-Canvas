/** Stable, immutable ownership of surface, workspace and session state. */
export type ConversationBinding = Readonly<{ surfaceKind: 'studio-home' | 'canvas'; workspaceId: string; sessionId: string; cwd: string }>;
export function canonicalWorkspaceRoot(path: string): string {
    const value = String(path || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
    return /^[a-z]:\//i.test(value) || value.startsWith('//') ? value.toLowerCase() : value;
}
export function conversationScopeKey(surface: ConversationBinding['surfaceKind'], root: string, session: string): string {
    return `${surface}:${encodeURIComponent(canonicalWorkspaceRoot(root))}:${encodeURIComponent(session)}`;
}
export function bindConversation(surfaceKind: ConversationBinding['surfaceKind'], root: string, sessionId: string): ConversationBinding {
    const cwd = canonicalWorkspaceRoot(root), key = `qiaodoumayi_workspace_registry_v2:${surfaceKind}`;
    let workspaceId = `path:${encodeURIComponent(cwd)}`;
    try {
        const registry = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, string>;
        workspaceId = registry[cwd] || crypto.randomUUID();
        if (!registry[cwd]) localStorage.setItem(key, JSON.stringify({ ...registry, [cwd]: workspaceId }));
    } catch { /* Canonical path fallback keeps identity stable when persistence is unavailable. */ }
    return Object.freeze({ surfaceKind, workspaceId, sessionId, cwd });
}
export function ownsConversation(value: { rootPath?: string; threadId?: string; binding?: ConversationBinding } | undefined, root: string, session: string): boolean {
    return !!value && value.threadId === session && canonicalWorkspaceRoot(value.rootPath || '') === canonicalWorkspaceRoot(root)
        && (!value.binding || (value.binding.surfaceKind === 'studio-home' && value.binding.sessionId === session && value.binding.cwd === canonicalWorkspaceRoot(root)));
}
