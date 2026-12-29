import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({db:new Map<string,any>(),dispatch:vi.fn(),created:vi.fn(),upsert:vi.fn(),configured:true}));
vi.mock('../../config/api.manager',()=>({apiConfigManager:{getConfigs:()=>[{id:'speech-test',type:'Speech',key:'test'}],getGlobalApiKey:()=>''}}));
vi.mock('../../utils/audioNodeScene',()=>({listAudioModelsForCanvas:()=>[{id:'speech-test',label:'配音',scene:'speech',nodeType:'gen-speech'}],buildAudioModelSelectPatch:()=>({type:'gen-speech',settings:{model:'speech-test'}}),buildMusicLyricModeSettingsPatch:()=>({})}));
vi.mock('../../utils/minimaxSpeech',()=>({MINIMAX_VOICE_PRESETS:[{id:'male-qn-qingse',name:'青年'}]}));
vi.mock('../../utils/savedApiKeys',()=>({resolveModelConfigApiKey:()=>m.configured?'test':''}));
vi.mock('../../utils/nodeFactory',()=>({createNode:(id:string,type:string)=>({id,type,settings:{}})}));
vi.mock('../../utils/historySqlite',()=>({historySqliteGetById:async(id:string)=>m.db.get(id),historySqliteUpsert:m.upsert}));
vi.mock('./studioHarnessImages',()=>({dispatchHarnessGeneration:m.dispatch,observeHarnessImageHistory:vi.fn()}));
const context=()=>({workspaceRoot:'D:/test',scope:'test:scope',messageId:'reply',files:[],prefs:{auto:true,mediaType:'image' as const},onCreated:m.created});
const input=()=>({prompt:'这是实际旁白',model:'speech-test',scene:'speech' as const,shot_id:'narration-main',voice_id:'male-qn-qingse',speed:1.1});
beforeEach(()=>{vi.resetModules();vi.clearAllMocks();m.db.clear();m.configured=true;m.upsert.mockImplementation(async(items:any[])=>{items.forEach(i=>m.db.set(i.id,i));return items.length;});m.dispatch.mockResolvedValue(undefined);m.created.mockResolvedValue(undefined);});
it('persists the stable audio identity before dispatch and binds the existing speech node',async()=>{
    const {submitBotAudio}=await import('./studioBotAudio');
    m.dispatch.mockImplementation(async(run:any)=>{expect(m.db.has(run.history[0].id)).toBe(true);expect(run.nodes[0]).toMatchObject({type:'gen-speech',settings:{harnessImageHistoryId:run.history[0].id,voiceId:'male-qn-qingse',speechSpeed:1.1}});});
    const first=await submitBotAudio(context(),input());
    vi.resetModules();
    const fresh=await import('./studioBotAudio');
    expect(await fresh.submitBotAudio(context(),{...input(),prompt:'模型恢复后的改写'})).toEqual(first);
    expect(m.dispatch).toHaveBeenCalledOnce();
});
it('does not dispatch when a checkpoint fails or the original receipt failed',async()=>{
    const {submitBotAudio}=await import('./studioBotAudio');m.upsert.mockResolvedValueOnce(0);
    await expect(submitBotAudio(context(),input())).rejects.toThrow('尚未');expect(m.dispatch).not.toHaveBeenCalled();
    const ref=await submitBotAudio(context(),input());m.db.get(ref.historyIds[0]).status='failed';
    vi.resetModules();await expect((await import('./studioBotAudio')).submitBotAudio(context(),input())).rejects.toThrow('不会自动');expect(m.dispatch).toHaveBeenCalledOnce();
});
it('checks model configuration, voice and speed before a billable request',async()=>{
    const {submitBotAudio}=await import('./studioBotAudio');
    m.configured=false;await expect(submitBotAudio(context(),input())).rejects.toThrow('Key');m.configured=true;
    await expect(submitBotAudio(context(),{...input(),voice_id:'invented-cloned-voice'})).rejects.toThrow('音色');
    await expect(submitBotAudio(context(),{...input(),speed:5})).rejects.toThrow('语速');expect(m.dispatch).not.toHaveBeenCalled();expect(m.upsert).not.toHaveBeenCalled();
});
