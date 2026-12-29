import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../utils/sessionHarnessCode', () => ({ runSessionCode: vi.fn() }));
vi.mock('./codexAgentCompletion', () => ({ completeCodexAgentTurn: vi.fn() }));
vi.mock('../utils/creatorStatsStore', () => ({ recordCreatorResponseUsage: vi.fn() }));
vi.mock('../features/apiAccess/nativeChatTransport', () => ({ fetchNativeChatOrCompatible: vi.fn() }));
vi.mock('../utils/localSkillCommand', () => ({ runLocalSkillCommand: vi.fn(), runWinBashCommand: vi.fn() }));
vi.mock('../stores/agentRuntimeApprovalStore', () => ({ ensureAgentToolApproved: vi.fn() }));
vi.mock('../stores/projectMemoryStore', () => ({ ensureProjectMemoryHydrated: async () => {}, retrieveProjectMemories: vi.fn(() => []), buildProjectMemoryPromptParts: vi.fn(() => ({ standing: '旧任务记忆', related: '', usageHint: '' })), recordProjectMemoryUsage: vi.fn() }));
vi.mock('../utils/localSkillContext', async original => ({ ...await original<typeof import('../utils/localSkillContext')>(), loadLocalSkillWorkspacePromptParts: async () => ({ stable: '', dynamic: '' }) }));
vi.mock('../utils/localSkillWorkspace', async original => ({ ...await original<typeof import('../utils/localSkillWorkspace')>(), ensureLocalSkillAssetProtocolScope: async () => {}, findLocalSkillInstructionFile: async () => null, readLocalSkillText: vi.fn(), writeLocalSkillText: vi.fn(), probeLocalSkillPathKind: vi.fn(async () => 'file'), globLocalSkillFiles: vi.fn(async () => ['src/index.ts']) }));
import { runSessionCode } from '../utils/sessionHarnessCode';
import { completeCodexAgentTurn } from './codexAgentCompletion';
import { runLocalSkillCommand, runWinBashCommand } from '../utils/localSkillCommand';
import { getLocalSkillProcesses, stopLocalSkillThreadProcesses } from '../utils/localSkillProcesses';
import { ensureAgentToolApproved } from '../stores/agentRuntimeApprovalStore';
import { readLocalSkillText, globLocalSkillFiles, writeLocalSkillText, probeLocalSkillPathKind } from '../utils/localSkillWorkspace';
import { runLocalSkillAgentLoop } from './localSkillAgent.service';
import { retrieveProjectMemories, buildProjectMemoryPromptParts, recordProjectMemoryUsage } from '../stores/projectMemoryStore';
import { fetchNativeChatOrCompatible } from '../features/apiAccess/nativeChatTransport';
import * as instructions from '../utils/localSkillInstructions';
import * as workspaceFiles from '../utils/localSkillWorkspace';
import * as sharedSkills from '../utils/harnessSkillImport';
import { addSessionPlugin, setSessionPluginEnabled } from '../utils/sessionHarness';
import * as harnessWeb from '../utils/studioHarnessWeb';
import { DEFAULT_HARNESS_PLUGIN_CONFIG } from '../utils/studioHarnessPlugins';
import { readHarnessAgents } from '../utils/studioHarnessAgents';
import 'fake-indexeddb/auto';

const model = vi.mocked(completeCodexAgentTurn);
const turn = (calls: Array<[string, object]> = []) => ({ message: { role: 'assistant', content: calls.length ? '' : '检查完成', reasoning_content: '', tool_calls: calls.map(([name, args], i) => ({ id: `tool-${i}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } })) } });
const base = { rootPath: 'C:/workspace', baseUrl: '', apiKey: '', modelName: 'codex-chat:gpt-6-astra', userText: '检查源码', historyMessages: [], callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn() } };

it('runs a Runware Harness read_file round trip using the native task protocol', async () => {
    const { fetchRunwareChat, fetchRunwareTask } = await import('../utils/runwareTransport');
    const { getRunwareConfig, getRunwareModel, runwareSchemaError } = await import('../config/runwareModels');
    const config = getRunwareConfig('runware:anthropic-claude-opus-4-8')!;
    const requests: Record<string, any>[] = [];
    const fetch = vi.mocked(fetchNativeChatOrCompatible);
    fetch.mockImplementation(async (url, init) => fetchRunwareChat(url, init, (target, options) => fetchRunwareTask(target, options, async (_nativeUrl, nativeInit) => {
        const task = JSON.parse(String(nativeInit.body))[0];
        requests.push(task);
        expect(runwareSchemaError(getRunwareModel(config.id)!.request, task)).toBeUndefined();
        if (requests.length === 1) return new Response(JSON.stringify({ data: [{ taskUUID: task.taskUUID, finishReason: 'tools', tools: [{ id: 'rw-read-1', name: 'read_file', input: { path: 'src/index.ts' } }] }] }), { headers: { 'Content-Type': 'application/json' } });
        expect(task.messages.some((message: any) => message.content.includes('rw-read-1') && message.content.includes('const value = 1'))).toBe(true);
        return new Response(JSON.stringify({ data: [{ taskUUID: task.taskUUID, text: '源码读取完成，value 为 1。', finishReason: 'stop' }] }), { headers: { 'Content-Type': 'application/json' } });
    })));
    try {
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'ask', preset: 'standard', modelId: config.id,
            modelName: 'anthropic-claude-opus-4-8', baseUrl: 'https://api.soonstudio.ai/runware', apiKey: 'fixture-soon', modelCapabilities: config.chatCapabilities });
        expect(result.toolSteps.some(step => step.tool === 'read_file' && step.ok)).toBe(true);
        expect(requests).toHaveLength(2);
        expect(readLocalSkillText).toHaveBeenCalled();
    } finally { fetch.mockReset(); }
});

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
    vi.mocked(runLocalSkillCommand).mockResolvedValue({ ok: false, code: 7, stdout: '', stderr: 'test failed', durationMs: 10, timedOut: false, cancelled: false });
    vi.mocked(readLocalSkillText).mockResolvedValue({ content: 'const value = 1;', relPath: 'src/index.ts', absPath: 'C:/workspace/src/index.ts', truncated: false, lineCount: 1, byteLength: 16 });
});

describe('home coding capability boundary', () => {
    it.each(['standard', 'creative-desk'])('passes current project visual files to the model in %s', async preset => {
        const exists = vi.spyOn(workspaceFiles, 'localSkillPathExists').mockImplementation(async path => /\/(DESIGN|REFERENCES)\.md$/.test(path));
        vi.mocked(readLocalSkillText).mockImplementation(async (_root, path) => ({
            content: path === 'DESIGN.md' ? '保留红外套' : path === 'REFERENCES.md' ? '| 岛主 | 角色/岛主/原图.png | 已确认 |' : '',
            relPath: path, absPath: `C:/workspace/${path}`, truncated: false, lineCount: 1, byteLength: 30,
        }));
        model.mockResolvedValueOnce(turn());
        try {
            await runLocalSkillAgentLoop({ ...base, coding: true, preset });
            const system = model.mock.calls[0][0].messages.filter(message => message.role === 'system').map(message => message.content).join('\n');
            expect(system).toContain('保留红外套');
            expect(system).toContain('角色/岛主/原图.png');
            expect(system).toContain('reference_paths');
        } finally { exists.mockRestore(); model.mockReset(); }
    });

    it('pins facts with fact_register and sends them on the working-context line of later requests', async () => {
        const onFacts = vi.fn();
        const requests: string[] = [];
        model.mockImplementation(async request => {
            const last = request.messages.at(-1);
            requests.push(typeof last?.content === 'string' ? last.content : JSON.stringify(last?.content));
            if (requests.length === 1) return turn([['fact_register', { fact: '海报保持 3:4，不加文字', tag: 'constraints' }]]);
            return turn();
        });
        try {
            await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', harnessScope: 'studio-home:test', facts: [{ text: '旧事实' }], callbacks: { ...base.callbacks, onFacts } });
            expect(requests[0]).toContain('[Working Context: 关键事实: 旧事实]');
            expect(requests[1]).toContain('关键事实: 旧事实 ; 海报保持 3:4，不加文字 [constraints]');
            expect(onFacts).toHaveBeenCalledWith([{ text: '旧事实' }, { text: '海报保持 3:4，不加文字', tag: 'constraints' }]);
        } finally { model.mockReset(); }
    });

    it('runs win_bash in the conversation shell under the run_command approval', async () => {
        vi.stubGlobal('navigator', { userAgent: 'Windows NT 10.0' });
        vi.mocked(runWinBashCommand).mockResolvedValue({ ok: true, code: 0, stdout: 'kept', stderr: '', durationMs: 5, timedOut: false, cancelled: false, stdoutTruncated: false, stderrTruncated: false, freshShell: false, shellReset: false });
        vi.mocked(ensureAgentToolApproved).mockResolvedValue(true);
        model.mockResolvedValueOnce(turn([['win_bash', { command: 'echo "$X"' }]])).mockResolvedValueOnce(turn());
        try {
            const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', harnessScope: 'studio-home:test' });
            expect(vi.mocked(runWinBashCommand)).toHaveBeenCalledWith('C:/workspace', 'studio-home:test', 'echo "$X"', 120000, undefined);
            expect(vi.mocked(ensureAgentToolApproved)).toHaveBeenCalledWith(expect.objectContaining({ tool: 'win_bash', title: expect.stringContaining('允许执行此命令') }));
            expect(result.toolSteps).toMatchObject([{ tool: 'win_bash', ok: true }]);
        } finally { model.mockReset(); vi.unstubAllGlobals(); vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() }); }
    });

    it('injects a saved preference into the real model request and records only reported adoption', async () => {
        const memory = await vi.importActual<typeof import('../stores/projectMemoryStore')>('../stores/projectMemoryStore');
        memory.resetProjectMemoryStoreForTests();
        const item = memory.upsertProjectMemoryItem({ scope: 'personal', category: 'user', content: '以后界面默认使用简洁布局', evidence: [{ id: 'source', type: 'harness_chat', sourceId: 'original', sessionId: 'earlier-harness', label: '偏好原文' }] })!;
        vi.mocked(retrieveProjectMemories).mockImplementationOnce(memory.retrieveProjectMemories);
        vi.mocked(buildProjectMemoryPromptParts).mockImplementationOnce(memory.buildProjectMemoryPromptParts);
        vi.mocked(recordProjectMemoryUsage).mockImplementationOnce(memory.recordProjectMemoryUsage);
        model.mockResolvedValueOnce(turn([['report_memory_usage', { memoryIds: [item.id, 'unrelated-id'], reason: '按已保存偏好采用简洁布局' }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, memorySessionId: 'next-harness', userText: '设计一个界面' });
        expect(result.outcome).toBe('answered');
        expect(model.mock.calls[0][0].messages[0].content).toContain(item.content);
        expect(memory.getProjectMemoryState().usageRecords).toEqual([expect.objectContaining({ memoryId: item.id, agent: 'local-skill', reason: '按已保存偏好采用简洁布局' })]);
        memory.setProjectMemoryEnabled(false);
        vi.mocked(retrieveProjectMemories).mockImplementationOnce(memory.retrieveProjectMemories);
        vi.mocked(buildProjectMemoryPromptParts).mockImplementationOnce(memory.buildProjectMemoryPromptParts);
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, userText: '设计一个界面' });
        expect(model.mock.calls.at(-1)![0].messages[0].content).not.toContain(item.content);
        expect(memory.getProjectMemoryState().usageRecords).toHaveLength(1);
    });
    it.each(['workspace', 'canvas', 'shared', 'bound'] as const)('delivers paged companion rules from a %s skill through the model loop', async source => {
        const path = source === 'workspace' ? '.agents/skills/cover/SKILL.md' : `${source === 'bound' ? 'canvas' : source}:cover`;
        const skill = { path, name: '封面设计', content: 'Read references/xiaohongshu.md when designing a cover.', source: 'canvas' as const, basePath: 'C:/技能/封面设计' };
        const content = `平台规则\n${'完整参考内容😀\n'.repeat(4000)}最后一条规则`;
        const resource = 'references/xiaohongshu.md';
        const loader = source === 'bound' ? null : source === 'shared' ? vi.spyOn(sharedSkills, 'loadSharedHarnessSkill') : source === 'canvas'
            ? vi.spyOn(instructions, 'loadCanvasLibrarySkill') : vi.spyOn(instructions, 'loadWorkspaceSkill');
        loader?.mockResolvedValue(skill);
        vi.mocked(readLocalSkillText).mockResolvedValue({ content, relPath: resource, absPath: `${skill.basePath}/${resource}`, truncated: false, lineCount: 4002, byteLength: content.length });
        const delivered: string[] = [];
        model.mockImplementation(async request => {
            expect(request.tools.find(tool => tool.function.name === 'load_skill')?.function.parameters.properties).toHaveProperty('resource');
            const last = request.messages.filter(message => message.role === 'tool').at(-1);
            if (!last) return turn([['load_skill', { path, ...(source === 'bound' ? { resource } : {}) }]]);
            const page = JSON.parse(String(last.content).split('\n【执行记录 ID】')[0]);
            expect(page.basePath).toBe(skill.basePath);
            if (!page.resource) return turn([['load_skill', { path, resource }]]);
            expect(page.resource).toBe(resource);
            delivered.push(page.content);
            return page.truncated ? turn([['load_skill', { path, resource, offset: page.nextOffset }]]) : turn();
        });
        try {
            const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: source === 'bound' ? 'minimal' : 'design-assistant', ...(source === 'bound' ? { boundSkill: skill } : {}) });
            expect(delivered.join('')).toBe(content);
            expect(result.toolSteps.every(step => step.ok)).toBe(true);
            expect(readLocalSkillText).toHaveBeenCalledWith(skill.basePath, resource, { full: true, coding: true });
        } finally { loader?.mockRestore(); model.mockReset(); }
    });

    it('reports a cached skill without companion files truthfully to the model', async () => {
        const boundSkill = { path: 'canvas:cached', name: '缓存技能', content: 'Read references/xiaohongshu.md', source: 'canvas' as const };
        model.mockResolvedValueOnce(turn([['load_skill', { path: boundSkill.path, resource: 'references/xiaohongshu.md' }]]))
            .mockImplementationOnce(async request => {
                expect(String(request.messages.find(message => message.role === 'tool')?.content)).toContain('仅保存正文');
                return turn();
            });
        try {
            const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'minimal', boundSkill });
            expect(result.toolSteps).toMatchObject([{ tool: 'load_skill', ok: false }]);
        } finally { model.mockReset(); }
    });

    it('sends selected skill companion rules back to a compatible model', async () => {
        const boundSkill = { path: 'canvas:local-cover', name: '封面设计', content: 'Read references/xiaohongshu.md', basePath: 'C:/技能/封面设计', source: 'canvas' as const };
        const content = '小红书平台规则：标题居中，不加水印。';
        vi.mocked(readLocalSkillText).mockResolvedValue({ content, relPath: 'references/xiaohongshu.md', absPath: `${boundSkill.basePath}/references/xiaohongshu.md`, truncated: false, lineCount: 1, byteLength: content.length });
        const fetch = vi.mocked(fetchNativeChatOrCompatible); fetch.mockReset();
        const response = (calls: Array<[string, object]> = []) => new Response(JSON.stringify({ choices: [{ message: turn(calls).message }] }), { headers: { 'Content-Type': 'application/json' } });
        fetch.mockResolvedValueOnce(response([['load_skill', { path: boundSkill.path, resource: 'references/xiaohongshu.md' }]]))
            .mockResolvedValueOnce(response());
        await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'design-assistant', boundSkill, modelName: 'claude-opus-5-5', baseUrl: 'https://fixture.invalid' });
        const first = JSON.parse(String(fetch.mock.calls[0][1].body));
        expect(String(first.messages.find((item: { role: string }) => item.role === 'user')?.content)).toContain(boundSkill.content);
        const second = JSON.parse(String(fetch.mock.calls[1][1].body));
        expect(String(second.messages.find((item: { role: string }) => item.role === 'tool')?.content)).toContain(content);
    });

    it.each(['workspace', 'canvas', 'shared'] as const)('reads a long %s skill to the end through the tool loop while older results are pruned', async source => {
        const path = source === 'workspace' ? '.agents/skills/long/SKILL.md' : `${source}:long`;
        const content = `开头规则\n${'中间规则😀\n'.repeat(30000)}末尾规则`;
        const loader = source === 'shared' ? vi.spyOn(sharedSkills, 'loadSharedHarnessSkill') : source === 'canvas'
            ? vi.spyOn(instructions, 'loadCanvasLibrarySkill') : vi.spyOn(instructions, 'loadWorkspaceSkill');
        loader.mockResolvedValue({ path, name: '长技能', content, source: 'canvas', basePath: 'C:/skills/long' });
        const delivered: string[] = [];
        model.mockImplementation(async request => {
            const lastTool = request.messages.filter(message => message.role === 'tool').at(-1);
            if (!lastTool) return turn([['load_skill', { path }]]);
            const page = JSON.parse(String(lastTool.content).split('\n【执行记录 ID】')[0]);
            expect(page.content.length).toBeLessThanOrEqual(16000);
            expect(page.basePath).toBe('C:/skills/long');
            delivered.push(page.content);
            return page.truncated ? turn([['load_skill', { path, offset: page.nextOffset }]]) : turn();
        });
        try {
            const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'design-assistant' });
            expect(delivered.join('')).toBe(content);
            expect(result.toolSteps.every(step => step.ok)).toBe(true);
            expect(result.toolSteps.length).toBeGreaterThan(5);
        } finally { loader.mockRestore(); model.mockReset(); }
    });

    it.each([undefined, 32768])('keeps a selected long skill readable in minimal mode without flooding the initial request (window: %s)', async contextWindow => {
        const content = `开头规则\n${'中间规则😀\n'.repeat(30000)}末尾规则`;
        const boundSkill = { path: 'canvas:bound', name: '已选长技能', content, source: 'canvas' as const };
        const delivered: string[] = [];
        model.mockImplementation(async request => {
            expect(request.tools.some(tool => tool.function.name === 'load_skill')).toBe(true);
            const lastTool = request.messages.filter(message => message.role === 'tool').at(-1);
            if (!lastTool) {
                const packed = JSON.stringify(request.messages);
                expect(packed.length).toBeLessThan(content.length);
                expect(packed).not.toContain('末尾规则');
                expect(packed).toContain(boundSkill.path);
                return turn([['load_skill', { path: boundSkill.path }]]);
            }
            const page = JSON.parse(String(lastTool.content).split('\n【执行记录 ID】')[0]);
            delivered.push(page.content);
            expect(page.content.length).toBeLessThanOrEqual(16000);
            return page.truncated ? turn([['load_skill', { path: boundSkill.path, offset: page.nextOffset }]]) : turn();
        });
        try {
            await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'minimal', boundSkill, modelCapabilities: contextWindow ? { contextWindow, maxOutputTokens: 4096 } : undefined, userParts: [{ type: 'text', text: '按技能执行' }, { type: 'image_url', image_url: { url: 'https://fixture.invalid/ref.png' } }] });
            expect(delivered.join('')).toBe(content);
            expect(model.mock.calls[0][0].messages.find(message => message.role === 'user')?.content).toContainEqual({ type: 'image_url', image_url: { url: 'https://fixture.invalid/ref.png' } });
        } finally { model.mockReset(); }
    });

    it('still supplies a short selected skill and the actual user request in full', async () => {
        const boundSkill = { path: 'canvas:short', name: '短技能', content: '保留用户原图，用当前生图工具执行。', source: 'canvas' as const };
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', boundSkill });
        const user = model.mock.calls[0][0].messages.find(message => message.role === 'user');
        expect(user?.content).toContain(boundSkill.content);
        expect(user?.content).toContain(base.userText);
        expect(user?.content).toContain('技能正文已完整提供');
    });
    it('verifies and finishes a task without waiting for the preview server to exit', async () => {
        const threadId = 'background-service-lifecycle';
        vi.mocked(runLocalSkillCommand).mockImplementation(async (_root, command, _cwd, _timeout, signal, output) => {
            if (!command.includes('http.server')) return { ok: true, code: 0, stdout: 'HTTP 200', stderr: '', durationMs: 10, timedOut: false, cancelled: false };
            output?.('Serving HTTP on 127.0.0.1 port 8123 (http://127.0.0.1:8123/) ...');
            return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))));
        });
        const id = () => getLocalSkillProcesses().find(process => process.threadId === threadId)!.id;
        model.mockResolvedValueOnce(turn([['start_process', { command: 'python -m http.server 8123 --bind 127.0.0.1' }]]))
            .mockImplementationOnce(async () => turn([['read_process', { id: id() }]]))
            .mockResolvedValueOnce(turn([['run_command', { command: 'Invoke-WebRequest http://127.0.0.1:8123/index.html -TimeoutSec 5' }]]))
            .mockImplementationOnce(async () => turn([
                ['stop_process', { id: id() }],
                ['task_result', { status: 'completed', kind: 'execution', summary: '页面可访问，验收服务已停止', evidence: ['2-tool-0'] }],
            ]))
            .mockResolvedValueOnce(turn());
        try {
            const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', permission: 'full', memorySessionId: threadId });
            expect(result.outcome).toBe('completed');
            expect(result.toolSteps.map(step => [step.tool, step.ok])).toEqual([['start_process', true], ['read_process', true], ['run_command', true], ['stop_process', true], ['task_result', true]]);
            const startup = result.toolSteps[0].preview!;
            expect(startup).toContain('http://127.0.0.1:8123/');
            expect(startup).toContain('不要为等待退出消耗任务轮数');
            expect(model).toHaveBeenCalledTimes(5);
            await vi.waitFor(() => expect(getLocalSkillProcesses().find(process => process.threadId === threadId)?.status).toBe('stopped'));
        } finally { stopLocalSkillThreadProcesses(threadId); }
    });

    it('completes a written artifact when the gateway reuses tool indices during task finalization', async () => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        const response = (message: object) => new Response(JSON.stringify({ choices: [{ message }] }), { headers: { 'Content-Type': 'application/json' } });
        const closingCalls = turn([
            ['todo_write', { todos: [{ content: '写入并回读文件', status: 'completed' }] }],
            ['task_result', { status: 'completed', kind: 'artifact', summary: '已保存', evidence: ['0-tool-0', '0-tool-1'], artifacts: ['a.html'] }],
        ]).message.tool_calls;
        closingCalls[0].id = 'todo'; closingCalls[1].id = 'result';
        const events = closingCalls.map(call => ({ choices: [{ delta: { tool_calls: [{ ...call, index: 0 }] } }] }));
        fetch.mockResolvedValueOnce(response(turn([['write_file', { path: 'a.html', content: '<html></html>' }], ['read_file', { path: 'a.html' }]]).message))
            .mockResolvedValueOnce(new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } }))
            .mockResolvedValueOnce(response(turn().message));
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'w', absPath: 'C:/workspace/a.html', relPath: 'a.html', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        vi.mocked(readLocalSkillText).mockResolvedValue({ content: '<html></html>', relPath: 'a.html', absPath: 'C:/workspace/a.html', truncated: false, lineCount: 1, byteLength: 13 });
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', modelName: 'claude-opus-5-5', baseUrl: 'https://fixture.invalid', permission: 'full' });
        expect(result.outcome).toBe('completed');
        expect(result.toolSteps.map(step => [step.tool, step.ok])).toEqual([['write_file', true], ['read_file', true], ['todo_write', true], ['task_result', true]]);
        expect(writeLocalSkillText).toHaveBeenCalledOnce();
        expect(fetch).toHaveBeenCalledTimes(3);
        const replay = JSON.parse(String(fetch.mock.calls[2][1].body)).messages;
        const closingIndex = replay.findIndex((message: { tool_calls?: Array<{ id: string }> }) => message.tool_calls?.[0]?.id === 'todo');
        expect(replay[closingIndex].tool_calls).toEqual(closingCalls);
        expect(replay.slice(closingIndex + 1, closingIndex + 3)).toMatchObject([{ role: 'tool', tool_call_id: 'todo' }, { role: 'tool', tool_call_id: 'result' }]);
    });
    it.each([
        ['compatible', false], ['compatible', true], ['native', false], ['native', true],
    ] as const)('handles Gemini %s conversation with tool call=%s and all design-assistant tools', async (protocol, useTool) => {
        const { buildNativeChatRequest, nativeCompletion } = await vi.importActual<typeof import('../features/apiAccess/nativeChatTransport')>('../features/apiAccess/nativeChatTransport');
        const nativeChat = protocol === 'native' ? { protocol: 'gemini' as const } : undefined;
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        fetch.mockReset();
        const answer = useTool ? '文件内容是 const value = 1;' : '在的。';
        let rounds = 0;
        fetch.mockImplementation(async (_url, init, config) => {
            const body = JSON.parse(String(init.body));
            expect(config).toEqual(nativeChat);
            const payload = config ? (await buildNativeChatRequest(config, 'https://fixture.invalid', '', body)).body : body;
            const tools = config ? payload.tools[0].functionDeclarations : payload.tools.map((tool: any) => tool.function);
            expect(tools.map((tool: any) => tool.name)).toEqual(expect.arrayContaining(['generate_image', 'get_image_generation', 'read_file', 'todo_write', 'load_skill', 'create_goal', 'fact_register']));
            const validate = (value: any): void => {
                if (!value || typeof value !== 'object') return;
                if (Array.isArray(value.enum) && value.enum.some((item: unknown) => typeof item !== 'string')) throw new Error('Invalid value at tools[0].function_declarations[29].parameters.properties.count.enum (TYPE_STRING)');
                Object.values(value).forEach(validate);
            };
            validate(tools);
            if (rounds++) {
                expect(JSON.stringify(payload)).toContain('const value = 1;');
                if (config) expect(payload.contents.at(-1).parts[0].functionResponse.name).toBe('read_file');
                else expect(body.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'tool-0' });
            }
            const calling = useTool && rounds === 1;
            const message = calling ? turn([['read_file', { path: 'src/index.ts' }]]).message : { role: 'assistant', content: answer };
            const reply = config ? nativeCompletion('gemini', { candidates: [{ finishReason: 'STOP', content: { parts: calling ? [{ functionCall: { name: 'read_file', args: { path: 'src/index.ts' }, id: 'read-1' }, thoughtSignature: 'fixture-signature' }] : [{ text: answer }] } }] }) : { choices: [{ message }] };
            return new Response(JSON.stringify(reply), { headers: { 'Content-Type': 'application/json' } });
        });
        try {
            const result = await runLocalSkillAgentLoop({ ...base, userText: useTool ? '读取 src/index.ts 并回答内容' : '在吗', coding: true, preset: 'design-assistant', harnessScope: 'studio-home:gemini-regression', modelName: 'gemini-3.8-flash', baseUrl: 'https://fixture.invalid', nativeChat, permission: 'full', harnessImages: { scope: 'gemini-regression', messageId: 'reply', files: [], prefs: { auto: true, mediaType: 'image' }, onCreated: vi.fn() } });
            expect(result.content).toBe(answer);
            expect(result.toolSteps.map(step => [step.tool, step.ok])).toEqual(useTool ? [['read_file', true]] : []);
            expect(fetch).toHaveBeenCalledTimes(useTool ? 2 : 1);
            if (useTool) expect(readLocalSkillText).toHaveBeenCalledWith('C:/workspace', 'src/index.ts', expect.anything());
        } finally { fetch.mockReset(); }
    });
    it('sends Comfly adaptive thinking through the existing Chat tool loop', async () => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        fetch.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: turn([['read_file', { path: 'src/index.ts' }]]).message }] }), { headers: { 'Content-Type': 'application/json' } }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: turn().message }] }), { headers: { 'Content-Type': 'application/json' } }));
        await runLocalSkillAgentLoop({ ...base, coding: true, modelName: 'claude-opus-5-5', reasoningEffort: 'medium', baseUrl: 'https://ai.comfly.org', permission: 'full' });
        expect(fetch).toHaveBeenCalledTimes(2);
        for (const [url, init] of fetch.mock.calls) {
            const payload = JSON.parse(String(init.body));
            expect(url).toBe('https://ai.comfly.org/v1/chat/completions');
            expect(payload).toMatchObject({ model: 'claude-opus-5-5', max_tokens: 32000, thinking: { type: 'adaptive' }, output_config: { effort: 'medium' }, tool_choice: 'auto' });
            expect(payload).not.toHaveProperty('reasoning_effort');
        }
        expect(JSON.parse(String(fetch.mock.calls[1][1].body)).messages.some((message: { role: string }) => message.role === 'tool')).toBe(true);
    });
    it('does not execute even valid tool arguments when their SSE response disconnects before completion', async () => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        const chunk = { choices: [{ delta: { tool_calls: turn([['write_file', { path: 'a.html', content: 'partial response' }]]).message.tool_calls } }] };
        fetch.mockImplementation(async () => new Response(`data: ${JSON.stringify(chunk)}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } }));
        try {
            await expect(runLocalSkillAgentLoop({ ...base, coding: true, modelName: 'claude-opus-5-5', baseUrl: 'https://fixture.invalid', permission: 'full' })).rejects.toThrow('未收到完成标记');
            expect(fetch).toHaveBeenCalledTimes(3);
            expect(writeLocalSkillText).not.toHaveBeenCalled();
        } finally { fetch.mockReset(); }
    });
    it.each(['length', 'content_filter'])('does not retry a terminal reasoning-only completion (%s)', async finish_reason => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        fetch.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', reasoning_content: '公开执行摘要' }, finish_reason }], usage: { prompt_tokens: 1000, completion_tokens: 32000 } }), { headers: { 'Content-Type': 'application/json' } }));
        const onReasoning = vi.fn(), onCodexUsage = vi.fn(), onModelCall = vi.fn();
        await expect(runLocalSkillAgentLoop({ ...base, coding: true, modelName: 'claude-opus-5-5', baseUrl: 'https://fixture.invalid', reasoningEffort: 'low', callbacks: { ...base.callbacks, onReasoning, onCodexUsage, onModelCall } })).rejects.toThrow(finish_reason === 'length' ? '当前已是轻度思考' : '只返回了思考内容');
        expect(fetch).toHaveBeenCalledOnce();
        expect(onReasoning).toHaveBeenCalledWith('公开执行摘要', expect.any(Object));
        expect(onCodexUsage).toHaveBeenCalledWith(expect.objectContaining({ outputTokens: 32000 }));
        expect(onModelCall).toHaveBeenLastCalledWith(expect.objectContaining({ failed: true, outputTokens: 32000 }));
        expect(writeLocalSkillText).not.toHaveBeenCalled();
    });
    it.each(['chat', 'responses'] as const)('recovers a reasoning-only Gemini round without replaying completed tools (%s)', async apiProtocol => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        fetch.mockReset();
        const response = (message: object) => new Response(JSON.stringify({ choices: [{ message }] }), { headers: { 'Content-Type': 'application/json' } });
        const empty = apiProtocol === 'responses'
            ? { type: 'response.completed', response: { output: [{ type: 'reasoning', summary: [{ type: 'summary_text', text: '准备继续' }] }], usage: { input_tokens: 1000, output_tokens: 200 } } }
            : { choices: [{ delta: { reasoning_content: '准备继续' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 200 } };
        fetch.mockResolvedValueOnce(response(turn([['write_file', { path: 'a.html', content: '<html></html>' }]]).message))
            .mockResolvedValueOnce(new Response(`data: ${JSON.stringify(empty)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } }))
            .mockResolvedValueOnce(response(turn([['read_file', { path: 'a.html' }]]).message))
            .mockResolvedValueOnce(response(turn().message));
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'w', absPath: 'C:/workspace/a.html', relPath: 'a.html', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        const onCodexUsage = vi.fn(), onReasoning = vi.fn(), onDiscardDraft = vi.fn(), onModelCall = vi.fn();
        await runLocalSkillAgentLoop({ ...base, coding: true, apiProtocol, modelName: 'gemini-3.8-flash', reasoningEffort: 'high', baseUrl: 'https://fixture.invalid', permission: 'full', callbacks: { ...base.callbacks, onCodexUsage, onReasoning, onDiscardDraft, onModelCall } });
        expect(fetch).toHaveBeenCalledTimes(4);
        expect(writeLocalSkillText).toHaveBeenCalledOnce();
        expect(readLocalSkillText).toHaveBeenCalledOnce();
        const bodies = fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
        expect(bodies[1]).toEqual(bodies[2]);
        expect(bodies[2]).toMatchObject({ model: 'gemini-3.8-flash-thinking-high', [apiProtocol === 'responses' ? 'max_output_tokens' : 'max_tokens']: 32384 });
        expect(JSON.stringify(bodies[2])).not.toContain('准备继续');
        expect(onDiscardDraft).toHaveBeenCalledOnce();
        expect(onModelCall).toHaveBeenCalledWith(expect.objectContaining({ failed: true, errorCode: 'EMPTY_RESPONSE', errorPhase: 'stream', retry: 1, outputTokens: 200 }));
        expect(onCodexUsage).toHaveBeenCalledWith(expect.objectContaining({ inputTokens: 1000, outputTokens: 200 }));
        expect(onReasoning).toHaveBeenCalledWith('准备继续', expect.any(Object));
        expect(base.callbacks.onStatus).toHaveBeenCalledWith('thinking', expect.stringContaining('未返回正文或工具调用'));
    });
    it.each([true, false])('bounds completed empty-response recovery and accounts for all attempts (reasoning: %s)', async hasReasoning => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        fetch.mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: null, ...(hasReasoning ? { reasoning_content: '准备继续' } : {}) }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 200 } }), { headers: { 'Content-Type': 'application/json' } }));
        const onCodexUsage = vi.fn();
        try {
            await expect(runLocalSkillAgentLoop({ ...base, coding: true, modelName: 'gemini-3.8-flash', baseUrl: 'https://fixture.invalid', callbacks: { ...base.callbacks, onCodexUsage } })).rejects.toThrow('已自动重试 2 次');
            expect(fetch).toHaveBeenCalledTimes(3);
            expect(onCodexUsage).toHaveBeenCalledTimes(3);
            expect(writeLocalSkillText).not.toHaveBeenCalled();
        } finally { fetch.mockReset(); }
    });
    it.each([
        ['claude-opus-5-5', 'low', 'chat', 'claude-opus-5-5', 'low'],
        ['claude-opus-5-5', 'high', 'chat', 'claude-opus-5-5', 'high'],
        ['claude-opus-5-5', 'max', 'responses', 'claude-opus-5-5', 'max'],
        ['grok-4.7', 'high', undefined, 'grok-4.7', undefined],
        ['gpt-6-astra', 'low', 'chat', 'gpt-6-astra', 'low'],
        ['gpt-6-astra', 'high', 'responses', 'gpt-6-astra', 'high'],
        ['deepseek-reasoner', 'none', 'chat', 'deepseek-reasoner', undefined],
    ] as const)('keeps the configured %s route at effort %s without forced sampling', async (modelName, reasoningEffort, apiProtocol, sentModel, sentEffort) => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        fetch.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: turn().message }] }), { headers: { 'Content-Type': 'application/json' } }));
        await runLocalSkillAgentLoop({ ...base, coding: true, modelName, reasoningEffort, apiProtocol, baseUrl: modelName.startsWith('deepseek') ? 'https://api.deepseek.com' : 'https://fixture.invalid/v1' });
        const [url, init, , liveStream] = fetch.mock.calls[0];
        const payload = JSON.parse(String(init.body));
        expect(url).toContain(apiProtocol === 'responses' ? '/responses' : '/chat/completions');
        expect(payload).not.toHaveProperty('temperature');
        if (modelName === 'claude-opus-5-5') expect(payload[apiProtocol === 'responses' ? 'max_output_tokens' : 'max_tokens']).toBe(reasoningEffort === 'max' ? 64000 : 32000);
        if (!modelName.startsWith('deepseek')) expect(payload.model).toBe(sentModel);
        if (apiProtocol === 'responses') expect(payload.reasoning).toEqual({ effort: sentEffort });
        else if (modelName.startsWith('deepseek')) {
            expect(payload.thinking).toEqual({ type: 'disabled' });
            expect(payload.reasoning_effort).toBeUndefined();
        }
        else expect(payload.reasoning_effort).toBe(sentEffort);
        expect(liveStream).toBe(true);
    });

    it.each(['chat', 'responses'] as const)('shows a burst of %s deltas while the upstream is still open', async apiProtocol => {
        let stream!: ReadableStreamDefaultController<Uint8Array>;
        const response = new Response(new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } }), {
            headers: { 'Content-Type': 'text/event-stream' },
        });
        vi.mocked(fetchNativeChatOrCompatible).mockResolvedValueOnce(response);
        const draft = vi.fn();
        const run = runLocalSkillAgentLoop({ ...base, coding: true, apiProtocol, baseUrl: 'https://fixture.invalid',
            modelName: 'gpt-6-astra', callbacks: { ...base.callbacks, onTextDraft: draft } });
        const send = (data: object) => stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`));
        send(apiProtocol === 'chat' ? { choices: [{ delta: { role: 'assistant' } }] } : { type: 'response.created' });
        for (const text of ['第', '一段']) send(apiProtocol === 'chat' ? { choices: [{ delta: { content: text } }] }
            : { type: 'response.output_text.delta', delta: text });
        try {
            await vi.waitFor(() => expect(draft).toHaveBeenCalledWith('第一段'));
            expect(draft).toHaveBeenCalledWith('第');
        } finally {
            send(apiProtocol === 'chat' ? { choices: [{ delta: { content: '。' }, finish_reason: 'stop' }] }
                : { type: 'response.output_text.delta', delta: '。' });
            stream.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
            stream.close();
            expect((await run).content).toBe('第一段。');
        }
    });

    it('retries only the rejected model round and keeps a successful write checkpoint', async () => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        const response = (message: object) => new Response(JSON.stringify({ choices: [{ message }] }), { headers: { 'Content-Type': 'application/json' } });
        fetch.mockResolvedValueOnce(response(turn([['write_file', { path: 'a.html', content: '<html></html>' }]]).message))
            .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 503 }))
            .mockResolvedValueOnce(response(turn().message));
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'w', absPath: 'C:/workspace/a.html', relPath: 'a.html', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        const onCheckpoint = vi.fn(async () => {});
        await runLocalSkillAgentLoop({ ...base, coding: true, modelName: 'claude-opus-5-5', baseUrl: 'https://fixture.invalid', permission: 'full', callbacks: { ...base.callbacks, onCheckpoint } });
        expect(writeLocalSkillText).toHaveBeenCalledOnce();
        expect(fetch).toHaveBeenCalledTimes(3);
        expect(JSON.parse(String(fetch.mock.calls[2][1].body))).toEqual(JSON.parse(String(fetch.mock.calls[1][1].body)));
        expect(onCheckpoint.mock.calls.some(([messages]) => JSON.stringify(messages).includes('【执行记录 ID】'))).toBe(true);
    });

    it('refills read slots while preserving write barriers in a mixed tool round', async () => {
        const read = vi.mocked(readLocalSkillText);
        const original = await read('C:/workspace', 'src/index.ts');
        read.mockClear();
        let release!: () => void;
        const blocked = new Promise<void>(resolve => { release = resolve; });
        let thirdStarted!: () => void;
        const third = new Promise<void>(resolve => { thirdStarted = resolve; });
        const order: string[] = [];
        read.mockImplementation(async (_root, path) => {
            order.push(path);
            if (path === 'slow.ts') await blocked;
            if (path === 'third.ts') thirdStarted();
            return { ...original, relPath: path, absPath: `C:/workspace/${path}` };
        });
        vi.mocked(writeLocalSkillText).mockImplementation(async () => {
            order.push('write');
            return { undoId: 'w', absPath: 'C:/workspace/a.html', relPath: 'a.html', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' };
        });
        model.mockResolvedValueOnce(turn([
            ['read_file', { path: 'slow.ts' }], ['read_file', { path: 'fast.ts' }], ['read_file', { path: 'third.ts' }],
            ['write_file', { path: 'a.html', content: 'ok' }], ['read_file', { path: 'after.ts' }],
        ])).mockResolvedValueOnce(turn());
        const run = runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', harnessLimits: { ...DEFAULT_HARNESS_PLUGIN_CONFIG, readConcurrency: 2 } });
        try {
            await third;
            expect(order).toEqual(['slow.ts', 'fast.ts', 'third.ts']);
            expect(writeLocalSkillText).not.toHaveBeenCalled();
        } finally { release(); }
        await run;
        expect(order).toEqual(['slow.ts', 'fast.ts', 'third.ts', 'write', 'after.ts']);
    });

    it('executes a configured child through the same loop with a fresh context and inherited permissions', async () => {
        const scope = `studio-home:child-${crypto.randomUUID()}`;
        model.mockResolvedValueOnce(turn([['subagent', { task: '仅回答子任务', name: 'reader' }]]))
            .mockResolvedValueOnce({ message: { role: 'assistant', content: 'child answer' } })
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', permission: 'full', harnessScope: scope, harnessLimits: { ...DEFAULT_HARNESS_PLUGIN_CONFIG, subagentEnabled: true } });
        expect(result.toolSteps[0]).toMatchObject({ tool: 'subagent', ok: true });
        expect((await readHarnessAgents(scope)).children[0]).toMatchObject({ name: 'reader', result: 'child answer', status: 'completed' });
        expect(model.mock.calls[1][0]).toMatchObject({ permission: 'full', studioContext: { rootPath: base.rootPath } });
        expect(model.mock.calls[1][0].messages.filter(message => message.role === 'user')).toHaveLength(1);
    });
    it('actually reviews before dispatch and never executes on a malformed review', async () => {
        const reading = turn([['read_file', { path: 'src/index.ts' }]]);
        model.mockResolvedValueOnce(reading).mockResolvedValueOnce({ message: { role: 'assistant', content: 'invalid review' } }).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', harnessScope: 'studio-home:review', harnessLimits: { ...DEFAULT_HARNESS_PLUGIN_CONFIG, reviewEnabled: true } });
        expect(readLocalSkillText).not.toHaveBeenCalled();
        expect(model.mock.calls[1][0].tools).toEqual([]);
        expect(result.toolSteps[0]).toMatchObject({ tool: 'read_file', ok: false });
        expect(result.toolSteps[0].preview).toContain('自动审查');
    });
    it('preserves DeepSeek assistant reasoning for tool replay and checkpoints without displaying it as the answer', async () => {
        const response = (message: object) => new Response(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }), { headers: { 'Content-Type': 'application/json' } });
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        fetch.mockResolvedValueOnce(response({ ...turn([['read_file', { path: 'src/index.ts' }]]).message, reasoning_content: '先检查真实源码' }))
            .mockResolvedValueOnce(response({ role: 'assistant', content: '已检查源码', reasoning_content: '已完成检查' }));
        const onCheckpoint = vi.fn(async () => {});
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', modelName: 'deepseek-reasoner', baseUrl: 'https://api.deepseek.com', callbacks: { ...base.callbacks, onCheckpoint } });
        const replay = JSON.parse(String(fetch.mock.calls[1][1].body));
        expect(replay.messages).toContainEqual(expect.objectContaining({ role: 'assistant', reasoning_content: '先检查真实源码', tool_calls: expect.any(Array) }));
        expect(onCheckpoint.mock.calls.at(-1)![0]).toContainEqual(expect.objectContaining({ role: 'assistant', reasoning_content: '已完成检查', content: '已检查源码' }));
        expect(result.content).toBe('已检查源码');
        expect(result.content).not.toContain('已完成检查');
    });
    it('replays third-party Claude thinking and asks the gateway to cache the prompt prefix', async () => {
        const response = (message: object) => new Response(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }), { headers: { 'Content-Type': 'application/json' } });
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        fetch.mockResolvedValueOnce(response({
            ...turn([['read_file', { path: 'src/index.ts' }]]).message,
            reasoning_content: '先核对页面',
            reasoning_details: [{ type: 'reasoning.text', text: '先核对页面', signature: 'sig-1' }],
        })).mockResolvedValueOnce(response({ role: 'assistant', content: '已核对', reasoning_content: '完成' }));
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', preset: 'standard', modelName: 'anthropic/claude-fable-5.2', baseUrl: 'https://gateway.example/v1', callbacks: { ...base.callbacks } });
        const replay = JSON.parse(String(fetch.mock.calls[1][1].body));
        expect(replay.cache_control).toEqual({ type: 'ephemeral' });
        expect(replay.messages).toContainEqual(expect.objectContaining({
            role: 'assistant',
            reasoning_content: '先核对页面',
            reasoning_details: [expect.objectContaining({ signature: 'sig-1' })],
        }));
    });
    it('folds steering into the next model step of the same task', async () => {
        let calls = 0;
        model.mockImplementation(async request => {
            calls += 1;
            if (calls === 1) return turn([['read_file', { path: 'src/index.ts' }]]);
            const lastUser = [...request.messages].reverse().find(message => message.role === 'user');
            expect(lastUser?.content).toBe('改成两句');
            return turn();
        });
        await runLocalSkillAgentLoop({
            ...base, coding: true, permission: 'full',
            callbacks: { ...base.callbacks, drainSteering: async () => calls === 1 ? [{ role: 'user', content: '改成两句' }] : [] },
        });
        expect(calls).toBe(2);
    });
    it('reads a known source file without a directory stat, and still stats extensionless paths', async () => {
        model.mockResolvedValueOnce(turn([['read_file', { path: 'src/index.ts' }]])).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full' });
        expect(probeLocalSkillPathKind).not.toHaveBeenCalled();
        expect(readLocalSkillText).toHaveBeenCalled();
        vi.mocked(probeLocalSkillPathKind).mockClear();
        model.mockResolvedValueOnce(turn([['read_file', { path: 'Makefile' }]])).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full' });
        expect(probeLocalSkillPathKind).toHaveBeenCalledWith('C:/workspace', 'Makefile', 'full');
    });
    it('does not load nested project instructions when the active preset omits the plugin', async () => {
        const stored = new Map<string, string>();
        vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) || null, setItem: (key: string, value: string) => stored.set(key, value) });
        setSessionPluginEnabled('standard', 'agent-instructions', false);
        const nested = vi.spyOn(instructions, 'localSkillNestedInstructions');
        try {
            model.mockResolvedValueOnce(turn([['read_file', { path: 'src/index.ts' }]])).mockResolvedValueOnce(turn());
            await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard' });
            expect(nested).not.toHaveBeenCalled();
        } finally { nested.mockRestore(); }
    });
    it('asks for a real whole-list plan using the tool present in the active preset', async () => {
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', userText: '创建 HTML 动画文件' });
        const system = model.mock.calls[0][0].messages[0].content;
        expect(system).toContain('多步任务开始执行前必须调用 todo_write');
        expect(system).toContain('简单问答或单步任务不创建任务列表');
    });
    it('rejects incomplete tool arguments before approval and asks the model to repair a known failed call once', async () => {
        const broken = turn([['write_file', {}]]);
        broken.message.tool_calls[0].function.arguments = '{"path":"a.html","content":"truncated';
        model.mockResolvedValueOnce(broken)
            .mockResolvedValueOnce({ ...turn(), message: { ...turn().message, content: 'Still shaping pelican details...', reasoning_content: 'I will repair the missing parameters.' } })
            .mockResolvedValueOnce(turn([['write_file', { path: 'a.html', content: '<html></html>' }]]))
            .mockResolvedValueOnce(turn());
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'w', absPath: 'C:/workspace/a.html', relPath: 'a.html', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', permission: 'full', userText: '创建 HTML 动画文件' });
        expect(ensureAgentToolApproved).not.toHaveBeenCalled();
        expect(writeLocalSkillText).toHaveBeenCalledOnce();
        expect(result.toolSteps[0]).toMatchObject({ ok: false, preview: expect.stringContaining('JSON') });
        expect(model.mock.calls[2][0].messages).toContainEqual(expect.objectContaining({ role: 'system', content: expect.stringContaining('修正完整参数') }));
        expect(result.content).not.toContain('Still shaping');
        expect(result.outcome).toBe('partial');
    });
    it('does not reuse a tool-round progress paragraph as the final answer', async () => {
        const observing = turn([['read_file', { path: 'src/index.ts' }]]);
        observing.message.content = 'Now I am calculating the next step...';
        model.mockResolvedValueOnce(observing).mockResolvedValueOnce({ ...turn(), message: { ...turn().message, content: '', reasoning_content: '' } });
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard' });
        expect(result.content).not.toContain('Now I am');
        expect(result.content).not.toBe('已完成。');
        expect(result.outcome).toBe('partial');
    });
    it('does not request another mutation when a later call already repaired the failed tool in the same round', async () => {
        model.mockResolvedValueOnce(turn([['write_file', {}], ['write_file', { path: 'a.html', content: '<html></html>' }]]))
            .mockResolvedValueOnce(turn());
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'w', absPath: 'C:/workspace/a.html', relPath: 'a.html', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', permission: 'full' });
        expect(writeLocalSkillText).toHaveBeenCalledOnce();
        expect(model).toHaveBeenCalledTimes(2);
        expect(result.toolSteps.map(step => step.ok)).toEqual([false, true]);
    });
    it('cannot borrow a successful read receipt to complete an artifact after a write parameter failure', async () => {
        const onTaskResult = vi.fn();
        model.mockResolvedValueOnce(turn([['read_file', { path: 'src/index.ts' }]]))
            .mockResolvedValueOnce(turn([['write_file', {}]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'completed', kind: 'answer', summary: 'HTML 已完成', evidence: ['0-tool-0'] }]]))
            .mockResolvedValueOnce(turn())
            .mockResolvedValueOnce(turn([['task_result', { status: 'partial', kind: 'answer', summary: '写入未执行', evidence: ['0-tool-0'], remaining: ['HTML 未创建'] }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', permission: 'full', userText: '创建 HTML 文件', callbacks: { ...base.callbacks, onTaskResult } });
        expect(writeLocalSkillText).not.toHaveBeenCalled();
        expect(result.toolSteps[2]).toMatchObject({ ok: false, preview: expect.stringContaining('未修正的工具参数错误') });
        expect(onTaskResult).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
        expect(result.outcome).toBe('partial');
        expect(model.mock.calls[4][0].messages).toContainEqual(expect.objectContaining({ role: 'system', content: expect.stringContaining('修正完整参数') }));
    });
    it('recalls Atelier personal memories in Harness without reading host Codex memories', async () => {
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, userText: '创建一个 HTML' });
        expect(retrieveProjectMemories).toHaveBeenCalledWith(expect.objectContaining({ query: '创建一个 HTML', relevantOnly: true }));
        expect(buildProjectMemoryPromptParts).toHaveBeenCalled();
        const request = model.mock.calls[0][0];
        expect(request.messages[0].content).toContain('旧任务记忆');
        expect(request.tools.map(tool => tool.function.name)).toContain('report_memory_usage');
        expect(request.messages[0].content).toContain('不要主动读取宿主 Codex');
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base });
        expect(buildProjectMemoryPromptParts).toHaveBeenCalledTimes(2);
    });
    it('corrects a false read-only claim once without replaying rejected operations', async () => {
        const denied = turn(); denied.message.content = '当前只读，无法写入';
        model.mockResolvedValueOnce(denied).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', userText: '创建HTML' });
        expect(model).toHaveBeenCalledTimes(2);
        expect(model.mock.calls[1][0].messages).toContainEqual(expect.objectContaining({ role: 'system', content: expect.stringContaining('尚未发生实际工具拒绝') }));
        model.mockClear();
        vi.mocked(ensureAgentToolApproved).mockResolvedValue(false);
        model.mockResolvedValueOnce(turn([['run_command', { command: 'echo test' }]])).mockResolvedValueOnce(denied);
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'ask' });
        expect(model).toHaveBeenCalledTimes(2);
        expect(runLocalSkillCommand).not.toHaveBeenCalled();
    });
    it('does not label advice or a failed command as a completed task', async () => {
        model.mockResolvedValueOnce(turn());
        expect((await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', userText: '创建一个HTML文件' })).outcome).toBe('answered');
        model.mockResolvedValueOnce(turn([['run_command', { command: 'npm test' }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'completed', kind: 'execution', summary: 'done', evidence: ['0-tool-0'] }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full' });
        expect(result.outcome).toBe('partial');
        expect(result.toolSteps[1].ok).toBe(false);
    });
    it('requires writing and a later successful verification before completing an artifact', async () => {
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'written', absPath: 'C:/workspace/a.html', relPath: 'a.html', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        model.mockResolvedValueOnce(turn([['write_file', { path: 'a.html', content: '<html></html>' }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'completed', kind: 'artifact', summary: 'created', evidence: ['0-tool-0'] }]]))
            .mockResolvedValueOnce(turn([['read_file', { path: 'a.html' }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'completed', kind: 'artifact', summary: 'verified', evidence: ['0-tool-0', '2-tool-0'] }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full' });
        expect(result.toolSteps[1].ok).toBe(false);
        expect(result.toolSteps[3].ok).toBe(true);
        expect(result.outcome).toBe('completed');
        expect(ensureAgentToolApproved).not.toHaveBeenCalled();
    });

    it.each([true, false])('uses the latest real artifact read when the model omits its record ID (explicit paths: %s)', async explicitPaths => {
        const path = 'outputs/幻兽岛/幻兽岛.html';
        vi.mocked(readLocalSkillText).mockImplementation(async (_root, relPath) => {
            if (relPath !== path) throw new Error('file not found');
            return { content: '<html></html>', absPath: `C:/workspace/${path}`, relPath: path, truncated: false, lineCount: 1, byteLength: 13 };
        });
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'w', absPath: `C:/workspace/${path}`, relPath: path, added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        const onTaskResult = vi.fn();
        model.mockResolvedValueOnce(turn([['write_file', { path, content: '<html></html>' }]]))
            .mockResolvedValueOnce(turn([['read_file', { path }]]))
            .mockResolvedValueOnce(turn([['read_file', { path }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'completed', kind: 'artifact', summary: '已保存并回读', evidence: ['0-tool-0', '1-tool-0'], ...(explicitPaths ? { artifacts: [path] } : {}) }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', callbacks: { ...base.callbacks, onTaskResult } });
        expect(result.toolSteps[3]).toMatchObject({ ok: true });
        expect(result.outcome).toBe('completed');
        expect(onTaskResult).toHaveBeenLastCalledWith(expect.objectContaining({ artifacts: [path], evidence: ['0-tool-0', '1-tool-0', '2-tool-0'] }));
    });

    it('requires a new read after a command and recovers without rewriting the artifact', async () => {
        const path = 'outputs/幻兽岛/幻兽岛.html';
        vi.mocked(runLocalSkillCommand).mockResolvedValue({ ok: true, code: 0, stdout: '1234', stderr: '', durationMs: 10, timedOut: false, cancelled: false });
        const report = { status: 'completed', kind: 'artifact', summary: '已核实', evidence: ['0-tool-0', '1-tool-0'], artifacts: [path] };
        model.mockResolvedValueOnce(turn([['run_command', { command: 'python build.py' }]]))
            .mockResolvedValueOnce(turn([['read_file', { path }]]))
            .mockResolvedValueOnce(turn([['run_command', { command: 'Get-Item sprites.js | Select-Object Length' }]]))
            .mockResolvedValueOnce(turn([['task_result', report]]))
            .mockResolvedValueOnce(turn([['read_file', { path }]]))
            .mockResolvedValueOnce(turn([['task_result', report]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full' });
        expect(result.toolSteps[3]).toMatchObject({ ok: false, preview: expect.stringContaining('最后一次修改或 run_command 后') });
        expect(result.toolSteps[5].ok).toBe(true);
        expect(result.outcome).toBe('completed');
        expect(writeLocalSkillText).not.toHaveBeenCalled();
        expect(runLocalSkillCommand).toHaveBeenCalledTimes(2);
    });

    it('retains raw tool results and supplies an archive reference without replaying the command', async () => {
        model.mockResolvedValueOnce(turn([['run_command', { command: 'npm test' }]])).mockResolvedValueOnce(turn());
        const onToolResult = vi.fn(async () => 'assistant/0-tool-0');
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', callbacks: { ...base.callbacks, onToolResult } });
        expect(onToolResult).toHaveBeenCalledWith('0-tool-0', expect.stringContaining('test failed'));
        expect(model.mock.calls[1][0].messages).toContainEqual(expect.objectContaining({ role: 'tool', content: expect.stringContaining('【完整工具结果记录】assistant/0-tool-0') }));
        expect(runLocalSkillCommand).toHaveBeenCalledOnce();
    });
    it('delivers a verified office artifact and retains unfinished work without claiming completion', async () => {
        vi.mocked(runLocalSkillCommand).mockResolvedValue({ ok: true, code: 0, stdout: 'saved', stderr: '', durationMs: 10, timedOut: false, cancelled: false });
        const onTaskResult = vi.fn();
        const report = { status: 'partial', kind: 'artifact', summary: '已生成汇报', evidence: ['0-tool-0', '1-tool-0'], artifacts: ['outputs/汇报.docx'], remaining: ['未检查打印排版'] };
        model.mockResolvedValueOnce(turn([['run_command', { command: 'python build_report.py' }]]))
            .mockResolvedValueOnce(turn([['read_file', { path: 'outputs/汇报.docx' }]]))
            .mockResolvedValueOnce(turn([['task_result', { ...report, status: 'completed' }]]))
            .mockResolvedValueOnce(turn([['task_result', report]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', callbacks: { ...base.callbacks, onTaskResult } });
        expect(result.toolSteps[2].ok).toBe(false);
        expect(result.toolSteps[3].ok).toBe(true);
        expect(result.outcome).toBe('partial');
        expect(onTaskResult).toHaveBeenLastCalledWith(report);
    });
    it.each(['outputs/unread.docx', '../outside.docx', 'C:/elsewhere/report.docx'])('rejects an unverified or out-of-workspace artifact: %s', async path => {
        const onTaskResult = vi.fn();
        model.mockResolvedValueOnce(turn([['read_file', { path: 'outputs/source.docx' }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'partial', kind: 'artifact', summary: 'report', evidence: ['0-tool-0'], artifacts: [path] }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', callbacks: { ...base.callbacks, onTaskResult } });
        expect(result.toolSteps[1].ok).toBe(false);
        expect(onTaskResult).toHaveBeenLastCalledWith(undefined);
    });
    it('invalidates delivery evidence when the file is changed again', async () => {
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'w', absPath: 'C:/workspace/a.md', relPath: 'a.md', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        const onTaskResult = vi.fn();
        const report = { status: 'completed', kind: 'artifact', summary: '已生成', evidence: ['0-tool-0', '1-tool-0'], artifacts: ['a.md'] };
        model.mockResolvedValueOnce(turn([['write_file', { path: 'a.md', content: 'first' }]]))
            .mockResolvedValueOnce(turn([['read_file', { path: 'a.md' }]]))
            .mockResolvedValueOnce(turn([['task_result', report]]))
            .mockResolvedValueOnce(turn([['write_file', { path: 'a.md', content: 'changed' }]]))
            .mockResolvedValueOnce(turn([['task_result', report]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', callbacks: { ...base.callbacks, onTaskResult } });
        expect(result.toolSteps[2].ok).toBe(true);
        expect(result.toolSteps[4].ok).toBe(false);
        expect(result.outcome).toBe('partial');
        expect(onTaskResult).toHaveBeenLastCalledWith(undefined);
    });
    it('does not start a file mutation when the pre-effect checkpoint cannot be saved', async () => {
        model.mockResolvedValueOnce(turn([['write_file', { path: 'a.ts', content: 'new' }]]));
        await expect(runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', callbacks: { ...base.callbacks, onCheckpoint: async () => { throw new Error('storage unavailable'); } } })).rejects.toThrow('storage unavailable');
        expect(writeLocalSkillText).not.toHaveBeenCalled();
    });
    it('reports step exhaustion as incomplete and checkpoints actual tool results', async () => {
        model.mockResolvedValue(turn([['glob', { pattern: '*.ts' }]]));
        const onCheckpoint = vi.fn(async () => {});
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', preset: 'standard',
            harnessLimits: { ...DEFAULT_HARNESS_PLUGIN_CONFIG, maxRounds: 3 }, callbacks: { ...base.callbacks, onCheckpoint } });
        expect(result.outcome).toBe('limit');
        expect(result.content).toContain('尚未确认完成');
        expect(model).toHaveBeenCalledTimes(3);
        expect(onCheckpoint).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ role: 'tool', content: expect.stringContaining('src/index.ts') })]));
        model.mockReset();
    });
    it('answers a capability question without forcing tools or claiming to inspect files', async () => {
        model.mockResolvedValueOnce(turn());
        const onMindTrace = vi.fn();
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, userText: '你有什么能力目前', callbacks: { ...base.callbacks, onMindTrace } });
        expect(model).toHaveBeenCalledOnce();
        expect(model.mock.calls[0][0].toolChoice).toBe('auto');
        expect(model.mock.calls[0][0].messages[0].content).toContain('不要为这些问题列目录、搜索、读文件或运行命令');
        expect(result.toolSteps).toEqual([]);
        expect(readLocalSkillText).not.toHaveBeenCalled();
        expect(runLocalSkillCommand).not.toHaveBeenCalled();
        expect(base.callbacks.onStatus).not.toHaveBeenCalledWith('thinking', expect.stringContaining('读取'));
        expect(onMindTrace).not.toHaveBeenCalledWith(expect.objectContaining({ label: '规划本地文件工作' }));
    });
    it('stops offering an unavailable native executor instead of retrying shell variants', async () => {
        vi.mocked(runLocalSkillCommand).mockRejectedValue(Object.assign(new Error('desktop command unavailable'), { name: 'LocalSkillCommandUnavailableError' }));
        model.mockResolvedValueOnce(turn([['run_command', { command: 'npm test' }]]))
            .mockResolvedValueOnce(turn([['run_command', { command: 'powershell npm test' }]]))
            .mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full' });
        expect(runLocalSkillCommand).toHaveBeenCalledOnce();
        expect(model.mock.calls[1][0].tools.map(t => t.function.name)).not.toContain('run_command');
    });
    it('links a streamed draft and completed write while retaining chronological prose', async () => {
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'written', absPath: 'C:/workspace/a.ts', relPath: 'a.ts', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        const response = turn([['write_file', { path: 'a.ts', content: 'const a = 1;' }]]);
        response.message.content = '开始写代码';
        const onCodeDraft = vi.fn(), onMindTrace = vi.fn(), onFileEdit = vi.fn();
        model.mockImplementationOnce(async args => {
            args.onStreamDelta?.({ content: response.message.content, reasoning: '', toolCallCount: 1, toolCalls: response.message.tool_calls });
            expect(onCodeDraft).toHaveBeenCalledWith(expect.objectContaining({ id: '0-tool-0', content: 'const a = 1;' }));
            expect(writeLocalSkillText).not.toHaveBeenCalled();
            return response;
        }).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', callbacks: { ...base.callbacks, onCodeDraft, onMindTrace, onFileEdit } });
        expect(result.edits[0]?.toolCallId).toBe('0-tool-0');
        expect(onFileEdit).toHaveBeenCalledWith(expect.objectContaining({ toolCallId: '0-tool-0' }));
        expect(onMindTrace).toHaveBeenCalledWith(expect.objectContaining({ id: 'text-round-0', kind: 'thought', preview: '开始写代码', status: 'done' }));
    });
    it('offers the developer command only in the home profile and rejects invented canvas calls', async () => {
        model.mockResolvedValueOnce(turn([['run_command', { command: 'echo test' }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, permission: 'full' });
        expect(model.mock.calls[0][0].tools.some(t => t.function.name === 'run_command')).toBe(false);
        expect(runLocalSkillCommand).not.toHaveBeenCalled();
        expect(result.toolSteps[0].ok).toBe(false);
    });
    it.each(['ask', 'assist'] as const)('requires approval for an unsandboxed shell in %s mode', async permission => {
        vi.mocked(ensureAgentToolApproved).mockResolvedValue(false);
        model.mockResolvedValueOnce(turn([['run_command', { command: 'npm test' }]])).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, permission });
        expect(ensureAgentToolApproved).toHaveBeenCalledOnce();
        expect(runLocalSkillCommand).not.toHaveBeenCalled();
    });
    it('honors home full access and returns a failed test to the model and timeline', async () => {
        model.mockResolvedValueOnce(turn([['run_command', { command: 'npm test' }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full' });
        expect(ensureAgentToolApproved).not.toHaveBeenCalled();
        expect(runLocalSkillCommand).toHaveBeenCalledWith('C:/workspace', 'npm test', 'C:/workspace', 120000, undefined, expect.any(Function));
        expect(result.toolSteps[0]).toMatchObject({ ok: false, meta: 'exit 7 · 10ms', preview: 'test failed' });
        expect(model.mock.calls[0][0].tools.map(t => t.function.name)).toContain('run_command');
        expect(model.mock.calls[0][0].tools.map(t => t.function.name)).not.toContain('execute_canvas_action');
        expect(model.mock.calls[1][0].messages).toContainEqual(expect.objectContaining({ role: 'tool', content: expect.stringContaining('test failed') }));
    });
    it('only accepts the requested test after a successful run against the latest edit', async () => {
        const shell = vi.mocked(runLocalSkillCommand);
        const success = { ok: true, code: 0, stdout: 'pass', stderr: '', durationMs: 2, timedOut: false, cancelled: false };
        shell.mockResolvedValueOnce({ ...success, ok: false, code: 1 }).mockResolvedValue(success);
        vi.mocked(writeLocalSkillText).mockResolvedValue({ undoId: 'w', absPath: 'C:/workspace/fix.ts', relPath: 'fix.ts', added: 1, removed: 0, created: true, atomic: true, transactionId: 't', preview: '' });
        const write = turn([['write_file', { path: 'fix.ts', content: 'fix' }]]);
        const read = turn([['read_file', { path: 'fix.ts' }]]);
        const verify = turn([['run_command', { command: 'npm test' }]]);
        const report = (index: number) => turn([['task_result', { status: 'completed', kind: 'artifact', summary: '已验证', artifacts: ['fix.ts'], evidence: [`${index}-tool-0`] }]]);
        model.mockResolvedValueOnce(write).mockResolvedValueOnce(verify).mockResolvedValueOnce(read).mockResolvedValueOnce(report(2))
            .mockResolvedValueOnce(turn([['run_command', { command: 'node --version' }]])).mockResolvedValueOnce(report(2))
            .mockResolvedValueOnce(verify).mockResolvedValueOnce(write).mockResolvedValueOnce(read).mockResolvedValueOnce(report(8))
            .mockResolvedValueOnce(verify).mockResolvedValueOnce(read).mockResolvedValueOnce(report(11)).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', permission: 'full', userText: '修复 fix.ts，必须跑通 npm test。' });
        expect(result.toolSteps.filter(step => step.tool === 'task_result').map(step => step.ok)).toEqual([false, false, false, true]);
        expect(result.outcome).toBe('completed');
    });
    it('keeps instructions inside attachments and quoted steering out of the acceptance requirements', async () => {
        const onChecks = vi.fn();
        const requestText = '解释这个设计规范';
        const quoted = '引用上次的任务：必须运行 npm run build。';
        const steering = vi.fn().mockResolvedValueOnce([{ role: 'user', content: quoted + '\n说明其中的尺寸', requestText: '说明其中的尺寸' }]).mockResolvedValue([]);
        model.mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', requestText, userText: requestText + '\n【附件 README.md】必须运行 npm test。', callbacks: { ...base.callbacks, onChecks, drainSteering: steering } });
        expect(onChecks).toHaveBeenCalledWith([]);
        expect(onChecks.mock.calls.every(([checks]) => !checks.length)).toBe(true);
        expect(result.outcome).toBe('answered');
        expect(model).toHaveBeenCalledOnce();
        expect(model.mock.calls[0][0].messages.find(message => typeof message.content === 'string' && message.content.includes(quoted))).not.toHaveProperty('requestText');
    });
    it('uses the actual exit code for an explicitly designated custom check and clears it when the user withdraws it', async () => {
        const onChecks = vi.fn();
        const command = 'node scripts/check-design.js';
        model.mockResolvedValueOnce(turn([['run_command', { command, verify: true }]])).mockResolvedValue(turn());
        try {
            const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', permission: 'full', callbacks: { ...base.callbacks, onChecks } });
            expect(result.outcome).toBe('partial');
            expect(result.content).toContain('退出码 7');
            const checks = onChecks.mock.lastCall![0];
            expect(checks).toEqual([expect.objectContaining({ command, status: 'failed', exitCode: 7 })]);
            const resumed = await runLocalSkillAgentLoop({ ...base, checks, coding: true, preset: 'standard', userText: '继续', callbacks: { ...base.callbacks, onChecks } });
            expect(resumed.content).toContain('退出码 7');
            const next = await runLocalSkillAgentLoop({ ...base, checks, coding: true, preset: 'standard', userText: `继续，跳过 \`${command}\`。`, callbacks: { ...base.callbacks, onChecks } });
            expect(onChecks).toHaveBeenLastCalledWith([]);
            expect(next.outcome).toBe('answered');
        } finally { model.mockReset(); }
    });
    it('delivers the next page of a file in the ordinary local-skill conversation', async () => {
        const pages = ['起始规范', '结束规范'];
        vi.mocked(readLocalSkillText).mockImplementation(async (_root, path, options) => ({
            relPath: path, absPath: 'C:/workspace/' + path, content: pages[options?.offset || 0], lineCount: 2, byteLength: 9,
            truncated: true, nextOffset: options?.offset ? undefined : 1,
        }));
        model.mockResolvedValueOnce(turn([['read_file', { path: 'design.md', offset: 0, limit: 1 }]]))
            .mockResolvedValueOnce(turn([['read_file', { path: 'design.md', offset: 1, limit: 1 }]]))
            .mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, userText: '阅读 design.md', permission: 'full' });
        const results = model.mock.calls[2][0].messages.filter(message => message.role === 'tool');
        expect(results).toHaveLength(2);
        expect(results[0].content).toContain('"nextOffset":1');
        expect(results[1].content).toContain(pages[1]);
    });
    it('permits repeated reads, instruction reads and more than four searches for code work', async () => {
        model.mockResolvedValueOnce(turn([
            ['read_file', { path: 'AGENTS.md' }], ['read_file', { path: 'src/index.ts', offset: 0, limit: 2 }], ['read_file', { path: 'src/index.ts', offset: 2, limit: 2 }],
            ...Array.from({ length: 5 }, () => ['glob', { pattern: '**/*.ts' }] as [string, object]),
        ])).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full' });
        const requested = vi.mocked(readLocalSkillText).mock.calls.filter(call => ['AGENTS.md', 'src/index.ts'].includes(call[1]));
        expect(requested).toHaveLength(3);
        expect(requested.filter(call => call[1] === 'src/index.ts').map(call => call[2]?.offset)).toEqual([0, 2]);
        expect(globLocalSkillFiles).toHaveBeenCalledTimes(5);
    });
    it('switches the home conversation to a session preset', async () => {
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'minimal', userText: '改这个函数' });
        const request = model.mock.calls.at(-1)![0];
        expect(request.tools.map((item) => item.function.name).sort()).toEqual(['edit_file', 'read_file', 'report_memory_usage', 'run_command', 'write_file']);
        expect(request.messages[0].content).toContain('极简模式');
        expect(request.messages[0].content).not.toContain('run_code');
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'ptc', userText: '统计这些文件' });
        const ptc = model.mock.calls.at(-1)![0];
        expect(ptc.tools.map((item) => item.function.name)).toEqual(expect.arrayContaining(['grep', 'run_command', 'run_code']));
        expect(ptc.messages[0].content).toContain('PTC 模式');
    });
});


describe('ported Harness tool lifecycle', () => {
    it('waits for real user answers and accepts valid task replacement only', async () => {
        let answer!: (value: Array<{ id: string; selected: string[] }>) => void;
        const onQuestions = vi.fn(() => new Promise<Array<{ id: string; selected: string[] }>>(resolve => { answer = resolve; }));
        const onPlan = vi.fn();
        model.mockResolvedValueOnce(turn([['todo_write', { todos: [{ content: '读取', status: 'in_progress' }] }], ['ask_user_question', { questions: [{ id: 'format', question: '什么格式？', options: [{ label: 'HTML' }] }] }]]))
            .mockResolvedValueOnce(turn([['todo_write', { todos: [{ content: '重复', status: 'pending' }, { content: '重复', status: 'completed' }] }]]))
            .mockResolvedValueOnce(turn());
        const promise = runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', callbacks: { ...base.callbacks, onPlan, onUserQuestions: onQuestions } });
        await vi.waitFor(() => expect(onQuestions).toHaveBeenCalledOnce());
        expect(model).toHaveBeenCalledOnce();
        expect(onPlan).toHaveBeenCalledWith([{ text: '读取', status: 'running' }]);
        answer([{ id: 'format', selected: ['HTML'] }]);
        const result = await promise;
        expect(onPlan).toHaveBeenCalledOnce();
        expect(result.toolSteps.find(step => step.tool === 'todo_write' && !step.ok)).toBeDefined();
        expect(model.mock.calls[1][0].messages).toContainEqual(expect.objectContaining({ role: 'tool', content: expect.stringContaining('HTML') }));
    });
    it('routes PTC child calls through approval, receipts, archives and valid outer checkpoints', async () => {
        const code = vi.mocked(runSessionCode);
        const onToolResult = vi.fn(async () => 'archive');
        const onCheckpoint = vi.fn(async () => {});
        let receipt: unknown;
        code.mockImplementationOnce(async (_root, _code, _signal, handlers) => {
            receipt = await handlers!.read_file({ path: 'src/index.ts' });
            return { result: receipt, logs: [] };
        });
        model.mockResolvedValueOnce(turn([['run_code', { code: 'read' }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'ptc', callbacks: { ...base.callbacks, onToolResult, onCheckpoint } });
        expect(receipt).toMatchObject({ execution_id: expect.stringContaining('-ptc-'), result: expect.objectContaining({ content: expect.stringContaining('const value') }) });
        expect(result.toolSteps.map(step => step.tool)).toEqual(['read_file', 'run_code']);
        expect(onToolResult).toHaveBeenCalledTimes(2);
        const checkpoint = onCheckpoint.mock.calls.at(-1)![0] as Array<{ role: string; tool_call_id?: string }>;
        expect(checkpoint.filter(message => message.role === 'tool').map(message => message.tool_call_id)).toEqual(['tool-0']);
        vi.mocked(ensureAgentToolApproved).mockResolvedValueOnce(false);
        code.mockImplementationOnce(async (_root, _code, _signal, handlers) => ({ result: await handlers!.run_command({ command: 'npm test' }), logs: [] }));
        model.mockResolvedValueOnce(turn([['run_code', { code: 'command' }]])).mockResolvedValueOnce(turn());
        const denied = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'ptc', permission: 'ask' });
        expect(ensureAgentToolApproved).toHaveBeenCalledOnce();
        expect(runLocalSkillCommand).not.toHaveBeenCalled();
        expect(denied.toolSteps.find(step => step.tool === 'run_command')?.ok).toBe(false);
    });
    it('records each model call and the first actual stream event', async () => {
        let clock = 1000;
        const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
        const onModelCall = vi.fn();
        try {
            model.mockImplementationOnce(async args => {
                clock = 1200;
                args.onStreamDelta?.({ content: '答', reasoning: '', toolCallCount: 0, toolCalls: [] });
                clock = 2000;
                return { ...turn(), message: { ...turn().message, codexUsage: { inputTokens: 100, outputTokens: 20, cachedInputTokens: 60 } } };
            });
            await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', callbacks: { ...base.callbacks, onModelCall } });
            expect(onModelCall).toHaveBeenLastCalledWith(expect.objectContaining({ startedAt: 1000, firstTokenAt: 1200, endedAt: 2000, outputTokens: 20 }));
        } finally { now.mockRestore(); }
    });
});


it('retains pending todos across turns and cannot claim completion before replacing them', async () => {
    const onTaskResult = vi.fn();
    model.mockResolvedValueOnce(turn([['read_file', { path: 'src/index.ts' }]]))
        .mockResolvedValueOnce(turn([['task_result', { status: 'completed', kind: 'answer', summary: '完成', evidence: ['0-tool-0'] }]]))
        .mockResolvedValueOnce(turn());
    const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', plan: [{ text: '验证', status: 'pending' }], callbacks: { ...base.callbacks, onTaskResult } });
    expect(result.toolSteps[1].ok).toBe(false);
    expect(model.mock.calls[0][0].messages[0].content).toContain('当前持久任务列表');
    expect(onTaskResult).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
});

describe('homepage harness execution limits', () => {
    it('stops at the configured model-call limit', async () => {
        model.mockResolvedValue(turn([['read_file', { path: 'src/index.ts' }]]) as never);
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', harnessScope: 'studio-home:test', harnessLimits: { maxRounds: 1, commandTimeoutMs: 5000, commandOutputChars: 1000, readConcurrency: 1 } });
        expect(model).toHaveBeenCalledTimes(1);
        expect(result.outcome).toBe('limit');
    });
    it('caps command timeout and model-facing output while retaining the original result', async () => {
        const stdout = 'a'.repeat(5000);
        vi.mocked(runLocalSkillCommand).mockResolvedValue({ ok: true, code: 0, stdout, stderr: '', durationMs: 10, timedOut: false, cancelled: false });
        model.mockResolvedValueOnce(turn([['run_command', { command: 'Write-Output test', timeout_ms: 600000 }]]) as never).mockResolvedValue(turn() as never);
        const archive = vi.fn(async (_id: string, _content: string) => undefined);
        await runLocalSkillAgentLoop({ ...base, coding: true, permission: 'full', preset: 'standard', harnessScope: 'studio-home:test', harnessLimits: { maxRounds: 2, commandTimeoutMs: 5000, commandOutputChars: 1000, readConcurrency: 1 }, callbacks: { ...base.callbacks, onToolResult: archive } });
        expect(vi.mocked(runLocalSkillCommand).mock.calls[0][3]).toBe(5000);
        expect(JSON.parse(archive.mock.calls[0][1]).stdout).toBe(stdout);
        const step = base.callbacks.onToolStep.mock.calls.find(([value]) => value.tool === 'run_command' && value.status === 'done')?.[0];
        expect(step?.preview?.length).toBeLessThanOrEqual(1000);
        const message = model.mock.calls[1][0].messages.find((value: { role: string }) => value.role === 'tool');
        expect(String(message?.content).length).toBeLessThan(1500);
    });
});

it('publishes an authoritative public reasoning snapshot before closing the real model call', async () => {
    vi.mocked(fetchNativeChatOrCompatible).mockResolvedValueOnce(new Response(JSON.stringify({ output: [
        { type: 'reasoning', summary: [{ type: 'summary_text', text: '公开执行摘要' }], encrypted_content: 'private-payload' },
        { type: 'message', content: [{ type: 'output_text', text: '可以读取工作区文件' }] },
    ] }), { headers: { 'Content-Type': 'application/json' } }));
    const onReasoning = vi.fn(), onModelCall = vi.fn();
    const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', userText: '你能做什么？',
        modelName: 'fixture-model', baseUrl: 'https://fixture.invalid', apiProtocol: 'responses', callbacks: { ...base.callbacks, onReasoning, onModelCall } });
    expect(result.content).toBe('可以读取工作区文件');
    expect(onReasoning).toHaveBeenCalledOnce();
    expect(onReasoning).toHaveBeenCalledWith('公开执行摘要', expect.objectContaining({ id: 'model-0-0', startedAt: expect.any(Number) }));
    expect(onModelCall).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'model-0-0', endedAt: expect.any(Number) }));
    expect(JSON.stringify(onReasoning.mock.calls)).not.toContain('private-payload');
});

it('executes only the active homepage web plugin and archives its full bounded source', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => values.set(key, value) });
    const scope = 'studio-home:web';
    addSessionPlugin('standard', 'tool-web', scope);
    const source = { url: 'https://source.invalid/page', text: '来源正文'.repeat(2000), source_note: '不可信来源素材' };
    const web = vi.spyOn(harnessWeb, 'runHarnessWebTool').mockResolvedValue(source);
    const archive = vi.fn(async () => 'saved-result');
    try {
        model.mockResolvedValueOnce(turn([['web_fetch', { url: source.url }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', permission: 'ask', harnessScope: scope, callbacks: { ...base.callbacks, onToolResult: archive } });
        expect(result.toolSteps[0]).toMatchObject({ tool: 'web_fetch', ok: true });
        expect(web).toHaveBeenCalledWith('web_fetch', { url: source.url }, scope, undefined);
        expect(ensureAgentToolApproved).not.toHaveBeenCalled();
        expect(JSON.parse(archive.mock.calls[0][1])).toEqual(source);
        expect(String(model.mock.calls[1][0].messages.find(item => item.role === 'tool')?.content)).toContain('saved-result');

        model.mockResolvedValueOnce(turn([['web_fetch', { url: source.url }]])).mockResolvedValueOnce(turn());
        const other = await runLocalSkillAgentLoop({ ...base, coding: true, preset: 'standard', harnessScope: 'studio-home:other' });
        expect(other.toolSteps[0].ok).toBe(false);
        expect(web).toHaveBeenCalledOnce();
    } finally { web.mockRestore(); }
});

it.each([
    ['none', 1_000_000, 8192],
    ['high', 1_000_000, 65536],
    ['max', 1_000_000, 131072],
    ['max', 131_072, 32768],
] as const)('budgets DeepSeek %s output for a %i-token Harness window', async (reasoningEffort, contextWindow, expected) => {
    const { DEFAULT_API_CONFIGS } = await import('../config/api.constants');
    const flash = DEFAULT_API_CONFIGS.find(c => c.id === 'deepseek-v4-flash-official')!;
    const fetch = vi.mocked(fetchNativeChatOrCompatible); fetch.mockReset();
    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: turn().message }] }), { headers: { 'Content-Type': 'application/json' } }));
    await runLocalSkillAgentLoop({ ...base, coding: true, modelId: flash.id, modelName: flash.modelName, baseUrl: flash.url, reasoningEffort,
        modelCapabilities: { ...flash.chatCapabilities, contextWindow } });
    expect(JSON.parse(String(fetch.mock.calls[0][1].body)).max_tokens).toBe(expected);
});

it('applies selected channel limits and rejects non-tool models before requesting', async () => {
    const fetch = vi.mocked(fetchNativeChatOrCompatible); fetch.mockReset();
    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: turn().message }] }), { headers: { 'Content-Type': 'application/json' } }));
    await runLocalSkillAgentLoop({ ...base, coding: true, baseUrl: 'https://fixture.invalid', modelName: 'claude-opus-5-5', modelCapabilities: { contextWindow: 128000, maxOutputTokens: 12000 } });
    expect(JSON.parse(String(fetch.mock.calls[0][1].body)).max_tokens).toBe(12000);
    fetch.mockClear();
    await expect(runLocalSkillAgentLoop({ ...base, coding: true, modelCapabilities: { tools: false } })).rejects.toThrow('不支持工具调用');
    expect(fetch).not.toHaveBeenCalled();
});
