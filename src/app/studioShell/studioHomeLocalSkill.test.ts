import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/localSkillWorkspaceRecord', () => ({
    persistLocalSkillWorkspaceMarker: vi.fn(async () => {}),
    schedulePersistLocalSkillWorkspaceSessions: vi.fn(),
}));
import { bindStudioHomeLocalSkillRoot, conversationDirectoryPath, conversationFolderName, conversationRecordRel, conversationTranscript, createStudioHomeLocalSkillThread, getStudioHomeLocalSkill, getStudioHomeLocalSkillNavigation, listStudioHomeLocalSkillWorkspaces, registerStudioHomeLocalSkillWorkspace, studioHomeWorkspaceRoot, unregisterStudioHomeLocalSkillWorkspace } from './studioHomeLocalSkill';
import { STUDIO_HOME_LOCAL_SKILL_LS_KEY } from './studioHomeLocalSkillMessages';
import { archiveStudioHomeThread, getStudioHomeThreads, localSkillThreadId } from './studioHomeThreads';
import { loadKnownLocalSkillWorkspaces, rememberLocalSkillWorkspace } from '../../utils/localSkillRoots';

const root = 'C:/conversation-isolation';
const oldMessages = [{ id: 'old', role: 'user', content: '继续执行之前的自动化', timestamp: 1 }];
beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => data.get(key) || null, setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) });
    localStorage.setItem(STUDIO_HOME_LOCAL_SKILL_LS_KEY, JSON.stringify({ activeRoot: root, byRoot: {
        [root.toLowerCase()]: { rootPath: root, threadId: localSkillThreadId(root), messages: oldMessages, modelId: '' },
    } }));
});

describe('Local Skill thread isolation', () => {
    it('names a conversation folder from its title and date', () => {
        expect(conversationFolderName('开心撞撞 写实短剧', new Date(2026, 10, 16))).toBe('开心撞撞_写实短剧_20261116');
        expect(conversationFolderName('  a/b:c  ', new Date(2026, 0, 2))).toBe('abc_20260102');
    });

    it('shows a workspace-root conversation as its own folder, and a folder conversation as 对话.md', () => {
        const messages = [{ role: 'user', content: '分析一下这个画面的内容', timestamp: Date.parse('2026-11-16T08:00:00') }, { role: 'assistant', content: '这是一张手绘。' }];
        expect(conversationRecordRel('D:/我的测试', messages, ['D:/我的测试'])).toBe('分析一下这个画面的内容_20261116/对话.md');
        expect(conversationRecordRel('D:/我的测试/分析一下这个画面的内容_20261116', messages, ['D:/我的测试'])).toBe('对话.md');
        expect(conversationTranscript(messages)).toBe('用户\n\n分析一下这个画面的内容\n\n---\n\n回复\n\n这是一张手绘。');
    });

    it('opens the conversation folder and keeps the configured workspace name', () => {
        registerStudioHomeLocalSkillWorkspace('D:/我的测试');
        const messages = [{ role: 'user', content: '分析一下这个画面的内容', timestamp: Date.parse('2026-11-16T08:00:00') }];
        expect(studioHomeWorkspaceRoot('D:/我的测试/新对话_20261116-2')).toBe('D:/我的测试');
        expect(conversationDirectoryPath('D:/我的测试', messages)).toBe('D:/我的测试/分析一下这个画面的内容_20261116');
        expect(conversationDirectoryPath('D:/我的测试/新对话_20261116-2', messages)).toBe('D:/我的测试/新对话_20261116-2');
    });

    it('shares a Bot workspace without switching or rewriting the active home conversation', async () => {
        await bindStudioHomeLocalSkillRoot(root, localSkillThreadId(root));
        const before = getStudioHomeLocalSkill(), index = localStorage.getItem(STUDIO_HOME_LOCAL_SKILL_LS_KEY);
        const threads = getStudioHomeThreads();
        registerStudioHomeLocalSkillWorkspace('C:/bot-shared-workspace');
        expect(getStudioHomeLocalSkillNavigation().workspaces).toContain('C:/bot-shared-workspace');
        expect(getStudioHomeLocalSkill()).toBe(before);
        expect(localStorage.getItem(STUDIO_HOME_LOCAL_SKILL_LS_KEY)).toBe(index);
        expect(getStudioHomeThreads()).toEqual(threads);
    });
    it('keeps the workspace but starts with empty messages and preview', async () => {
        await bindStudioHomeLocalSkillRoot(root, localSkillThreadId(root));
        expect(getStudioHomeLocalSkill().messages).toEqual(oldMessages);
        createStudioHomeLocalSkillThread(root);
        expect(getStudioHomeLocalSkill().rootPath.startsWith(`${root}/`)).toBe(true);
        expect(getStudioHomeLocalSkill()).toMatchObject({ messages: [], codePreview: null });
        expect(getStudioHomeLocalSkill().threadId).not.toBe(localSkillThreadId(root));
        await bindStudioHomeLocalSkillRoot(root, localSkillThreadId(root));
        expect(getStudioHomeLocalSkill().messages).toEqual(oldMessages);
    });

    it('never substitutes an old workspace conversation for a missing requested thread', async () => {
        await bindStudioHomeLocalSkillRoot(root, 'new-thread-without-cache');
        expect(getStudioHomeLocalSkill()).toMatchObject({ threadId: 'new-thread-without-cache', messages: [] });
    });

    it('unregisters only the homepage workspace and preserves its conversations and disk index', async () => {
        rememberLocalSkillWorkspace(root, 'canvas');
        await bindStudioHomeLocalSkillRoot(root, localSkillThreadId(root));
        expect(listStudioHomeLocalSkillWorkspaces()).toContain(root);
        const index = localStorage.getItem(STUDIO_HOME_LOCAL_SKILL_LS_KEY);
        const conversations = getStudioHomeThreads().filter(item => item.rootPath === root);
        unregisterStudioHomeLocalSkillWorkspace(root);
        expect(listStudioHomeLocalSkillWorkspaces()).not.toContain(root);
        expect(getStudioHomeLocalSkillNavigation().workspaces).not.toContain(root);
        expect(loadKnownLocalSkillWorkspaces(undefined, 'canvas')).toContain(root);
        expect(localStorage.getItem(STUDIO_HOME_LOCAL_SKILL_LS_KEY)).toBe(index);
        expect(getStudioHomeThreads().filter(item => item.rootPath === root)).toEqual(conversations);
        expect(getStudioHomeLocalSkill().messages).toEqual(oldMessages);
        await bindStudioHomeLocalSkillRoot(root, localSkillThreadId(root), false);
        expect(listStudioHomeLocalSkillWorkspaces()).not.toContain(root);
        await bindStudioHomeLocalSkillRoot(root, localSkillThreadId(root));
        expect(listStudioHomeLocalSkillWorkspaces()).toContain(root);
        expect(getStudioHomeLocalSkillNavigation()).toMatchObject({ rootPath: root, threadId: localSkillThreadId(root), workspaces: [root] });
        expect(getStudioHomeLocalSkill().messages).toEqual(oldMessages);
    });

    it('blocks archived thread activation and starts an empty thread when selecting its workspace', async () => {
        const archiveRoot = 'C:/archived-root';
        await bindStudioHomeLocalSkillRoot(archiveRoot);
        const archivedId = getStudioHomeLocalSkill().threadId;
        archiveStudioHomeThread(archivedId);
        const previous = getStudioHomeLocalSkill();
        expect(await bindStudioHomeLocalSkillRoot(archiveRoot, archivedId)).toBeNull();
        expect(getStudioHomeLocalSkill()).toBe(previous);
        await bindStudioHomeLocalSkillRoot(archiveRoot);
        expect(getStudioHomeLocalSkill().threadId).not.toBe(archivedId);
        expect(getStudioHomeLocalSkill().messages).toEqual([]);
        expect(getStudioHomeThreads().find(thread => thread.id === archivedId)?.archived).toBe(true);
    });

    it('does not retain an archived active extra thread when switching back to its workspace', async () => {
        const archiveRoot = 'C:/archived-extra-root';
        await bindStudioHomeLocalSkillRoot(archiveRoot);
        const defaultId = getStudioHomeLocalSkill().threadId;
        createStudioHomeLocalSkillThread(archiveRoot);
        const archivedId = getStudioHomeLocalSkill().threadId;
        archiveStudioHomeThread(archivedId);
        await bindStudioHomeLocalSkillRoot(archiveRoot);
        expect(getStudioHomeLocalSkill().threadId).toBe(defaultId);
        expect(getStudioHomeLocalSkill().threadId).not.toBe(archivedId);
    });
});
