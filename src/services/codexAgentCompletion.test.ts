import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.mock('../utils/codexChat', async (original) => {
    const actual = await original<typeof import('../utils/codexChat')>();
    return { ...actual, invokeCodexChat: vi.fn(),
        loadCodexChatCatalog: async () => ({ connected: true, models: actual.CODEX_CHAT_MODELS.map((item) => ({
            model: item.modelName, defaultReasoningEffort: 'high', inputModalities: ['text'],
        })) }),
    };
});
vi.mock('../utils/tauriProxy', async (original) => ({ ...await original<typeof import('../utils/tauriProxy')>(), fetchWithTauriProxy: vi.fn(() => { throw Error('Codex must not call an API gateway'); }) }));
vi.mock('../utils/localSkillContext', async (original) => ({ ...await original<typeof import('../utils/localSkillContext')>(), loadLocalSkillWorkspacePromptParts: async () => ({ stable: '工作区约束', dynamic: '' }) }));
vi.mock('../utils/localSkillWorkspace', async (original) => ({ ...await original<typeof import('../utils/localSkillWorkspace')>(), ensureLocalSkillAssetProtocolScope: async () => {}, writeLocalSkillText: vi.fn() }));
import { invokeCodexChat, CODEX_CHAT_MODELS } from '../utils/codexChat';
import { writeLocalSkillText } from '../utils/localSkillWorkspace';
import { completeCodexAgentTurn } from './codexAgentCompletion';
import { runCodexConversation } from './codexChat.service';
import { runSkillCreatorAgentLoop } from './skillCreatorAgent.service';
import { runLocalSkillAgentLoop } from './localSkillAgent.service';
import { getAgentRuntimeApproval, resolveAgentRuntimeApproval } from '../stores/agentRuntimeApprovalStore';
import { runCanvasChatAgentLoop } from './canvasChatAgent.service';
import { buildCanvasAgentCapabilities } from '../config/canvasAgentCapabilities';
import { createCanvasAgentSnapshotReader } from '../app/canvasAgent/canvasAgentSnapshotReader';

const modelName = 'codex-chat:gpt-6-astra';
const usage = { inputTokens: 2000, cachedInputTokens: 1024, outputTokens: 10 };
const result = (name?: string, args: unknown = {}) => ({ text: name ? '' : '已完成检查', reasoning: '检查上下文', usage,
    toolCalls: name ? [{ id: 'call-1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] : [] });
const callbacks = () => ({ onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn(), onCodexUsage: vi.fn() });
beforeEach(() => {
    vi.clearAllMocks();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
    vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() });
});
it('routes an Antigravity write outside the workspace through Harness approval and returns the refusal to the model', async () => {
    vi.stubGlobal('window', { ...window, __TAURI__: {} });
    vi.mocked(invokeCodexChat).mockResolvedValueOnce(result('write_file', { path: 'C:\\outside-workspace\\sample.txt', content: 'example' })).mockResolvedValue({ text: '已取消。' });
    const turn = runLocalSkillAgentLoop({ rootPath: 'C:\\workspace', baseUrl: '', apiKey: '', modelName: 'antigravity:gemini-4-neon-high',
        userText: '写入样本', historyMessages: [], coding: true, permission: 'ask', callbacks: callbacks() });
    await vi.waitFor(() => expect(getAgentRuntimeApproval()?.tool).toBe('write_file'));
    resolveAgentRuntimeApproval(getAgentRuntimeApproval()!.id, 'deny');
    const response = await turn;
    expect(writeLocalSkillText).not.toHaveBeenCalled();
    expect(response.toolSteps.some(step => step.tool === 'write_file' && !step.ok)).toBe(true);
    expect(vi.mocked(invokeCodexChat).mock.calls.at(-1)?.[0]).toMatchObject({
        provider: 'antigravity', model: 'gemini-4-neon-high', prompt: expect.stringContaining('用户拒绝了这次操作'),
    });
});

describe('Codex in every Chat mode', () => {
    it.each(CODEX_CHAT_MODELS.map((item) => item.id))('%s forwards search enabled and disabled to native Codex', async (modelName) => {
        vi.mocked(invokeCodexChat).mockResolvedValue({ ...result(), threadId: 't', turnId: 'u' });
        for (const enabled of [true, false]) {
            await completeCodexAgentTurn({ modelName, tools: [], messages: [{ role: 'user', content: '查询资料' }], webSearchEnabled: enabled });
            expect(invokeCodexChat).toHaveBeenLastCalledWith(expect.objectContaining({ model: modelName.slice('codex-chat:'.length), webSearch: enabled }), expect.any(Function), undefined);
            await runCodexConversation({ messages: [{ id: 'u', role: 'user', content: '查询资料' }], modelId: modelName,
                effort: 'high', instructions: '', webSearch: enabled, placeholder: { id: 'a', role: 'assistant', content: '' },
                signal: new AbortController().signal, onUpdate: vi.fn(), onFiles: vi.fn() });
            expect(vi.mocked(invokeCodexChat).mock.calls.at(-1)?.[0]).toMatchObject({ model: modelName.slice('codex-chat:'.length), webSearch: enabled });
        }
    });
    it.each(['normal', 'skill', 'agent', 'local-skill'])('%s publishes partial text before Codex completes', async (mode) => {
        const draft = vi.fn();
        const reasoning = vi.fn();
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        vi.mocked(invokeCodexChat).mockImplementation(async (_request, emit) => {
            emit?.({ type: 'thread', threadId: 'stream-test' });
            emit?.({ type: 'reasoning', delta: '检查上下文' });
            emit?.({ type: 'text', itemId: 'reply', delta: '正在为你整理答案' });
            await gate;
            return { ...result(), threadId:'stream-test', turnId:'turn-test' } as any;
        });
        const shared = { baseUrl:'codex://local', apiKey:'', modelName, userText:'你好，请简单介绍你能做什么', historyMessages:[], webSearchEnabled:true };
        const events = { ...callbacks(), onTextDraft: draft, onReasoning: reasoning };
        const reader = createCanvasAgentSnapshotReader();
        const bridge = { getState: () => reader.read({ projectId:'stream-test', projectName:'测试', view:{x:0,y:0,zoom:1}, selectedNodeId:null, selectedNodeIds:new Set(), visibleApiConfigs:[], nodes:[], connections:[] }), getCapabilities:buildCanvasAgentCapabilities, executeAction:vi.fn() };
        const run = mode === 'normal'
            ? runCodexConversation({ messages:[{id:'u',role:'user',content:'你好'}], modelId:modelName, effort:'high', instructions:'对话', webSearch:true, placeholder:{id:'a',role:'assistant',content:''}, signal:new AbortController().signal, onUpdate: message => draft(message.content), onFiles:vi.fn() })
            : mode === 'skill'
                ? runSkillCreatorAgentLoop({ ...shared, onTextDraft:draft, onReasoning:reasoning })
                : mode === 'local-skill'
                    ? runLocalSkillAgentLoop({ ...shared, rootPath:'C:\\workspace', permission:'ask', callbacks:events })
                    : runCanvasChatAgentLoop({ ...shared, bridge, historyLimit:10, genPrefs:{auto:true,mediaType:'image'}, callbacks:events } as any);
        let completed = false;
        const completion = run.finally(() => { completed = true; });
        try {
            await vi.waitFor(() => expect(draft).toHaveBeenCalledWith('正在为你整理答案'));
            expect(completed).toBe(false);
        } finally { release(); await completion; }
        expect(vi.mocked(invokeCodexChat).mock.calls[0][0]).toMatchObject({ webSearch: true });
        if (mode === 'agent' || mode === 'local-skill') {
            expect(reasoning.mock.calls.map(call => call[0]).filter(text => text === '检查上下文')).toHaveLength(1);
        }
    });
    it('preserves tool results and reasoning effort without invoking a gateway', async () => {
        vi.mocked(invokeCodexChat).mockResolvedValueOnce(result());
        const response = await completeCodexAgentTurn({ modelName, reasoningEffort: 'ultra', tools: [], messages: [
            { role: 'system', content: '模式约束' }, { role: 'assistant', content: '', tool_calls: [{ id: 'read-1', function: { name: 'read_file', arguments: '{}' } }] },
            { role: 'tool', tool_call_id: 'read-1', content: '文件的真实内容' }, { role: 'user', content: '继续' },
        ] });
        expect(invokeCodexChat).toHaveBeenCalledWith(expect.objectContaining({ action: 'agent', model: 'gpt-6-astra', effort: 'ultra', instructions: '模式约束' }), expect.any(Function), undefined);
        expect(JSON.stringify(vi.mocked(invokeCodexChat).mock.calls[0][0])).toContain('文件的真实内容');
        expect(response.message.codexUsage).toEqual(usage);
    });
    it('Skill consumes the native write_skill call as a skill artifact', async () => {
        vi.mocked(invokeCodexChat).mockResolvedValueOnce(result('write_skill', { name: '测试技能', description: '测试', content: '# 测试技能\n生成提示词' }));
        const onCodexUsage = vi.fn();
        const response = await runSkillCreatorAgentLoop({ baseUrl: 'codex://local', apiKey: '', modelName, userText: '制作一个提示词技能', onCodexUsage });
        expect(response.artifact?.name).toBe('测试技能');
        expect(onCodexUsage).toHaveBeenCalledWith(usage);
        expect((vi.mocked(invokeCodexChat).mock.calls[0][0] as any).tools.map((t: any) => t.name)).toContain('write_skill');
    });
    it('Local Skill still refuses writes to a protected system path', async () => {
        vi.mocked(invokeCodexChat).mockResolvedValueOnce(result('write_file', { path: 'C:\\Windows\\test.txt', content: 'no' })).mockResolvedValue(result());
        const events = callbacks();
        const response = await runLocalSkillAgentLoop({ rootPath: 'C:\\workspace', baseUrl: 'codex://local', apiKey: '', modelName, userText: '检查本地文件', historyMessages: [], permission: 'ask', callbacks: events });
        expect(writeLocalSkillText).not.toHaveBeenCalled();
        expect(response.toolSteps.some(s => s.tool === 'write_file' && !s.ok)).toBe(true);
        expect(events.onCodexUsage).toHaveBeenCalledWith(usage);
    });
    it('Agent executes its existing canvas inspection tool and returns the result to Codex', async () => {
        vi.mocked(invokeCodexChat).mockResolvedValueOnce(result('get_canvas_state')).mockResolvedValue(result());
        const reader = createCanvasAgentSnapshotReader();
        const getState = vi.fn(() => reader.read({ projectId: 'codex-test', projectName: '测试画布', view: {x:0,y:0,zoom:1}, selectedNodeId: null, selectedNodeIds: new Set(), visibleApiConfigs: [], nodes: [], connections: [] }));
        const events = callbacks();
        const response = await runCanvasChatAgentLoop({ bridge: {getState, getCapabilities: buildCanvasAgentCapabilities, executeAction: vi.fn()}, baseUrl:'codex://local', apiKey:'', modelName, userText:'请查看画布有哪些节点', historyMessages:[], historyLimit:10, genPrefs:{auto:true,mediaType:'image'}, callbacks:events } as any);
        expect(response.toolSteps.some(s => s.tool === 'get_canvas_state' && s.ok)).toBe(true);
        expect(JSON.stringify(vi.mocked(invokeCodexChat).mock.calls[1][0])).toContain('测试画布');
        expect(events.onCodexUsage).toHaveBeenCalledWith(usage);
    });
    it('registers both Chat commands in the capability actually used by the main Tauri window', () => {
        const acl = readFileSync('src-tauri/permissions/app-commands.toml', 'utf8');
        const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
        const main = config.app.security.capabilities.find((c: any) => c.windows.includes('main'));
        expect(main.permissions).toContain('allow-eagle-and-proxy');
        const permission = acl.split('[[permission]]').find(s => s.includes('identifier = "allow-eagle-and-proxy"'))!;
        for (const command of ['run_codex_chat', 'cancel_codex_chat', 'run_local_skill_command', 'cancel_local_skill_command']) expect(permission).toContain(`"${command}"`);
    });
});
