import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiConfigManager } from '../../config';
import { postAgentChatRequest, readAgentChatStream } from '../../utils/agentChatStream';
import { runCodexConversation } from '../../services/codexChat.service';
import { runLocalSkillAgentLoop } from '../../services/localSkillAgent.service';
import { cancelStudioHomeChat, importStudioHomeChat, sendStudioHomeChat, setStudioHomeChatModel } from './studioHomeChat';
import { bindStudioHomeLocalSkillRoot, cancelStudioHomeLocalSkill, getStudioHomeLocalSkill, sendStudioHomeLocalSkill, setStudioHomeLocalSkillModel } from './studioHomeLocalSkill';
import { createHarnessGoal } from '../../utils/studioHarnessGoal';
import { observeHarnessImageHistory } from './studioHarnessImages';
import type { HistoryItem } from '../../types';

const completed = vi.hoisted(() => vi.fn());
const pendingNodes = vi.hoisted(() => vi.fn());
vi.mock('../../utils/taskCompletionNotification', () => ({
    createTaskCompletionNotifier: (category: string, task: { signal?: AbortSignal }) => (nodes?: string[]) => {
        pendingNodes(nodes);
        if (!task.signal?.aborted) completed(category);
    },
}));
vi.mock('../../utils/agentChatStream', () => ({ postAgentChatRequest: vi.fn(), readAgentChatStream: vi.fn() }));
vi.mock('../../services/codexChat.service', () => ({ runCodexConversation: vi.fn() }));
vi.mock('../../services/localSkillAgent.service', () => ({ runLocalSkillAgentLoop: vi.fn() }));
vi.mock('../../utils/localSkillWorkspaceRecord', () => ({ persistLocalSkillWorkspaceMarker: async () => {}, schedulePersistLocalSkillWorkspaceSessions: vi.fn() }));
vi.mock('../../utils/historySqlite', () => ({ historySqliteGetById: vi.fn(async () => null) }));
vi.mock('../../utils/promptEnhance', () => ({
    listEnhanceChatModels: () => ['fixture', 'codex-chat:gpt-6-sol'].map(id => ({ id, modelName: id, type: 'Chat', provider: 'fixture', key: 'fixture', url: 'https://fixture.invalid/v1' })),
    resolveEnhanceChatModelId: (id: string) => id || 'fixture',
}));

beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
    vi.spyOn(apiConfigManager, 'getResolvedModelBaseUrl').mockReturnValue('https://fixture.invalid/v1');
    vi.mocked(postAgentChatRequest).mockResolvedValue(new Response('ok'));
    completed.mockClear();
    pendingNodes.mockClear();
});
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals(); });
const chat = () => importStudioHomeChat({ kind: 'chat', threadId: 'source', messages: [], modelId: 'fixture', effort: 'medium', platformGroup: 'auto', historyCount: 10 }, '通知验证');
const agent = async () => {
    const id = crypto.randomUUID();
    await bindStudioHomeLocalSkillRoot(`C:/notifications/${id}`, id);
    setStudioHomeLocalSkillModel('codex-chat:gpt-6-sol');
};
const answer = { content: '完成', outcome: 'completed' as const, edits: [], toolSteps: [] };

it.each(['success', 'failed', 'cancelled', 'empty'] as const)('chat waits for the final stream result: %s', async state => {
    chat();
    let resolve!: (value: string) => void;
    let reject!: (error: Error) => void;
    vi.mocked(readAgentChatStream).mockImplementation(args => {
        args.onDelta?.('部分文字');
        return new Promise((yes, no) => { resolve = yes; reject = no; });
    });
    const run = sendStudioHomeChat('分析这段文字');
    await vi.waitFor(() => expect(resolve).toBeDefined());
    expect(completed).not.toHaveBeenCalled();
    if (state === 'cancelled') cancelStudioHomeChat();
    if (state === 'failed') reject(new Error('连接中断'));
    else resolve(state === 'empty' ? '' : '完整回答');
    await run;
    expect(completed).toHaveBeenCalledTimes(state === 'success' ? 1 : 0);
});

it('also covers the separate Codex chat completion path and retries', async () => {
    chat(); setStudioHomeChatModel('codex-chat:gpt-6-sol');
    vi.mocked(runCodexConversation).mockRejectedValueOnce(new Error('失败'));
    await sendStudioHomeChat('第一次');
    expect(completed).not.toHaveBeenCalled();
    vi.mocked(runCodexConversation).mockImplementation(async args => ({ ...args.placeholder, content: '已完成' }));
    await sendStudioHomeChat('重试');
    expect(completed).toHaveBeenCalledExactlyOnceWith('chat');
});

it.each(['completed', 'answered', 'submitted', 'partial', 'needs_input', 'failed', 'limit'] as const)('Agent only reports final success, outcome=%s', async outcome => {
    await agent();
    vi.mocked(runLocalSkillAgentLoop).mockResolvedValue({ ...answer, outcome });
    await sendStudioHomeLocalSkill('执行任务');
    expect(completed).toHaveBeenCalledTimes(['completed', 'answered'].includes(outcome) ? 1 : 0);
});

it('does not report an Agent success returned late after cancellation', async () => {
    await agent();
    let finish!: () => void;
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(() => new Promise(resolve => { finish = () => resolve(answer); }));
    const run = sendStudioHomeLocalSkill('执行任务');
    await vi.waitFor(() => expect(finish).toBeDefined());
    cancelStudioHomeLocalSkill(); finish(); await run;
    expect(completed).not.toHaveBeenCalled();
});

it('waits for queued Agent work and emits only after the last turn', async () => {
    await agent();
    const finish: Array<() => void> = [];
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(() => new Promise(resolve => { finish.push(() => resolve(answer)); }));
    const first = sendStudioHomeLocalSkill('第一步');
    await vi.waitFor(() => expect(finish).toHaveLength(1));
    const second = sendStudioHomeLocalSkill('第二步');
    finish[0](); await first;
    await vi.waitFor(() => expect(finish).toHaveLength(2));
    expect(completed).not.toHaveBeenCalled();
    finish[1](); await second;
    expect(completed).toHaveBeenCalledExactlyOnceWith('agent');
});

it('keeps automatic goal rounds silent until the goal is complete', async () => {
    await agent();
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(async args => {
        expect(completed).not.toHaveBeenCalled();
        args.callbacks.onGoal?.(args.goal ? { ...args.goal, phase: 'complete' } : createHarnessGoal('完成目标', 3));
        return answer;
    });
    await sendStudioHomeLocalSkill('持续完成目标');
    await vi.waitFor(() => expect(getStudioHomeLocalSkill()).toMatchObject({ sending: false, goal: { phase: 'complete' } }));
    await vi.waitFor(() => expect(completed).toHaveBeenCalledExactlyOnceWith('agent'));
});

it('passes submitted Harness image tasks to the shared background completion guard', async () => {
    await agent();
    vi.mocked(runLocalSkillAgentLoop).mockImplementation(async args => {
        const reference = { requestId: 'notification-images', historyIds: ['notification-image'] };
        observeHarnessImageHistory([{
            id: reference.historyIds[0], sourceNodeId: 'background-image-node', type: 'image', status: 'generating',
            harnessImage: { scope: args.harnessImages!.scope, requestId: reference.requestId },
        } as HistoryItem]);
        await args.harnessImages!.onCreated(reference);
        return { ...answer, outcome: 'submitted' };
    });
    await sendStudioHomeLocalSkill('生成图片');
    expect(pendingNodes).toHaveBeenCalledExactlyOnceWith(['background-image-node']);
});
