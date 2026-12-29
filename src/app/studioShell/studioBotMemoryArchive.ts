import { getProjectMemoryState, importProjectBotMemoryItems, removeProjectMemoryItem, repairProjectMemoryEvidence, upsertProjectMemoryItem, type ProjectMemoryEvidence } from '../../stores/projectMemoryStore';
import type { BotState, BotTask } from './studioBots';
import type { BotMemoryEntry } from './studioBotMemory';
import { projectMemoryChatEvidence } from '../../utils/projectMemoryChatEvidence';

export function botTaskMemoryEvidence(task: BotTask): ProjectMemoryEvidence[] {
    return projectMemoryChatEvidence({ id: task.id, content: task.prompt, files: task.files.map(file => ({ ...file, type: file.type || '' })) }, task.conversationId || `direct:${task.botId}`, 'bot_chat');
}

export const botMemoryArchiveId = (id: string) => `bot-memory:${id}`;
export function botMemoryOwnerName(state: BotState, owner: string, fallback?: string): string {
    return owner === 'team' ? 'Bot 团队' : owner.startsWith('group:')
        ? state.conversations.find(chat => chat.id === owner.slice(6))?.title || fallback || 'Bot 群聊'
        : state.profiles.find(bot => bot.id === owner.slice(4))?.name || fallback || 'Bot';
}
const category = (entry: BotMemoryEntry) => /纠正|约定/.test(entry.topic || '') ? 'corrections' as const : /职责|流程|工作方式/.test(`${entry.topic || ''} ${entry.source}`) ? 'workflow' as const : 'user' as const;
const binding = (entry: BotMemoryEntry, name: string) => ({ owner: entry.owner, name, entryId: entry.id, topic: entry.topic, by: entry.by, source: entry.source });
const source = (entry: BotMemoryEntry, name: string): ProjectMemoryEvidence[] => [{ id: `bot-memory-source:${entry.id}`, type: 'memory_file', sourceId: entry.id, label: `${name} · ${entry.source}` }];

export function migrateBotMemoryArchive(state: BotState): void {
    const entries = state.memories?.entries ?? [...state.profiles.map(bot => ({ id: bot.id, owner: `bot:${bot.id}`, text: bot.memory || '' })), ...state.conversations.filter(chat => chat.kind === 'group').map(chat => ({ id: chat.id, owner: `group:${chat.id}`, text: chat.memory || '' }))]
        .filter(entry => entry.text?.trim()).map(entry => ({ ...entry, id: `legacy:${entry.id}`, at: 0, source: '原有记忆', by: '你' }));
    importProjectBotMemoryItems(entries.map(entry => {
        const name = botMemoryOwnerName(state, entry.owner), at = entry.at || Date.now();
        return { id: botMemoryArchiveId(entry.id), scope: 'personal', projectId: null, category: category(entry), content: entry.text,
            evidence: source(entry, name), botMemory: binding(entry, name), originKey: botMemoryArchiveId(entry.id), origin: 'agent',
            pinned: false, enabled: true, status: 'active', createdAt: at, updatedAt: at };
    }));
    repairBotMemoryEvidence(state);
}

export function repairBotMemoryEvidence(state: BotState): void {
    const tasks = new Map(state.tasks.map(task => [task.id, task]));
    repairProjectMemoryEvidence(source => {
        const task = source.type === 'bot_chat' ? tasks.get(source.sourceId) : undefined;
        if (!task || source.sessionId && source.sessionId !== (task.conversationId || `direct:${task.botId}`)) return undefined;
        const sources = botTaskMemoryEvidence(task);
        return sources.find(item => item.id === source.id) || sources[0];
    });
}
export function archivedBotMemoryEntries(): BotMemoryEntry[] {
    return getProjectMemoryState().items.filter(item => item.botMemory?.entryId && !['deleted', 'superseded', 'expired'].includes(item.status || '')).map(item => ({
        id: item.botMemory!.entryId!, owner: item.botMemory!.owner, text: item.content, topic: item.botMemory!.topic,
        at: item.updatedAt, source: item.botMemory!.source || '知序', by: item.botMemory!.by || '你',
    }));
}
export function activeBotMemory(entry: BotMemoryEntry): boolean {
    const state = getProjectMemoryState(), item = state.items.find(item => item.id === botMemoryArchiveId(entry.id));
    return state.enabled && !!item?.enabled && (item.status || 'active') === 'active';
}
export function writeBotMemoryArchive(entry: BotMemoryEntry, state: BotState, evidence?: ProjectMemoryEvidence[]): void {
    const previous = getProjectMemoryState().items.find(item => item.id === botMemoryArchiveId(entry.id));
    const name = botMemoryOwnerName(state, entry.owner);
    upsertProjectMemoryItem({ id: botMemoryArchiveId(entry.id), scope: 'personal', category: previous?.category || category(entry), content: entry.text,
        origin: 'agent', originKey: botMemoryArchiveId(entry.id), botMemory: binding(entry, name),
        evidence: [...previous?.evidence || [], ...evidence || source(entry, name)] });
}
export function removeBotMemoryArchive(entry: BotMemoryEntry): void { removeProjectMemoryItem(botMemoryArchiveId(entry.id)); }
