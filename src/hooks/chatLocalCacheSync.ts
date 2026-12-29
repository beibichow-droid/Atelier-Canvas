/**
 * 将 localStorage 中的 Chat 会话推送到资源缓存 Chat/chat_sessions.json（缓存根就绪时由 LocalCacheManager 调度）
 */

import { localCacheManager } from './useCacheDirectory';
import type { ChatSession } from '../types';

const CHAT_SESSIONS_LS_KEY = 'qiaodoumayi_chat_sessions';

export async function pushChatSessionsFromLocalStorageToCache(): Promise<void> {
    if (!localCacheManager.isAvailable()) return;
    try {
        const raw = localStorage.getItem(CHAT_SESSIONS_LS_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return;
        await localCacheManager.saveChatSessions(parsed as ChatSession[]);
    } catch {
        /* ignore */
    }
}
