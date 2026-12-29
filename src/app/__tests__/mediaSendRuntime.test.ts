import { describe, it, expect, vi } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../types';
import type { MediaSendPorts, MediaSendServices, MediaDrop } from '../mediaSend/mediaSendTypes';
import { captureHistoryItemsSendRequest, captureMediaSendRequest } from '../mediaSend/mediaSendRequest';
import { createMediaSendRuntime } from '../mediaSend/mediaSendRuntime';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
const deferred = <T>() => {let resolve!:(v:T)=>void; const promise=new Promise<T>(r=>resolve=r);return {resolve,promise};};
const drop:MediaDrop={content:'display',settings:{_assetId:'full'},mediaType:'image'};
const item={type:'image',status:'completed',modelName:'test',prompt:'结果',mjImages:['a','b']} as HistoryItem;
function setup() {
    const document=createGenerationDocumentSession();document.commit('A',false);let id=0;
    const ports:MediaSendPorts={document,canvasRef:{current:null},viewRef:{current:{x:0,y:0,zoom:1}},nodesRef:{current:[]},
        setNodes:vi.fn(),setSelectedNodeId:vi.fn(),setSelectedNodeIds:vi.fn(),generateId:vi.fn(()=> 'n'+ ++id)};
    const services:MediaSendServices={history:vi.fn(async()=>drop),url:vi.fn(async()=>drop),notifyClosed:vi.fn(),error:vi.fn(),report:vi.fn()};
    const runtime=createMediaSendRuntime(()=>ports,services);runtime.activate();
    const request=(urls=['a'],history:HistoryItem|null=item)=>captureMediaSendRequest(urls,history,[],{x:500,y:400});
    const apply=(prev:CanvasNode[]=[])=> (vi.mocked(ports.setNodes).mock.calls.at(-1)![0] as (p:CanvasNode[])=>CanvasNode[])(prev);
    return {ports,services,runtime,request,apply};
}
describe('media send transactions',()=>{
    it('allocates IDs once and keeps selection outside replayable node updater',async()=>{
        const s=setup();await s.runtime.send(s.request(['a','b']));
        const first=s.apply(),second=s.apply();expect(first).toEqual(second);expect(first.map(n=>n.nodeName)).toEqual(['结果','结果-1']);
        expect(s.ports.generateId).toHaveBeenCalledTimes(2);expect(s.ports.setSelectedNodeId).toHaveBeenCalledOnce();expect(s.ports.setSelectedNodeIds).not.toHaveBeenCalled();
    });
    it('handles each MJ slot and falls back only the failed image in selection order',async()=>{
        const s=setup();vi.mocked(s.services.history).mockImplementation(async h=>h.selectedMjImageIndex===0?drop:null);
        await s.runtime.send(s.request(['a','b']));
        expect(vi.mocked(s.services.history).mock.calls.map(c=>c[0].selectedMjImageIndex)).toEqual([0,1]);
        expect(s.services.url).toHaveBeenCalledExactlyOnceWith('b',expect.any(Object),expect.any(Function));
        expect(s.apply()).toHaveLength(2);expect(s.services.error).not.toHaveBeenCalled();
    });
    it('single selected known MJ URL overrides stale navigation index',async()=>{
        const s=setup();await s.runtime.send(s.request(['b']));
        expect(s.services.history).toHaveBeenCalledWith(expect.objectContaining({selectedMjImageIndex:1,url:'b'}),[]);
    });
    it('keeps single history metadata when the resolved URL differs from slot URLs',async()=>{
        const s=setup();await s.runtime.send(s.request(['blob:resolved']));
        expect(vi.mocked(s.services.history).mock.calls[0][0]).toEqual(item);
    });
    it('reports history failures but allows URL recovery without losing successful siblings',async()=>{
        const s=setup();vi.mocked(s.services.history).mockRejectedValue(new Error('history'));
        await s.runtime.send(s.request());expect(s.services.report).toHaveBeenCalledOnce();expect(s.apply()).toHaveLength(1);expect(s.services.error).not.toHaveBeenCalled();
    });
    it('reports partial/all failure and never creates a phantom selection',async()=>{
        const s=setup();vi.mocked(s.services.history).mockResolvedValue(null);
        vi.mocked(s.services.url).mockImplementation(async url=>url==='a'?drop:null);
        await s.runtime.send(s.request(['a','b']));expect(s.apply()).toHaveLength(1);expect(s.services.error).toHaveBeenCalledWith('1 张素材读取失败，已发送其余 1 张');
        vi.clearAllMocks();vi.mocked(s.services.url).mockResolvedValue(null);
        expect(await s.runtime.send(s.request(['b']))).toBe(false);expect(s.ports.setNodes).not.toHaveBeenCalled();expect(s.ports.setSelectedNodeId).not.toHaveBeenCalled();
    });
    it.each(['replace','dispose','cancel'] as const)('blocks late results after %s',async action=>{
        const s=setup(),gate=deferred<MediaDrop|null>();vi.mocked(s.services.history).mockReturnValue(gate.promise);
        const task=s.runtime.send(s.request());
        if(action==='replace')s.ports.document.replace('B',false);else s.runtime[action]();
        gate.resolve(null);expect(await task).toBe(false);expect(s.services.url).not.toHaveBeenCalled();expect(s.ports.setNodes).not.toHaveBeenCalled();expect(s.services.error).not.toHaveBeenCalled();
    });
    it('guards deferred state/selection updaters even after remount',async()=>{
        const s=setup();await s.runtime.send(s.request());s.runtime.dispose();s.runtime.activate();
        const prev=[] as CanvasNode[];expect(s.apply(prev)).toBe(prev);
        const update=vi.mocked(s.ports.setSelectedNodeId).mock.calls[0][0] as (p:string)=>string;expect(update('current')).toBe('current');
    });
    it('appends concurrent results to the current document without losing API updates',async()=>{
        const s=setup();await Promise.all([s.runtime.send(s.request()),s.runtime.send(s.request())]);
        let nodes=[{id:'api',content:'fresh'}] as CanvasNode[];
        for(const [update]of vi.mocked(s.ports.setNodes).mock.calls) nodes=(update as (p:CanvasNode[])=>CanvasNode[])(nodes);
        expect(nodes.map(n=>n.id)).toEqual(['api','n1','n2']);expect(nodes[0].content).toBe('fresh');
    });
    it('sends each history item as its own node and keeps per-item names',async()=>{
        const s=setup();
        const a={id:'ha',type:'image',status:'completed',modelName:'m',prompt:'角色A'} as HistoryItem;
        const b={id:'hb',type:'image',status:'completed',modelName:'m',prompt:'角色B'} as HistoryItem;
        await s.runtime.send(captureHistoryItemsSendRequest([a,b],{x:500,y:400}));
        expect(s.services.history).toHaveBeenCalledTimes(2);
        expect(s.services.url).not.toHaveBeenCalled();
        expect(s.apply().map(n=>n.nodeName)).toEqual(['角色A','角色B']);
    });
    it('ignores empty/not ready/unmounted requests before touching services',async()=>{
        const s=setup();await s.runtime.send(s.request([]));s.ports.document.replace('B',true);await s.runtime.send(s.request());
        s.ports.document.commit('B',false);s.runtime.dispose();await s.runtime.send(s.request());expect(s.services.history).not.toHaveBeenCalled();
    });
});
