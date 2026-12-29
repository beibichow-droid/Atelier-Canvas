import { useSyncExternalStore } from 'react';
import { localSkillWorkspaceName, sameLocalSkillRoot } from '../../utils/localSkillRoots';
import { isStudioHomeConversation, type StudioHomeThread } from './studioHomeThreads';
import type { StudioHomeProductMode } from './studioHomeMode';

export const STUDIO_CONVERSATION_VIEW_KEY = 'qiaodoumayi_studio_home_conversation_view';
export type ConversationGroupBy = 'workspace' | 'workspace-tree' | 'flat';
export type ConversationOrderBy = 'manual' | 'updated';
export type ConversationArchiveFilter = 'hide' | 'all' | 'only';
export type ConversationView = {
    groupBy: ConversationGroupBy;
    orderBy: ConversationOrderBy;
    archivedFilter: ConversationArchiveFilter;
    workspaceOrder: string[];
    threadOrder: string[];
    workspaceNames: Record<string, string>;
    collapsedWorkspaces: string[];
    expandedThreadLists: string[];
};
export type ConversationWorkspace = { path: string; key: string; name: string; threads: StudioHomeThread[]; children: ConversationWorkspace[] };

export function conversationWorkspaceKey(path: string): string {
    return path.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function readConversationView(): ConversationView {
    const defaults: ConversationView = { groupBy: 'workspace', orderBy: 'updated', archivedFilter: 'hide', workspaceOrder: [], threadOrder: [], workspaceNames: {}, collapsedWorkspaces: [], expandedThreadLists: [] };
    try {
        const saved = JSON.parse(localStorage.getItem(STUDIO_CONVERSATION_VIEW_KEY) || '{}');
        if (!saved || typeof saved !== 'object') return defaults;
        for (const field of ['workspaceOrder', 'threadOrder', 'collapsedWorkspaces', 'expandedThreadLists'] as const) {
            if (Array.isArray(saved[field])) defaults[field] = [...new Set(saved[field].filter((id: unknown): id is string => typeof id === 'string'))] as string[];
        }
        if (['workspace', 'workspace-tree', 'flat'].includes(saved.groupBy)) defaults.groupBy = saved.groupBy;
        if (['manual', 'updated'].includes(saved.orderBy)) defaults.orderBy = saved.orderBy;
        if (['hide', 'all', 'only'].includes(saved.archivedFilter)) defaults.archivedFilter = saved.archivedFilter;
        if (saved.workspaceNames && typeof saved.workspaceNames === 'object' && !Array.isArray(saved.workspaceNames)) {
            defaults.workspaceNames = Object.fromEntries(Object.entries(saved.workspaceNames).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && !!entry[1].trim()));
        }
    } catch { /* Keep the homepage usable when saved preferences are unavailable. */ }
    return defaults;
}

let view = readConversationView();
const listeners = new Set<() => void>();
export function updateConversationView(patch: Partial<ConversationView>): void {
    view = { ...view, ...patch };
    try { localStorage.setItem(STUDIO_CONVERSATION_VIEW_KEY, JSON.stringify(view)); } catch { /* Current view remains usable. */ }
    listeners.forEach(listener => listener());
}
export function useConversationView(): ConversationView {
    return useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => view, () => view);
}

export function reconcileConversationOrder(members: readonly string[], saved: readonly string[]): string[] {
    const membership = new Set(members);
    return [...new Set([...saved.filter(id => membership.has(id)), ...members])];
}

export function moveConversationBefore(members: readonly string[], saved: readonly string[], source: string, target: string): string[] {
    const order = reconcileConversationOrder(members, saved);
    if (source === target || !order.includes(source) || !order.includes(target)) return order;
    order.splice(order.indexOf(source), 1);
    order.splice(order.indexOf(target), 0, source);
    return order;
}

export function conversationWorkspaceTitle(path: string, names: Record<string, string>): string {
    return names[conversationWorkspaceKey(path)] || localSkillWorkspaceName(path);
}

/** Only registered directories form branches; never infer or read disk folders. */
export function owningConversationWorkspace(path: string, roots: readonly string[]): string | undefined {
    const child = conversationWorkspaceKey(path);
    return roots.filter(root => child.startsWith(`${conversationWorkspaceKey(root)}/`))
        .sort((a, b) => conversationWorkspaceKey(b).length - conversationWorkspaceKey(a).length)[0];
}

/** 对话目录落在已登记工作区里面时，归到最近的那个工作区；目录本身就是工作区时用它自己。 */
export function threadWorkspacePath(threadRoot: string | undefined, roots: readonly string[]): string | undefined {
    if (!threadRoot) return undefined;
    return roots.find(path => sameLocalSkillRoot(path, threadRoot)) || owningConversationWorkspace(threadRoot, roots);
}

const CANVAS_CHAT_INDEX_KEYS = ['qiaodoumayi_chat_sessions_index', 'qiaodoumayi_chat_sessions'];

function readCanvasChatSessionIds(): Set<string> {
    const ids = new Set<string>();
    for (const key of CANVAS_CHAT_INDEX_KEYS) {
        try {
            const raw = JSON.parse(localStorage.getItem(key) || 'null');
            if (!Array.isArray(raw)) continue;
            for (const item of raw) {
                const id = String(item?.id || '').trim();
                if (id && id !== 'default') ids.add(id);
            }
        } catch { /* A missing canvas index must not hide homepage conversations. */ }
    }
    return ids;
}

function readHomepageChatIds(): Set<string> {
    const ids = new Set<string>();
    try {
        const current = JSON.parse(localStorage.getItem('qiaodoumayi_studio_home_chat') || '[]');
        if (Array.isArray(current) && current.length) ids.add('studio-home-chat');
    } catch { /* Missing homepage history leaves the chat section empty. */ }
    try {
        const extra = JSON.parse(localStorage.getItem('qiaodoumayi_studio_home_chat_threads') || '{}');
        if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
            for (const [id, messages] of Object.entries(extra)) {
                if (id && Array.isArray(messages)) ids.add(id);
            }
        }
    } catch { /* Extra homepage threads stay hidden until their own record can be read. */ }
    return ids;
}

/** Homepage sidebar: chat rows stay on the homepage store; harness rows stay on registered home workspaces. */
export function selectHomeSidebarThreads(threads: readonly StudioHomeThread[], roots: readonly string[]): StudioHomeThread[] {
    const canvasIds = readCanvasChatSessionIds();
    const homepageChatIds = readHomepageChatIds();
    return threads.filter(thread => {
        if (!isStudioHomeConversation(thread) || canvasIds.has(thread.id)) return false;
        if (thread.kind === 'chat') return !thread.rootPath && homepageChatIds.has(thread.id);
        return thread.kind === 'local-skill' && !!threadWorkspacePath(thread.rootPath, roots);
    });
}

export function deriveConversationList(threads: readonly StudioHomeThread[], roots: readonly string[], preferences: ConversationView, query = '', mode: StudioHomeProductMode | 'home' = 'local-skill') {
    threads = threads.filter(isStudioHomeConversation);
    const threadOrder = reconcileConversationOrder(threads.map(thread => thread.id), preferences.threadOrder);
    const workspaceOrder = reconcileConversationOrder(roots.map(conversationWorkspaceKey), preferences.workspaceOrder);
    const ordered = [...threads].sort((a, b) => Number(!!b.pinned && !b.archived) - Number(!!a.pinned && !a.archived)
        || (preferences.orderBy === 'updated' ? b.updatedAt - a.updatedAt : threadOrder.indexOf(a.id) - threadOrder.indexOf(b.id)));
    const search = query.replace(/\0/g, '').trim().slice(0, 500).toLocaleLowerCase();
    const included = mode === 'home' ? new Set<StudioHomeProductMode>(['chat', 'local-skill']) : new Set<StudioHomeProductMode>([mode]);
    const visible = ordered.filter(thread => included.has(thread.kind) && (preferences.archivedFilter === 'all' || (preferences.archivedFilter === 'only' ? !!thread.archived : !thread.archived))
        && (!search || `${thread.title}\n${thread.rootPath ? conversationWorkspaceTitle(thread.rootPath, preferences.workspaceNames) : ''}`.toLocaleLowerCase().includes(search)));
    const allGroups: ConversationWorkspace[] = (included.has('local-skill') ? roots : []).map(path => ({ path, key: conversationWorkspaceKey(path), name: conversationWorkspaceTitle(path, preferences.workspaceNames),
        threads: visible.filter(thread => thread.kind === 'local-skill' && sameLocalSkillRoot(threadWorkspacePath(thread.rootPath, roots), path)), children: [] }));
    allGroups.sort((a, b) => workspaceOrder.indexOf(a.key) - workspaceOrder.indexOf(b.key));
    const byPath = new Map(allGroups.map(group => [group.key, group]));
    const groups: ConversationWorkspace[] = [];
    for (const group of allGroups) {
        const parent = preferences.groupBy === 'workspace-tree' ? owningConversationWorkspace(group.path, roots) : undefined;
        if (parent) byPath.get(conversationWorkspaceKey(parent))!.children.push(group);
        else groups.push(group);
    }
    const prune = (group: ConversationWorkspace): boolean => {
        group.children = group.children.filter(prune);
        return preferences.archivedFilter !== 'only' || group.threads.length > 0 || group.children.length > 0;
    };
    return { groups: groups.filter(prune), visible, ungrouped: visible.filter(thread => !thread.rootPath || thread.kind !== 'local-skill' || !threadWorkspacePath(thread.rootPath, roots)), threadOrder, workspaceOrder };
}

export function previewConversationThreads(threads: StudioHomeThread[], expanded: boolean, activeId: string, busy: (thread: StudioHomeThread) => boolean, limit = 5): StudioHomeThread[] {
    if (expanded) return threads;
    let idle = 0;
    return threads.filter(thread => thread.id === activeId || busy(thread) || idle++ < limit);
}
