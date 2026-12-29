import { describe, expect, it } from 'vitest';
import type { ChatSession } from '../../types';
import {
    applyAutoChatSessionTitle,
    collectChatSessionLastTimestamps,
    excludeDeletedChatSessions,
    mergeChatSessionsForPersist,
    mergeHydratedSessionsIntoDisk,
    packChatSessionsForOpenMemory,
    seedChatSessionLastTimestampsFromIndex,
    titleFromFirstUserQuestion,
} from '../chatSessionMemory';

describe('packChatSessionsForOpenMemory', () => {
    it('preserves canvas ownership when switching or reopening windowed sessions', () => {
        const sessions: ChatSession[] = [
            { id: 'a', title: 'A', projectId: 'canvas-a', projectMessageStartIndex: 3, messages: [{ id: 'm1', role: 'user', content: 'a' }] },
            { id: 'b', title: 'B', projectId: 'canvas-b', projectMessageStartIndex: 7, messages: [{ id: 'm2', role: 'user', content: 'b' }] },
            { id: 'legacy', title: 'Archive', projectId: null, messages: [] },
        ];
        let packed = sessions;
        for (const activeId of ['default', 'a', 'b', 'a']) {
            packed = packChatSessionsForOpenMemory(packed, activeId);
            expect(packed.map(({ id, projectId, projectMessageStartIndex }) => ({ id, projectId, projectMessageStartIndex })))
                .toEqual(sessions.map(({ id, projectId, projectMessageStartIndex }) => ({ id, projectId, projectMessageStartIndex })));
            expect(packed.filter((session) => session.projectId === 'canvas-a').map((session) => session.id)).toEqual(['a']);
        }
    });

    it('keeps only active session messages', () => {
        const sessions: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                mode: 'normal',
                messages: [{ id: 'm1', role: 'user', content: 'hi' }],
            },
            {
                id: 'b',
                title: 'B',
                mode: 'agent',
                messages: [{ id: 'm2', role: 'assistant', content: 'yo' }],
            },
        ];
        const packed = packChatSessionsForOpenMemory(sessions, 'a');
        expect(packed[0].messages).toHaveLength(1);
        expect(packed[1].messages).toHaveLength(0);
        expect(packed[1].title).toBe('B');
        expect(packed[1].mode).toBe('agent');
    });

    it('keeps the model a windowed session actually used', () => {
        const sessions: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                mode: 'agent',
                messages: [{ id: 'm1', role: 'user', content: 'hi' }],
            },
            {
                id: 'b',
                title: '海报',
                mode: 'agent',
                messages: [
                    { id: 'm2', role: 'assistant', content: '方案', modelId: 'deepseek-v4-flash-official' },
                ],
            },
        ];
        const packed = packChatSessionsForOpenMemory(sessions, 'a');
        expect(packed[1].messages).toHaveLength(0);
        expect(packed[1].chatModelId).toBe('deepseek-v4-flash-official');
    });

    it('auto-names active placeholder session from first user question', () => {
        const sessions: ChatSession[] = [
            {
                id: 'a',
                title: '新 Agent 对话',
                mode: 'agent',
                messages: [{ id: 'm1', role: 'user', content: '帮我给图二设计一个类似的界面' }],
            },
        ];
        const packed = packChatSessionsForOpenMemory(sessions, 'a');
        expect(packed[0].title).toBe('帮我给图二设计一');
    });
});

describe('titleFromFirstUserQuestion', () => {
    it('takes the first 8 unicode characters after collapsing whitespace', () => {
        expect(titleFromFirstUserQuestion('  帮我给图二设计一个类似的界面  ')).toBe('帮我给图二设计一');
        expect(titleFromFirstUserQuestion('短问')).toBe('短问');
        expect(titleFromFirstUserQuestion('')).toBe('');
    });
});

describe('applyAutoChatSessionTitle', () => {
    it('does not overwrite a user-renamed title', () => {
        const session: ChatSession = {
            id: 'a',
            title: '角色海报',
            messages: [{ id: 'm1', role: 'user', content: '帮我给图二设计一个类似的界面' }],
        };
        expect(applyAutoChatSessionTitle(session)).toBe(session);
    });
});

describe('excludeDeletedChatSessions', () => {
    it('filters tombstoned ids', () => {
        const sessions: ChatSession[] = [
            { id: 'a', title: 'A', messages: [] },
            { id: 'b', title: 'B', messages: [] },
        ];
        expect(excludeDeletedChatSessions(sessions, new Set(['b'])).map((s) => s.id)).toEqual([
            'a',
        ]);
    });
});

describe('mergeChatSessionsForPersist', () => {
    it('does not resurrect tombstoned sessions from disk', () => {
        const disk: ChatSession[] = [
            { id: 'a', title: 'A', messages: [{ id: 'm1', role: 'user', content: 'a' }] },
            { id: 'b', title: 'B', messages: [{ id: 'm2', role: 'user', content: 'b' }] },
        ];
        const memory: ChatSession[] = [
            { id: 'a', title: 'A', messages: [{ id: 'm1', role: 'user', content: 'a' }] },
        ];
        const merged = mergeChatSessionsForPersist(disk, memory, 'a', new Set(['b']));
        expect(merged.map((s) => s.id)).toEqual(['a']);
    });

    it('restores inactive messages from disk when memory is packed', () => {
        const disk: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                messages: [{ id: 'm1', role: 'user', content: 'old-a' }],
            },
            {
                id: 'b',
                title: 'B',
                messages: [{ id: 'm2', role: 'user', content: 'keep-me' }],
            },
        ];
        const memory: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                messages: [
                    { id: 'm1', role: 'user', content: 'old-a' },
                    { id: 'm3', role: 'assistant', content: 'reply' },
                ],
            },
            { id: 'b', title: 'B-renamed', messages: [] },
        ];
        const merged = mergeChatSessionsForPersist(disk, memory, 'a');
        expect(merged[0].messages).toHaveLength(2);
        expect(merged[1].messages[0]?.content).toBe('keep-me');
        expect(merged[1].title).toBe('B-renamed');
    });

    it('drops deleted sessions', () => {
        const disk: ChatSession[] = [
            { id: 'a', title: 'A', messages: [{ id: 'm1', role: 'user', content: 'x' }] },
            { id: 'b', title: 'B', messages: [{ id: 'm2', role: 'user', content: 'y' }] },
        ];
        const memory: ChatSession[] = [
            { id: 'a', title: 'A', messages: [{ id: 'm1', role: 'user', content: 'x' }] },
        ];
        const merged = mergeChatSessionsForPersist(disk, memory, 'a');
        expect(merged).toHaveLength(1);
        expect(merged[0].id).toBe('a');
    });

    it('does not wipe target session when switching before hydrate', () => {
        const disk: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                messages: [{ id: 'm1', role: 'user', content: 'a' }],
            },
            {
                id: 'b',
                title: 'B',
                messages: [{ id: 'm2', role: 'user', content: 'history-keep' }],
            },
        ];
        // 切到 B 瞬间：memory 里 B 仍是窗口化空壳，current 已是 B
        const memory: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                messages: [{ id: 'm1', role: 'user', content: 'a' }],
            },
            { id: 'b', title: 'B', messages: [] },
        ];
        const merged = mergeChatSessionsForPersist(disk, memory, 'b', null, {
            activeHydrated: false,
        });
        expect(merged.find((s) => s.id === 'b')?.messages[0]?.content).toBe('history-keep');
    });
});

describe('mergeHydratedSessionsIntoDisk', () => {
    it('keeps brand-new empty sessions that are not on disk yet', () => {
        const disk: ChatSession[] = [
            { id: 'a', title: 'A', mode: 'normal', messages: [{ id: 'm1', role: 'user', content: 'hi' }] },
        ];
        const memory: ChatSession[] = [
            { id: 'a', title: 'A', mode: 'normal', messages: [] },
            { id: 'new-agent', title: '新 Agent 对话', mode: 'agent', messages: [] },
        ];
        const merged = mergeHydratedSessionsIntoDisk(disk, memory);
        expect(merged.map((s) => s.id).sort()).toEqual(['a', 'new-agent']);
        expect(merged.find((s) => s.id === 'a')?.messages[0]?.content).toBe('hi');
        expect(merged.find((s) => s.id === 'new-agent')?.mode).toBe('agent');
    });

    it('writes hydrated session back and keeps others', () => {
        const disk: ChatSession[] = [
            { id: 'a', title: 'A', messages: [{ id: 'm1', role: 'user', content: 'old' }] },
            { id: 'b', title: 'B', messages: [{ id: 'm2', role: 'user', content: 'b' }] },
        ];
        const memory: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                messages: [{ id: 'm1', role: 'user', content: 'new' }],
            },
            { id: 'b', title: 'B', messages: [] },
        ];
        const merged = mergeHydratedSessionsIntoDisk(disk, memory);
        expect(merged.find((s) => s.id === 'a')?.messages[0]?.content).toBe('new');
        expect(merged.find((s) => s.id === 'b')?.messages[0]?.content).toBe('b');
    });
});

describe('collectChatSessionLastTimestamps', () => {
    it('tracks timestamps for sorting', () => {
        const sessions: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                messages: [{ id: 'm1', role: 'user', content: 'x', timestamp: 100 }],
            },
            {
                id: 'b',
                title: 'B',
                messages: [{ id: 'm2', role: 'user', content: 'y', timestamp: 200 }],
            },
        ];
        const map = collectChatSessionLastTimestamps(sessions);
        expect(map.get('a')).toBe(100);
        expect(map.get('b')).toBe(200);
    });

    it('does not invent Date.now when messages lack timestamp', () => {
        const prev = new Map<string, number>([['a', 111], ['b', 222]]);
        const sessions: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                messages: [{ id: 'm1', role: 'user', content: 'x' }],
            },
            {
                id: 'b',
                title: 'B',
                messages: [{ id: 'm2', role: 'user', content: 'y' }],
            },
        ];
        const before = Date.now();
        const map = collectChatSessionLastTimestamps(sessions, prev);
        const after = Date.now();
        expect(map.get('a')).toBe(111);
        expect(map.get('b')).toBe(222);
        // 确保没有写入「现在」
        expect(map.get('a')).toBeLessThan(before);
        expect(map.get('b')).toBeLessThan(before);
        void after;
    });

    it('updates only sessions that have real message timestamps', () => {
        const prev = new Map<string, number>([['a', 111], ['b', 222]]);
        const sessions: ChatSession[] = [
            {
                id: 'a',
                title: 'A',
                messages: [{ id: 'm1', role: 'user', content: 'x', timestamp: 999 }],
            },
            {
                id: 'b',
                title: 'B',
                messages: [{ id: 'm2', role: 'user', content: 'y' }],
            },
        ];
        const map = collectChatSessionLastTimestamps(sessions, prev);
        expect(map.get('a')).toBe(999);
        expect(map.get('b')).toBe(222);
    });
});

describe('seedChatSessionLastTimestampsFromIndex', () => {
    it('fills gaps from sqlite index without overwriting existing', () => {
        const prev = new Map<string, number>([['a', 500]]);
        const map = seedChatSessionLastTimestampsFromIndex(prev, [
            { id: 'a', sortTs: 100 },
            { id: 'b', sortTs: 200 },
            { id: 'c', sortTs: 0 },
        ]);
        expect(map.get('a')).toBe(500);
        expect(map.get('b')).toBe(200);
        expect(map.has('c')).toBe(false);
    });
});
