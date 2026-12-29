import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const f=vi.hoisted(()=>({read:vi.fn(),write:vi.fn(),saved:undefined as unknown}));
vi.mock('../../utils/projectMemorySqlite',()=>({isProjectMemorySqliteAvailable:()=>true,projectMemorySqliteGetState:f.read,projectMemorySqliteSetState:f.write,projectMemorySqliteRecordUsage:vi.fn()}));
vi.mock('../../utils/localSkillSessionDb',()=>({readLocalSkillRecord:async()=>f.saved,writeLocalSkillRecord:vi.fn()}));
vi.mock('../../hooks/useCacheDirectory',()=>({localCacheManager:{isAvailable:()=>false}}));
beforeEach(()=>{vi.resetModules();vi.clearAllMocks();f.saved=undefined;f.write.mockResolvedValue(true);const storage=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)||null,setItem:(key:string,value:string)=>storage.set(key,value)});});
afterEach(()=>vi.unstubAllGlobals());
const note=(id:string,content:string)=>({id,scope:'personal',projectId:null,category:'user',content,enabled:true,status:'active',origin:'manual',pinned:false,evidence:[],createdAt:1,updatedAt:1});

it('waits for SQLite before importing legacy Bot memory and keeps confirmed experiences and usage',async()=>{
    let resolve!:(value:unknown)=>void;f.read.mockReturnValue(new Promise(done=>{resolve=done;}));
    f.saved={profiles:[{id:'image',name:'生图师',role:'视觉创作',instructions:'',modelId:'',imageModelId:'',skills:[],memory:'旧版文本'}],selectedId:'image',primaryBotId:'image',tasks:[],drafts:{}};
    const store=await import('../projectMemoryStore'),bots=await import('../../app/studioShell/studioBots');
    const loading=bots.loadStudioBots();await vi.waitFor(()=>expect(f.read).toHaveBeenCalledOnce());
    expect(f.write).not.toHaveBeenCalled();expect(store.getProjectMemoryState().items).toHaveLength(0);
    const canonical={...note('bot-memory:legacy:image','知序中编辑后的新文本'),botMemory:{owner:'bot:image',name:'生图师',entryId:'legacy:image'}};
    const experience={...note('lesson','角色服装保持原样'),botMemory:{owner:'bot:image',name:'生图师'},experience:{kind:'correction',task:'角色海报',signals:['one','two']},useCount:2};
    resolve({updatedAt:100,items:[canonical,experience],usageRecords:[{id:'usage',memoryId:'lesson',agent:'local-skill',runId:'bot:verified',usedAt:100}]});
    await loading;
    expect(store.getProjectMemoryState().items.find(item=>item.id===canonical.id)?.content).toBe(canonical.content);
    expect(store.getProjectMemoryState().items.find(item=>item.id==='lesson')).toMatchObject({status:'active',useCount:2});
    expect(store.getProjectMemoryState().usageRecords).toHaveLength(1);
    await vi.waitFor(()=>expect(f.write).toHaveBeenCalled());
    expect(f.write.mock.lastCall![0].items).toHaveLength(2);
});

it('merges edits made during hydration before the first SQLite write instead of replacing stored memories',async()=>{
    let resolve!:(value:unknown)=>void;f.read.mockReturnValue(new Promise(done=>{resolve=done;}));
    const store=await import('../projectMemoryStore');store.getProjectMemoryState();
    store.upsertProjectMemoryItem({id:'local',scope:'personal',category:'user',content:'新写入的偏好'});
    await Promise.resolve();expect(f.write).not.toHaveBeenCalled();
    resolve({updatedAt:1,items:[note('stored','数据库已有的偏好')],usageRecords:[]});
    await store.ensureProjectMemoryHydrated();
    expect(store.getProjectMemoryState().items.map(item=>item.id).sort()).toEqual(['local','stored']);
    await vi.waitFor(()=>expect(f.write).toHaveBeenCalledOnce());
    expect(f.write.mock.lastCall![0].items.map((item:{id:string})=>item.id).sort()).toEqual(['local','stored']);
});
