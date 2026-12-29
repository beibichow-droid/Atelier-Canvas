import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../utils/localSkillWorkspaceRecord', () => ({ persistLocalSkillWorkspaceMarker: async () => {}, schedulePersistLocalSkillWorkspaceSessions: vi.fn() }));
vi.mock('../../services/localSkillAgent.service', () => ({ runLocalSkillAgentLoop: vi.fn() }));
vi.mock('../../utils/localSkillWorkspace', async original => ({ ...await original<typeof import('../../utils/localSkillWorkspace')>(), removeLocalSkillOutputFiles: vi.fn() }));
vi.mock('./studioHomeChat', () => ({ listStudioHomeChatModels: () => [{ id: 'codex-chat:test' }], getStudioHomeChat: () => ({ effort: 'medium' }), resolveStudioHomeApiKey: () => '' }));
import { runLocalSkillAgentLoop } from '../../services/localSkillAgent.service';
import { removeLocalSkillOutputFiles } from '../../utils/localSkillWorkspace';
import { collectStudioThreadCreatedFiles } from './studioHomeLocalSkillMessages';
import { createStudioHomeLocalSkillThread, getStudioHomeLocalSkill, getStudioHomeLocalSkillCreatedFiles, removeStudioHomeLocalSkillThread, sendStudioHomeLocalSkill, setStudioHomeLocalSkillModel } from './studioHomeLocalSkill';
import { getStudioHomeThreads } from './studioHomeThreads';

const root = 'C:/thread-cleanup-test';
const edit = (path: string, id: string, created = false, undone = false) => ({ path: `${root}/${path}`, relPath: path, undoId: id, created, undone, added: 1, removed: 0 });
beforeEach(() => {
    vi.clearAllMocks();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value) });
    createStudioHomeLocalSkillThread(root);
    setStudioHomeLocalSkillModel('codex-chat:test');
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValue({ content: 'done', edits: [edit('new.html', 'create', true), edit('new.html', 'update'), edit('existing.ts', 'modify')], toolSteps: [] });
});

it('lists only creations, coalesces edits, and excludes external, metadata and undone paths', () => {
    const files = collectStudioThreadCreatedFiles([{ id: 'a', role: 'assistant', content: '', timestamp: 1, localSkillEdits: [
        edit('new.html', 'create', true), edit('new.html', 'update'), edit('new.html', 'undone', false, true), edit('existing.ts', 'modify'),
        edit('../escape', 'escape', true), edit('C:/outside.txt', 'outside', true), edit('.local-skill/sessions.json', 'metadata', true), edit('gone.html', 'gone', true, true),
    ] }]);
    expect(files).toEqual([{ relPath: 'new.html', createdUndoId: 'create', latestUndoId: 'update' }]);
});

it('removes the transcript even when generated works are kept', async () => {
    await sendStudioHomeLocalSkill('创建文件');
    const id = getStudioHomeLocalSkill().threadId;
    await removeStudioHomeLocalSkillThread(getStudioHomeLocalSkill().rootPath, id);
    expect(removeLocalSkillOutputFiles).toHaveBeenCalledWith(expect.any(String), { paths: [], edits: [], transcript: expect.objectContaining({ relPath: '对话.md' }), pruneFolder: expect.any(String) });
    expect(getStudioHomeThreads().some(thread => thread.id === id)).toBe(false);
});

it('retains the conversation on cleanup failure and removes it only after successful cleanup', async () => {
    await sendStudioHomeLocalSkill('创建文件');
    const id = getStudioHomeLocalSkill().threadId;
    const dir = getStudioHomeLocalSkill().rootPath;
    const files = await getStudioHomeLocalSkillCreatedFiles(dir, id);
    expect(files).toEqual([{ relPath: 'new.html', createdUndoId: 'create', latestUndoId: 'update' }]);
    vi.mocked(removeLocalSkillOutputFiles).mockRejectedValueOnce(new Error('访问被拒绝'));
    await expect(removeStudioHomeLocalSkillThread(dir, id, files)).rejects.toThrow('访问被拒绝');
    expect(getStudioHomeThreads().some(thread => thread.id === id)).toBe(true);
    vi.mocked(removeLocalSkillOutputFiles).mockResolvedValueOnce([]);
    await removeStudioHomeLocalSkillThread(dir, id, files);
    expect(removeLocalSkillOutputFiles).toHaveBeenLastCalledWith(dir, expect.objectContaining({ edits: files }));
    expect(getStudioHomeThreads().some(thread => thread.id === id)).toBe(false);
});

it('rejects a stale or forged cleanup list', async () => {
    await sendStudioHomeLocalSkill('创建文件');
    const id = getStudioHomeLocalSkill().threadId;
    await expect(removeStudioHomeLocalSkillThread(getStudioHomeLocalSkill().rootPath, id, [{ relPath: 'another.html', createdUndoId: 'create', latestUndoId: 'update' }])).rejects.toThrow('记录已变化');
    expect(removeLocalSkillOutputFiles).not.toHaveBeenCalled();
    expect(getStudioHomeThreads().some(thread => thread.id === id)).toBe(true);
});

it('blocks file cleanup while another conversation is still writing in the same workspace', async () => {
    await sendStudioHomeLocalSkill('创建文件');
    const id = getStudioHomeLocalSkill().threadId;
    const dir = getStudioHomeLocalSkill().rootPath;
    const files = await getStudioHomeLocalSkillCreatedFiles(dir, id);
    createStudioHomeLocalSkillThread(root);
    let finish!: () => void;
    vi.mocked(runLocalSkillAgentLoop).mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve({ content: 'done', edits: [], toolSteps: [] });
    }));
    const run = sendStudioHomeLocalSkill('继续写入');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await expect(removeStudioHomeLocalSkillThread(dir, id, files)).rejects.toThrow('仍有任务');
    expect(removeLocalSkillOutputFiles).not.toHaveBeenCalled();
    finish(); await run;
});
