import { afterEach, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import type { WorkspaceIndex, WorkspaceThreadBody } from '../workspaceHarnessTypes';
import { runLocalSkillAgentLoop } from '../../../services/localSkillAgent.service';

const persistence = vi.hoisted(() => ({ saveIndex: vi.fn(), saveThread: vi.fn() }));
const saved = vi.hoisted(() => new Map<string, WorkspaceThreadBody>());
vi.mock('../../../services/localSkillAgent.service', () => ({ runLocalSkillAgentLoop: vi.fn() }));

vi.mock('../workspaceHarnessPersistence', () => ({
    workspaceProjectKey: (key: string) => key,
    resolveWorkspaceRoot: async (key: string) => `D:/${key}`,
    loadWorkspaceIndex: async (key: string): Promise<WorkspaceIndex> => ({
        activeId: 'same-id', updatedAt: 1, settings: { modelId: '', effort: 'medium', askMode: 'when-needed' },
        threads: [{ id: 'same-id', title: key, createdAt: 1, updatedAt: 1, open: true }],
    }),
    loadWorkspaceThread: async (key: string) => saved.get(key) ?? ({ messages: [{ id: key, role: 'assistant', content: key, timestamp: 1 }], updatedAt: 1 }),
    saveWorkspaceIndex: persistence.saveIndex,
    saveWorkspaceThread: persistence.saveThread,
    deleteWorkspaceThread: vi.fn(),
}));
vi.mock('../../../app/studioShell/studioHomeChat', () => ({ listStudioHomeChatModels: (selected?: string) => selected === 'antigravity:gemini-4-neon-xhigh'
    ? [{ id: selected, modelName: 'gemini-4-neon-xhigh' }] : [{ id: 'codex-chat:test', url: 'http://localhost' }] }));
vi.mock('../../../utils/promptEnhance', () => ({ resolveEnhanceChatModelId: () => '' }));

afterEach(() => vi.useRealTimers());

it('saves each project’s own index and transcript when switching before debounce finishes', async () => {
    vi.useFakeTimers();
    persistence.saveIndex.mockResolvedValue(undefined);
    persistence.saveThread.mockResolvedValue(undefined);
    const { openWorkspaceProject, patchWorkspaceThread, renameWorkspaceThread, scheduleWorkspaceThreadSave, workspaceRuntime } = await import('../workspaceHarnessStore');

    await openWorkspaceProject('project-a');
    const runtime = workspaceRuntime('same-id');
    const facts = [{ text: '封面固定使用青绿色' }];
    patchWorkspaceThread('same-id', { facts });
    renameWorkspaceThread('same-id', 'title A');
    scheduleWorkspaceThreadSave('same-id');
    await openWorkspaceProject('project-b');
    expect(workspaceRuntime('same-id')).not.toBe(runtime);
    await vi.advanceTimersByTimeAsync(300);
    expect(persistence.saveIndex).toHaveBeenCalledExactlyOnceWith('project-a', expect.objectContaining({ threads: [expect.objectContaining({ title: 'title A' })] }));

    scheduleWorkspaceThreadSave('same-id');
    await vi.advanceTimersByTimeAsync(800);
    expect(persistence.saveThread.mock.calls.map(([key, , body]) => [key, body.messages[0].content])).toEqual([
        ['project-a', 'project-a'], ['project-b', 'project-b'],
    ]);
    expect(persistence.saveThread.mock.calls[0][2].facts).toEqual(facts);
    expect(persistence.saveThread.mock.calls[1][2].facts).toBeUndefined();
});

it('resumes the same design project with its facts, plan, failed test and original output after reopening', async () => {
    const { openWorkspaceProject, setWorkspaceChatSettings } = await import('../workspaceHarnessStore');
    const { sendWorkspaceMessage } = await import('../workspaceHarnessRunner');
    const facts = [{ tag: 'palette', text: '按钮沿用墨绿色' }];
    const plan = [{ text: '检查按钮', status: 'pending' as const }];
    const checks = [{ command: 'npm test', status: 'failed' as const, exitCode: 1 }];
    persistence.saveThread.mockImplementation(async (project: string, _thread: string, body: WorkspaceThreadBody) => { saved.set(project, structuredClone(body)); });
    let reference = '';
    const loop = vi.mocked(runLocalSkillAgentLoop);
    loop.mockImplementationOnce(async ({ callbacks }) => {
        callbacks.onFacts!(facts);
        callbacks.onPlan!(plan);
        callbacks.onChecks!(checks);
        reference = await callbacks.onToolResult!('unit-test', '按钮点击没有响应');
        return { outcome: 'partial', content: '按钮测试待修复', toolSteps: [], edits: [] };
    }).mockResolvedValueOnce({ outcome: 'answered', content: '已接续', toolSteps: [], edits: [] });
    const open = async () => {
        await openWorkspaceProject('long-design');
        setWorkspaceChatSettings({ modelId: 'codex-chat:test', preset: 'design-assistant' });
    };
    await open();
    await sendWorkspaceMessage('same-id', '设计并实现一个按钮', []);
    expect(loop).toHaveBeenCalledTimes(1);
    await openWorkspaceProject('another-project');
    await open();
    await sendWorkspaceMessage('same-id', '继续', []);
    expect(loop).toHaveBeenCalledTimes(2);
    const next = loop.mock.lastCall![0];
    expect(next).toMatchObject({ facts, plan, checks });
    expect(await next.callbacks.onReadExecution!(reference, 0, 4)).toContain('按钮点击');
});

it('uses the selected Antigravity variant for a project workspace tool run', async () => {
    const { openWorkspaceProject, setWorkspaceChatSettings } = await import('../workspaceHarnessStore');
    const { sendWorkspaceMessage } = await import('../workspaceHarnessRunner');
    const modelId = 'antigravity:gemini-4-neon-xhigh';
    await openWorkspaceProject('account-project');
    setWorkspaceChatSettings({ modelId });
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValueOnce({ outcome: 'answered', content: '好', toolSteps: [], edits: [] });
    await sendWorkspaceMessage('same-id', '继续', []);
    expect(vi.mocked(runLocalSkillAgentLoop).mock.lastCall?.[0]).toMatchObject({ modelId, modelName: modelId, apiKey: '', baseUrl: '' });
});
