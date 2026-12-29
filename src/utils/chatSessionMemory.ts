/**
 * Chat 打开态内存窗口：仅当前会话完整 hydrate，其余会话只留轻量索引。
 * 完整 messages 以磁盘为准；内存不常驻全部会话正文（避免打开面板顶穿 Moderate 线）。
 */
import type { ChatSession, ChatSessionMode } from '../types';
import { resolveSessionUsedChatModelId } from './chatSessionModel';

/** 新建空会话时的占位标题；有首条用户提问后会被自动替换 */
export function emptyChatSessionTitle(mode?: ChatSessionMode | null): string {
    if (mode === 'skill') return '新 Skill 对话';
    if (mode === 'agent') return '新 Agent 对话';
    if (mode === 'local-skill') return '新 Local Skill 对话';
    return '新对话';
}

const PLACEHOLDER_CHAT_SESSION_TITLES = new Set<string>([
    emptyChatSessionTitle('normal'),
    emptyChatSessionTitle('skill'),
    emptyChatSessionTitle('agent'),
    emptyChatSessionTitle('local-skill'),
]);

/** 用第一句用户提问生成会话名时截取的字符数（按 Unicode 码点） */
export const CHAT_SESSION_AUTO_TITLE_CHARS = 8;

export function isPlaceholderChatSessionTitle(title: string | undefined | null): boolean {
    const text = String(title || '').trim();
    return !text || PLACEHOLDER_CHAT_SESSION_TITLES.has(text);
}

export function titleFromFirstUserQuestion(content: string | undefined | null): string {
    const text = String(content || '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    return Array.from(text).slice(0, CHAT_SESSION_AUTO_TITLE_CHARS).join('');
}

/** 仍是占位标题时，用第一条用户消息前 8 个字符命名；用户手动改过的名称不覆盖 */
export function applyAutoChatSessionTitle(session: ChatSession): ChatSession {
    if (!isPlaceholderChatSessionTitle(session.title)) return session;
    const firstUser = (session.messages || []).find((message) => message.role === 'user');
    const derived = titleFromFirstUserQuestion(
        typeof firstUser?.content === 'string' ? firstUser.content : '',
    );
    if (!derived) return session;
    return { ...session, title: derived };
}

export function applyAutoChatSessionTitles(sessions: ChatSession[]): ChatSession[] {
    if (!Array.isArray(sessions) || sessions.length === 0) return sessions;
    let changed = false;
    const next = sessions.map((session) => {
        const titled = applyAutoChatSessionTitle(session);
        if (titled !== session) changed = true;
        return titled;
    });
    return changed ? next : sessions;
}

/** 打开 Chat 时，非当前会话不把 messages 灌进 React / 常驻 ref */
export function packChatSessionsForOpenMemory(
    sessions: ChatSession[],
    activeId: string,
): ChatSession[] {
    if (!Array.isArray(sessions) || sessions.length === 0) return sessions;
    return sessions.map((s) => {
        const boundModel = resolveSessionUsedChatModelId(s) || undefined;
        if (s.id === activeId) {
            const titled = applyAutoChatSessionTitle(s);
            return boundModel && titled.chatModelId !== boundModel
                ? { ...titled, chatModelId: boundModel }
                : titled;
        }
        return {
            id: s.id,
            title: s.title || '新对话',
            projectId: s.projectId,
            projectMessageStartIndex: s.projectMessageStartIndex,
            messages: [],
            mode:
                s.mode === 'skill' || s.mode === 'agent' || s.mode === 'local-skill'
                    ? s.mode
                    : 'normal',
            localSkillRootPath: s.localSkillRootPath,
            chatModelId: boundModel,
            agentContextLog: s.agentContextLog,
            agentReferencePool: s.agentReferencePool,
            agentActiveSkillId: s.agentActiveSkillId,
            agentCreativeProject: s.agentCreativeProject,
            agentProductionRun: s.agentProductionRun,
            officialContextUsage: s.officialContextUsage,
        };
    });
}

/** 去掉已删除 id（防止异步读盘把刚删的会话又合并回来） */
export function excludeDeletedChatSessions(
    sessions: ChatSession[],
    deletedIds: Iterable<string> | null | undefined,
): ChatSession[] {
    if (!sessions?.length) return sessions || [];
    const banned = deletedIds instanceof Set ? deletedIds : new Set(deletedIds || []);
    if (banned.size === 0) return sessions;
    return sessions.filter((s) => !banned.has(s.id));
}

/**
 * 落盘合并：memory 里空 messages 的会话从 disk 取正文，避免窗口化空壳写穿磁盘。
 * memory 的会话 id 列表为权威（含新建 / 删除）。
 *
 * 注意：仅当 active 会话**已 hydrate**（或磁盘本身也无正文）时，才允许空 messages 落盘。
 * 切会话瞬间 current 已指向新 id、但正文尚未灌入时，绝不能把空壳写穿磁盘。
 */
export function mergeChatSessionsForPersist(
    disk: ChatSession[],
    memory: ChatSession[],
    activeId: string,
    deletedIds?: Iterable<string> | null,
    options?: { activeHydrated?: boolean },
): ChatSession[] {
    const banned = deletedIds instanceof Set ? deletedIds : new Set(deletedIds || []);
    const diskMap = new Map(
        disk.filter((s) => !banned.has(s.id)).map((s) => [s.id, s]),
    );
    const memoryKeep = memory.filter((s) => !banned.has(s.id));
    const activeHydrated = options?.activeHydrated !== false;
    return memoryKeep.map((s) => {
        if (s.messages.length > 0) return s;
        // 已 hydrate 的当前会话允许空正文（例如用户删光消息）
        if (s.id === activeId && activeHydrated) return s;
        const d = diskMap.get(s.id);
        if (!d) return s;
        return {
            ...d,
            title: s.title || d.title,
            mode: s.mode ?? d.mode,
            localSkillRootPath: s.localSkillRootPath ?? d.localSkillRootPath,
            agentContextLog: s.agentContextLog ?? d.agentContextLog,
            agentReferencePool: s.agentReferencePool ?? d.agentReferencePool,
            agentActiveSkillId: s.agentActiveSkillId ?? d.agentActiveSkillId,
            agentCreativeProject: s.agentCreativeProject ?? d.agentCreativeProject,
            agentProductionRun: s.agentProductionRun ?? d.agentProductionRun,
            chatModelId: s.chatModelId ?? d.chatModelId,
            officialContextUsage: s.officialContextUsage ?? d.officialContextUsage,
        };
    });
}

/**
 * 切换会话前：把 memory 里已 hydrate 的会话写回 disk 快照（按 id 覆盖）。
 */
export function mergeHydratedSessionsIntoDisk(
    disk: ChatSession[],
    memory: ChatSession[],
    deletedIds?: Iterable<string> | null,
): ChatSession[] {
    const banned = deletedIds instanceof Set ? deletedIds : new Set(deletedIds || []);
    const diskMap = new Map(
        disk.filter((s) => !banned.has(s.id)).map((s) => [s.id, s]),
    );
    const memoryKeep = memory.filter((s) => !banned.has(s.id));
    for (const s of memoryKeep) {
        if (s.messages.length > 0) {
            diskMap.set(s.id, s);
        } else if (!diskMap.has(s.id)) {
            diskMap.set(s.id, s);
        } else {
            const d = diskMap.get(s.id)!;
            diskMap.set(s.id, {
                ...d,
                title: s.title || d.title,
                mode: s.mode ?? d.mode,
                localSkillRootPath: s.localSkillRootPath ?? d.localSkillRootPath,
                agentContextLog: s.agentContextLog ?? d.agentContextLog,
                agentReferencePool: s.agentReferencePool ?? d.agentReferencePool,
                agentActiveSkillId: s.agentActiveSkillId ?? d.agentActiveSkillId,
                agentCreativeProject: s.agentCreativeProject ?? d.agentCreativeProject,
                agentProductionRun: s.agentProductionRun ?? d.agentProductionRun,
                chatModelId: s.chatModelId ?? d.chatModelId,
                officialContextUsage: s.officialContextUsage ?? d.officialContextUsage,
            });
        }
    }
    // 删除：以 memory 的 id 集合为准，并排除 tombstone
    const keep = new Set(memoryKeep.map((s) => s.id));
    return [...diskMap.values()].filter((s) => keep.has(s.id) && !banned.has(s.id));
}

/** 取会话内最后一条有效消息时间（毫秒）；无则 undefined */
export function lastChatSessionMessageTimestamp(session: ChatSession): number | undefined {
    const messages = session?.messages;
    if (!messages?.length) return undefined;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
        const ts = Number(messages[i]?.timestamp);
        if (Number.isFinite(ts) && ts > 0) return ts;
    }
    return undefined;
}

/**
 * 从完整会话刷新「最近消息时间」索引，供历史下拉排序（display 空消息时仍可用）。
 * 仅采信消息上的真实 timestamp；缺省时保留 prev，绝不回落 Date.now()
 *（否则打开/hydrate 一次会把全部会话刷成「刚刚」）。
 */
export function collectChatSessionLastTimestamps(
    sessions: ChatSession[],
    prev?: Map<string, number>,
): Map<string, number> {
    const next = prev ? new Map(prev) : new Map<string, number>();
    for (const s of sessions) {
        const ts = lastChatSessionMessageTimestamp(s);
        if (typeof ts === 'number' && ts > 0) {
            next.set(s.id, ts);
        }
        // 有正文但无 timestamp：保留 prev（勿发明「现在」）
    }
    // 清理已不存在的会话 id（用 Set 避免 O(S^2) 的 some 扫描）
    const alive = new Set<string>();
    for (const s of sessions) alive.add(s.id);
    for (const id of [...next.keys()]) {
        if (!alive.has(id)) next.delete(id);
    }
    return next;
}

/** 用 SQLite 会话索引的 sortTs 填补尚未有消息时间的条目（不覆盖已有更大/已有值） */
export function seedChatSessionLastTimestampsFromIndex(
    prev: Map<string, number> | undefined,
    rows: Array<{ id: string; sortTs: number }>,
): Map<string, number> {
    const next = prev ? new Map(prev) : new Map<string, number>();
    for (const row of rows) {
        const id = String(row?.id || '').trim();
        if (!id) continue;
        const ts = Number(row.sortTs);
        if (!Number.isFinite(ts) || ts <= 0) continue;
        const existing = next.get(id);
        if (typeof existing !== 'number' || existing <= 0) {
            next.set(id, ts);
        }
    }
    return next;
}
