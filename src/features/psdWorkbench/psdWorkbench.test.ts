import { beforeEach, expect, it, vi } from 'vitest';
import { currentPsdNodes, editPsd, parsePsdRows, psdLayerRows, readPsdForMcp, type WorkLayer } from './psdWorkbench';
import { extractSuggestedPrompt } from './psdWorkbenchVision';
import { createCanvasExternalRuntime, type ExternalRuntimeBindings } from '../../app/canvasAgent/canvasExternalRuntime';
import type { HistoryUpdater } from '../../app/history/historyWritePlan';
import type { HistoryItem } from '../../types';

const io = vi.hoisted(() => ({ invoke: vi.fn(), read: vi.fn(), write: vi.fn(), saveAsset: vi.fn(), saveThumbnail: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: io.invoke, isTauri: () => true }));
vi.mock('../../utils/productionStateSqlite', () => ({ ensureProductionStateSqlite: async () => true }));
vi.mock('../../utils/tauriBinaryIpc', () => ({ readFileAsDataUrl: io.read, writeBlobToFile: io.write, writeBlobToFileAtomic:io.write }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: async () => new Blob(['result']) }));
vi.mock('../../utils/assetStore', () => ({ assetStore: { saveBlobAsset: io.saveAsset } }));
vi.mock('../../utils/globalOssMaterial', () => ({
    isGlobalOssUploadEnabled: () => false, persistHistoryListThumbnailLocal: io.saveThumbnail,
    buildHistoryItemPatchFromGlobalOss: vi.fn(), buildListPreviewFileFromBlob: vi.fn(), uploadGlobalMaterialImage: vi.fn(),
}));
vi.mock('../../config', () => ({ apiConfigManager: { getConfigsByType: () => [{ id:'test', type:'Image', enabled:true }] } }));
vi.mock('../../utils/paintToolModelIds', () => ({ buildEditImageConfigList: (list: unknown) => list }));
vi.mock('../../components/nodes/inputImage/utils/inputImageEditImageHelpers', () => ({ resolveEditImageUiResolution: () => '1K' }));
const nodes = [{src:5,name:'UI',type:'group' as const,children:[{src:12,name:'图标',type:'image' as const,editable:true}]}];
const doc = {id:'doc', revision:3, dir:'cache/doc', file:'revision3', plan:{canvas:[100,100],nodes}, layers:{}};
const edit = {id:'doc',revision:3,layerId:12,kind:'generate' as const,label:'独角',prompt:'灰白色独角',model:'test'};
const receipt = {id:'doc', revision:4, layerId:12,selectedId:19};
beforeEach(() => {
    vi.clearAllMocks();
    io.invoke.mockImplementation(async (_cmd, { action }) => ({ get:doc, claim:{token:'token',stage:'stage',ready:[]}, reference:'cache/doc/layer.png', edit:receipt }[action as string]));
    io.read.mockImplementation(async path => 'data:image/png;base64,' + path);
    io.saveAsset.mockResolvedValue(true);
    io.saveThumbnail.mockResolvedValue(true);
    vi.stubGlobal('createImageBitmap', async () => ({ width:20,height:10,close(){} }));
    vi.stubGlobal('document',{createElement: () => ({getContext:()=>({drawImage(){}}),toBlob:(fn:(b:Blob)=>void)=>fn(new Blob(['png']))})});
    vi.stubGlobal('window',new EventTarget());
});

it('parses game-design spreadsheet columns and keeps repeated labels distinct', () => {
    const specs = parsePsdRows([['神器名称','所属角色','神器样式描述参考'],['角','牛来','白角'],['角','牛来','黑角']]);
    expect(specs).toMatchObject([{label:'角',role:'牛来',description:'白角',prompt:'角。所属角色：牛来。样式描述：白角'},{label:'角',prompt:'角。所属角色：牛来。样式描述：黑角'}]);
    expect(()=>parsePsdRows([['角','']])).toThrow('第 1 行');
    expect(psdLayerRows(nodes)[1]).toMatchObject({id:12,parent:5});
});

it('uses the isolated original layer and the same global style image after previous edits', async () => {
    const run = vi.fn().mockResolvedValue(['generated']);
    await expect(editPsd('session',edit,'stable',run)).resolves.toEqual(receipt);
    expect(run).toHaveBeenCalledWith(expect.stringContaining('/layer.png'),expect.stringContaining('灰白色独角'),expect.objectContaining({id:'test'}),'Auto','1K',
        expect.objectContaining({refImages:['data:image/png;base64,cache/doc/original.png']}));
    expect(io.write).toHaveBeenCalledWith('cache/doc/stage-row-0.png',expect.any(Blob),{requireAtomic:true});
    const actions = io.invoke.mock.calls.map(([,input])=>input.action);
    expect(actions).toEqual(['get','claim','reference','edit']);
    expect(io.invoke.mock.calls.every(([,input])=>input.owner==='session')).toBe(true);
});

it('runs three rows concurrently, shares both references and submits one ordered batch', async () => {
    const rows = Array.from({length:7},(_,i)=>({label:'方案'+i,prompt:'要求'+i}));
    let active = 0, peak = 0;
    const run = vi.fn(async () => {
        peak = Math.max(peak,++active);
        await new Promise(resolve=>setTimeout(resolve,5));
        active--; return ['asset'];
    });
    await editPsd('session',{...edit,rows},'batch',run);
    expect(peak).toBe(3);
    expect(run).toHaveBeenCalledTimes(7);
    expect(io.read).toHaveBeenCalledTimes(2);
    expect(io.write.mock.calls.map(c=>c[0]).sort()).toEqual(rows.map((_,i)=>'cache/doc/stage-row-'+i+'.png'));
    const calls = io.invoke.mock.calls.map(([,c])=>c);
    expect(calls.find(c=>c.action==='claim').payload.batch.rows).toEqual(rows);
    expect(calls.filter(c=>c.action==='edit')).toMatchObject([{payload:{kind:'batchImages',stage:'stage',manual:false}}]);
});

it('resumes after a PSD conflict using staged files with zero provider or reference requests', async () => {
    const rows = [{label:'甲',prompt:'一'},{label:'乙',prompt:'二'}];
    let first = true;
    const run = vi.fn().mockResolvedValue(['asset']);
    let history: HistoryItem[] = [];
    const setHistory = (update: HistoryUpdater) => { history = typeof update === 'function' ? update(history) : update; };
    run.mockImplementation(async () => {
        expect(history.some(item => item.status === 'generating')).toBe(true);
        return ['asset'];
    });
    io.invoke.mockImplementation(async (_cmd,{action}) => {
        if (action === 'get') return doc;
        if (action === 'claim') return {token:'token',stage:'stage',ready:first?[]:[0,1]};
        if (action === 'edit' && first) throw Error('修订冲突');
        return action === 'edit' ? receipt : 'ref';
    });
    const options = { setHistory, projectId: 'original-canvas' };
    await expect(editPsd('session',{...edit,rows},'first',run,options)).rejects.toThrow('已保留 2/2');
    expect(history).toMatchObject([
        { prompt: '乙 · PSD 图层工坊\n二', status: 'completed', projectId: 'original-canvas', width: 20, height: 10 },
        { prompt: '甲 · PSD 图层工坊\n一', status: 'completed', projectId: 'original-canvas' },
    ]);
    expect(new Set(history.map(item => item._assetId)).size).toBe(2);
    expect(io.saveThumbnail).toHaveBeenCalledTimes(2);
    first = false;
    await expect(editPsd('session',{...edit,revision:4,rows},'retry',run,options)).resolves.toEqual(receipt);
    expect(history).toHaveLength(2);
    expect(io.saveAsset).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledTimes(2);
    expect(io.read).toHaveBeenCalledTimes(2);
});

it('finishes independent rows after a provider failure, and retries only the missing row', async () => {
    const rows = Array.from({length:6},(_,i)=>({label:'素材'+i,prompt:'样式'+i}));
    const run = vi.fn(async (_:string,prompt:string) => {
        if (prompt.endsWith('样式1')) throw Error('失败');
        return ['asset'];
    });
    let history: HistoryItem[] = [];
    const setHistory = (update: HistoryUpdater) => { history = typeof update === 'function' ? update(history) : update; };
    await expect(editPsd('session',{...edit,rows},'partial',run,{setHistory})).rejects.toThrow('已保留 5/6');
    expect(history.filter(item => item.status === 'failed')).toMatchObject([{ prompt: '素材1 · PSD 图层工坊\n样式1', errorMsg: '失败' }]);
    expect(history.filter(item => item.status === 'completed')).toHaveLength(5);
    expect(run).toHaveBeenCalledTimes(6);
    expect(io.invoke.mock.calls.some(([,p])=>p.action==='edit')).toBe(false);
    io.invoke.mockImplementation(async (_cmd,{action})=>({get:doc,claim:{token:'next',stage:'stage',ready:[0,2,3,4,5]},reference:'ref',edit:receipt}[action as string]));
    const retry = vi.fn().mockResolvedValue(['asset']);
    await editPsd('session',{...edit,rows},'retry',retry);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(retry.mock.calls[0][1]).toContain('样式1');
});

it('does not generate again for a committed request or apply a failed generation', async () => {
    const run = vi.fn().mockRejectedValue(new Error('provider failed'));
    await expect(editPsd('session',edit,'failed',run)).rejects.toThrow('provider failed');
    expect(io.invoke.mock.calls.map(([,input])=>input.action)).toEqual(['get','claim','reference','fail']);
    io.invoke.mockImplementation(async (_c,p) => p.action==='get' ? doc : {receipt});
    await expect(editPsd('session',edit,'done',run)).resolves.toEqual(receipt);
    expect(run).toHaveBeenCalledTimes(1);
});
it('sends explicit Harness dimensions and key group to layer generation while keeping the style reference', async () => {
    const run = vi.fn().mockResolvedValue(['generated']);
    await editPsd('session',{...edit,ratio:'3:2',resolution:'4K',platformGroup:'vip'},'sized',run);
    expect(run).toHaveBeenCalledWith(expect.any(String),expect.any(String),expect.objectContaining({id:'test'}),'3:2','4K',
        expect.objectContaining({platformGroup:'vip',preserveImageDimensions:false,sourceSettings:expect.objectContaining({gptImageOutputFormat:'png'}),
            refImages:['data:image/png;base64,cache/doc/original.png']}));
});
it('exposes current preview and original style separately without local paths in the layer listing', async () => {
    const layers = await readPsdForMcp('session',{id:'doc'});
    expect(JSON.stringify(layers)).not.toContain('cache/');
    expect(layers.layers?.[1].id).toBe(12);
    await readPsdForMcp('session',{id:'doc',view:'preview'}); await readPsdForMcp('session',{id:'doc',view:'style'});
    expect(io.read.mock.calls.map(call=>call[0])).toEqual(['cache/doc/revision3.png','cache/doc/original.png']);
});
it('requires the canvas session and deduplicates queued MCP edits until the PSD commit resolves', async () => {
    const scope = {projectId:'p',documentSessionId:'s'};
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    const write = vi.fn(async () => { await done; return {ok:true,results:[receipt]}; });
    const b = {context:()=>({...scope,ready:true}),state:()=>({nodes:[],stateVersion:1}),readPsd:vi.fn(async()=>({ok:true})),editPsd:write} as unknown as ExternalRuntimeBindings;
    const api = createCanvasExternalRuntime(b);
    await expect(api({...scope,documentSessionId:'other',operation:'psd'})).rejects.toThrow('project_mismatch');
    expect(b.readPsd).not.toHaveBeenCalled();
    const request = {...scope,operation:'action' as const,action:'psd_edit',requestId:'edit',payload:edit};
    expect(await api(request)).toMatchObject({completed:false});
    await api(request); expect(write).toHaveBeenCalledTimes(1);
    await expect(api({...request,payload:{...edit,layerId:13}})).rejects.toThrow('idempotency_conflict');
    finish();
    await vi.waitFor(async()=>expect(await api({...scope,operation:'task',taskId:'edit'})).toMatchObject({completed:true,result:{results:[receipt]}}));
});

it('uses the same revisioned visibility action for groups and reads local eyes independently of their parent', async () => {
    const toggle = {id:'doc', revision:3, layerId:5, kind:'visibility' as const, visible:false};
    const run = vi.fn();
    await editPsd('session', toggle, 'hide', run);
    expect(io.invoke.mock.calls.map(([,p])=>p.action)).toEqual(['get','claim','edit']);
    expect(io.invoke.mock.calls.at(-1)?.[1].payload).toMatchObject(toggle);
    expect(run).not.toHaveBeenCalled();
    io.invoke.mockResolvedValue({...doc,previewFile:'eye-preview',visibility:{5:false}});
    expect((await readPsdForMcp('session',{id:'doc'})).layers).toMatchObject([{id:5,visible:false},{id:12,visible:true}]);
    await readPsdForMcp('session',{id:'doc',view:'preview'});
    expect(io.read).toHaveBeenCalledWith('cache/doc/eye-preview.png');
    await expect(editPsd('session',{...toggle,visible:undefined}, 'bad',run)).rejects.toThrow('是否显示');
});

it('keeps source and active Photoshop names aligned in the tree and MCP', async () => {
    const layers = {12:{folderId:20,selectedId:19,variants:[{id:19,label:'荒原独角'}]}};
    io.invoke.mockResolvedValue({...doc,layers,mcpLocks:{12:'direct',5:'child'}});
    expect(currentPsdNodes(nodes as WorkLayer[],{},layers)[0].children?.[0].name).toBe('图标 · 荒原独角');
    expect((await readPsdForMcp('session',{id:'doc'})).layers?.[1]).toMatchObject({name:'图标',activeName:'荒原独角',mcpLocked:true,editable:false,selectedId:19});
    expect(await readPsdForMcp('session',{id:'doc',query:'独角',layerId:12})).toMatchObject({count:2,matchCount:1,layers:[{id:12,mcpLocked:true}],nextOffset:null});
    layers[12].selectedId = 12;
    expect(currentPsdNodes(nodes as WorkLayer[],{},layers)[0].children?.[0].name).toBe('图标');
    expect((await readPsdForMcp('session',{id:'doc'})).layers?.[1].activeName).toBe('图标');
});

it('takes manual authority from the UI call site, never from an MCP payload', async () => {
    const spoofed = {...edit, manual:true};
    const run = vi.fn().mockResolvedValue(['generated']);
    await editPsd('session',spoofed,'mcp',run);
    const flags = () => io.invoke.mock.calls.filter(([,p]) => p.action === 'claim' || p.action === 'edit').map(([,p]) => p.payload.manual);
    expect(flags()).toEqual([false,false]);
    io.invoke.mockClear();
    await editPsd('session',edit,'ui',run,{manual:true});
    expect(flags()).toEqual([true,true]);
});

it('forwards user reference images alongside the style reference and extracts AI prompt tags', async () => {
    const run = vi.fn().mockResolvedValue(['generated']);
    const refUrl = 'data:image/png;base64,USER_REF_1';
    await editPsd('session', { ...edit, refImages: [refUrl] }, 'with-refs', run, { manual: true });
    expect(run).toHaveBeenCalledWith(
        expect.stringContaining('/layer.png'),
        expect.stringContaining('@1'),
        expect.objectContaining({ id: 'test' }),
        'Auto',
        '1K',
        expect.objectContaining({ refImages: ['data:image/png;base64,cache/doc/original.png', refUrl] }),
    );
    expect(extractSuggestedPrompt('分析如下：\n<prompt>银蓝色冰晶盾牌图标，厚涂质感</prompt>')).toBe('银蓝色冰晶盾牌图标，厚涂质感');
});
