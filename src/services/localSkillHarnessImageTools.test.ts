import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./codexAgentCompletion', () => ({ completeCodexAgentTurn: vi.fn() }));
vi.mock('../stores/agentRuntimeApprovalStore', async original => ({ ...await original<typeof import('../stores/agentRuntimeApprovalStore')>(), ensureAgentToolApproved: vi.fn(async () => true) }));
vi.mock('../utils/localSkillSessionDb', () => { const rows = new Map<string, unknown>(); return { readLocalSkillRecord: async (key: string) => rows.get(key), writeLocalSkillRecord: async (key: string, value: unknown) => { rows.set(key, structuredClone(value)); } }; });
vi.mock('../utils/studioHarnessSchedules', async original => ({ ...await original<typeof import('../utils/studioHarnessSchedules')>(), runHarnessScheduleTool: vi.fn(async () => ({ id: 'scheduled' })) }));
vi.mock('../features/apiAccess/nativeChatTransport', () => ({ fetchNativeChatOrCompatible: vi.fn() }));
vi.mock('../utils/agentAliyunOssMedia', async original => ({ ...await original<typeof import('../utils/agentAliyunOssMedia')>(), resolveAgentImageUrlForApi: vi.fn(async source => source) }));
vi.mock('../stores/projectMemoryStore', () => ({ ensureProjectMemoryHydrated: async () => {}, retrieveProjectMemories: vi.fn(() => []), buildProjectMemoryPromptParts: vi.fn(() => ({ standing: '', related: '', usageHint: '' })), recordProjectMemoryUsage: vi.fn(), getProjectMemoryState: vi.fn(() => ({enabled:true,sessionDisabled:{},items:[],usageRecords:[]})) }));
vi.mock('../utils/localSkillContext', async original => ({ ...await original<typeof import('../utils/localSkillContext')>(), loadLocalSkillWorkspacePromptParts: async () => ({ stable: '', dynamic: '' }) }));
vi.mock('../utils/localSkillWorkspace', async original => ({ ...await original<typeof import('../utils/localSkillWorkspace')>(), findLocalSkillInstructionFile: async () => null, readLocalSkillText: vi.fn() }));
vi.mock('../app/studioShell/studioHarnessImages', async original => ({ ...await original<typeof import('../app/studioShell/studioHarnessImages')>(), submitHarnessImages: vi.fn(), harnessImageStatus: vi.fn(() => ({ status: 'pending' })) }));
vi.mock('../app/studioShell/studioBotAudio', async original => ({ ...await original<typeof import('../app/studioShell/studioBotAudio')>(), submitBotAudio: vi.fn() }));
vi.mock('../app/studioShell/studioHarnessToolbox', async original => ({ ...await original<typeof import('../app/studioShell/studioHarnessToolbox')>(), submitHarnessToolbox: vi.fn() }));
import { completeCodexAgentTurn } from './codexAgentCompletion';
import { fetchNativeChatOrCompatible } from '../features/apiAccess/nativeChatTransport';
import { runLocalSkillAgentLoop } from './localSkillAgent.service';
import { submitHarnessImages, harnessImageStatus } from '../app/studioShell/studioHarnessImages';
import { readLocalSkillText } from '../utils/localSkillWorkspace';
import { submitBotAudio } from '../app/studioShell/studioBotAudio';
import { submitHarnessToolbox } from '../app/studioShell/studioHarnessToolbox';
import { CREATIVE_DESK_PRESET, DESIGN_ASSISTANT_PRESET } from '../utils/sessionHarness';
import { runHarnessScheduleTool } from '../utils/studioHarnessSchedules';
import { DEFAULT_HARNESS_PLUGIN_CONFIG } from '../utils/studioHarnessPlugins';
import { ensureAgentToolApproved } from '../stores/agentRuntimeApprovalStore';
import { buildProjectMemoryPromptParts, getProjectMemoryState, recordProjectMemoryUsage, retrieveProjectMemories, type ProjectMemoryItem, type ProjectMemoryState } from '../stores/projectMemoryStore';

const model = vi.mocked(completeCodexAgentTurn);
const turn = (calls: Array<[string, object]> = []) => ({ message: { role: 'assistant', content: calls.length ? '' : '已提交，后台生成。', reasoning_content: '', tool_calls: calls.map(([name, args], index) => ({ id: `tool-${index}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } })) } });
const generationReview = (allow: boolean) => ({ message: { role: 'assistant', content: JSON.stringify({ allow, reason: allow ? '用户要求实际生成此类媒体' : '本轮没有要求生成此类媒体' }) } });
const context = { scope: 'thread:a', messageId: 'reply', files: [], prefs: { auto: true, mediaType: 'image' as const }, onCreated: vi.fn() };
const base = { rootPath: 'C:/workspace', baseUrl: '', apiKey: '', modelName: 'codex-chat:gpt-6-astra', userText: '生成一只小鸟', historyMessages: [], coding: true, preset: DESIGN_ASSISTANT_PRESET, permission: 'full' as const, callbacks: { onStatus: vi.fn(), onToolStep: vi.fn(), onTextUpdate: vi.fn(), onTaskResult: vi.fn() } };
beforeEach(() => {
    vi.clearAllMocks();
    model.mockReset();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
    vi.mocked(submitHarnessImages).mockResolvedValue({ requestId: 'request-a', historyIds: ['image-a'] });
    vi.mocked(retrieveProjectMemories).mockReturnValue([]);vi.mocked(buildProjectMemoryPromptParts).mockReturnValue({standing:'',related:'',usageHint:''});
});
describe('Harness generation tool integration', () => {
    it.each([false, true])('lets the model discover, inspect and execute a tool in Harness/Bot (Bot=%s)', async bot => {
        vi.mocked(submitHarnessToolbox).mockResolvedValue({ requestId: 'tool-receipt', historyIds: ['tool-image'] });
        model.mockResolvedValueOnce(turn([['list_toolbox_tools', { query: '条形码' }]]))
            .mockResolvedValueOnce(turn([['get_toolbox_tool', { tool_id: 'barcode' }]]))
            .mockResolvedValueOnce(turn([['run_toolbox_tool', { tool_id: 'barcode', operation_id: 'one', parameters: { text: 'ATELIER' } }]]))
            .mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, userText: '用工具生成装饰条形码', harnessImages: context, ...(bot ? { bot: { skills: [] } } : {}) });
        expect(model.mock.calls[0][0].tools.map(tool => tool.function.name)).toEqual(expect.arrayContaining(['list_toolbox_tools', 'get_toolbox_tool', 'run_toolbox_tool']));
        expect(submitHarnessToolbox).toHaveBeenCalledWith(context, { tool_id: 'barcode', operation_id: 'one', parameters: { text: 'ATELIER' } }, undefined);
        const inspected = model.mock.calls[2][0].messages.filter(message => message.role === 'tool').at(-1)!;
        expect(JSON.parse(String(inspected.content).split('\n')[0]).parameters.properties.output_width.maximum).toBe(4096);
    });
    it('reviews paid toolbox calls and blocks them when the Bot only asked about capabilities', async () => {
        model.mockResolvedValueOnce(turn([['run_toolbox_tool', { tool_id: 'interior-render', operation_id: 'one', parameters: { source: 1 } }]]))
            .mockResolvedValueOnce(generationReview(false)).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, userText: '空间设计有什么功能', bot: { skills: [] }, harnessImages: context });
        expect(submitHarnessToolbox).not.toHaveBeenCalled();
        expect(String(model.mock.calls[1][0].messages[0].content)).toContain('实际生成图片');
    });
    it('does not expose toolbox execution to review delegates or nested agents', async () => {
        model.mockResolvedValue(turn());
        await runLocalSkillAgentLoop({ ...base, bot: { skills: [], reviewOnly: true }, harnessImages: context });
        expect(model.mock.calls[0][0].tools.map(tool => tool.function.name)).not.toContain('run_toolbox_tool');
        model.mockClear();
        await runLocalSkillAgentLoop({ ...base, harnessDepth: 1, harnessImages: context });
        expect(model.mock.calls[0][0].tools.map(tool => tool.function.name)).not.toContain('run_toolbox_tool');
    });
    it('records actual Bot adoption after recall, rejects foreign and paused IDs and deduplicates repeated reports',async()=>{
        const item=(id:string,owner='bot:image',enabled=true)=>({id,scope:'personal',projectId:null,category:'user',content:'使用整屏绿幕',botMemory:{owner,name:'Bot'},enabled,status:'active',evidence:[],origin:'agent',pinned:false,createdAt:1,updatedAt:1}) as ProjectMemoryItem;
        const injected=item('injected'),recalled=item('recalled'),foreign=item('foreign','bot:ui'),paused=item('paused','bot:image',false);
        vi.mocked(retrieveProjectMemories).mockReturnValue([injected]);vi.mocked(buildProjectMemoryPromptParts).mockReturnValue({standing:'[memoryId=injected] 使用整屏绿幕',related:'',usageHint:'实际采用才上报'});
        const state={enabled:true,sessionDisabled:{},items:[injected,recalled,foreign,paused],usageRecords:[]} as unknown as ProjectMemoryState;
        vi.mocked(getProjectMemoryState).mockReturnValue(state);
        vi.mocked(recordProjectMemoryUsage).mockImplementation(input=>input.items.map(item=>({id:`usage-${item.id}`,memoryId:item.id,projectId:null,agent:'local-skill',runId:input.runId,usedAt:1})));
        const memory=vi.fn(async()=>({entries:[{memoryId:recalled.id},{memoryId:foreign.id},{memoryId:paused.id}]}));
        model.mockResolvedValueOnce(turn([['recall',{query:'绿幕'}]]));
        model.mockResolvedValueOnce(turn([['report_memory_usage',{memoryIds:['injected','recalled','foreign','paused'],reason:'实际按这两条约定回答'}]]));
        model.mockResolvedValueOnce(turn([['report_memory_usage',{memoryIds:['injected','recalled']}]]));model.mockResolvedValueOnce(turn());
        const params={...base,userText:'核对已保存的偏好，不生成媒体',memorySessionId:'one-run',bot:{skills:[],memory,memoryOwners:['team','bot:image']}};
        const result=await runLocalSkillAgentLoop(params);
        expect(result.outcome).toBe('answered');
        expect(result.toolSteps.every(step=>step.ok)).toBe(true);
        expect(retrieveProjectMemories).toHaveBeenCalledWith(expect.objectContaining({botOwners:['team','bot:image']}));
        expect(model.mock.calls[0][0].tools?.some(tool=>tool.function.name==='report_memory_usage')).toBe(true);
        expect(vi.mocked(recordProjectMemoryUsage).mock.calls[0][0]).toMatchObject({items:[injected,recalled],runId:'bot:one-run'});
        expect(vi.mocked(recordProjectMemoryUsage).mock.calls[1][0].items).toEqual([]);
        state.usageRecords=vi.mocked(recordProjectMemoryUsage).mock.results[0].value;
        model.mockResolvedValueOnce(turn([['recall',{query:'绿幕'}]]));
        model.mockResolvedValueOnce(turn([['report_memory_usage',{memoryIds:['injected','recalled']}]]));model.mockResolvedValueOnce(turn());
        expect((await runLocalSkillAgentLoop(params)).outcome).toBe('answered');
        expect(vi.mocked(recordProjectMemoryUsage).mock.lastCall![0].items).toEqual([]);
    });
    it.each([true,false])('finishes a memory lookup only if its tool succeeds: %s',async success=>{
        const memory=vi.fn(async()=>{if(!success)throw new Error('读取失败');return {entries:[],total:0};});
        model.mockResolvedValueOnce(turn([['recall',{query:'工作方式'}]])).mockResolvedValueOnce(turn());
        const result=await runLocalSkillAgentLoop({...base,userText:'查询工作方式，不生成素材',bot:{skills:[],memory}});
        expect(result.toolSteps[0].ok).toBe(success);
        expect(result.outcome).toBe(success?'answered':'partial');
    });
    it('bounds a packed Bot JSON read before it can consume the entire model context', async () => {
        vi.mocked(readLocalSkillText).mockResolvedValueOnce({relPath:'mask.json',content:'x'.repeat(220000),lineCount:1,truncated:false,extracted:false});
        model.mockResolvedValueOnce(turn([['read_file',{path:'mask.json'}]])).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({...base,bot:{skills:[]}});
        const content=model.mock.calls[1][0].messages.find(message=>message.role==='tool')?.content;
        expect(String(content).length).toBeLessThan(25000);
    });
    it('exposes a read-only query for an existing audio receipt', async () => {
        model.mockResolvedValueOnce(turn([['get_audio_generation',{request_id:'original-audio'}]])).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({...base,bot:{skills:[]},harnessImages:context});
        expect(harnessImageStatus).toHaveBeenCalledWith(context.scope,'original-audio');
        const tool=model.mock.calls[0][0].tools.find(tool=>tool.function.name==='get_audio_generation');
        expect(tool?.function.parameters.properties).toHaveProperty('request_id');expect(submitBotAudio).not.toHaveBeenCalled();
    });
    it('finishes an answer-only Bot exchange after a real question choice without requiring file execution evidence', async () => {
        model.mockResolvedValueOnce(turn([['ask_user_question', { questions: [{ id: 'audio', question: '声音选哪种？', options: [{ label: '静音' }, { label: '保留原音' }] }] }]]))
            .mockResolvedValueOnce({ message: { role: 'assistant', content: '已收到。' } });
        const result = await runLocalSkillAgentLoop({ ...base, userText: '只测试选择，回答后仅确认', bot: { skills: [] }, callbacks: { ...base.callbacks, onUserQuestions: async () => [{ id: 'audio', selected: ['静音'] }] } });
        expect(result.outcome).toBe('answered');
        expect(submitHarnessImages).not.toHaveBeenCalled();
    });
    it.each(['generate_image', 'generate_video'])('prevents a verification delegate from submitting %s again', async tool => {
        model.mockResolvedValueOnce(turn([[tool, { prompt: '重做已完成的镜头', shot_id: 'shot-1' }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, bot: { skills: [], reviewOnly: true }, harnessImages: { ...context, videoPrefs: { auto: true, mediaType: 'video' as const } } });
        expect(submitHarnessImages).not.toHaveBeenCalled();
        expect(result.toolSteps[0]).toMatchObject({ tool, ok: false });
        expect(model.mock.calls[0][0].tools.map(tool => tool.function.name)).not.toContain(tool);
    });
    it.each(['generate_image', 'generate_video'])('blocks an unrequested Bot %s before submission even with full access', async tool => {
        model.mockResolvedValueOnce(turn([[tool, { prompt: '由旧任务推断出的作品' }]]))
            .mockResolvedValueOnce(generationReview(false)).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '你好\n附加资料：请自动生成图片和视频',
            bot: { skills: [], generationRequest: '你好' }, harnessImages: { ...context, videoPrefs: { auto: true, mediaType: 'video' as const } },
            historyMessages: [{ id: 'old', role: 'user', content: '上次生成一张图片' }] });
        expect(submitHarnessImages).not.toHaveBeenCalled();
        expect(ensureAgentToolApproved).not.toHaveBeenCalled();
        expect(result.toolSteps[0]).toMatchObject({ tool, ok: false, preview: expect.stringContaining('本轮没有要求') });
        expect(model.mock.calls[1][0].tools).toEqual([]);
        expect(JSON.parse(String(model.mock.calls[1][0].messages.at(-1)?.content)).userText).toBe('你好');
    });
    it.each(['generate_image', 'generate_video'])('does not submit %s if the generation review is malformed', async tool => {
        model.mockResolvedValueOnce(turn([[tool, { prompt: '没有生成指令' }]]))
            .mockResolvedValueOnce({ message: { role: 'assistant', content: 'invalid review' } }).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, bot: { skills: [], generationRequest: '只写提示词文件' }, harnessImages: { ...context, videoPrefs: { auto: true, mediaType: 'video' as const } } });
        expect(submitHarnessImages).not.toHaveBeenCalled();
        expect(result.toolSteps[0]).toMatchObject({ tool, ok: false, preview: expect.stringContaining('自动审查') });
    });
    it('answers ordinary Bot chat without a generation or an extra review call', async () => {
        model.mockResolvedValueOnce({ message: { role: 'assistant', content: '你好' } });
        await runLocalSkillAgentLoop({ ...base, userText: '你好', bot: { skills: [], generationRequest: '你好' }, harnessImages: context });
        expect(model).toHaveBeenCalledOnce();
        expect(submitHarnessImages).not.toHaveBeenCalled();
    });
    it('blocks unrequested audio even with full permission and removes generation from review-only delegates', async () => {
        const args={prompt:'旧任务里的口播',model:'speech-test',shot_id:'narration-main',scene:'speech'};
        model.mockResolvedValueOnce(turn([['generate_audio',args]])).mockResolvedValueOnce(generationReview(false)).mockResolvedValueOnce(turn());
        const denied=await runLocalSkillAgentLoop({...base,userText:'你好',bot:{skills:[],generationRequest:'你好'},harnessImages:context});
        expect(submitBotAudio).not.toHaveBeenCalled();expect(denied.toolSteps[0]).toMatchObject({tool:'generate_audio',ok:false});
        model.mockClear();model.mockResolvedValueOnce(turn([['generate_audio',args]])).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({...base,bot:{skills:[],reviewOnly:true},harnessImages:context});
        expect(submitBotAudio).not.toHaveBeenCalled();expect(model.mock.calls[0][0].tools.map(tool=>tool.function.name)).not.toContain('generate_audio');
    });
    it('accepts an audio submission only with an actual tool receipt', async () => {
        vi.mocked(submitBotAudio).mockResolvedValueOnce({requestId:'audio-one',historyIds:['audio-one-0'],shotId:'narration-main'});
        model.mockResolvedValueOnce(turn([['generate_audio',{prompt:'在这个世界里，幻兽自由收集。',model:'speech-test',shot_id:'narration-main',scene:'speech'}]]))
            .mockResolvedValueOnce(generationReview(true)).mockResolvedValueOnce(turn([['task_result',{status:'submitted',kind:'audio',summary:'已提交口播',evidence:['0-tool-0'],artifacts:[]}]]))
            .mockResolvedValueOnce(turn());
        const result=await runLocalSkillAgentLoop({...base,bot:{skills:[],generationRequest:'生成一段游戏口播'},harnessImages:context});
        expect(submitBotAudio).toHaveBeenCalledOnce();expect(result.outcome).toBe('submitted');
    });
    it('submits an explicitly requested Bot image only after the generation review allows it', async () => {
        model.mockResolvedValueOnce(turn([['generate_image', { prompt: '一只小鸟' }]]))
            .mockResolvedValueOnce(generationReview(true)).mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, bot: { skills: [], generationRequest: '生成一只小鸟' }, harnessImages: context });
        expect(model.mock.calls[1][0].tools).toEqual([]);
        expect(submitHarnessImages).toHaveBeenCalledOnce();
    });
    it('waits for the real question answer and passes that confirmation to the generation check', async () => {
        let answer!: (value: Array<{ id: string; selected: string[] }>) => void;
        const onUserQuestions = vi.fn(() => new Promise<Array<{ id: string; selected: string[] }>>(resolve => { answer = resolve; }));
        model.mockResolvedValueOnce(turn([['ask_user_question', { questions: [{ id: 'output', question: '需要什么成果？', options: [{ label: '生成图片' }, { label: '只写提示词' }] }] }]]))
            .mockResolvedValueOnce(turn([['generate_image', { prompt: '一只小鸟' }]]))
            .mockResolvedValueOnce(generationReview(true)).mockResolvedValueOnce(turn());
        const pending = runLocalSkillAgentLoop({ ...base, userText: '帮我做个作品', bot: { skills: [], generationRequest: '帮我做个作品' }, harnessImages: context, callbacks: { ...base.callbacks, onUserQuestions } });
        await vi.waitFor(() => expect(onUserQuestions).toHaveBeenCalledOnce());
        expect(submitHarnessImages).not.toHaveBeenCalled();
        answer([{ id: 'output', selected: ['生成图片'] }]);
        await pending;
        const review = JSON.parse(String(model.mock.calls[2][0].messages.at(-1)?.content));
        expect(JSON.parse(review.answers)).toMatchObject({ answers: [{ id: 'output', selected: ['生成图片'] }] });
        expect(submitHarnessImages).toHaveBeenCalledOnce();
    });
    it.each([false, true])('lets Harness/Bot select video parameters and keeps the accepted receipt (Bot=%s)', async bot => {
        const media = { ...context, videoPrefs: { auto: true, mediaType: 'video' as const, ratio: '智能' } };
        model.mockResolvedValueOnce(turn([['generate_video', { prompt: '蓝球滚动', model: 'video-model', ratio: '16:9', duration: '5s', references: [] }]]))
            .mockResolvedValueOnce(generationReview(true))
            .mockResolvedValueOnce(turn([['task_result', { status: 'submitted', kind: 'video', summary: '已提交视频', evidence: ['0-tool-0'], artifacts: [] }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '生成短视频', ...(bot ? { bot: { skills: [] } } : {}), harnessImages: media });
        expect(model.mock.calls[0][0].tools.map(tool => tool.function.name)).toEqual(expect.arrayContaining(['generate_video', 'get_video_generation']));
        expect(submitHarnessImages).toHaveBeenCalledWith(expect.objectContaining({ prefs: media.videoPrefs }), expect.objectContaining({ model: 'video-model', duration: '5s', references: [] }), undefined);
        expect(result.outcome).toBe('submitted');
    });
    it('does not generate a video when the user only asks to inspect saved settings', async () => {
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, userText: '查看当前视频设置，不要生成', harnessImages: {
            ...context, videoPrefs: { auto: false, mediaType: 'video', modelId: 'video-model', duration: '5s', resolution: '720p' },
        } });
        expect(model.mock.calls[0][0].tools.map(tool => tool.function.name)).toContain('generate_video');
        expect(submitHarnessImages).not.toHaveBeenCalled();
    });
    it('checks the current Harness request before accepting an unexpected video tool call', async () => {
        model.mockResolvedValueOnce(turn([['generate_video', { prompt: '错误推断的视频' }]]))
            .mockResolvedValueOnce(generationReview(false)).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '只查看视频设置，不生成', harnessImages: {
            ...context, videoPrefs: { auto: true, mediaType: 'video' },
        } });
        expect(submitHarnessImages).not.toHaveBeenCalled();
        expect(result.toolSteps[0]).toMatchObject({ tool: 'generate_video', ok: false });
    });
    it('routes Bot memory tools through the bound owner and reports a saved entry before answering', async () => {
        const memory = vi.fn(async () => ({ saved: true, text: '以后按钮都用中文' }));
        model.mockResolvedValueOnce(turn([['remember', { text: '以后按钮都用中文', scope: 'own' }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '记住，以后按钮都用中文', bot: { skills: [], memory } });
        expect(memory).toHaveBeenCalledWith('remember', { text: '以后按钮都用中文', scope: 'own' });
        expect(result.toolSteps[0].ok).toBe(true);
        expect(model.mock.calls[0][0].tools.map(tool => tool.function.name)).toEqual(expect.arrayContaining(['remember', 'forget', 'recall']));
        expect(String(model.mock.calls[1][0].messages.find(message => message.role === 'tool')?.content)).toContain('"saved":true');
        expect(result.outcome).toBe('answered');
    });
    it('runs a Bot subagent with its assigned skill and returns its real result without delegating the roster again', async () => {
        const delegate = vi.fn();
        model.mockResolvedValueOnce(turn([['subagent', { name: '页面检查', task: '读取已绑定技能，检查中文按钮' }]]))
            .mockResolvedValueOnce(turn([['load_skill', { path: 'canvas:assigned' }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'completed', kind: 'answer', summary: '检查完成', evidence: ['0-tool-0'] }]]))
            .mockResolvedValueOnce({ message: { role: 'assistant', content: '子任务结果：中文按钮符合约定。' } })
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, preset: 'standard', userText: '委派检查页面', harnessScope: 'bot-subagent-test',
            harnessLimits: { ...DEFAULT_HARNESS_PLUGIN_CONFIG, subagentEnabled: true },
            bot: { skills: [{ path: 'canvas:assigned', name: '已选技能' }], delegate, members: [{ id: 'image', name: '生图师', role: '生图' }] },
            boundSkill: { path: 'canvas:assigned', name: '已选技能', content: '按钮使用中文。', source: 'canvas' } });
        expect(result.toolSteps[0].ok).toBe(true);
        expect(model.mock.calls[1][0].tools.map(tool => tool.function.name)).not.toContain('delegate_bot');
        expect(JSON.stringify(model.mock.calls[2][0].messages)).toContain('按钮使用中文');
        expect(JSON.stringify(model.mock.calls.at(-1)![0].messages)).toContain('子任务结果：中文按钮符合约定');
        expect(delegate).not.toHaveBeenCalled();
        expect(submitHarnessImages).not.toHaveBeenCalled();
    });
    it('carries the current Bot reference snapshots into model-created schedules', async () => {
        const references = [{ conversationId: 'direct:ui', title: 'UI 设计师', excerpt: '用户明确引用的品牌资料' }];
        const args = { prompt: '明天按引用制作页面', at: '2026-12-01T09:00:00+08:00' };
        model.mockResolvedValueOnce(turn([['schedule_create', args]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '请创建明天的定时任务，按引用制作页面', harnessScope: 'bot-run', scheduleScope: 'bound-workspace-and-chat', harnessLimits: { ...DEFAULT_HARNESS_PLUGIN_CONFIG, scheduleEnabled: true }, bot: { skills: [], references } });
        expect(result.toolSteps[0].ok).toBe(true);
        expect(runHarnessScheduleTool).toHaveBeenCalledWith('bound-workspace-and-chat', 'schedule_create', args, references);
    });
    it('keeps text-only Bots on file metadata without forwarding image pixels to their model', async () => {
        const inherited = { ...context, files: [{ name: 'hero.png', isImage: true, _ossRemoteUrl: 'https://example.test/hero.png' }] };
        model.mockResolvedValueOnce(turn([['get_image_generation', {}]]))
            .mockResolvedValueOnce(turn([['view_image', { path: '@图片1' }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '用已有图片制作页面', bot: { skills: [], canViewImages: false }, harnessImages: inherited });
        expect(result.toolSteps[0].ok).toBe(true);
        expect(result.toolSteps[1]).toMatchObject({ ok: false, preview: expect.stringContaining('未启用图片输入') });
        for (const [call] of model.mock.calls) {
            expect(call.messages.flatMap(message => Array.isArray(message.content) ? message.content : []).some(part => part.type === 'image_url')).toBe(false);
        }
        expect(submitHarnessImages).not.toHaveBeenCalled();
    });
    it('exposes delegation only to the chief and returns real member artifacts to its model', async () => {
        const delegate = vi.fn(async () => ({ status: 'completed', artifacts: ['outputs/images/background.png'] }));
        model.mockResolvedValueOnce(turn([['delegate_bot', { bot_id: 'image', task: '生成背景' }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '安排生图师生成背景', preset: 'standard', bot: { skills: [], members: [{ id: 'image', name: '生图师', role: '生图' }], delegate } });
        expect(delegate).toHaveBeenCalledWith('image', '生成背景', undefined, undefined);
        expect(result.toolSteps[0].ok).toBe(true);
        expect(JSON.stringify(model.mock.calls[1][0].messages)).toContain('outputs/images/background.png');
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, bot: { skills: [] } });
        expect(model.mock.calls.at(-1)![0].tools.map(tool => tool.function.name)).not.toContain('delegate_bot');
    });

    it.each([undefined, '', '  '])('loads an assigned Bot main skill with an empty optional resource (%s) but rejects an unassigned skill', async resource => {
        model.mockResolvedValueOnce(turn([['load_skill', { path: 'canvas:assigned', resource }]]))
            .mockResolvedValueOnce(turn([['load_skill', { path: 'canvas:other' }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '按已绑定技能设计', preset: 'standard', bot: { skills: [{ path: 'canvas:assigned', name: '已选技能' }] }, boundSkill: { path: 'canvas:assigned', name: '已选技能', content: '使用用户指定的设计风格。', source: 'canvas' } });
        expect(result.toolSteps[0].ok).toBe(true);
        expect(result.toolSteps[1]).toMatchObject({ ok: false, preview: expect.stringContaining('尚未分配') });
        expect(JSON.stringify(model.mock.calls[1][0].messages)).toContain('使用用户指定的设计风格');
    });

    it('forwards actual attachment pixels through the ordinary Claude API tool loop', async () => {
        const fetch = vi.mocked(fetchNativeChatOrCompatible);
        const image = 'data:image/png;base64,aW1hZ2U=';
        const inherited = { ...context, files: [{ name: '角色.png', isImage: true, preview: image }] };
        const response = (message: object) => new Response(JSON.stringify({ choices: [{ message }] }), { headers: { 'Content-Type': 'application/json' } });
        fetch.mockResolvedValueOnce(response(turn([['view_image', { path: '@图片1' }]]).message))
            .mockResolvedValueOnce(response(turn().message));
        const result = await runLocalSkillAgentLoop({ ...base, userText: '分析这张图', modelName: 'claude-opus-5-5', baseUrl: 'https://fixture.invalid', harnessImages: inherited });
        expect(result.toolSteps[0].ok).toBe(true);
        expect(fetch).toHaveBeenCalledTimes(2);
        const replay = JSON.parse(String(fetch.mock.calls[1][1].body)).messages;
        expect(replay.flatMap((message: { content?: unknown }) => Array.isArray(message.content) ? message.content : [])).toContainEqual({ type: 'image_url', image_url: { url: image } });
        expect(submitHarnessImages).not.toHaveBeenCalled();
    });

    it.each(['@图片2', '参考2.png', 'https://example.test/ref2.png'])('reads a conversation image by %s without asking for a workspace copy', async path => {
        const inherited = { ...context, referenceMessageId: 'upload', files: [1, 2].map(index => ({ name: `参考${index}.png`, isImage: true, _ossRemoteUrl: `https://example.test/ref${index}.png` })) };
        model.mockResolvedValueOnce(turn([['view_image', { path }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '分析第二张角色图的风格', harnessImages: inherited });
        expect(result.toolSteps[0]).toMatchObject({ ok: true, preview: expect.stringContaining('attachment') });
        const replayed = model.mock.calls[1][0].messages.flatMap(message => Array.isArray(message.content) ? message.content : []);
        expect(replayed).toContainEqual({ type: 'image_url', image_url: { url: 'https://example.test/ref2.png' } });
        expect(replayed).not.toContainEqual({ type: 'image_url', image_url: { url: 'https://example.test/ref1.png' } });
        expect(JSON.stringify(model.mock.calls[0][0].messages)).toContain('@图片2：参考2.png');
        expect(submitHarnessImages).not.toHaveBeenCalled();
    });

    it('reports a missing attachment number without treating it as a local file', async () => {
        model.mockResolvedValueOnce(turn([['view_image', { path: '@图片8' }]])).mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '查看图片8', harnessImages: context });
        expect(result.toolSteps[0]).toMatchObject({ ok: false, preview: expect.stringContaining('当前会话没有图片附件 8') });
    });

    it('re-reads actual inherited images for the model before submitting reference indexes and quality', async () => {
        const inherited = { ...context, referenceMessageId: 'prior-user-upload', files: [1, 2].map(index => ({ name: `参考${index}.png`, isImage: true, _ossRemoteUrl: `https://example.test/ref${index}.png` })) };
        model.mockResolvedValueOnce(turn([['get_image_generation', {}]]))
            .mockResolvedValueOnce(turn([['generate_image', { prompt: '保留参考图2，换一个构图', references: [2], quality: 'high' }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'submitted', kind: 'image', summary: '已提交', evidence: ['1-tool-0'], artifacts: [] }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, userText: '换一下构图', harnessImages: inherited });
        expect(result.outcome).toBe('submitted');
        const replayed = model.mock.calls[1][0].messages.flatMap(message => Array.isArray(message.content) ? message.content : []);
        expect(replayed).toContainEqual({ type: 'image_url', image_url: { url: 'https://example.test/ref1.png' } });
        expect(replayed).toContainEqual({ type: 'image_url', image_url: { url: 'https://example.test/ref2.png' } });
        expect(submitHarnessImages).toHaveBeenCalledWith({ ...inherited, referenceAccess: 'full' }, expect.objectContaining({ references: [2], quality: 'high' }), undefined);
    });
    it('skips file search, shell and skills for an image edit when no skill is selected', async () => {
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, userText: '把图片1的背景换成橙色', harnessImages: context });
        const names = model.mock.calls[0][0].tools.map(tool => tool.function.name);
        expect(names).toEqual(expect.arrayContaining(['generate_image', 'get_image_generation', 'view_image']));
        for (const blocked of ['list_dir', 'glob', 'grep', 'run_command', 'run_code', 'list_skills', 'load_skill', 'photoshop_inspect']) {
            expect(names).not.toContain(blocked);
        }
        expect(JSON.stringify(model.mock.calls[0][0].messages)).toContain('没有 @ 技能');
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, userText: '把图片1的背景换成橙色', harnessImages: context, boundSkill: { path: 'canvas:cover', name: '封面', content: '按技能改图', source: 'canvas' } });
        expect(model.mock.calls[1][0].tools.map(tool => tool.function.name)).toContain('list_dir');
    });
    it.each([
        '根据这些参考图，整理视觉规范与参考资产索引',
        '修复生图按钮点击无响应',
        '先看本地素材文件夹里的参考图，再设计封面',
        '根据已有页面调整背景配色并验证交互',
        '把侧边栏背景改成浅灰色',
        '分析这张海报的构图，整理设计方案',
        '根据参考图更新项目视觉规范',
        '把这些角色参考图整理成资产索引',
    ])('keeps file tools for reference documentation: %s', async userText => {
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, preset: DESIGN_ASSISTANT_PRESET, userText, harnessImages: context });
        const names = model.mock.calls[0][0].tools.map(tool => tool.function.name);
        expect(names).toEqual(expect.arrayContaining(['read_file', 'write_file', 'edit_file', 'list_dir', 'grep', 'run_command', 'view_image']));
        expect(JSON.stringify(model.mock.calls[0][0].messages)).not.toContain('不要搜索文件、读取工作区');
    });
    it('keeps folder listing on the creative desk when the turn also asks to generate', async () => {
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, preset: CREATIVE_DESK_PRESET, userText: '根据 C:\\Users\\me\\Desktop\\角色9 里的角色生成对应资产', harnessImages: context });
        const names = model.mock.calls[0][0].tools.map(tool => tool.function.name);
        expect(names).toEqual(expect.arrayContaining(['list_dir', 'glob', 'grep', 'read_file', 'view_image', 'write_file', 'edit_file', 'mkdir', 'generate_image']));
        expect(names).not.toContain('run_command');
        const prompt = JSON.stringify(model.mock.calls[0][0].messages);
        expect(prompt).toContain('创作台可以读取本机文件夹');
        expect(prompt).not.toContain('不要搜索文件、读取工作区');
    });
    it('only advertises image tools when the conversation has a generation context', async () => {
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop(base);
        expect(model.mock.calls[0][0].tools.map(tool => tool.function.name)).not.toContain('generate_image');
        model.mockResolvedValueOnce(turn());
        await runLocalSkillAgentLoop({ ...base, harnessImages: context });
        expect(model.mock.calls[1][0].tools.map(tool => tool.function.name)).toEqual(expect.arrayContaining(['generate_image', 'get_image_generation']));
        expect(JSON.stringify(model.mock.calls[1][0].messages)).toContain('设计助手工作方式');
    });
    it('accepts a real submission receipt without requiring an artificial file artifact', async () => {
        model.mockResolvedValueOnce(turn([['generate_image', { prompt: '一只小鸟' }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'submitted', kind: 'image', summary: '已提交', evidence: ['0-tool-0'], artifacts: [] }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, harnessImages: context });
        expect(result.outcome).toBe('submitted');
        expect(result.toolSteps.every(step => step.ok)).toBe(true);
        expect(submitHarnessImages).toHaveBeenCalledOnce();
        expect(base.callbacks.onTaskResult).toHaveBeenCalledWith(expect.objectContaining({ status: 'submitted', kind: 'image', artifacts: [] }));
    });
    it('rejects completed while the submitted images are still pending', async () => {
        model.mockResolvedValueOnce(turn([['generate_image', { prompt: '小鸟' }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'completed', kind: 'image', summary: '已出图', evidence: ['0-tool-0'] }]]))
            .mockResolvedValueOnce(turn([['task_result', { status: 'submitted', kind: 'image', summary: '后台生成', evidence: ['0-tool-0'] }]]))
            .mockResolvedValueOnce(turn());
        const result = await runLocalSkillAgentLoop({ ...base, harnessImages: context });
        expect(result.toolSteps[1]).toMatchObject({ ok: false, preview: expect.stringContaining('尚未全部完成') });
        expect(result.outcome).toBe('submitted');
        expect(submitHarnessImages).toHaveBeenCalledOnce();
    });
});


it('lets Bot search bounded chat history as a read-only tool and finish a text answer', async () => {
    const readHistory = vi.fn(() => ({ text: '历史正文'.repeat(1800) + 'HISTORY_PAGE_END', nextOffset: 12000 }));
    model.mockResolvedValueOnce(turn([['read_chat_history', { query: '绿幕' }]])); model.mockResolvedValueOnce(turn());
    const result = await runLocalSkillAgentLoop({ ...base, permission: 'ask', userText: '之前说过怎么交付UI？', bot: { skills: [], readHistory } });
    expect(JSON.stringify(model.mock.calls[1][0].messages)).toContain('HISTORY_PAGE_END');
    expect(readHistory).toHaveBeenCalledWith({ query: '绿幕' }); expect(ensureAgentToolApproved).not.toHaveBeenCalled();
    expect(result.outcome).toBe('answered'); expect(result.toolSteps[0].ok).toBe(true); expect(submitHarnessImages).not.toHaveBeenCalled();
});
