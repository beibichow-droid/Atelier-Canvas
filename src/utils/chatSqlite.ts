/**
 * Chat 会话 SQLite 前端桥：会话索引 + 消息按行。
 * 非 Tauri 环境自动降级（返回 null），由 JSON 持久化兜底。
 * 媒体二进制不进库（继续走 assetStore / Chat 本地缓存）。
 */

import { invoke } from '@tauri-apps/api/core';
import type { ChatMessage, ChatSession, ChatSessionMode } from '../types';
import { isTauriEnvironment } from './tauriProxy';
import { loadLocalSkillRootForSession } from './localSkillRoots';
import { sanitizeReferencePool } from './chatAgentReferencePool';

export const CHAT_CACHE_DIR = 'Chat';
export const CHAT_SQLITE_FILE = 'chat.sqlite';

interface ChatDbStatus {
    open: boolean;
    path?: string | null;
    sessionCount: number;
    messageCount: number;
    metadata?: Partial<ChatSession>;
}

export interface ChatSessionIndexRow {
    id: string;
    title: string;
    mode: string;
    sortTs: number;
    messageCount: number;
    metadata?: Partial<ChatSession>;
}

interface ChatMessageUpsert {
    id: string;
    role: string;
    sortTs: number;
    payload: ChatMessage;
    contentPreview?: string;
}

interface ChatSessionUpsert {
    id: string;
    title: string;
    mode: string;
    sortTs: number;
    replaceMessages: boolean;
    messages: ChatMessageUpsert[];
    metadata?: Omit<ChatSession, 'id' | 'title' | 'mode' | 'messages'>;
}

let openPromise: Promise<boolean> | null = null;
let sqliteReady = false;
let openedDbPath: string | undefined;
let migrateOnce: Promise<boolean> | null = null;
let migrateForPath: string | undefined;

const JSON_MIGRATED_META = 'json_migrated_v1';

function canUseSqlite(): boolean {
    return typeof window !== 'undefined' && isTauriEnvironment();
}

function joinCachePath(root: string, ...parts: string[]): string {
    const normalized = root.replace(/[\\/]+$/, '').replace(/\\/g, '/');
    return [normalized, ...parts].join('/').replace(/\/+/g, '/');
}

async function resolveDbPath(): Promise<string | undefined> {
    try {
        const { localCacheManager } = await import('../hooks/useCacheDirectory');
        const root = String(localCacheManager.getDirectoryPathTauri() || '').trim();
        if (root) {
            return joinCachePath(root, CHAT_CACHE_DIR, CHAT_SQLITE_FILE);
        }
    } catch {
        // ignore
    }
    return undefined;
}

function normalizeMode(mode: unknown): ChatSessionMode {
    if (mode === 'skill' || mode === 'agent' || mode === 'local-skill') return mode;
    return 'normal';
}

function messageSortTs(message: ChatMessage, fallbackIndex: number): number {
    const ts = Number(message.timestamp);
    if (Number.isFinite(ts) && ts > 0) return Math.floor(ts);
    // 无 timestamp 时用稳定递增伪时间，保持顺序
    return fallbackIndex + 1;
}

function sessionSortTs(session: ChatSession): number {
    for (let i = session.messages.length - 1; i >= 0; i -= 1) {
        const ts = Number(session.messages[i]?.timestamp);
        if (Number.isFinite(ts) && ts > 0) return Math.floor(ts);
    }
    // 无真实消息时间：返回 0，由 DB upsert 保留原 sort_ts（勿刷成 now）
    return 0;
}

function contentPreviewOf(message: ChatMessage): string | undefined {
    const text = typeof message.content === 'string' ? message.content.trim() : '';
    if (!text) return undefined;
    return text.length <= 160 ? text : `${text.slice(0, 160)}…`;
}

function latestAgentSnapshots(messages: ChatMessage[]): Pick<ChatSession, 'agentCreativeProject' | 'agentProductionRun'> {
    let agentCreativeProject: ChatSession['agentCreativeProject'];
    let agentProductionRun: ChatSession['agentProductionRun'];
    for (let index = messages.length - 1; index >= 0; index -= 1) {
        const message = messages[index];
        if (!agentCreativeProject && message.agentCreativeProject) agentCreativeProject = message.agentCreativeProject;
        if (!agentProductionRun && message.agentProductionRun) agentProductionRun = message.agentProductionRun;
        if (agentCreativeProject && agentProductionRun) break;
    }
    return { agentCreativeProject, agentProductionRun };
}

export function toChatSessionUpsert(
    session: ChatSession,
    replaceMessages: boolean,
): ChatSessionUpsert | null {
    const id = String(session.id || '').trim();
    if (!id) return null;
    const messages: ChatMessageUpsert[] = [];
    if (replaceMessages) {
        for (const [idx, m] of (session.messages || []).entries()) {
            const mid = String(m?.id || '').trim();
            if (!mid) continue;
            messages.push({
                id: mid,
                role: m.role === 'assistant' ? 'assistant' : 'user',
                sortTs: messageSortTs(m, idx),
                payload: m,
                contentPreview: contentPreviewOf(m),
            });
        }
    }
    return {
        id,
        title: String(session.title || '新对话').trim() || '新对话',
        mode: normalizeMode(session.mode),
        sortTs: sessionSortTs(session),
        replaceMessages,
        messages,
        metadata: replaceMessages ? {
            teaching: session.teaching,
            localSkillRootPath: session.localSkillRootPath,
            localSkillPermission: session.localSkillPermission,
            projectId: session.projectId,
            projectMessageStartIndex: session.projectMessageStartIndex,
            agentContextLog: session.agentContextLog,
            agentReferencePool: session.agentReferencePool,
            agentActiveSkillId: session.agentActiveSkillId,
            agentCreativeProject: session.agentCreativeProject,
            agentProductionRun: session.agentProductionRun,
            chatModelId: session.chatModelId,
            officialContextUsage: session.officialContextUsage,
        } : undefined,
    };
}

function coerceLoadedSession(raw: unknown): ChatSession | null {
    if (!raw || typeof raw !== 'object') return null;
    const o = raw as Record<string, unknown>;
    const id = String(o.id || '').trim();
    if (!id) return null;
    const messages = Array.isArray(o.messages)
        ? (o.messages.filter(
              (m) => m && typeof m === 'object' && String((m as ChatMessage).id || '').trim(),
          ) as ChatMessage[])
        : [];
    const snapshots = latestAgentSnapshots(messages);
    return {
        id,
        ...(o.teaching === true ? { teaching: true } : {}),
        title: String(o.title || '新对话').trim() || '新对话',
        mode: normalizeMode(o.mode),
        messages,
        localSkillRootPath: typeof o.localSkillRootPath === 'string' ? o.localSkillRootPath : undefined,
        localSkillPermission: o.localSkillPermission as ChatSession['localSkillPermission'],
        projectId: typeof o.projectId === 'string' || o.projectId === null ? o.projectId : undefined,
        projectMessageStartIndex: typeof o.projectMessageStartIndex === 'number' ? o.projectMessageStartIndex : undefined,
        agentContextLog: typeof o.agentContextLog === 'string' ? o.agentContextLog : undefined,
        agentReferencePool: sanitizeReferencePool(o.agentReferencePool),
        agentActiveSkillId: typeof o.agentActiveSkillId === 'string' && o.agentActiveSkillId.trim()
            ? o.agentActiveSkillId.trim()
            : undefined,
        agentCreativeProject: (o.agentCreativeProject as ChatSession['agentCreativeProject']) ?? snapshots.agentCreativeProject,
        agentProductionRun: (o.agentProductionRun as ChatSession['agentProductionRun']) ?? snapshots.agentProductionRun,
        chatModelId: typeof o.chatModelId === 'string' && o.chatModelId.trim() ? o.chatModelId.trim() : undefined,
        officialContextUsage: o.officialContextUsage as ChatSession['officialContextUsage'],
    };
}

/** 打开（或复用）SQLite；失败返回 false，调用方走 JSON。 */
export async function ensureChatSqlite(): Promise<boolean> {
    if (!canUseSqlite()) return false;
    const dbPath = await resolveDbPath();
    if (sqliteReady && openedDbPath === dbPath) return true;
    if (openedDbPath !== dbPath) {
        sqliteReady = false;
    }
    if (openPromise) return openPromise;
    openPromise = (async () => {
        try {
            const status = await invoke<ChatDbStatus>('chat_db_open', {
                dbPath: dbPath ?? null,
            });
            sqliteReady = Boolean(status?.open);
            openedDbPath = dbPath;
            return sqliteReady;
        } catch (e) {
            console.warn('[chatSqlite] open failed:', e);
            sqliteReady = false;
            return false;
        } finally {
            openPromise = null;
        }
    })();
    return openPromise;
}

/** 强制重新打开 DB（切换缓存目录时） */
export function resetChatSqliteClientState(): void {
    sqliteReady = false;
    openPromise = null;
    openedDbPath = undefined;
    migrateOnce = null;
    migrateForPath = undefined;
}

export async function chatSqliteStatus(): Promise<ChatDbStatus | null> {
    if (!(await ensureChatSqlite())) return null;
    try {
        return await invoke<ChatDbStatus>('chat_db_status');
    } catch {
        return null;
    }
}

export async function chatSqliteGetMeta(key: string): Promise<string | null> {
    if (!(await ensureChatSqlite())) return null;
    try {
        const v = await invoke<string | null>('chat_db_get_meta', { key });
        return v ?? null;
    } catch {
        return null;
    }
}

export async function chatSqliteSetMeta(key: string, value: string): Promise<void> {
    if (!(await ensureChatSqlite())) return;
    try {
        await invoke('chat_db_set_meta', { key, value });
    } catch (e) {
        console.warn('[chatSqlite] set meta failed:', e);
    }
}

export async function chatSqliteListSessions(): Promise<ChatSessionIndexRow[] | null> {
    if (!(await ensureChatSqlite())) return null;
    try {
        const rows = await invoke<ChatSessionIndexRow[]>('chat_db_list_sessions');
        return Array.isArray(rows) ? rows : [];
    } catch (e) {
        console.warn('[chatSqlite] list sessions failed:', e);
        return null;
    }
}

export async function chatSqliteGetSessionMessages(
    sessionId: string,
    offset = 0,
    limit = 2000,
    scope?: { projectId: string | null },
): Promise<ChatMessage[] | null> {
    const id = String(sessionId || '').trim();
    if (!id) return [];
    if (!(await ensureChatSqlite())) return null;
    try {
        const rows = await invoke<ChatMessage[]>('chat_db_get_session_messages', {
            sessionId: id,
            ...(scope ? { scope } : {}),
            offset: Math.max(0, offset),
            limit: Math.min(2000, Math.max(1, limit)),
        });
        return Array.isArray(rows) ? rows : [];
    } catch (e) {
        console.warn('[chatSqlite] get messages failed:', e);
        return null;
    }
}

/** 全量加载（flush 合并 / 迁移校验用） */
export async function chatSqliteLoadAllSessions(): Promise<ChatSession[] | null> {
    if (!(await ensureChatSqlite())) return null;
    try {
        const rows = await invoke<unknown[]>('chat_db_load_all_sessions');
        if (!Array.isArray(rows)) return [];
        return rows.map(coerceLoadedSession).filter((x): x is ChatSession => Boolean(x));
    } catch (e) {
        console.warn('[chatSqlite] load all failed:', e);
        return null;
    }
}

/**
 * 打开态加载：会话索引 + 仅当前会话正文。
 * 与 packChatSessionsForOpenMemory 对齐，减少一次灌入全量 messages。
 */
export async function chatSqliteLoadSessionsForOpenMemory(
    activeId: string,
    scope?: { projectId: string | null },
): Promise<ChatSession[] | null> {
    if (!(await ensureChatSqlite())) return null;
    try {
        const index = await chatSqliteListSessions();
        if (index == null) return null;
        if (index.length === 0) return [];
        const active = String(activeId || '').trim();
        const activeRow = index.find((row) => row.id === active);
        let activeMessages: ChatMessage[] = [];
        let activeSession: ChatSession | null = null;
        if (activeRow && (!scope || (activeRow.metadata?.projectId || null) === scope.projectId)) {
            try {
                const context = await invoke<{ session: unknown } | null>('chat_db_load_session_context', { sessionId: active, ...(scope ? { scope } : {}) });
                activeSession = coerceLoadedSession(context?.session);
            } catch (error) { console.warn('[chatSqlite] context load failed, fallback to messages:', error); }
            if (activeSession) activeMessages = activeSession.messages;
            else {
                const msgs = await chatSqliteGetSessionMessages(active, 0, 2000, scope);
                if (msgs) activeMessages = msgs;
            }
        }
        return index.map((row) => {
            const messages = row.id === active ? activeMessages : [];
            return {
                id: row.id,
                title: row.title || '新对话',
                mode: normalizeMode(row.mode),
                messages,
                localSkillRootPath: loadLocalSkillRootForSession(row.id),
                ...(row.metadata || {}),
                ...latestAgentSnapshots(messages),
                ...(row.id === active ? activeSession : {}),
            };
        });
    } catch (e) {
        console.warn('[chatSqlite] load for open memory failed:', e);
        return null;
    }
}

export async function chatSqliteUpsertSessions(
    sessions: ChatSessionUpsert[],
): Promise<number> {
    if (!sessions.length) return 0;
    if (!(await ensureChatSqlite())) return 0;
    try {
        return await invoke<number>('chat_db_upsert_sessions', { sessions });
    } catch (e) {
        console.warn('[chatSqlite] upsert failed:', e);
        return 0;
    }
}

export async function chatSqliteReplaceAllSessions(
    sessions: ChatSession[],
): Promise<number> {
    if (!(await ensureChatSqlite())) return 0;
    const rows = sessions
        .map((s) => toChatSessionUpsert(s, true))
        .filter((x): x is ChatSessionUpsert => Boolean(x));
    try {
        return await invoke<number>('chat_db_replace_all_sessions', { sessions: rows });
    } catch (e) {
        console.warn('[chatSqlite] replace all failed:', e);
        return 0;
    }
}

export async function chatSqliteDeleteSessions(ids: string[]): Promise<number> {
    const cleaned = [...new Set(ids.map((x) => String(x || '').trim()).filter(Boolean))];
    if (!cleaned.length) return 0;
    if (!(await ensureChatSqlite())) return 0;
    try {
        return await invoke<number>('chat_db_delete_sessions', { ids: cleaned });
    } catch (e) {
        console.warn('[chatSqlite] delete failed:', e);
        return 0;
    }
}

export async function chatSqliteSyncSessionIds(keepIds: string[]): Promise<number> {
    if (!(await ensureChatSqlite())) return 0;
    try {
        return await invoke<number>('chat_db_sync_session_ids', {
            keepIds: keepIds.map((x) => String(x || '').trim()).filter(Boolean),
        });
    } catch (e) {
        console.warn('[chatSqlite] sync ids failed:', e);
        return 0;
    }
}

/**
 * 双写落盘：默认只覆盖「当前会话」消息行，避免打开面板时把全部会话
 * updated_at / 正文再刷一遍（历史列表会因此全员变成「刚刚」）。
 * 媒体迁移等需要全量覆盖时传 replaceAllMessageBodies。
 */
export async function chatSqlitePersistSessions(
    sessions: ChatSession[],
    options?: {
        activeId?: string | null;
        activeHydrated?: boolean;
        /** true：凡有正文的会话都 replace 消息行（迁移/全量同步） */
        replaceAllMessageBodies?: boolean;
    },
): Promise<boolean> {
    if (!(await ensureChatSqlite())) return false;
    const activeId = String(options?.activeId || '').trim();
    const activeHydrated = options?.activeHydrated !== false;
    const replaceAll = options?.replaceAllMessageBodies === true;
    const rows: ChatSessionUpsert[] = [];
    for (const s of sessions) {
        const hasBody = (s.messages || []).length > 0;
        const isActive = Boolean(activeId) && s.id === activeId;
        const replaceMessages = replaceAll
            ? hasBody || (isActive && activeHydrated)
            : (hasBody && isActive) || (isActive && activeHydrated);
        const row = toChatSessionUpsert(s, replaceMessages);
        if (row) rows.push(row);
    }
    if (!rows.length) return true;
    if (await chatSqliteUpsertSessions(rows) !== rows.length) return false;
    await chatSqliteSyncSessionIds(rows.map((r) => r.id));
    // SQL 路径已执行即视为成功（n=0 也可能是无变更），供调用方跳过 JSON 双写
    return true;
}

export async function openChatContextDirectory(sessionId: string): Promise<void> {
    if (!(await ensureChatSqlite())) throw new Error('本地上下文目录需要桌面版');
    const result = await invoke<{ directory: string } | null>('chat_db_load_session_context', { sessionId });
    if (!result?.directory) throw new Error('对话尚未保存，请发送消息后重试');
    await invoke('open_folder_in_explorer', { path: result.directory });
}

/** 首次把 JSON 权威源灌入 SQLite */
export async function migrateChatJsonToSqliteIfNeeded(
    loadJson: () => Promise<ChatSession[]>,
): Promise<boolean> {
    if (!(await ensureChatSqlite())) return false;
    const migrated = await chatSqliteGetMeta(JSON_MIGRATED_META);
    if (migrated === '1') {
        const status = await chatSqliteStatus();
        // 已标迁移但库空：允许再灌一次（防误清空）
        if (status && (Number(status.sessionCount) || 0) > 0) return true;
    }
    try {
        const items = await loadJson();
        const status = await chatSqliteStatus();
        const dbEmpty = !status || (Number(status.sessionCount) || 0) <= 0;
        if (items.length > 0 && (dbEmpty || migrated !== '1')) {
            if (dbEmpty) {
                await chatSqliteReplaceAllSessions(items);
            } else {
                // 库已有行：合并 upsert，不 wipe
                const rows = items
                    .map((s) => toChatSessionUpsert(s, true))
                    .filter((x): x is ChatSessionUpsert => Boolean(x));
                for (let i = 0; i < rows.length; i += 50) {
                    await chatSqliteUpsertSessions(rows.slice(i, i + 50));
                }
            }
            console.log(
                `[chatSqlite] migrated/merged ${items.length} sessions from JSON` +
                    (dbEmpty ? '' : ' (db already had rows)'),
            );
        }
        await chatSqliteSetMeta(JSON_MIGRATED_META, '1');
        return true;
    } catch (e) {
        console.warn('[chatSqlite] migrate failed:', e);
        return false;
    }
}

/** 确保 SQLite 已打开并完成 JSON→SQLite 一次性迁移 */
export async function ensureChatSqliteMigrated(
    loadJson: () => Promise<ChatSession[]>,
): Promise<boolean> {
    const path = await resolveDbPath();
    if (migrateForPath !== path) {
        migrateOnce = null;
        migrateForPath = path;
        // 换缓存根时强制重开
        if (openedDbPath !== path) {
            sqliteReady = false;
            openPromise = null;
            openedDbPath = undefined;
        }
    }
    const ok = await ensureChatSqlite();
    if (!ok) return false;
    if (!migrateOnce) {
        migrateOnce = migrateChatJsonToSqliteIfNeeded(loadJson).catch(() => false);
    }
    return migrateOnce;
}
