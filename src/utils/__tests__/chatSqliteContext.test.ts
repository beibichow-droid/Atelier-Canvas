import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../tauriProxy', () => ({ isTauriEnvironment: () => true }));
vi.mock('../../hooks/useCacheDirectory', () => ({ localCacheManager: { getDirectoryPathTauri: () => 'D:/cache' } }));
import { invoke } from '@tauri-apps/api/core';
import { toChatSessionUpsert, chatSqliteLoadSessionsForOpenMemory, chatSqlitePersistSessions, resetChatSqliteClientState } from '../chatSqlite';
import type { ChatSession } from '../../types';

describe('per-session local context persistence', () => {
    beforeEach(() => {
        resetChatSqliteClientState(); vi.clearAllMocks(); vi.stubGlobal('window', {});
    });
    it.each(['normal', 'skill', 'agent', 'local-skill'] as const)('preserves %s metadata and Codex checkpoints without overwriting unhydrated context', async (mode) => {
        const session: ChatSession = { id: 'active', teaching: true, title: '同名对话', mode, projectId: 'canvas-a', projectMessageStartIndex: 4,
            agentContextLog: '角色是黑色小熊', localSkillRootPath: 'D:/skills/demo', localSkillPermission: 'ask',
            messages: [{ id: 'reply', role: 'assistant', content: '继续绘画', codexChat: { threadId: 'native-thread', turnId: 'native-turn', historyHash: 'hash' } }] };
        const saved = toChatSessionUpsert(session, true)!;
        expect(saved.metadata).toMatchObject({ teaching: true, agentContextLog: session.agentContextLog, projectId: 'canvas-a', projectMessageStartIndex: 4 });
        expect(saved.messages[0].payload.codexChat).toEqual(session.messages[0].codexChat);
        expect(toChatSessionUpsert({ ...session, messages: [] }, false)?.metadata).toBeUndefined();
        vi.mocked(invoke).mockImplementation(async (command) => {
            if (command === 'chat_db_open') return { open: true } as any;
            if (command === 'chat_db_list_sessions') return ['active', 'other'].map((id) => ({ id, title: '同名对话', mode, messageCount: 1, metadata: { projectId: id === 'active' ? 'canvas-a' : 'canvas-b', localSkillRootPath: 'C:/other' } })) as any;
            if (command === 'chat_db_load_session_context') return { session, directory: 'D:/cache/Chat/contexts/active' } as any;
            throw new Error(`unexpected ${command}`);
        });
        const restored = await chatSqliteLoadSessionsForOpenMemory('active');
        expect(restored?.[0]).toMatchObject(session);
        expect(restored?.[1].messages).toEqual([]);
        expect(restored?.[1]).toMatchObject({ projectId: 'canvas-b', localSkillRootPath: 'C:/other' });
        expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === 'chat_db_load_session_context')).toEqual([
            ['chat_db_load_session_context', { sessionId: 'active' }],
        ]);
    });
    it.each(['other', 'missing', 'legacy'])('does not request an out-of-scope or missing active context: %s', async (activeId) => {
        vi.mocked(invoke).mockImplementation(async (command) => {
            if (command === 'chat_db_open') return { open: true } as any;
            if (command === 'chat_db_list_sessions') return [
                { id: 'owned', title: 'Owned', mode: 'agent', metadata: { projectId: 'canvas-a' } },
                { id: 'other', title: 'Other', mode: 'agent', metadata: { projectId: 'canvas-b' } },
                { id: 'legacy', title: 'Archive', mode: 'normal' },
            ] as any;
            throw new Error('session belongs to another canvas');
        });
        const restored = await chatSqliteLoadSessionsForOpenMemory(activeId, { projectId: 'canvas-a' });
        expect(restored?.map((session) => session.id)).toEqual(['owned', 'other', 'legacy']);
        expect(restored?.every((session) => session.messages.length === 0)).toBe(true);
        expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual(['chat_db_open', 'chat_db_list_sessions']);
    });
    it.each(['canvas-a', null])('loads matching scope %s and keeps the scope on message fallback', async (projectId) => {
        const messages = [{ id: 'message', role: 'user', content: '历史记录' }];
        vi.mocked(invoke).mockImplementation(async (command) => {
            if (command === 'chat_db_open') return { open: true } as any;
            if (command === 'chat_db_list_sessions') return [{ id: 'active', title: '历史', metadata: { projectId } }] as any;
            if (command === 'chat_db_load_session_context') return null;
            if (command === 'chat_db_get_session_messages') return messages as any;
            throw new Error(`unexpected ${command}`);
        });
        const restored = await chatSqliteLoadSessionsForOpenMemory('active', { projectId });
        expect(restored?.[0].messages).toEqual(messages);
        expect(invoke).toHaveBeenCalledWith('chat_db_get_session_messages', { sessionId: 'active', offset: 0, limit: 2000, scope: { projectId } });
    });
    it('does not report a successful save or delete session IDs when disk writes fail', async () => {
        vi.mocked(invoke).mockImplementation(async (command) => {
            if (command === 'chat_db_open') return { open: true } as any;
            throw new Error('disk full');
        });
        expect(await chatSqlitePersistSessions([{ id: 'a', title: 'a', mode: 'agent', messages: [] }], { activeId: 'a' })).toBe(false);
        expect(vi.mocked(invoke).mock.calls.some(([command]) => command === 'chat_db_sync_session_ids')).toBe(false);
    });
});
